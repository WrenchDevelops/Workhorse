// @effect-diagnostics nodeBuiltinImport:off globalFetchInEffect:off preferSchemaOverJson:off tryCatchInEffectGen:off runEffectInsideEffect:off globalTimers:off
import * as http from "node:http";
import { createHash, randomBytes } from "node:crypto";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Encoding from "effect/Encoding";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronSafeStorage from "../electron/ElectronSafeStorage.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import {
  fetchFinanceEmails,
  type FetchedFinanceEmail,
  GmailFinanceFetchError,
} from "./GmailFinanceFetch.ts";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export const FINANCE_GOOGLE_OAUTH_PORT = 17873;
export const FINANCE_GOOGLE_REDIRECT_URI = `http://127.0.0.1:${FINANCE_GOOGLE_OAUTH_PORT}/oauth/callback`;

export const FINANCE_GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
] as const;

const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;

/** Ensures only one loopback callback server is alive (avoids EADDRINUSE on retry). */
let activeCallbackServer: http.Server | null = null;

const closeHttpServer = (server: http.Server | null): Promise<void> =>
  new Promise((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.removeAllListeners("request");
    server.removeAllListeners("error");
    const withConnections = server as http.Server & {
      closeAllConnections?: () => void;
    };
    withConnections.closeAllConnections?.();
    server.close(() => resolve());
  });

const TokenSecrets = Schema.Struct({
  accessToken: Schema.String,
  refreshToken: Schema.String,
  expiresAtEpochMs: Schema.Number,
  tokenType: Schema.optionalKey(Schema.String),
});
type TokenSecrets = typeof TokenSecrets.Type;

const PersistedDocument = Schema.Struct({
  version: Schema.Literal(1),
  email: Schema.String,
  scopes: Schema.Array(Schema.String),
  encryptedTokens: Schema.String,
});
type PersistedDocument = typeof PersistedDocument.Type;

const PersistedDocumentJson = Schema.fromJsonString(PersistedDocument);
const TokenSecretsJson = Schema.fromJsonString(TokenSecrets);
const decodePersistedDocumentJson = Schema.decodeUnknownEffect(PersistedDocumentJson);
const encodePersistedDocumentJson = Schema.encodeEffect(PersistedDocumentJson);
const decodeTokenSecretsJson = Schema.decodeUnknownEffect(TokenSecretsJson);
const encodeTokenSecretsJson = Schema.encodeEffect(TokenSecretsJson);

const IdTokenPayload = Schema.Struct({
  email: Schema.optionalKey(Schema.String),
});
const decodeIdTokenPayloadJson = Schema.decodeUnknownEffect(Schema.fromJsonString(IdTokenPayload));

export type GoogleFinanceConnectionMeta = {
  readonly connected: boolean;
  readonly oauthConfigured: boolean;
  readonly email?: string;
  readonly scopes: readonly string[];
};

export class GoogleFinanceOAuthConfigError extends Schema.TaggedErrorClass<GoogleFinanceOAuthConfigError>()(
  "GoogleFinanceOAuthConfigError",
  {
    detail: Schema.String,
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export class GoogleFinanceOAuthFlowError extends Schema.TaggedErrorClass<GoogleFinanceOAuthFlowError>()(
  "GoogleFinanceOAuthFlowError",
  {
    detail: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export class GoogleFinanceOAuthStorageError extends Schema.TaggedErrorClass<GoogleFinanceOAuthStorageError>()(
  "GoogleFinanceOAuthStorageError",
  {
    operation: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Google finance OAuth storage failed during ${this.operation}.`;
  }
}

export type GoogleFinanceOAuthError =
  | GoogleFinanceOAuthConfigError
  | GoogleFinanceOAuthFlowError
  | GoogleFinanceOAuthStorageError
  | GmailFinanceFetchError;

function readOAuthConfig(environment: NodeJS.ProcessEnv = process.env): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} | null {
  const clientId = environment.WORKHORSE_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = environment.WORKHORSE_GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const redirectUri =
    environment.WORKHORSE_GOOGLE_REDIRECT_URI?.trim() || FINANCE_GOOGLE_REDIRECT_URI;
  return { clientId, clientSecret, redirectUri };
}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

function createPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  const state = randomBytes(24).toString("hex");
  return { verifier, challenge, state };
}

function htmlPage(title: string, body: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;text-align:center;margin-top:48px">
  <h1>${title}</h1><p>${body}</p></body></html>`;
}

export class GoogleFinanceOAuth extends Context.Service<
  GoogleFinanceOAuth,
  {
    readonly isConfigured: Effect.Effect<boolean>;
    readonly status: Effect.Effect<GoogleFinanceConnectionMeta>;
    readonly connect: Effect.Effect<
      { readonly email: string; readonly scopes: readonly string[] },
      GoogleFinanceOAuthError
    >;
    readonly disconnect: Effect.Effect<void, GoogleFinanceOAuthStorageError>;
    /** Fetches PSECU / related finance emails. Access tokens never leave the main process. */
    readonly fetchFinanceEmails: Effect.Effect<
      readonly FetchedFinanceEmail[],
      GoogleFinanceOAuthError
    >;
  }
>()("@t3tools/desktop/finance/GoogleFinanceOAuth") {}

export const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const safeStorage = yield* ElectronSafeStorage.ElectronSafeStorage;
  const shell = yield* ElectronShell.ElectronShell;
  const documentPath = path.join(environment.stateDir, "finance-google-oauth.json");

  const isConfigured = Effect.sync(() => readOAuthConfig() !== null);

  const readDocument = Effect.gen(function* () {
    const exists = yield* fileSystem
      .exists(documentPath)
      .pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "exists", cause }),
        ),
      );
    if (!exists) return Option.none<PersistedDocument>();
    const raw = yield* fileSystem
      .readFileString(documentPath)
      .pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "read", cause }),
        ),
      );
    return yield* decodePersistedDocumentJson(raw).pipe(
      Effect.map(Option.some),
      Effect.orElseSucceed(() => Option.none<PersistedDocument>()),
    );
  });

  const decryptTokens = (encoded: string) =>
    Effect.gen(function* () {
      const available = yield* safeStorage.isEncryptionAvailable.pipe(
        Effect.mapError(
          (cause) =>
            new GoogleFinanceOAuthStorageError({
              operation: "check-encryption-availability",
              cause,
            }),
        ),
      );
      if (!available) {
        return yield* new GoogleFinanceOAuthStorageError({
          operation: "check-encryption-availability",
          cause: new Error("Electron safeStorage encryption is not available on this machine."),
        });
      }
      const bytes = yield* Effect.fromResult(Encoding.decodeBase64(encoded)).pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "decode-base64", cause }),
        ),
      );
      const json = yield* safeStorage
        .decryptString(bytes)
        .pipe(
          Effect.mapError(
            (cause) => new GoogleFinanceOAuthStorageError({ operation: "decrypt", cause }),
          ),
        );
      return yield* decodeTokenSecretsJson(json).pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "decode-tokens", cause }),
        ),
      );
    });

  const writeConnection = (input: {
    email: string;
    scopes: readonly string[];
    secrets: TokenSecrets;
  }) =>
    Effect.gen(function* () {
      const available = yield* safeStorage.isEncryptionAvailable.pipe(
        Effect.mapError(
          (cause) =>
            new GoogleFinanceOAuthStorageError({
              operation: "check-encryption-availability",
              cause,
            }),
        ),
      );
      if (!available) {
        return yield* new GoogleFinanceOAuthStorageError({
          operation: "check-encryption-availability",
          cause: new Error("Electron safeStorage encryption is not available on this machine."),
        });
      }
      const secretsJson = yield* encodeTokenSecretsJson(input.secrets).pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "encode-tokens", cause }),
        ),
      );
      const encrypted = yield* safeStorage
        .encryptString(secretsJson)
        .pipe(
          Effect.mapError(
            (cause) => new GoogleFinanceOAuthStorageError({ operation: "encrypt", cause }),
          ),
        );
      const document: PersistedDocument = {
        version: 1,
        email: input.email,
        scopes: [...input.scopes],
        encryptedTokens: Encoding.encodeBase64(encrypted),
      };
      const encoded = yield* encodePersistedDocumentJson(document).pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "encode-document", cause }),
        ),
      );
      yield* fileSystem
        .makeDirectory(environment.stateDir, { recursive: true })
        .pipe(
          Effect.mapError(
            (cause) => new GoogleFinanceOAuthStorageError({ operation: "mkdir", cause }),
          ),
        );
      const tmpPath = `${documentPath}.${randomBytes(4).toString("hex")}.tmp`;
      yield* fileSystem
        .writeFileString(tmpPath, encoded)
        .pipe(
          Effect.mapError(
            (cause) => new GoogleFinanceOAuthStorageError({ operation: "write-temp", cause }),
          ),
        );
      yield* fileSystem
        .rename(tmpPath, documentPath)
        .pipe(
          Effect.mapError(
            (cause) => new GoogleFinanceOAuthStorageError({ operation: "replace", cause }),
          ),
        );
    });

  const clearDocument = Effect.gen(function* () {
    const exists = yield* fileSystem
      .exists(documentPath)
      .pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "exists", cause }),
        ),
      );
    if (!exists) return;
    yield* fileSystem
      .remove(documentPath)
      .pipe(
        Effect.mapError(
          (cause) => new GoogleFinanceOAuthStorageError({ operation: "remove", cause }),
        ),
      );
  });

  const status: Effect.Effect<GoogleFinanceConnectionMeta> = Effect.gen(function* () {
    const configured = yield* isConfigured;
    const document = yield* readDocument;
    if (Option.isNone(document)) {
      return {
        connected: false,
        oauthConfigured: configured,
        scopes: [] as const,
      };
    }
    yield* decryptTokens(document.value.encryptedTokens);
    return {
      connected: true,
      oauthConfigured: configured,
      email: document.value.email,
      scopes: document.value.scopes,
    };
  }).pipe(
    Effect.catchTag("GoogleFinanceOAuthStorageError", () =>
      isConfigured.pipe(
        Effect.map((configured) => ({
          connected: false as const,
          oauthConfigured: configured,
          scopes: [] as const,
        })),
      ),
    ),
  );

  const exchangeAuthorizationCode = (input: {
    code: string;
    verifier: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }) =>
    Effect.tryPromise({
      try: async () => {
        const body = new URLSearchParams({
          grant_type: "authorization_code",
          code: input.code,
          redirect_uri: input.redirectUri,
          client_id: input.clientId,
          client_secret: input.clientSecret,
          code_verifier: input.verifier,
        });
        const response = await fetch(GOOGLE_TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body,
        });
        const payload = (await response.json()) as Record<string, unknown>;
        if (!response.ok) {
          const detail =
            typeof payload.error_description === "string"
              ? payload.error_description
              : typeof payload.error === "string"
                ? payload.error
                : `HTTP ${response.status}`;
          throw new Error(detail);
        }
        return payload;
      },
      catch: (cause) =>
        new GoogleFinanceOAuthFlowError({
          detail: `Google token exchange failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
        }),
    });

  const resolveEmail = (accessToken: string, idToken: string | undefined) =>
    Effect.gen(function* () {
      if (idToken) {
        const payloadPart = idToken.split(".")[1];
        if (payloadPart) {
          const json = Buffer.from(payloadPart, "base64url").toString("utf8");
          const decoded = yield* decodeIdTokenPayloadJson(json).pipe(Effect.option);
          if (Option.isSome(decoded) && decoded.value.email?.trim()) {
            return decoded.value.email.trim();
          }
        }
      }
      return yield* Effect.tryPromise({
        try: async () => {
          const response = await fetch(GOOGLE_USERINFO_URL, {
            headers: { authorization: `Bearer ${accessToken}` },
          });
          const payload = (await response.json()) as { email?: unknown };
          if (!response.ok || typeof payload.email !== "string" || !payload.email.trim()) {
            throw new Error("Google userinfo did not return an email address.");
          }
          return payload.email.trim();
        },
        catch: (cause) =>
          new GoogleFinanceOAuthFlowError({
            detail: `Could not resolve Google account email: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause,
          }),
      });
    });

  const awaitAuthorizationCode = (input: {
    state: string;
    challenge: string;
    clientId: string;
    redirectUri: string;
  }) => {
    const redirectUrl = new URL(input.redirectUri);
    const listenPort = Number(redirectUrl.port) || FINANCE_GOOGLE_OAUTH_PORT;
    const listenHost = redirectUrl.hostname || "127.0.0.1";
    const scope = FINANCE_GOOGLE_SCOPES.join(" ");

    return Effect.tryPromise({
      try: async () => {
        await closeHttpServer(activeCallbackServer);
        activeCallbackServer = null;

        return await new Promise<string>((resolve, reject) => {
          let settled = false;
          const server = http.createServer((req, res) => {
            try {
              const url = new URL(req.url ?? "/", `http://${listenHost}:${listenPort}`);
              if (url.pathname !== redirectUrl.pathname) {
                res.writeHead(404, { "content-type": "text/html" });
                res.end(htmlPage("Not found", "Unexpected OAuth callback path."));
                return;
              }
              const error = url.searchParams.get("error");
              if (error) {
                const description = url.searchParams.get("error_description") ?? error;
                res.writeHead(400, { "content-type": "text/html" });
                res.end(htmlPage("Google connection failed", description));
                void settle(() => reject(new Error(`Google authorization failed: ${description}`)));
                return;
              }
              const code = url.searchParams.get("code");
              const returnedState = url.searchParams.get("state");
              if (!code || returnedState !== input.state) {
                res.writeHead(400, { "content-type": "text/html" });
                res.end(htmlPage("Invalid callback", "Missing code or state mismatch."));
                return;
              }
              res.writeHead(200, { "content-type": "text/html" });
              res.end(
                htmlPage("Google connected", "You can close this window and return to Workhorse."),
              );
              void settle(() => resolve(code));
            } catch (cause) {
              res.writeHead(500, { "content-type": "text/html" });
              res.end(htmlPage("Error", "OAuth callback handling failed."));
              void settle(() =>
                reject(
                  cause instanceof Error ? cause : new Error("OAuth callback handling failed."),
                ),
              );
            }
          });

          const settle = async (complete: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            if (activeCallbackServer === server) {
              activeCallbackServer = null;
            }
            await closeHttpServer(server);
            complete();
          };

          const timeoutId = setTimeout(() => {
            void settle(() =>
              reject(new Error("Timed out waiting for Google authorization. Try Connect again.")),
            );
          }, OAUTH_TIMEOUT_MS);

          server.once("error", (cause) => {
            void settle(() =>
              reject(
                new Error(
                  `Could not start the local OAuth callback server on ${listenHost}:${listenPort}. ${cause instanceof Error ? cause.message : String(cause)}`,
                ),
              ),
            );
          });

          activeCallbackServer = server;
          server.listen(listenPort, listenHost, () => {
            const authorizationUrl = new URL(GOOGLE_AUTH_URL);
            authorizationUrl.searchParams.set("client_id", input.clientId);
            authorizationUrl.searchParams.set("redirect_uri", input.redirectUri);
            authorizationUrl.searchParams.set("response_type", "code");
            authorizationUrl.searchParams.set("scope", scope);
            authorizationUrl.searchParams.set("state", input.state);
            authorizationUrl.searchParams.set("code_challenge", input.challenge);
            authorizationUrl.searchParams.set("code_challenge_method", "S256");
            authorizationUrl.searchParams.set("access_type", "offline");
            authorizationUrl.searchParams.set("prompt", "consent");

            void Effect.runPromise(shell.openExternal(authorizationUrl.toString())).then(
              (opened) => {
                if (!opened) {
                  void settle(() =>
                    reject(
                      new Error("Could not open the system browser for Google authorization."),
                    ),
                  );
                }
              },
            );
          });
        });
      },
      catch: (cause) =>
        new GoogleFinanceOAuthFlowError({
          detail: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
  };

  const connect = Effect.gen(function* () {
    const config = readOAuthConfig();
    if (!config) {
      return yield* new GoogleFinanceOAuthConfigError({
        detail:
          "Google OAuth is not configured. Set WORKHORSE_GOOGLE_CLIENT_ID and WORKHORSE_GOOGLE_CLIENT_SECRET in the repo .env, then relaunch desktop.",
      });
    }

    const { verifier, challenge, state } = createPkce();
    const code = yield* awaitAuthorizationCode({
      state,
      challenge,
      clientId: config.clientId,
      redirectUri: config.redirectUri,
    });

    const payload = yield* exchangeAuthorizationCode({
      code,
      verifier,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    });

    const accessToken = payload.access_token;
    const refreshToken = payload.refresh_token;
    if (typeof accessToken !== "string" || !accessToken) {
      return yield* new GoogleFinanceOAuthFlowError({
        detail: "Google token response did not include an access token.",
      });
    }
    if (typeof refreshToken !== "string" || !refreshToken) {
      return yield* new GoogleFinanceOAuthFlowError({
        detail:
          "Google did not return a refresh token. Remove Workhorse access in Google Account permissions and try again with consent.",
      });
    }

    const expiresIn =
      typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in)
        ? payload.expires_in
        : 3600;
    const now = yield* Clock.currentTimeMillis;
    const email = yield* resolveEmail(
      accessToken,
      typeof payload.id_token === "string" ? payload.id_token : undefined,
    );
    const scopeString = typeof payload.scope === "string" ? payload.scope : "";
    const scopes =
      scopeString.trim().length > 0
        ? scopeString.split(/\s+/).filter(Boolean)
        : [...FINANCE_GOOGLE_SCOPES];

    yield* writeConnection({
      email,
      scopes,
      secrets: {
        accessToken,
        refreshToken,
        expiresAtEpochMs: now + expiresIn * 1000,
        tokenType: typeof payload.token_type === "string" ? payload.token_type : "Bearer",
      },
    });

    return { email, scopes };
  });

  const disconnect = Effect.gen(function* () {
    const document = yield* readDocument;
    if (Option.isSome(document)) {
      const secrets = yield* decryptTokens(document.value.encryptedTokens).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (secrets?.refreshToken) {
        yield* Effect.tryPromise({
          try: async () => {
            await fetch(GOOGLE_REVOKE_URL, {
              method: "POST",
              headers: { "content-type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ token: secrets.refreshToken }),
            });
          },
          catch: () => undefined,
        }).pipe(Effect.ignore);
      }
    }
    yield* clearDocument;
  });

  const refreshAccessToken = (input: {
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  }) =>
    Effect.tryPromise({
      try: async () => {
        const body = new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: input.refreshToken,
          client_id: input.clientId,
          client_secret: input.clientSecret,
        });
        const response = await fetch(GOOGLE_TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body,
        });
        const payload = (await response.json()) as Record<string, unknown>;
        if (!response.ok) {
          const detail =
            typeof payload.error_description === "string"
              ? payload.error_description
              : typeof payload.error === "string"
                ? payload.error
                : `HTTP ${response.status}`;
          throw new Error(detail);
        }
        return payload;
      },
      catch: (cause) =>
        new GoogleFinanceOAuthFlowError({
          detail: `Google token refresh failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause,
        }),
    });

  const getAccessToken = Effect.gen(function* () {
    const config = readOAuthConfig();
    if (!config) {
      return yield* new GoogleFinanceOAuthConfigError({
        detail:
          "Google OAuth is not configured. Set WORKHORSE_GOOGLE_CLIENT_ID and WORKHORSE_GOOGLE_CLIENT_SECRET.",
      });
    }
    const document = yield* readDocument;
    if (Option.isNone(document)) {
      return yield* new GoogleFinanceOAuthFlowError({
        detail: "Google is not connected. Connect Google & Gmail first.",
      });
    }
    const secrets = yield* decryptTokens(document.value.encryptedTokens);
    const now = yield* Clock.currentTimeMillis;
    if (secrets.expiresAtEpochMs > now + 60_000) {
      return secrets.accessToken;
    }
    const payload = yield* refreshAccessToken({
      refreshToken: secrets.refreshToken,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
    const accessToken = payload.access_token;
    if (typeof accessToken !== "string" || !accessToken) {
      return yield* new GoogleFinanceOAuthFlowError({
        detail: "Google token refresh did not include an access token.",
      });
    }
    const expiresIn =
      typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in)
        ? payload.expires_in
        : 3600;
    yield* writeConnection({
      email: document.value.email,
      scopes: document.value.scopes,
      secrets: {
        accessToken,
        refreshToken: secrets.refreshToken,
        expiresAtEpochMs: now + expiresIn * 1000,
        tokenType:
          typeof payload.token_type === "string"
            ? payload.token_type
            : (secrets.tokenType ?? "Bearer"),
      },
    });
    return accessToken;
  });

  const fetchFinanceEmailsEffect = Effect.gen(function* () {
    const accessToken = yield* getAccessToken;
    return yield* fetchFinanceEmails(accessToken);
  });

  return GoogleFinanceOAuth.of({
    isConfigured,
    status,
    connect,
    disconnect,
    fetchFinanceEmails: fetchFinanceEmailsEffect,
  });
});

export const layer = Layer.effect(GoogleFinanceOAuth, make);
