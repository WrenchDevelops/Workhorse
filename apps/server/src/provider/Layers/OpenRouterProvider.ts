import {
  type ModelCapabilities,
  type OpenRouterSettings,
  ProviderDriverKind,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http";

import {
  buildServerProvider,
  providerModelsFromSettings,
  type ServerProviderDraft,
} from "../providerSnapshot.ts";

const PROVIDER = ProviderDriverKind.make("openrouter");
const OPENROUTER_PRESENTATION = {
  displayName: "OpenRouter",
  showInteractionModeToggle: false,
} as const;
const EMPTY_CAPABILITIES: ModelCapabilities = createModelCapabilities({
  optionDescriptors: [],
});

const OPENROUTER_BUILT_IN_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "deepseek/deepseek-v4-flash",
    name: "DeepSeek V4 Flash",
    isCustom: false,
    capabilities: EMPTY_CAPABILITIES,
  },
];

const OpenRouterModelListResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.optional(Schema.String),
    }),
  ),
});

function openRouterModelsFromSettings(customModels: ReadonlyArray<string> | undefined) {
  return providerModelsFromSettings(
    OPENROUTER_BUILT_IN_MODELS,
    PROVIDER,
    customModels ?? [],
    EMPTY_CAPABILITIES,
  );
}

function openRouterModelsFromDiscovered(
  discoveredModels: ReadonlyArray<ServerProviderModel>,
  customModels: ReadonlyArray<string> | undefined,
) {
  const builtInSlugs = new Set(OPENROUTER_BUILT_IN_MODELS.map((model) => model.slug));
  const mergedBuiltIns = [
    ...OPENROUTER_BUILT_IN_MODELS,
    ...discoveredModels.filter((model) => !builtInSlugs.has(model.slug)),
  ];
  return providerModelsFromSettings(
    mergedBuiltIns,
    PROVIDER,
    customModels ?? [],
    EMPTY_CAPABILITIES,
  );
}

const apiKeyVariableName = (settings: OpenRouterSettings) =>
  settings.apiKeyEnvironmentVariable.trim() || "OPENROUTER_API_KEY";

export function resolveOpenRouterApiKey(
  settings: OpenRouterSettings,
  environment: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const value = environment[apiKeyVariableName(settings)]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function openRouterModelsUrl(settings: OpenRouterSettings): string {
  const baseUrl = settings.baseUrl.trim() || "https://openrouter.ai/api/v1";
  return `${baseUrl.replace(/\/+$/, "")}/models`;
}

function modelDisplayName(id: string, name: string | undefined): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const last = id.split("/").pop() ?? id;
  return last
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
}

const discoverOpenRouterModels = (
  settings: OpenRouterSettings,
  apiKey: string,
  httpClient: HttpClient.HttpClient,
): Effect.Effect<ReadonlyArray<ServerProviderModel>, never> =>
  Effect.gen(function* () {
    const request = HttpClientRequest.get(openRouterModelsUrl(settings)).pipe(
      HttpClientRequest.bearerToken(apiKey),
    );
    const response = yield* httpClient.execute(request).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(OpenRouterModelListResponse)),
    );
    return response.data
      .filter((model) => model.id.trim().length > 0)
      .map(
        (model): ServerProviderModel => ({
          slug: model.id.trim(),
          name: modelDisplayName(model.id, model.name),
          isCustom: false,
          capabilities: EMPTY_CAPABILITIES,
        }),
      );
  }).pipe(
    Effect.catch((cause: unknown) =>
      Effect.logWarning("OpenRouter model discovery failed.", {
        cause: String(cause),
      }).pipe(Effect.as([])),
    ),
  );

export function buildInitialOpenRouterProviderSnapshot(
  openRouterSettings: OpenRouterSettings,
): Effect.Effect<ServerProviderDraft> {
  return Effect.gen(function* () {
    const checkedAt = yield* Effect.map(DateTime.now, DateTime.formatIso);
    const models = openRouterModelsFromSettings(openRouterSettings.customModels);

    if (!openRouterSettings.enabled) {
      return buildServerProvider({
        presentation: OPENROUTER_PRESENTATION,
        enabled: false,
        checkedAt,
        models,
        probe: {
          installed: false,
          version: null,
          status: "warning",
          auth: { status: "unknown" },
          message: "OpenRouter is disabled in T3 Code settings.",
        },
      });
    }

    return buildServerProvider({
      presentation: OPENROUTER_PRESENTATION,
      enabled: true,
      checkedAt,
      models,
      probe: {
        installed: true,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: `Set ${apiKeyVariableName(openRouterSettings)} to use OpenRouter.`,
      },
    });
  });
}

export const checkOpenRouterProviderStatus = Effect.fn("checkOpenRouterProviderStatus")(
  function* (
    openRouterSettings: OpenRouterSettings,
    environment: NodeJS.ProcessEnv = process.env,
    httpClient?: HttpClient.HttpClient,
  ): Effect.fn.Return<ServerProviderDraft> {
    const checkedAt = DateTime.formatIso(yield* DateTime.now);
    const apiKey = resolveOpenRouterApiKey(openRouterSettings, environment);
    const discoveredModels =
      apiKey && httpClient
        ? yield* discoverOpenRouterModels(openRouterSettings, apiKey, httpClient)
        : [];
    const models =
      discoveredModels.length > 0
        ? openRouterModelsFromDiscovered(discoveredModels, openRouterSettings.customModels)
        : openRouterModelsFromSettings(openRouterSettings.customModels);

    if (!openRouterSettings.enabled) {
      return buildServerProvider({
        presentation: OPENROUTER_PRESENTATION,
        enabled: false,
        checkedAt,
        models,
        probe: {
          installed: false,
          version: null,
          status: "warning",
          auth: { status: "unknown" },
          message: "OpenRouter is disabled in T3 Code settings.",
        },
      });
    }

    if (apiKey === undefined) {
      return buildServerProvider({
        presentation: OPENROUTER_PRESENTATION,
        enabled: true,
        checkedAt,
        models,
        probe: {
          installed: true,
          version: null,
          status: "warning",
          auth: { status: "unauthenticated", type: "openrouter" },
          message: `Missing OpenRouter API key. Add it as ${apiKeyVariableName(openRouterSettings)} in this provider's environment.`,
        },
      });
    }

    return buildServerProvider({
      presentation: OPENROUTER_PRESENTATION,
      enabled: true,
      checkedAt,
      models,
      probe: {
        installed: true,
        version: null,
        status: "ready",
        auth: { status: "authenticated", type: "openrouter" },
      },
    });
  },
);
