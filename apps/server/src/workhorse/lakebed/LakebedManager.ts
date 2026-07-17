// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { maskSecrets, renderCommand } from "../integrations/commandRunner.ts";

type StreamName = "stdout" | "stderr";

export type LakebedStreamChunk = {
  stream: StreamName;
  text: string;
  at: string;
};

export type LakebedCommandResult = {
  ok: boolean;
  command: string;
  cwd: string;
  startedAt: string;
  completedAt: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  chunks: LakebedStreamChunk[];
  deployState?: LakebedDeployState;
  timedOut?: boolean;
};

export type LakebedDeployState = {
  capsuleId?: string;
  cwd: string;
  deployId?: string;
  deployUrl?: string;
  claimed: boolean;
  anonymous: boolean;
  publicInspect?: boolean;
  bindingSource?: "lakebed.json" | ".lakebed/deploy.json" | "command-output";
  updatedAt: string;
};

type LakebedProcessState = "running" | "exited" | "stopped" | "error";

type LakebedProcessRecord = {
  processId: string;
  capsuleId?: string;
  cwd: string;
  args: string[];
  command: string;
  startedAt: string;
  updatedAt: string;
  pid?: number;
  state: LakebedProcessState;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  chunks: LakebedStreamChunk[];
  child?: ChildProcessWithoutNullStreams;
};

type LakebedProcessSnapshot = Omit<LakebedProcessRecord, "child"> & {
  deployState?: LakebedDeployState;
};

const MAX_CHUNKS_PER_PROCESS = 500;
const DEFAULT_TIMEOUT_MS = 120_000;
const LONG_RUNNING_COMMANDS = new Set(["dev", "run-many"]);
const SECRET_FILE_NAME = ".env.lakebed.server";
const OUTPUT_SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /("(?:token|accessToken|refreshToken|secret|apiKey|api_key)"\s*:\s*")([^"]+)(")/gi,
  /((?:token|secret|api[_-]?key|password)\s*[:=]\s*)([^\s,"']+)/gi,
];

function npxCommand(): string {
  return process.platform === "win32" ? "npx.cmd" : "npx";
}

function redactOutput(value: string): string {
  let output = maskSecrets(value) ?? "";
  for (const pattern of OUTPUT_SECRET_PATTERNS) {
    output = output.replace(pattern, (_match, prefix: string, _secret: string, suffix = "") => {
      return `${prefix}********${suffix}`;
    });
  }
  return output;
}

function normalizeCwd(cwd: string | undefined): string {
  return path.resolve(cwd?.trim() || process.cwd());
}

function assertNoSecretFileArgs(args: string[]): void {
  const violatingArg = args.find((arg) => arg.split(/[\\/]/).includes(SECRET_FILE_NAME));
  if (violatingArg) {
    throw new Error(`${SECRET_FILE_NAME} is server-only and cannot be read or exposed through Lakebed tools.`);
  }
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function safeJsonObject(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function nestedString(source: Record<string, unknown> | null, objectKey: string, valueKey: string): string | undefined {
  const nested = source?.[objectKey];
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) return undefined;
  return optionalString((nested as Record<string, unknown>)[valueKey]);
}

function parsePossibleJson(output: string): Record<string, unknown> | null {
  const trimmed = output.trim();
  if (!trimmed) return null;
  const candidates = [trimmed, ...trimmed.split(/\r?\n/).map((line) => line.trim()).reverse()];
  for (const candidate of candidates) {
    if (!candidate.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // keep looking for a JSON line
    }
  }
  return null;
}

function readDeployState(cwd: string, capsuleId?: string, commandOutput?: string): LakebedDeployState {
  const rootBinding = safeJsonObject(path.join(cwd, "lakebed.json"));
  const anonymousBinding = safeJsonObject(path.join(cwd, ".lakebed", "deploy.json"));
  const outputJson = commandOutput ? parsePossibleJson(commandOutput) : null;

  const outputDeployId =
    optionalString(outputJson?.deployId) ??
    optionalString(outputJson?.id) ??
    nestedString(outputJson, "deploy", "id");
  const outputDeployUrl =
    optionalString(outputJson?.url) ??
    optionalString(outputJson?.deployUrl) ??
    optionalString(outputJson?.appUrl);
  const rootDeployId = optionalString(rootBinding?.deployId);
  const anonymousDeployId =
    optionalString(anonymousBinding?.deployId) ??
    optionalString(anonymousBinding?.id) ??
    nestedString(anonymousBinding, "deploy", "id");
  const publicInspect =
    optionalBoolean(outputJson?.publicInspect) ??
    optionalBoolean(anonymousBinding?.publicInspect) ??
    optionalBoolean(rootBinding?.publicInspect);

  const state: LakebedDeployState = {
    cwd,
    claimed: rootDeployId !== undefined,
    anonymous: rootDeployId === undefined && (anonymousDeployId !== undefined || outputDeployId !== undefined),
    updatedAt: new Date().toISOString(),
  };
  if (capsuleId !== undefined) state.capsuleId = capsuleId;
  const deployId = rootDeployId ?? anonymousDeployId ?? outputDeployId;
  if (deployId !== undefined) state.deployId = deployId;
  if (outputDeployUrl !== undefined) state.deployUrl = outputDeployUrl;
  if (publicInspect !== undefined) state.publicInspect = publicInspect;
  if (rootDeployId !== undefined) {
    state.bindingSource = "lakebed.json";
  } else if (anonymousDeployId !== undefined) {
    state.bindingSource = ".lakebed/deploy.json";
  } else if (outputDeployId !== undefined || outputDeployUrl !== undefined) {
    state.bindingSource = "command-output";
  }
  return state;
}

export class LakebedManager {
  private readonly capsuleCwds = new Map<string, string>();
  private readonly processes = new Map<string, LakebedProcessRecord>();
  private readonly deployStates = new Map<string, LakebedDeployState>();

  registerCapsule(capsuleId: string, cwd: string): { capsuleId: string; cwd: string; deployState: LakebedDeployState } {
    const normalizedCwd = normalizeCwd(cwd);
    this.capsuleCwds.set(capsuleId, normalizedCwd);
    const deployState = this.refreshDeployState(capsuleId, normalizedCwd);
    return { capsuleId, cwd: normalizedCwd, deployState };
  }

  resolveCwd(input: { capsuleId?: string | undefined; cwd?: string | undefined }): string {
    if (input.cwd) return normalizeCwd(input.cwd);
    if (input.capsuleId) {
      const registered = this.capsuleCwds.get(input.capsuleId);
      if (registered) return registered;
    }
    return normalizeCwd(undefined);
  }

  async run(input: {
    args: string[];
    cwd?: string | undefined;
    capsuleId?: string | undefined;
    timeoutMs?: number | undefined;
  }): Promise<LakebedCommandResult> {
    const args = input.args.filter((arg) => arg.length > 0);
    if (args.length === 0) throw new Error("Lakebed args are required.");
    assertNoSecretFileArgs(args);
    if (LONG_RUNNING_COMMANDS.has(args[0] ?? "")) {
      throw new Error(`Use lakebed_start_dev for long-running '${args[0]}' processes.`);
    }
    const cwd = this.resolveCwd(input);
    if (input.capsuleId) this.capsuleCwds.set(input.capsuleId, cwd);
    const fullArgs = ["-y", "lakebed", ...args];
    return await this.spawnAndCollect({
      args: fullArgs,
      cwd,
      capsuleId: input.capsuleId,
      timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
  }

  async create(input: {
    name: string;
    parentCwd?: string | undefined;
    template?: string | undefined;
    noGit?: boolean | undefined;
    capsuleId?: string | undefined;
  }): Promise<LakebedCommandResult & { capsuleId: string }> {
    const args = ["new", input.name];
    if (input.template) args.push("--template", input.template);
    if (input.noGit) args.push("--no-git");
    const parentCwd = normalizeCwd(input.parentCwd);
    const capsuleId = input.capsuleId ?? input.name;
    const result = await this.run({ args, cwd: parentCwd, capsuleId });
    const capsuleCwd = path.resolve(parentCwd, input.name);
    this.capsuleCwds.set(capsuleId, capsuleCwd);
    return { ...result, capsuleId };
  }

  startDev(input: {
    capsuleId?: string | undefined;
    cwd?: string | undefined;
    port?: number | undefined;
    extraArgs?: string[] | undefined;
  }): LakebedProcessSnapshot {
    const cwd = this.resolveCwd(input);
    if (input.capsuleId) this.capsuleCwds.set(input.capsuleId, cwd);
    const lakebedArgs = ["dev"];
    if (input.port !== undefined) lakebedArgs.push("--port", String(input.port));
    lakebedArgs.push(...(input.extraArgs ?? []));
    assertNoSecretFileArgs(lakebedArgs);

    const fullArgs = ["-y", "lakebed", ...lakebedArgs];
    const command = renderCommand(npxCommand(), fullArgs);
    const processId = randomUUID();
    const startedAt = new Date().toISOString();
    const record: LakebedProcessRecord = {
      processId,
      cwd,
      args: lakebedArgs,
      command,
      startedAt,
      updatedAt: startedAt,
      state: "running",
      exitCode: null,
      signal: null,
      chunks: [],
    };
    if (input.capsuleId !== undefined) record.capsuleId = input.capsuleId;

    const child = spawn(npxCommand(), fullArgs, {
      cwd,
      env: process.env,
      shell: false,
      windowsHide: true,
    });
    record.child = child;
    if (child.pid !== undefined) record.pid = child.pid;
    this.processes.set(processId, record);

    const append = (stream: StreamName, data: Buffer) => {
      this.appendChunk(record, stream, data.toString("utf8"));
    };
    child.stdout.on("data", (data: Buffer) => append("stdout", data));
    child.stderr.on("data", (data: Buffer) => append("stderr", data));
    child.on("error", (error) => {
      this.appendChunk(record, "stderr", error.message);
      record.state = "error";
      record.updatedAt = new Date().toISOString();
    });
    child.on("exit", (exitCode, signal) => {
      record.exitCode = exitCode;
      record.signal = signal;
      record.state = record.state === "stopped" ? "stopped" : "exited";
      record.updatedAt = new Date().toISOString();
    });

    return this.snapshot(record);
  }

  listProcesses(): LakebedProcessSnapshot[] {
    return [...this.processes.values()].map((record) => this.snapshot(record));
  }

  processStatus(processId: string): LakebedProcessSnapshot {
    const record = this.requireProcess(processId);
    return this.snapshot(record);
  }

  tail(processId: string, lines = 100): LakebedStreamChunk[] {
    const record = this.requireProcess(processId);
    return record.chunks.slice(-Math.max(1, lines));
  }

  stop(processId: string): LakebedProcessSnapshot {
    const record = this.requireProcess(processId);
    if (record.child && record.state === "running") {
      record.state = "stopped";
      record.updatedAt = new Date().toISOString();
      record.child.kill(process.platform === "win32" ? undefined : "SIGTERM");
    }
    return this.snapshot(record);
  }

  getDeployState(input: { capsuleId?: string | undefined; cwd?: string | undefined }): LakebedDeployState {
    const cwd = this.resolveCwd(input);
    return this.refreshDeployState(input.capsuleId, cwd);
  }

  async deploy(input: {
    capsuleId?: string | undefined;
    cwd?: string | undefined;
    api?: string | undefined;
    publicInspect?: boolean | undefined;
    json?: boolean | undefined;
    extraArgs?: string[] | undefined;
    timeoutMs?: number | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["deploy"];
    if (input.api) args.push("--api", input.api);
    if (input.publicInspect) args.push("--public-inspect");
    if (input.json ?? true) args.push("--json");
    args.push(...(input.extraArgs ?? []));
    return await this.run({
      args,
      cwd: input.cwd,
      capsuleId: input.capsuleId,
      timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
  }

  async inspect(input: {
    target?: string | undefined;
    capsuleId?: string | undefined;
    cwd?: string | undefined;
    api?: string | undefined;
    inspectToken?: string | undefined;
    json?: boolean | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["inspect"];
    if (input.target) args.push(input.target);
    if (input.api) args.push("--api", input.api);
    if (input.inspectToken) args.push("--inspect-token", input.inspectToken);
    if (input.json ?? true) args.push("--json");
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  async db(input: {
    action: "list" | "dump";
    target?: string | undefined;
    capsuleId?: string | undefined;
    cwd?: string | undefined;
    port?: number | undefined;
    inspectToken?: string | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["db", input.action];
    if (input.target) args.push(input.target);
    if (input.port !== undefined) args.push("--port", String(input.port));
    if (input.inspectToken) args.push("--inspect-token", input.inspectToken);
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  async logs(input: {
    target?: string | undefined;
    capsuleId?: string | undefined;
    cwd?: string | undefined;
    port?: number | undefined;
    inspectToken?: string | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["logs"];
    if (input.target) args.push(input.target);
    if (input.port !== undefined) args.push("--port", String(input.port));
    if (input.inspectToken) args.push("--inspect-token", input.inspectToken);
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  async authLogin(input: {
    cwd?: string | undefined;
    capsuleId?: string | undefined;
    api?: string | undefined;
    json?: boolean | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["auth", "login"];
    if (input.api) args.push("--api", input.api);
    if (input.json ?? true) args.push("--json");
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  async tokenCreate(input: {
    cwd?: string | undefined;
    capsuleId?: string | undefined;
    name: string;
    personal?: boolean | undefined;
    api?: string | undefined;
    json?: boolean | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["token", "create", "--name", input.name];
    if (input.personal) args.push("--personal");
    if (input.api) args.push("--api", input.api);
    if (input.json ?? true) args.push("--json");
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  async domainsAdd(input: {
    cwd?: string | undefined;
    capsuleId?: string | undefined;
    domain: string;
    api?: string | undefined;
    json?: boolean | undefined;
  }): Promise<LakebedCommandResult> {
    const args = ["domains", "add", input.domain];
    if (input.api) args.push("--api", input.api);
    if (input.json ?? true) args.push("--json");
    return await this.run({ args, cwd: input.cwd, capsuleId: input.capsuleId });
  }

  private async spawnAndCollect(input: {
    args: string[];
    cwd: string;
    capsuleId?: string | undefined;
    timeoutMs: number;
  }): Promise<LakebedCommandResult> {
    const startedAt = new Date().toISOString();
    const command = renderCommand(npxCommand(), input.args);
    const chunks: LakebedStreamChunk[] = [];
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    return await new Promise<LakebedCommandResult>((resolve) => {
      const child = spawn(npxCommand(), input.args, {
        cwd: input.cwd,
        env: process.env,
        shell: false,
        windowsHide: true,
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill(process.platform === "win32" ? undefined : "SIGTERM");
      }, input.timeoutMs);
      const append = (stream: StreamName, data: Buffer) => {
        const text = redactOutput(data.toString("utf8"));
        chunks.push({ stream, text, at: new Date().toISOString() });
        if (stream === "stdout") stdout += text;
        if (stream === "stderr") stderr += text;
      };
      child.stdout.on("data", (data: Buffer) => append("stdout", data));
      child.stderr.on("data", (data: Buffer) => append("stderr", data));
      child.on("error", (error) => {
        append("stderr", Buffer.from(error.message));
      });
      child.on("exit", (exitCode, signal) => {
        clearTimeout(timer);
        const completedAt = new Date().toISOString();
        const deployState = this.refreshDeployState(input.capsuleId, input.cwd, stdout);
        const result: LakebedCommandResult = {
          ok: exitCode === 0 && !timedOut,
          command,
          cwd: input.cwd,
          startedAt,
          completedAt,
          exitCode,
          signal,
          stdout,
          stderr,
          chunks,
        };
        if (timedOut) result.timedOut = true;
        if (deployState.deployId !== undefined || deployState.deployUrl !== undefined) {
          result.deployState = deployState;
        }
        resolve(result);
      });
    });
  }

  private appendChunk(record: LakebedProcessRecord, stream: StreamName, rawText: string): void {
    record.chunks.push({ stream, text: redactOutput(rawText), at: new Date().toISOString() });
    if (record.chunks.length > MAX_CHUNKS_PER_PROCESS) {
      record.chunks.splice(0, record.chunks.length - MAX_CHUNKS_PER_PROCESS);
    }
    record.updatedAt = new Date().toISOString();
  }

  private refreshDeployState(capsuleId: string | undefined, cwd: string, output?: string): LakebedDeployState {
    const state = readDeployState(cwd, capsuleId, output);
    if (capsuleId !== undefined) this.deployStates.set(capsuleId, state);
    return state;
  }

  private requireProcess(processId: string): LakebedProcessRecord {
    const record = this.processes.get(processId);
    if (!record) throw new Error(`Unknown Lakebed process: ${processId}`);
    return record;
  }

  private snapshot(record: LakebedProcessRecord): LakebedProcessSnapshot {
    const snapshot: LakebedProcessSnapshot = {
      processId: record.processId,
      cwd: record.cwd,
      args: [...record.args],
      command: record.command,
      startedAt: record.startedAt,
      updatedAt: record.updatedAt,
      state: record.state,
      exitCode: record.exitCode,
      signal: record.signal,
      chunks: record.chunks.slice(-50),
    };
    if (record.capsuleId !== undefined) snapshot.capsuleId = record.capsuleId;
    if (record.pid !== undefined) snapshot.pid = record.pid;
    const deployState = this.deployStates.get(record.capsuleId ?? "");
    if (deployState !== undefined) snapshot.deployState = deployState;
    return snapshot;
  }
}

export function lakebedToolHandler(manager: LakebedManager) {
  return async (toolName: string, args: Record<string, unknown>): Promise<unknown> => {
    switch (toolName) {
      case "lakebed_register_capsule":
        return manager.registerCapsule(
          optionalString(args.capsuleId) ?? "default",
          optionalString(args.cwd) ?? process.cwd(),
        );
      case "lakebed_run":
        return await manager.run({
          args: asStringArray(args.args),
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          timeoutMs: optionalNumber(args.timeoutMs),
        });
      case "lakebed_new":
      case "lakebed_create":
        return await manager.create({
          name: optionalString(args.name) ?? "lakebed-app",
          parentCwd: optionalString(args.parentCwd) ?? optionalString(args.cwd),
          template: optionalString(args.template),
          noGit: optionalBoolean(args.noGit),
          capsuleId: optionalString(args.capsuleId),
        });
      case "lakebed_start_dev":
        return manager.startDev({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          port: optionalNumber(args.port),
          extraArgs: asStringArray(args.extraArgs),
        });
      case "lakebed_list_processes":
        return manager.listProcesses();
      case "lakebed_process_status":
        return manager.processStatus(optionalString(args.processId) ?? "");
      case "lakebed_tail":
        return manager.tail(optionalString(args.processId) ?? "", optionalNumber(args.lines) ?? 100);
      case "lakebed_stop":
        return manager.stop(optionalString(args.processId) ?? "");
      case "lakebed_deploy":
        return await manager.deploy({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          api: optionalString(args.api),
          publicInspect: optionalBoolean(args.publicInspect),
          json: optionalBoolean(args.json),
          extraArgs: asStringArray(args.extraArgs),
          timeoutMs: optionalNumber(args.timeoutMs),
        });
      case "lakebed_deploy_state":
        return manager.getDeployState({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
        });
      case "lakebed_inspect":
        return await manager.inspect({
          target: optionalString(args.target),
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          api: optionalString(args.api),
          inspectToken: optionalString(args.inspectToken),
          json: optionalBoolean(args.json),
        });
      case "lakebed_db":
        return await manager.db({
          action: args.action === "dump" ? "dump" : "list",
          target: optionalString(args.target),
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          port: optionalNumber(args.port),
          inspectToken: optionalString(args.inspectToken),
        });
      case "lakebed_logs":
        return await manager.logs({
          target: optionalString(args.target),
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          port: optionalNumber(args.port),
          inspectToken: optionalString(args.inspectToken),
        });
      case "lakebed_auth_login":
        return await manager.authLogin({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          api: optionalString(args.api),
          json: optionalBoolean(args.json),
        });
      case "lakebed_token_create":
        return await manager.tokenCreate({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          name: optionalString(args.name) ?? "workhorse-agent",
          personal: optionalBoolean(args.personal),
          api: optionalString(args.api),
          json: optionalBoolean(args.json),
        });
      case "lakebed_domains_add":
        return await manager.domainsAdd({
          cwd: optionalString(args.cwd),
          capsuleId: optionalString(args.capsuleId),
          domain: optionalString(args.domain) ?? "",
          api: optionalString(args.api),
          json: optionalBoolean(args.json),
        });
      default:
        throw new Error(`Unknown Lakebed tool: ${toolName}`);
    }
  };
}
