import {
  EventId,
  type OpenRouterSettings,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderRuntimeEvent,
  type ProviderSession,
  ThreadId,
  TurnId,
} from "@t3tools/contracts";
import * as Crypto from "effect/Crypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http";

import {
  ProviderAdapterRequestError,
  ProviderAdapterSessionNotFoundError,
  ProviderAdapterValidationError,
} from "../Errors.ts";
import type {
  ProviderAdapterShape,
  ProviderThreadSnapshot,
  ProviderThreadTurnSnapshot,
} from "../Services/ProviderAdapter.ts";
import { resolveOpenRouterApiKey } from "./OpenRouterProvider.ts";

const PROVIDER = ProviderDriverKind.make("openrouter");
const DEFAULT_MODEL = "deepseek/deepseek-v4-flash";
const CHAT_COMPLETIONS_TIMEOUT_MS = 120_000;

type OpenRouterAdapterError =
  | ProviderAdapterRequestError
  | ProviderAdapterSessionNotFoundError
  | ProviderAdapterValidationError;

interface OpenRouterMessage {
  readonly role: "user" | "assistant" | "system";
  readonly content: string;
}

interface OpenRouterTurnSnapshot extends ProviderThreadTurnSnapshot {
  readonly id: TurnId;
  readonly items: Array<unknown>;
}

interface OpenRouterSessionContext {
  session: ProviderSession;
  readonly turns: Array<OpenRouterTurnSnapshot>;
  readonly messages: Array<OpenRouterMessage>;
}

interface OpenRouterAdapterOptions {
  readonly instanceId?: ProviderInstanceId;
  readonly environment?: NodeJS.ProcessEnv;
  readonly httpClient: HttpClient.HttpClient;
  readonly crypto: Crypto.Crypto;
}

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

function chatCompletionsUrl(settings: OpenRouterSettings): string {
  const baseUrl = settings.baseUrl.trim() || "https://openrouter.ai/api/v1";
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

function textHeader(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractAssistantText(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return undefined;
  const first = choices[0];
  if (!first || typeof first !== "object") return undefined;
  const content = (first as { message?: { content?: unknown } }).message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content.flatMap((part) => {
      if (!part || typeof part !== "object") return [];
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? [text] : [];
    });
    if (parts.length > 0) return parts.join("");
  }
  return undefined;
}

function errorBodySnippet(body: string): string {
  const normalized = body.replace(/\s+/g, " ").trim();
  return normalized.length > 500 ? `${normalized.slice(0, 500)}...` : normalized;
}

function isProviderAdapterRequestError(cause: unknown): cause is ProviderAdapterRequestError {
  return (
    typeof cause === "object" &&
    cause !== null &&
    "_tag" in cause &&
    cause._tag === "ProviderAdapterRequestError"
  );
}

const requestOpenRouterCompletion = (
  settings: OpenRouterSettings,
  environment: NodeJS.ProcessEnv,
  input: {
    readonly model: string;
    readonly messages: ReadonlyArray<OpenRouterMessage>;
    readonly httpClient: HttpClient.HttpClient;
  },
): Effect.Effect<string, ProviderAdapterRequestError> =>
  Effect.gen(function* () {
    const apiKey = resolveOpenRouterApiKey(settings, environment);
    if (apiKey === undefined) {
      return yield* new ProviderAdapterRequestError({
        provider: PROVIDER,
        method: "chat/completions",
        detail: `Missing OpenRouter API key. Add ${settings.apiKeyEnvironmentVariable || "OPENROUTER_API_KEY"} to the provider environment.`,
      });
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const siteUrl = textHeader(settings.siteUrl);
    const appTitle = textHeader(settings.appTitle);
    if (siteUrl) headers["HTTP-Referer"] = siteUrl;
    if (appTitle) headers["X-OpenRouter-Title"] = appTitle;

    const response = yield* HttpClientRequest.post(chatCompletionsUrl(settings)).pipe(
      HttpClientRequest.bearerToken(apiKey),
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyJson({
        model: input.model,
        messages: [...input.messages],
      }),
      Effect.flatMap(input.httpClient.execute),
      Effect.mapError((cause) =>
        isProviderAdapterRequestError(cause)
          ? cause
          : new ProviderAdapterRequestError({
              provider: PROVIDER,
              method: "chat/completions",
              detail: String(cause),
              cause,
            }),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      const body = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
      return yield* new ProviderAdapterRequestError({
        provider: PROVIDER,
        method: "chat/completions",
        detail: `OpenRouter chat completion failed with HTTP ${response.status}: ${errorBodySnippet(body)}`,
      });
    }

    const payload = yield* HttpClientResponse.schemaBodyJson(Schema.Unknown)(response).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderAdapterRequestError({
            provider: PROVIDER,
            method: "chat/completions",
            detail: `Failed to parse OpenRouter response JSON: ${String(cause)}`,
            cause,
          }),
      ),
    );
    const assistantText = extractAssistantText(payload);
    if (assistantText === undefined) {
      return yield* new ProviderAdapterRequestError({
        provider: PROVIDER,
        method: "chat/completions",
        detail: "OpenRouter response did not include choices[0].message.content.",
      });
    }

    return assistantText;
  }).pipe(
    Effect.tapError((error) =>
      Effect.logWarning("OpenRouter chat completion failed.", {
        detail: error.detail,
      }),
    ),
  );

export function makeOpenRouterAdapter(
  settings: OpenRouterSettings,
  options: OpenRouterAdapterOptions,
): ProviderAdapterShape<OpenRouterAdapterError> {
  const boundInstanceId = options.instanceId ?? ProviderInstanceId.make("openrouter");
  const environment = options.environment ?? process.env;
  const sessions = new Map<ThreadId, OpenRouterSessionContext>();
  const runtimeEvents = Effect.runSync(Queue.unbounded<ProviderRuntimeEvent>());

  const eventBase = (threadId: ThreadId, turnId?: TurnId) =>
    Effect.gen(function* () {
      const uuid = yield* options.crypto.randomUUIDv4.pipe(
        Effect.mapError(
          (cause) =>
            new ProviderAdapterRequestError({
              provider: PROVIDER,
              method: "crypto/randomUUIDv4",
              detail: "Failed to generate OpenRouter runtime identifier.",
              cause,
            }),
        ),
      );
      return {
        eventId: EventId.make(`openrouter-event-${uuid}`),
        provider: PROVIDER,
        providerInstanceId: boundInstanceId,
        threadId,
        createdAt: yield* nowIso,
        ...(turnId ? { turnId } : {}),
      };
    });

  const emit = (event: ProviderRuntimeEvent) => Queue.offer(runtimeEvents, event);

  const requireSession = (
    threadId: ThreadId,
  ): Effect.Effect<OpenRouterSessionContext, ProviderAdapterSessionNotFoundError> => {
    const context = sessions.get(threadId);
    if (context === undefined) {
      return Effect.fail(
        new ProviderAdapterSessionNotFoundError({
          provider: PROVIDER,
          threadId,
        }),
      );
    }
    return Effect.succeed(context);
  };

  const unsupportedInteractiveRequest = (method: string) =>
    Effect.fail(
      new ProviderAdapterRequestError({
        provider: PROVIDER,
        method,
        detail: "OpenRouter chat completions do not support interactive approval requests.",
      }),
    );

  return {
    provider: PROVIDER,
    capabilities: { sessionModelSwitch: "in-session" },

    startSession: (input) =>
      Effect.gen(function* () {
        const createdAt = yield* nowIso;
        const model = input.modelSelection?.model ?? DEFAULT_MODEL;
        const session: ProviderSession = {
          provider: PROVIDER,
          providerInstanceId: boundInstanceId,
          status: "ready",
          runtimeMode: input.runtimeMode,
          ...(input.cwd ? { cwd: input.cwd } : {}),
          model,
          threadId: input.threadId,
          ...(input.resumeCursor !== undefined ? { resumeCursor: input.resumeCursor } : {}),
          createdAt,
          updatedAt: createdAt,
        };
        sessions.set(input.threadId, {
          session,
          turns: [],
          messages: [],
        });

        yield* emit({
          ...(yield* eventBase(input.threadId)),
          type: "session.started",
          payload: { message: "OpenRouter session started" },
        });
        yield* emit({
          ...(yield* eventBase(input.threadId)),
          type: "thread.started",
          payload: { providerThreadId: String(input.threadId) },
        });

        return session;
      }),

    sendTurn: (input) =>
      Effect.gen(function* () {
        const context = yield* requireSession(input.threadId);
        if (input.attachments !== undefined && input.attachments.length > 0) {
          return yield* new ProviderAdapterValidationError({
            provider: PROVIDER,
            operation: "sendTurn",
            issue: "OpenRouter turns currently support text input only.",
          });
        }

        const text = input.input?.trim();
        if (!text) {
          return yield* new ProviderAdapterValidationError({
            provider: PROVIDER,
            operation: "sendTurn",
            issue: "OpenRouter turns require non-empty text input.",
          });
        }

        const modelSelection =
          input.modelSelection ??
          (context.session.model
            ? { instanceId: boundInstanceId, model: context.session.model }
            : undefined);
        if (modelSelection !== undefined && modelSelection.instanceId !== boundInstanceId) {
          return yield* new ProviderAdapterValidationError({
            provider: PROVIDER,
            operation: "sendTurn",
            issue: `OpenRouter model selection is bound to instance '${modelSelection.instanceId}', expected '${boundInstanceId}'.`,
          });
        }

        const turnUuid = yield* options.crypto.randomUUIDv4.pipe(
          Effect.mapError(
            (cause) =>
              new ProviderAdapterRequestError({
                provider: PROVIDER,
                method: "crypto/randomUUIDv4",
                detail: "Failed to generate OpenRouter turn identifier.",
                cause,
              }),
          ),
        );
        const turnId = TurnId.make(`openrouter-turn-${turnUuid}`);
        const model = modelSelection?.model ?? context.session.model ?? DEFAULT_MODEL;
        context.session = {
          ...context.session,
          status: "running",
          activeTurnId: turnId,
          model,
          updatedAt: yield* nowIso,
        };

        yield* emit({
          ...(yield* eventBase(input.threadId, turnId)),
          type: "turn.started",
          payload: { model },
        });

        const requestMessages = [...context.messages, { role: "user" as const, content: text }];
        const assistantText = yield* requestOpenRouterCompletion(settings, environment, {
          model,
          messages: requestMessages,
          httpClient: options.httpClient,
        }).pipe(
          Effect.tapError((error) =>
            Effect.gen(function* () {
              yield* emit({
                ...(yield* eventBase(input.threadId, turnId)),
                type: "runtime.error",
                payload: {
                  message: error.detail,
                  class: "provider_error",
                },
              });
              yield* emit({
                ...(yield* eventBase(input.threadId, turnId)),
                type: "turn.completed",
                payload: {
                  state: "failed",
                  stopReason: "error",
                  errorMessage: error.detail,
                },
              });
            }),
          ),
        );

        context.messages.push({ role: "user", content: text });
        context.messages.push({ role: "assistant", content: assistantText });
        context.turns.push({
          id: turnId,
          items: [
            {
              request: { model, messages: requestMessages },
              response: { message: { role: "assistant", content: assistantText } },
            },
          ],
        });
        context.session = {
          ...context.session,
          status: "ready",
          activeTurnId: undefined,
          model,
          updatedAt: yield* nowIso,
        };

        if (assistantText.length > 0) {
          yield* emit({
            ...(yield* eventBase(input.threadId, turnId)),
            type: "content.delta",
            payload: {
              streamKind: "assistant_text",
              delta: assistantText,
            },
          });
        }
        yield* emit({
          ...(yield* eventBase(input.threadId, turnId)),
          type: "turn.completed",
          payload: {
            state: "completed",
            stopReason: null,
          },
        });

        return {
          threadId: input.threadId,
          turnId,
          resumeCursor: context.session.resumeCursor,
        };
      }),

    interruptTurn: (threadId) =>
      Effect.gen(function* () {
        const context = sessions.get(threadId);
        if (context) {
          context.session = {
            ...context.session,
            status: "ready",
            activeTurnId: undefined,
            updatedAt: yield* nowIso,
          };
        }
      }),

    respondToRequest: () => unsupportedInteractiveRequest("respondToRequest"),
    respondToUserInput: () => unsupportedInteractiveRequest("respondToUserInput"),

    stopSession: (threadId) =>
      Effect.gen(function* () {
        const context = sessions.get(threadId);
        if (context === undefined) return;
        sessions.delete(threadId);
        yield* emit({
          ...(yield* eventBase(threadId)),
          type: "session.exited",
          payload: {
            reason: "OpenRouter session stopped",
            recoverable: false,
            exitKind: "graceful",
          },
        });
      }),

    listSessions: () => Effect.succeed([...sessions.values()].map((context) => context.session)),
    hasSession: (threadId) => Effect.succeed(sessions.has(threadId)),
    readThread: (threadId) =>
      requireSession(threadId).pipe(
        Effect.map(
          (context): ProviderThreadSnapshot => ({
            threadId,
            turns: context.turns,
          }),
        ),
      ),
    rollbackThread: (threadId, numTurns) =>
      requireSession(threadId).pipe(
        Effect.map((context): ProviderThreadSnapshot => {
          const keepCount = Math.max(0, context.turns.length - numTurns);
          context.turns.splice(keepCount);
          context.messages.splice(keepCount * 2);
          return {
            threadId,
            turns: context.turns,
          };
        }),
      ),
    stopAll: () =>
      Effect.forEach([...sessions.keys()], (threadId) => {
        sessions.delete(threadId);
        return Effect.void;
      }).pipe(Effect.asVoid),
    streamEvents: Stream.fromQueue(runtimeEvents),
  };
}
