import type { McpToolDescriptor } from "../types.ts";
import type { ServerCatalogEntry } from "../mcp/serverCatalog.ts";
import { LakebedManager, lakebedToolHandler } from "./LakebedManager.ts";

export const LAKEBED_SERVER_ENTRY: ServerCatalogEntry = {
  id: "lakebed",
  name: "Lakebed",
  description: "Run and manage Lakebed capsule CLI workflows from Workhorse.",
  transport: { kind: "stdio", command: "in-process" },
  highRiskByDefault: true,
};

const stringSchema = { type: "string" } as const;
const numberSchema = { type: "number" } as const;
const booleanSchema = { type: "boolean" } as const;
const stringArraySchema = { type: "array", items: { type: "string" } } as const;

function objectSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

export const LAKEBED_TOOLS: Omit<McpToolDescriptor, "serverId">[] = [
  {
    toolName: "lakebed_register_capsule",
    description: "Register or update a capsule id to working-directory mapping and return deploy state.",
    risk: "low",
    inputSchema: objectSchema({ capsuleId: stringSchema, cwd: stringSchema }, ["capsuleId", "cwd"]),
  },
  {
    toolName: "lakebed_run",
    description:
      "Run a finite `npx -y lakebed ...` command from a capsule directory. Use lakebed_start_dev for long-running dev servers.",
    risk: "high",
    inputSchema: objectSchema(
      {
        capsuleId: stringSchema,
        cwd: stringSchema,
        args: stringArraySchema,
        timeoutMs: numberSchema,
      },
      ["args"],
    ),
  },
  {
    toolName: "lakebed_new",
    description: "Create a new Lakebed capsule with `lakebed new`/`create`.",
    risk: "high",
    inputSchema: objectSchema({
      name: stringSchema,
      parentCwd: stringSchema,
      cwd: stringSchema,
      template: stringSchema,
      noGit: booleanSchema,
      capsuleId: stringSchema,
    }, ["name"]),
  },
  {
    toolName: "lakebed_create",
    description: "Alias for lakebed_new using Lakebed's `create` wording.",
    risk: "high",
    inputSchema: objectSchema({
      name: stringSchema,
      parentCwd: stringSchema,
      cwd: stringSchema,
      template: stringSchema,
      noGit: booleanSchema,
      capsuleId: stringSchema,
    }, ["name"]),
  },
  {
    toolName: "lakebed_start_dev",
    description: "Start a long-running `lakebed dev` process and return a process id for status, tail, and stop.",
    risk: "high",
    inputSchema: objectSchema({
      capsuleId: stringSchema,
      cwd: stringSchema,
      port: numberSchema,
      extraArgs: stringArraySchema,
    }),
  },
  {
    toolName: "lakebed_list_processes",
    description: "List tracked Lakebed dev/run-many processes.",
    risk: "low",
    inputSchema: objectSchema({}),
  },
  {
    toolName: "lakebed_process_status",
    description: "Get one tracked Lakebed process status.",
    risk: "low",
    inputSchema: objectSchema({ processId: stringSchema }, ["processId"]),
  },
  {
    toolName: "lakebed_tail",
    description: "Tail captured stdout/stderr chunks for a tracked Lakebed process.",
    risk: "low",
    inputSchema: objectSchema({ processId: stringSchema, lines: numberSchema }, ["processId"]),
  },
  {
    toolName: "lakebed_stop",
    description: "Stop a tracked long-running Lakebed process.",
    risk: "high",
    inputSchema: objectSchema({ processId: stringSchema }, ["processId"]),
  },
  {
    toolName: "lakebed_deploy",
    description: "Deploy a capsule with `lakebed deploy`, defaulting to JSON output and returning deploy state.",
    risk: "high",
    inputSchema: objectSchema({
      capsuleId: stringSchema,
      cwd: stringSchema,
      api: stringSchema,
      publicInspect: booleanSchema,
      json: booleanSchema,
      extraArgs: stringArraySchema,
      timeoutMs: numberSchema,
    }),
  },
  {
    toolName: "lakebed_deploy_state",
    description: "Read deploy metadata from lakebed.json, .lakebed/deploy.json, or the cached command result without exposing env files.",
    risk: "low",
    inputSchema: objectSchema({ capsuleId: stringSchema, cwd: stringSchema }),
  },
  {
    toolName: "lakebed_inspect",
    description: "Run `lakebed inspect` for a local or hosted deploy.",
    risk: "low",
    inputSchema: objectSchema({
      target: stringSchema,
      capsuleId: stringSchema,
      cwd: stringSchema,
      api: stringSchema,
      inspectToken: stringSchema,
      json: booleanSchema,
    }),
  },
  {
    toolName: "lakebed_db",
    description: "Run `lakebed db list` or `lakebed db dump` for local dev or hosted deploy state.",
    risk: "low",
    inputSchema: objectSchema({
      action: { type: "string", enum: ["list", "dump"] },
      target: stringSchema,
      capsuleId: stringSchema,
      cwd: stringSchema,
      port: numberSchema,
      inspectToken: stringSchema,
    }, ["action"]),
  },
  {
    toolName: "lakebed_logs",
    description: "Run `lakebed logs` for a local dev server or hosted deploy.",
    risk: "low",
    inputSchema: objectSchema({
      target: stringSchema,
      capsuleId: stringSchema,
      cwd: stringSchema,
      port: numberSchema,
      inspectToken: stringSchema,
    }),
  },
  {
    toolName: "lakebed_auth_login",
    description: "Run `lakebed auth login` from the Electron main/server process.",
    risk: "high",
    inputSchema: objectSchema({
      capsuleId: stringSchema,
      cwd: stringSchema,
      api: stringSchema,
      json: booleanSchema,
    }),
  },
  {
    toolName: "lakebed_token_create",
    description: "Create a Lakebed token. Output is redacted in Workhorse command logs.",
    risk: "high",
    inputSchema: objectSchema({
      capsuleId: stringSchema,
      cwd: stringSchema,
      name: stringSchema,
      personal: booleanSchema,
      api: stringSchema,
      json: booleanSchema,
    }, ["name"]),
  },
  {
    toolName: "lakebed_domains_add",
    description: "Reserve a Lakebed-owned app subdomain with `lakebed domains add`.",
    risk: "high",
    inputSchema: objectSchema({
      capsuleId: stringSchema,
      cwd: stringSchema,
      domain: stringSchema,
      api: stringSchema,
      json: booleanSchema,
    }, ["domain"]),
  },
];

export function registerLakebedTools(manager: {
  registerInProcess: (
    entry: ServerCatalogEntry,
    tools: Omit<McpToolDescriptor, "serverId">[],
    handler: (toolName: string, args: Record<string, unknown>) => Promise<unknown>,
  ) => void;
}): LakebedManager {
  const lakebed = new LakebedManager();
  manager.registerInProcess(LAKEBED_SERVER_ENTRY, LAKEBED_TOOLS, lakebedToolHandler(lakebed));
  return lakebed;
}
