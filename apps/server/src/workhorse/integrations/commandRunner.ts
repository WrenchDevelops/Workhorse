// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { execFile } from "node:child_process";
import type { CliCommandResult } from "./types.ts";

export type CommandRunOptions = {
  executablePath?: string;
  args: string[];
  timeoutMs?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

const secretPattern =
  /(token|secret|secret[_-]?key|password|passwd|api[_-]?key|auth[_-]?token|authtoken|client[_-]?secret|DATABASE_URL|REDIS_URL)=([^\s]+)/gi;

export function maskSecrets(value: string | undefined): string | undefined {
  if (!value) return value;
  return value.replace(secretPattern, (_match, key) => `${key}=••••••••`);
}

export function renderCommand(executablePath: string, args: string[]): string {
  const quote = (part: string) => {
    if (/^[a-zA-Z0-9_./:\\-]+$/.test(part)) return part;
    return `"${part.replaceAll('"', '\\"')}"`;
  };
  return [executablePath, ...args].map(quote).join(" ");
}

export function runCommand(options: CommandRunOptions): Promise<CliCommandResult> {
  const startedAt = new Date().toISOString();
  const executablePath = options.executablePath ?? options.args[0];
  if (!executablePath) {
    return Promise.resolve({
      success: false,
      command: "",
      startedAt,
      completedAt: new Date().toISOString(),
      stderr: "No executable provided",
    });
  }

  const args = options.executablePath ? options.args : options.args.slice(1);
  const command = renderCommand(executablePath, args);

  return new Promise((resolve) => {
    execFile(
      executablePath,
      args,
      {
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeoutMs ?? 5000,
        windowsHide: true,
        shell: false,
      },
      (error, stdout, stderr) => {
        const exitCode =
          error && "code" in error && typeof error.code === "number" ? error.code : undefined;
        const timedOut =
          error && "killed" in error && error.killed === true && exitCode === undefined;
        const result: CliCommandResult = {
          success: !error,
          command,
          startedAt,
          completedAt: new Date().toISOString(),
        };
        if (executablePath) result.executablePath = executablePath;
        if (exitCode !== undefined) result.exitCode = exitCode;
        const maskedStdout = maskSecrets(stdout);
        const maskedStderr = maskSecrets(stderr || error?.message);
        if (maskedStdout !== undefined) result.stdout = maskedStdout;
        if (maskedStderr !== undefined) result.stderr = maskedStderr;
        if (timedOut) result.timedOut = true;
        resolve(result);
      },
    );
  });
}

