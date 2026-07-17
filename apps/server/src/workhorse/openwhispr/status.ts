export type OpenWhisprStatus =
  | { available: false }
  | { available: true; baseUrl: string; via: "configured" | "probed" };

const DEFAULT_CANDIDATES = [
  "http://127.0.0.1:8787",
  "http://127.0.0.1:3847",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:3000",
];

async function probeBaseUrl(
  baseUrl: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const paths = ["/api/health", "/health", "/api/status", "/"];
  for (const suffix of paths) {
    try {
      const res = await fetchImpl(`${baseUrl}${suffix}`, {
        signal: AbortSignal.timeout(1500),
      });
      // Any HTTP response means something is listening; 404 still counts as reachable host.
      if (res.status > 0) return true;
    } catch {
      // try next
    }
  }
  return false;
}

/**
 * Detect a running OpenWhispr instance. Does not install or spawn it.
 */
export async function probeOpenWhisprStatus(options: {
  configuredBaseUrl?: string;
  envBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<OpenWhisprStatus> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const preferred = [
    options.configuredBaseUrl,
    options.envBaseUrl ?? process.env.WORKHORSE_OPENWHISPR_URL,
  ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);

  for (const base of preferred) {
    const normalized = base.replace(/\/+$/, "");
    if (await probeBaseUrl(normalized, fetchImpl)) {
      return { available: true, baseUrl: normalized, via: "configured" };
    }
  }

  for (const base of DEFAULT_CANDIDATES) {
    if (await probeBaseUrl(base, fetchImpl)) {
      return { available: true, baseUrl: base, via: "probed" };
    }
  }

  return { available: false };
}

/**
 * Best-effort proxy to a local OpenWhispr transcription endpoint.
 * Falls back with a clear error so the client can use browser speech.
 */
export async function proxyOpenWhisprTranscribe(options: {
  baseUrl: string;
  audio: ArrayBuffer;
  contentType: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoints = ["/api/transcribe", "/api/dictation/transcribe", "/transcribe"];
  for (const endpoint of endpoints) {
    try {
      const res = await fetchImpl(`${options.baseUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": options.contentType },
        body: options.audio,
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) continue;
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const data = (await res.json()) as { text?: string; transcript?: string };
        const text = data.text ?? data.transcript ?? "";
        if (text.trim()) return { ok: true, text };
      } else {
        const text = await res.text();
        if (text.trim()) return { ok: true, text };
      }
    } catch {
      // try next endpoint
    }
  }
  return {
    ok: false,
    error: "OpenWhispr transcription endpoint not available; use browser speech fallback",
  };
}
