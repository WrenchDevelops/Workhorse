// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { describe, expect, it, beforeEach, afterEach } from "@effect/vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PermissionStore } from "./mcp/PermissionStore.ts";
import { McpManager } from "./mcp/McpManager.ts";
import { PermissionPromptQueue } from "./mcp/PermissionPromptQueue.ts";
import { OllamaSidecarManager } from "./ollama/OllamaSidecarManager.ts";
import { LocalMemoryService } from "./memory/LocalMemoryService.ts";
import { reciprocalRankFusion } from "./memory/hybridSearch.ts";
import { WorkhorseStore } from "./WorkhorseStore.ts";
import { BUILTIN_SERVER_CATALOG, mergeCatalog } from "./mcp/serverCatalog.ts";
import { probeOpenWhisprStatus } from "./openwhispr/status.ts";
import { LakebedManager } from "./lakebed/LakebedManager.ts";
import { registerLakebedTools } from "./lakebed/LakebedTools.ts";

describe("Workhorse PermissionStore", () => {
  let dir: string;
  let store: PermissionStore;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wh-perm-"));
    store = new PermissionStore(path.join(dir, "permissions.json"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("denies by default", () => {
    const decision = store.canProceed({
      serverId: "github",
      toolName: "list_issues",
      risk: "low",
      scope: "read",
    });
    expect(decision.allowed).toBe(false);
    expect(decision.needsPermission).toBe(true);
  });
});

describe("Workhorse McpManager", () => {
  let dir: string;
  let mcp: McpManager;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wh-mcp-"));
    const permissions = new PermissionStore(path.join(dir, "permissions.json"));
    mcp = new McpManager(permissions);
    mcp.registerInProcess(
      {
        id: "demo",
        name: "Demo",
        description: "test",
        transport: { kind: "stdio", command: "true" },
      },
      [{ toolName: "echo", risk: "low" }],
      async (toolName, args) => ({ toolName, args }),
    );
  });

  afterEach(async () => {
    await mcp.disconnectAll();
    rmSync(dir, { recursive: true, force: true });
  });

  it("blocks tool calls without permission", async () => {
    const result = await mcp.callTool({
      surface: "code",
      serverId: "demo",
      toolName: "echo",
      args: {},
    });
    expect(result.ok).toBe(false);
  });

  it("allows after always grant", async () => {
    mcp.setPermission({
      serverId: "demo",
      toolName: "echo",
      scopes: ["read", "write"],
      mode: "always",
      grantedAt: Date.now(),
    });
    const result = await mcp.callTool({
      surface: "code",
      serverId: "demo",
      toolName: "echo",
      args: { ok: true },
    });
    expect(result.ok).toBe(true);
  });
});

describe("Workhorse Lakebed tools", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wh-lakebed-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("registers Lakebed as an in-process MCP tool server", async () => {
    const permissions = new PermissionStore(path.join(dir, "permissions.json"));
    const mcp = new McpManager(permissions);
    registerLakebedTools(mcp);

    expect(mcp.listServers().some((server) => server.id === "lakebed" && server.connected)).toBe(true);
    expect(mcp.listTools().some((tool) => tool.toolName === "lakebed_start_dev")).toBe(true);
    expect(mcp.listTools().some((tool) => tool.toolName === "lakebed_create")).toBe(true);

    mkdirSync(path.join(dir, ".lakebed"));
    writeFileSync(path.join(dir, ".lakebed", "deploy.json"), JSON.stringify({ deployId: "anon_123", publicInspect: true }));
    mcp.setPermission({
      serverId: "lakebed",
      toolName: "lakebed_deploy_state",
      scopes: ["read"],
      mode: "always",
      grantedAt: Date.now(),
    });

    const result = await mcp.callTool({
      surface: "code",
      serverId: "lakebed",
      toolName: "lakebed_deploy_state",
      args: { cwd: dir },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const content = (result.result as { content: Array<{ text: string }> }).content[0]!;
    expect(JSON.parse(content.text)).toMatchObject({
      cwd: dir,
      deployId: "anon_123",
      anonymous: true,
      claimed: false,
      publicInspect: true,
    });
  });

  it("blocks attempts to expose Lakebed server env files before spawning CLI", async () => {
    const manager = new LakebedManager();
    await expect(
      manager.run({
        cwd: dir,
        args: ["logs", ".env.lakebed.server"],
      }),
    ).rejects.toThrow(".env.lakebed.server");
  });
});

describe("Workhorse OllamaSidecarManager", () => {
  it("reports running when tags API is healthy", async () => {
    const mgr = new OllamaSidecarManager({
      dryRun: true,
      fetchImpl: (async (input: string | URL | Request) => {
        if (String(input).includes("/api/tags")) {
          return Response.json({ models: [{ name: "llama3.2" }] });
        }
        return new Response("no", { status: 404 });
      }) as typeof fetch,
    });
    const status = await mgr.refreshStatus();
    expect(status.state).toBe("running");
  });

  it("uses an installed chat model when the default is not installed", async () => {
    const requestedModels: string[] = [];
    const mgr = new OllamaSidecarManager({
      fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).includes("/api/tags")) {
          return Response.json({
            models: [{ name: "nomic-embed-text" }, { name: "qwen2.5:7b" }],
          });
        }
        if (String(input).includes("/api/chat")) {
          const body = JSON.parse(String(init?.body)) as { model: string };
          requestedModels.push(body.model);
          return Response.json({ message: { content: "hello" } });
        }
        return new Response("no", { status: 404 });
      }) as typeof fetch,
    });

    const result = await mgr.chat([{ role: "user", content: "hi" }]);

    expect(result).toEqual({ ok: true, content: "hello" });
    expect(requestedModels).toEqual(["qwen2.5:7b"]);
  });

  it("includes Ollama error details when chat fails", async () => {
    const mgr = new OllamaSidecarManager({
      fetchImpl: (async (input: string | URL | Request) => {
        if (String(input).includes("/api/tags")) {
          return Response.json({ models: [{ name: "llama3.2" }] });
        }
        if (String(input).includes("/api/chat")) {
          return Response.json({ error: "model requires more memory" }, { status: 500 });
        }
        return new Response("no", { status: 404 });
      }) as typeof fetch,
    });

    const result = await mgr.chat([{ role: "user", content: "hi" }]);

    expect(result).toEqual({
      ok: false,
      error: "chat failed: 500 - model requires more memory",
    });
  });
});

describe("Workhorse LocalMemoryService", () => {
  let dir: string;
  let memory: LocalMemoryService;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wh-mem-"));
    memory = new LocalMemoryService({
      dbPath: path.join(dir, "memory.db"),
      disableVec: true,
      embeddingDim: 16,
      embed: async (text) => {
        const out = Array.from({ length: 16 }, () => 0);
        for (let i = 0; i < text.length; i++) out[text.charCodeAt(i) % 16]! += 1;
        return out;
      },
    });
  });

  afterEach(() => {
    memory.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("indexes and searches via FTS", async () => {
    memory.upsert({
      id: "d1",
      type: "decision",
      title: "Auth",
      body: "We decided against JWT for the dashboard.",
    });
    await memory.flushEmbeds();
    const hits = await memory.search({ text: "JWT", limit: 5 });
    expect(hits.some((h) => h.id === "d1")).toBe(true);
  });
});

describe("Workhorse RRF", () => {
  it("prefers items ranked highly in both lists", () => {
    const merged = reciprocalRankFusion([
      [
        { id: "a", rank: 1 },
        { id: "b", rank: 2 },
      ],
      [
        { id: "b", rank: 1 },
        { id: "c", rank: 2 },
      ],
    ]);
    expect(merged[0]?.id).toBe("b");
  });
});

describe("WorkhorseStore consent", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wh-store-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("persists ollama install consent", () => {
    const file = path.join(dir, "store.json");
    const store = new WorkhorseStore(file);
    expect(store.getOllamaInstallConsent()).toBe(false);
    store.setOllamaInstallConsent(true);
    const reloaded = new WorkhorseStore(file);
    expect(reloaded.getOllamaInstallConsent()).toBe(true);
  });
});

describe("PermissionPromptQueue", () => {
  it("resolves when the UI responds", async () => {
    const queue = new PermissionPromptQueue(5_000);
    const handler = queue.createHandler();
    const pendingPromise = handler({
      serverId: "files",
      toolName: "read",
      risk: "low",
    });
    expect(queue.listPending()).toHaveLength(1);
    const id = queue.listPending()[0]!.id;
    expect(queue.respond(id, "allow-once").ok).toBe(true);
    await expect(pendingPromise).resolves.toBe("allow-once");
  });
});

describe("MCP catalog", () => {
  it("includes openwhispr connector", () => {
    const catalog = mergeCatalog(BUILTIN_SERVER_CATALOG, []);
    expect(catalog.some((entry) => entry.id === "openwhispr")).toBe(true);
  });
});

describe("OpenWhispr probe", () => {
  it("reports unavailable when nothing answers", async () => {
    const status = await probeOpenWhisprStatus({
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      configuredBaseUrl: "http://127.0.0.1:9",
      envBaseUrl: "",
    });
    expect(status.available).toBe(false);
  });
});
