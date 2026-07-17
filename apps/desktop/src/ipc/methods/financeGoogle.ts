import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as GoogleFinanceOAuth from "../../finance/GoogleFinanceOAuth.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

const EmptyPayload = Schema.Struct({});

const GoogleFinanceConnectionResult = Schema.Struct({
  email: Schema.String,
  scopes: Schema.Array(Schema.String),
});

const GoogleFinanceStatusResult = Schema.Struct({
  connected: Schema.Boolean,
  oauthConfigured: Schema.Boolean,
  email: Schema.optionalKey(Schema.String),
  scopes: Schema.Array(Schema.String),
});

const FinanceEmailMessage = Schema.Struct({
  gmailId: Schema.String,
  threadId: Schema.optionalKey(Schema.String),
  rfcMessageId: Schema.optionalKey(Schema.String),
  from: Schema.String,
  subject: Schema.String,
  internalDate: Schema.String,
  snippet: Schema.String,
  bodyText: Schema.String,
});

const FinanceGmailFetchResult = Schema.Struct({
  messages: Schema.Array(FinanceEmailMessage),
});

const toIpcError = (error: unknown): Error => {
  const message =
    error instanceof Error && error.message.trim()
      ? error.message
      : typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof (error as { message: unknown }).message === "string" &&
          (error as { message: string }).message.trim()
        ? (error as { message: string }).message
        : String(error);
  // Plain Error only — Electron IPC structured-clone chokes on TaggedError/cause graphs.
  return new Error(message);
};

export const financeGoogleConnect = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FINANCE_GOOGLE_CONNECT_CHANNEL,
  payload: EmptyPayload,
  result: GoogleFinanceConnectionResult,
  handler: Effect.fn("desktop.ipc.finance.googleConnect")(function* () {
    const oauth = yield* GoogleFinanceOAuth.GoogleFinanceOAuth;
    return yield* oauth.connect.pipe(Effect.mapError(toIpcError));
  }),
});

export const financeGoogleDisconnect = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FINANCE_GOOGLE_DISCONNECT_CHANNEL,
  payload: EmptyPayload,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.finance.googleDisconnect")(function* () {
    const oauth = yield* GoogleFinanceOAuth.GoogleFinanceOAuth;
    yield* oauth.disconnect.pipe(Effect.mapError(toIpcError));
    return true;
  }),
});

export const financeGoogleStatus = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FINANCE_GOOGLE_STATUS_CHANNEL,
  payload: EmptyPayload,
  result: GoogleFinanceStatusResult,
  handler: Effect.fn("desktop.ipc.finance.googleStatus")(function* () {
    const oauth = yield* GoogleFinanceOAuth.GoogleFinanceOAuth;
    return yield* oauth.status;
  }),
});

export const financeGmailFetch = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FINANCE_GMAIL_FETCH_CHANNEL,
  payload: EmptyPayload,
  result: FinanceGmailFetchResult,
  handler: Effect.fn("desktop.ipc.finance.gmailFetch")(function* () {
    const oauth = yield* GoogleFinanceOAuth.GoogleFinanceOAuth;
    const messages = yield* oauth.fetchFinanceEmails.pipe(Effect.mapError(toIpcError));
    return { messages: [...messages] };
  }),
});
