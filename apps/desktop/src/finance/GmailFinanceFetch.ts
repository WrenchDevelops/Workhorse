// @effect-diagnostics nodeBuiltinImport:off globalFetchInEffect:off globalFetch:off preferSchemaOverJson:off tryCatchInEffectGen:off globalDate:off globalDateInEffect:off
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

/** Restricted search: PSECU alerts first, plus related bill/payment context mail. */
export const FINANCE_GMAIL_QUERY = [
  "newer_than:120d",
  "(",
  "from:alerts@notifications.psecu.com",
  "OR from:psecu.com",
  "OR from:hello.psecu.com",
  "OR (",
  'subject:(purchase OR deposit OR withdrawal OR "payment due" OR "bill due" OR statement OR autopay OR invoice OR "available balance")',
  ")",
  ")",
].join(" ");

export class GmailFinanceFetchError extends Schema.TaggedErrorClass<GmailFinanceFetchError>()(
  "GmailFinanceFetchError",
  {
    detail: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export type FetchedFinanceEmail = {
  readonly gmailId: string;
  readonly threadId?: string;
  readonly rfcMessageId?: string;
  readonly from: string;
  readonly subject: string;
  readonly internalDate: string;
  readonly snippet: string;
  readonly bodyText: string;
};

type GmailListResponse = {
  messages?: Array<{ id?: string; threadId?: string }>;
  nextPageToken?: string;
};

type GmailMessage = {
  id?: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
};

type GmailPart = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  headers?: Array<{ name?: string; value?: string }>;
  parts?: GmailPart[];
};

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

function headerValue(part: GmailPart | undefined, name: string): string {
  const headers = part?.headers ?? [];
  const found = headers.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return typeof found?.value === "string" ? found.value : "";
}

function collectBodies(
  part: GmailPart | undefined,
  into: { text: string[]; html: string[] },
): void {
  if (!part) return;
  const mime = part.mimeType?.toLowerCase() ?? "";
  if (part.body?.data) {
    const decoded = decodeBase64Url(part.body.data);
    if (mime === "text/plain") into.text.push(decoded);
    else if (mime === "text/html") into.html.push(decoded);
  }
  for (const child of part.parts ?? []) collectBodies(child, into);
}

function stripTags(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/\s*p\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function gmailGetJson<T>(accessToken: string, path: string): Promise<T> {
  const response = await fetch(`${GMAIL_API}${path}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const payload = (await response.json()) as T & { error?: { message?: string } };
  if (!response.ok) {
    const detail =
      typeof payload.error?.message === "string"
        ? payload.error.message
        : `Gmail API HTTP ${response.status}`;
    throw new Error(detail);
  }
  return payload;
}

export function fetchFinanceEmails(
  accessToken: string,
  options?: { maxMessages?: number },
): Effect.Effect<readonly FetchedFinanceEmail[], GmailFinanceFetchError> {
  const maxMessages = options?.maxMessages ?? 80;
  return Effect.tryPromise({
    try: async () => {
      const ids: Array<{ id: string; threadId?: string }> = [];
      let pageToken: string | undefined;
      while (ids.length < maxMessages) {
        const params = new URLSearchParams({
          q: FINANCE_GMAIL_QUERY,
          maxResults: String(Math.min(50, maxMessages - ids.length)),
        });
        if (pageToken) params.set("pageToken", pageToken);
        const list = await gmailGetJson<GmailListResponse>(
          accessToken,
          `/messages?${params.toString()}`,
        );
        for (const message of list.messages ?? []) {
          if (typeof message.id === "string" && message.id) {
            ids.push({
              id: message.id,
              ...(typeof message.threadId === "string" ? { threadId: message.threadId } : {}),
            });
          }
        }
        if (!list.nextPageToken || (list.messages?.length ?? 0) === 0) break;
        pageToken = list.nextPageToken;
      }

      const results: FetchedFinanceEmail[] = [];
      for (const entry of ids.slice(0, maxMessages)) {
        const message = await gmailGetJson<GmailMessage>(
          accessToken,
          `/messages/${encodeURIComponent(entry.id)}?format=full`,
        );
        const bodies = { text: [] as string[], html: [] as string[] };
        collectBodies(message.payload, bodies);
        const bodyText =
          bodies.text.join("\n").trim() ||
          bodies.html.map(stripTags).join("\n").trim() ||
          (typeof message.snippet === "string" ? message.snippet : "");
        const internalMs = Number.parseInt(message.internalDate ?? "", 10);
        results.push({
          gmailId: entry.id,
          ...(entry.threadId ? { threadId: entry.threadId } : {}),
          ...(headerValue(message.payload, "Message-ID")
            ? { rfcMessageId: headerValue(message.payload, "Message-ID") }
            : {}),
          from: headerValue(message.payload, "From"),
          subject: headerValue(message.payload, "Subject"),
          internalDate: Number.isFinite(internalMs)
            ? new Date(internalMs).toISOString()
            : new Date().toISOString(),
          snippet: typeof message.snippet === "string" ? message.snippet : "",
          bodyText,
        });
      }
      return results;
    },
    catch: (cause) =>
      new GmailFinanceFetchError({
        detail: `Gmail finance fetch failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        cause,
      }),
  });
}
