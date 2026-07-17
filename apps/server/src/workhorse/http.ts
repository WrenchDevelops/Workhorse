// @effect-diagnostics nodeBuiltinImport:off anyUnknownInErrorContext:off preferSchemaOverJson:off tryCatchInEffectGen:off globalDate:off globalTimers:off globalFetchInEffect:off
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/unstable/http";
import * as NodePath from "node:path";

import { LocalMemoryService } from "./memory/LocalMemoryService.ts";
import { McpManager } from "./mcp/McpManager.ts";
import { PermissionPromptQueue } from "./mcp/PermissionPromptQueue.ts";
import { PermissionStore } from "./mcp/PermissionStore.ts";
import { OllamaSidecarManager } from "./ollama/OllamaSidecarManager.ts";
import { probeOpenWhisprStatus, proxyOpenWhisprTranscribe } from "./openwhispr/status.ts";
import { getIntegrationDefinition } from "./integrations/registry.ts";
import { IntegrationDetectionService } from "./integrations/detection.ts";
import { detectPackageManagers } from "./integrations/packageManagers.ts";
import { detectProjectIntegrations } from "./integrations/projectDetection.ts";
import { registerLakebedTools } from "./lakebed/LakebedTools.ts";
import type {
  ChatMessage,
  MemoryEntity,
  MemorySearchQuery,
  PermissionGrant,
  ToolCallRequest,
} from "./types.ts";
import { WorkhorseStore } from "./WorkhorseStore.ts";
import { WorkAgentEngine } from "./agents/WorkAgentEngine.ts";
import { WorkAgentStore } from "./agents/WorkAgentStore.ts";
import { SubscriptionCliRuntime } from "./agents/runtime.ts";
import type { WorkAgentRuntime, WorkTaskStatus } from "./agents/types.ts";
import { FinanceService } from "./finance/FinanceService.ts";
import { workhorsePlatform } from "./platform/index.ts";

function resolveWorkhorseBaseDir(): string {
  const home =
    process.env.T3CODE_HOME?.trim() ||
    process.env.USERPROFILE?.trim() ||
    process.env.HOME?.trim() ||
    process.cwd();
  return NodePath.join(home, ".t3");
}

type WorkhorseServices = {
  ollama: OllamaSidecarManager;
  mcp: McpManager;
  memory: LocalMemoryService;
  store: WorkhorseStore;
  promptQueue: PermissionPromptQueue;
  integrations: IntegrationDetectionService;
  agents: WorkAgentEngine;
  finance: FinanceService;
};

let servicesSingleton: WorkhorseServices | null = null;

const OPENROUTER_DEEPSEEK_V4_FLASH_MODEL = "deepseek/deepseek-v4-flash";
type OpenRouterChatResult = { ok: true; content: string } | { ok: false; error: string };

function getServices(): WorkhorseServices {
  if (servicesSingleton) return servicesSingleton;
  const baseDir = resolveWorkhorseBaseDir();
  const store = new WorkhorseStore(NodePath.join(baseDir, "workhorse-store.json"));
  const permissions = new PermissionStore(NodePath.join(baseDir, "workhorse-permissions.json"));
  const promptQueue = new PermissionPromptQueue();
  const ollama = new OllamaSidecarManager({
    hasInstallConsent: () => store.getOllamaInstallConsent(),
    setInstallConsent: (value) => store.setOllamaInstallConsent(value),
  });
  const mcp = new McpManager(permissions);
  mcp.setPermissionPrompt(promptQueue.createHandler());
  registerLakebedTools(mcp);
  const memory = new LocalMemoryService({
    dbPath: NodePath.join(baseDir, "workhorse-memory.db"),
    embed: (text) => ollama.embed(text),
  });
  const integrations = new IntegrationDetectionService();
  const platform = workhorsePlatform();
  const agents = new WorkAgentEngine(
    new WorkAgentStore(NodePath.join(baseDir, "workhorse-agents.json"), platform.files),
    new SubscriptionCliRuntime(platform.processes),
    platform,
  );
  const finance = new FinanceService(
    process.env,
    NodePath.join(baseDir, "workhorse-finance-google.json"),
  );
  const automationTimer = setInterval(() => agents.tickAutomations(), 30_000);
  automationTimer.unref();
  void ollama.refreshStatus();
  servicesSingleton = { ollama, mcp, memory, store, promptQueue, integrations, agents, finance };
  return servicesSingleton;
}

function extractOpenRouterAssistantText(payload: unknown): string | undefined {
  if (payload === null || typeof payload !== "object" || !("choices" in payload)) {
    return undefined;
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return undefined;
  const first = choices[0];
  if (first === null || typeof first !== "object" || !("message" in first)) {
    return undefined;
  }
  const message = (first as { message?: unknown }).message;
  if (message === null || typeof message !== "object" || !("content" in message)) {
    return undefined;
  }
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" && content.length > 0 ? content : undefined;
}

function openRouterErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    return JSON.stringify((payload as { error: unknown }).error);
  }
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  return fallback;
}

function openRouterChat(
  messages: ReadonlyArray<ChatMessage>,
  model = OPENROUTER_DEEPSEEK_V4_FLASH_MODEL,
): Effect.Effect<OpenRouterChatResult> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return Effect.succeed({
      ok: false,
      error: "Missing OPENROUTER_API_KEY. Add it to your server environment and relaunch.",
    } satisfies OpenRouterChatResult);
  }

  return Effect.tryPromise(async () => {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "http-referer": process.env.OPENROUTER_SITE_URL?.trim() || "https://t3.chat",
        "x-title": process.env.OPENROUTER_APP_TITLE?.trim() || "T3 Chat",
      },
      body: JSON.stringify({
        model,
        messages,
      }),
    });
    const payload = (await response.json().catch(() => null)) as unknown;

    if (response.status < 200 || response.status >= 300) {
      return {
        ok: false,
        error: openRouterErrorMessage(payload, `OpenRouter chat failed: HTTP ${response.status}`),
      } satisfies OpenRouterChatResult;
    }

    const content = extractOpenRouterAssistantText(payload);
    return content
      ? ({ ok: true, content } satisfies OpenRouterChatResult)
      : ({
          ok: false,
          error: "OpenRouter returned no message content.",
        } satisfies OpenRouterChatResult);
  }).pipe(
    Effect.catch((cause: unknown) =>
      Effect.succeed({
        ok: false,
        error: `OpenRouter chat failed: ${String(cause)}`,
      } satisfies OpenRouterChatResult),
    ),
  );
}

const json = (body: unknown, status = 200) => HttpServerResponse.jsonUnsafe(body, { status });

const readJsonBody = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const text = yield* request.text;
  if (!text?.trim()) return {} as Record<string, unknown>;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {} as Record<string, unknown>;
  }
});

/**
 * Workhorse local AI / MCP / memory API under `/api/workhorse/*`.
 * Explicit routes — avoid wildcard path slicing (Electron/proxy path quirks).
 */
export const workhorseHttpRouteLayer = HttpRouter.addAll([
  HttpRouter.route(
    "GET",
    "/api/workhorse/finance/status",
    Effect.sync(() => json(getServices().finance.status())),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/google/connect",
    Effect.sync(() => json(getServices().finance.googleConnectionUnavailable(), 503)),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/google/connected",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const email = typeof body.email === "string" ? body.email : "";
      const scopes = Array.isArray(body.scopes)
        ? body.scopes.filter((scope): scope is string => typeof scope === "string")
        : [];
      const result = getServices().finance.registerGoogleConnection({ email, scopes });
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/google/disconnect",
    Effect.sync(() => json(getServices().finance.disconnectGoogle())),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/finance/snapshot",
    Effect.sync(() => json(getServices().finance.snapshot())),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/gmail/ingest",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const normalized = messages
        .filter((message): message is Record<string, unknown> => typeof message === "object" && message !== null)
        .map((message) => ({
          gmailId: typeof message.gmailId === "string" ? message.gmailId : "",
          ...(typeof message.threadId === "string" ? { threadId: message.threadId } : {}),
          ...(typeof message.rfcMessageId === "string"
            ? { rfcMessageId: message.rfcMessageId }
            : {}),
          from: typeof message.from === "string" ? message.from : "",
          subject: typeof message.subject === "string" ? message.subject : "",
          internalDate:
            typeof message.internalDate === "string"
              ? message.internalDate
              : new Date().toISOString(),
          snippet: typeof message.snippet === "string" ? message.snippet : "",
          bodyText: typeof message.bodyText === "string" ? message.bodyText : "",
        }));
      const result = getServices().finance.ingestGmailMessages(normalized);
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/accounts",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const result = getServices().finance.upsertManualAccount({
        ...(typeof body.id === "string" ? { id: body.id } : {}),
        name: typeof body.name === "string" ? body.name : "",
        ...(typeof body.institution === "string" ? { institution: body.institution } : {}),
        ...(body.group === "Cash" ||
        body.group === "Credit cards" ||
        body.group === "Loans" ||
        body.group === "Investments" ||
        body.group === "Manual assets"
          ? { group: body.group }
          : {}),
        ...(typeof body.mask === "string" ? { mask: body.mask } : {}),
        balance: typeof body.balance === "number" || typeof body.balance === "string" ? body.balance : "",
      });
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/finance/accounts/delete",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const result = getServices().finance.deleteAccount(
        typeof body.id === "string" ? body.id : "",
      );
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/agents/dashboard",
    Effect.sync(() => json(getServices().agents.dashboard())),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/dispatch",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const prompt = typeof body.prompt === "string" ? body.prompt : "";
      const runtime =
        body.runtime === "claude" || body.runtime === "codex" ? body.runtime : undefined;
      const integrations = Array.isArray(body.integrations)
        ? body.integrations.filter((entry): entry is string => typeof entry === "string")
        : undefined;
      if (!prompt.trim()) return json({ ok: false, error: "prompt required" }, 400);
      return json(
        {
          ok: true,
          ...getServices().agents.dispatch({
            prompt,
            ...(runtime ? { runtime } : {}),
            ...(integrations ? { integrations } : {}),
          }),
        },
        202,
      );
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/cancel",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      return getServices().agents.cancel(id)
        ? json({ ok: true })
        : json({ ok: false, error: "Run cannot be cancelled" }, 409);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/approvals/respond",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      const decision =
        body.decision === "approve" || body.decision === "reject" ? body.decision : undefined;
      if (!decision) return json({ ok: false, error: "decision required" }, 400);
      return getServices().agents.decideApproval(id, decision)
        ? json({ ok: true })
        : json({ ok: false, error: "Approval not found" }, 404);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/tasks/create",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const description = typeof body.description === "string" ? body.description : undefined;
      const scheduledFor = typeof body.scheduledFor === "number" ? body.scheduledFor : undefined;
      if (!title) return json({ ok: false, error: "title required" }, 400);
      return json({
        ok: true,
        task: getServices().agents.createTask({
          title,
          ...(description ? { description } : {}),
          ...(scheduledFor !== undefined ? { scheduledFor } : {}),
        }),
      });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/tasks/update",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      const validStatuses: WorkTaskStatus[] = ["todo", "in_progress", "completed", "archived"];
      const status = validStatuses.includes(body.status as WorkTaskStatus)
        ? (body.status as WorkTaskStatus)
        : undefined;
      if (!status) return json({ ok: false, error: "status required" }, 400);
      return getServices().agents.updateTask(id, { status })
        ? json({ ok: true })
        : json({ ok: false, error: "Task not found" }, 404);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/automations/toggle",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      const enabled = body.enabled === true;
      return getServices().agents.setAutomationEnabled(id, enabled)
        ? json({ ok: true })
        : json({ ok: false, error: "Automation not found" }, 404);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/agents/settings",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const defaultRuntime: WorkAgentRuntime | undefined =
        body.defaultRuntime === "claude" || body.defaultRuntime === "codex"
          ? body.defaultRuntime
          : undefined;
      const workspace = typeof body.workspace === "string" ? body.workspace.trim() : undefined;
      if (!defaultRuntime && workspace === undefined) {
        return json({ ok: false, error: "No valid settings supplied" }, 400);
      }
      return json(
        getServices().agents.updateSettings({
          ...(defaultRuntime ? { defaultRuntime } : {}),
          ...(workspace !== undefined ? { workspace } : {}),
        }),
      );
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/integrations",
    Effect.gen(function* () {
      const services = getServices();
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = new URL(request.url, "http://localhost");
      const force = url.searchParams.get("refresh") === "true";
      return json(yield* Effect.promise(() => services.integrations.listCachedOrDetect(force)));
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/integrations/refresh",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      const definition = getIntegrationDefinition(id);
      if (!definition) return json({ ok: false, error: "Unknown integration" }, 404);
      return json(yield* Effect.promise(() => services.integrations.detectOne(definition)));
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/integrations/package-managers",
    Effect.gen(function* () {
      return json(yield* Effect.promise(() => detectPackageManagers()));
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/integrations/project-detection",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const projectRoot = typeof body.projectRoot === "string" ? body.projectRoot : "";
      if (!projectRoot) return json({ ok: false, error: "projectRoot required" }, 400);
      return json(yield* Effect.promise(() => detectProjectIntegrations(projectRoot)));
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/ollama/status",
    Effect.gen(function* () {
      const services = getServices();
      const status = yield* Effect.promise(() => services.ollama.refreshStatus());
      return json({
        ...status,
        installConsent: services.store.getOllamaInstallConsent(),
      });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/install",
    Effect.gen(function* () {
      const services = getServices();
      services.store.setOllamaInstallConsent(true);
      const result = yield* Effect.promise(() => services.ollama.requestInstall());
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/consent",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const granted = body.granted !== false;
      services.store.setOllamaInstallConsent(granted);
      return json({ ok: true, installConsent: granted });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/start",
    Effect.gen(function* () {
      const services = getServices();
      if (!services.store.getOllamaInstallConsent()) {
        const detected = yield* Effect.promise(() => services.ollama.detectBinary());
        const running = yield* Effect.promise(() => services.ollama.refreshStatus());
        if (!detected && running.state === "missing") {
          return json(
            {
              ok: false,
              error: "Grant install permission first (Integrations → Install Ollama).",
            },
            400,
          );
        }
      }
      const result = yield* Effect.promise(() => services.ollama.start());
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/stop",
    Effect.gen(function* () {
      const services = getServices();
      yield* Effect.promise(() => services.ollama.stop());
      return json({ ok: true });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/chat",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const messages = (body.messages ?? []) as ChatMessage[];
      const model = typeof body.model === "string" ? body.model : undefined;
      const result = yield* Effect.promise(() => services.ollama.chat(messages, model));
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/openrouter/chat",
    Effect.gen(function* () {
      const body = yield* readJsonBody;
      const messages = (body.messages ?? []) as ChatMessage[];
      const model =
        typeof body.model === "string" && body.model.trim()
          ? body.model.trim()
          : OPENROUTER_DEEPSEEK_V4_FLASH_MODEL;
      const result = yield* openRouterChat(messages, model);
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/ollama/pull",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const name = typeof body.name === "string" ? body.name : "";
      if (!name) return json({ ok: false, error: "name required" }, 400);
      const result = yield* Effect.promise(() => services.ollama.pullModel(name));
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/mcp/servers",
    Effect.sync(() => json(getServices().mcp.listServers())),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/mcp/tools",
    Effect.sync(() => json(getServices().mcp.listTools())),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/mcp/permissions",
    Effect.sync(() => json(getServices().mcp.listPermissions())),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/mcp/permissions/pending",
    Effect.sync(() => json(getServices().promptQueue.listPending())),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/permissions",
    Effect.gen(function* () {
      const services = getServices();
      const body = (yield* readJsonBody) as unknown as PermissionGrant;
      services.mcp.setPermission(body);
      return json({ ok: true });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/permissions/respond",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const id = typeof body.id === "string" ? body.id : "";
      const answer = body.answer;
      if (
        !id ||
        (answer !== "allow-once" &&
          answer !== "allow-session" &&
          answer !== "allow-always" &&
          answer !== "deny")
      ) {
        return json({ ok: false, error: "id and answer required" }, 400);
      }
      return json(services.promptQueue.respond(id, answer));
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/permissions/revoke",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const serverId = typeof body.serverId === "string" ? body.serverId : "";
      const toolName = typeof body.toolName === "string" ? body.toolName : undefined;
      if (!serverId) return json({ ok: false, error: "serverId required" }, 400);
      services.mcp.revokePermission(serverId, toolName);
      return json({ ok: true });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/connect",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const serverId = typeof body.serverId === "string" ? body.serverId : "";
      if (!serverId) return json({ ok: false, error: "serverId required" }, 400);
      const result = yield* Effect.promise(() => services.mcp.connect(serverId));
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/disconnect",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const serverId = typeof body.serverId === "string" ? body.serverId : "";
      if (!serverId) return json({ ok: false, error: "serverId required" }, 400);
      yield* Effect.promise(() => services.mcp.disconnect(serverId));
      return json({ ok: true });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/mcp/call",
    Effect.gen(function* () {
      const services = getServices();
      const body = (yield* readJsonBody) as unknown as ToolCallRequest;
      const result = yield* Effect.promise(() => services.mcp.callTool(body));
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/openwhispr/status",
    Effect.gen(function* () {
      const services = getServices();
      const configured = services.store.getOpenwhisprBaseUrl();
      const status = yield* Effect.promise(() =>
        probeOpenWhisprStatus(configured ? { configuredBaseUrl: configured } : {}),
      );
      return json(status);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/openwhispr/config",
    Effect.gen(function* () {
      const services = getServices();
      const body = yield* readJsonBody;
      const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl : undefined;
      services.store.setOpenwhisprBaseUrl(baseUrl);
      return json({ ok: true, baseUrl: services.store.getOpenwhisprBaseUrl() ?? null });
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/openwhispr/transcribe",
    Effect.gen(function* () {
      const services = getServices();
      const configured = services.store.getOpenwhisprBaseUrl();
      const status = yield* Effect.promise(() =>
        probeOpenWhisprStatus(configured ? { configuredBaseUrl: configured } : {}),
      );
      if (!status.available) {
        return json({ ok: false, error: "OpenWhispr is not running locally" }, 400);
      }
      const body = yield* readJsonBody;
      const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
      const contentType = typeof body.contentType === "string" ? body.contentType : "audio/webm";
      if (!audioBase64) {
        return json({ ok: false, error: "audioBase64 required" }, 400);
      }
      const audio = Buffer.from(audioBase64, "base64").buffer;
      const result = yield* Effect.promise(() =>
        proxyOpenWhisprTranscribe({
          baseUrl: status.baseUrl,
          audio,
          contentType,
        }),
      );
      return json(result, result.ok ? 200 : 400);
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/memory/upsert",
    Effect.gen(function* () {
      const services = getServices();
      const body = (yield* readJsonBody) as unknown as Omit<
        MemoryEntity,
        "createdAt" | "updatedAt"
      > & {
        createdAt?: number;
        updatedAt?: number;
      };
      return json(services.memory.upsert(body));
    }),
  ),
  HttpRouter.route(
    "POST",
    "/api/workhorse/memory/search",
    Effect.gen(function* () {
      const services = getServices();
      const body = (yield* readJsonBody) as unknown as MemorySearchQuery;
      return json(yield* Effect.promise(() => services.memory.search(body)));
    }),
  ),
  HttpRouter.route(
    "GET",
    "/api/workhorse/memory/:id",
    Effect.gen(function* () {
      const services = getServices();
      const { params } = yield* HttpRouter.RouteContext;
      const id = typeof params.id === "string" ? params.id : "";
      return json(services.memory.get(id));
    }),
  ),
]);
