// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ChatMessage, OllamaStatus } from "../types.ts";

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_EMBED_MODEL = "nomic-embed-text";
const DEFAULT_CHAT_MODEL = "llama3.2";
const EMBED_MODEL_FAMILIES = ["nomic-embed", "all-minilm", "bge-", "mxbai-embed"] as const;

export type OllamaSidecarOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  dryRun?: boolean;
  hasInstallConsent?: () => boolean;
  setInstallConsent?: (value: boolean) => void;
  openInstaller?: (url: string) => Promise<void>;
};

function windowsCandidates(): string[] {
  const local = process.env.LOCALAPPDATA ?? "";
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  return [
    path.join(local, "Programs", "Ollama", "ollama.exe"),
    path.join(programFiles, "Ollama", "ollama.exe"),
    "ollama.exe",
    "ollama",
  ];
}

function unixCandidates(): string[] {
  return [
    "/usr/local/bin/ollama",
    "/opt/homebrew/bin/ollama",
    `${process.env.HOME ?? ""}/.local/bin/ollama`,
    "ollama",
  ];
}

/**
 * Detect / consent-install / start Ollama and talk only via its local HTTP API.
 */
export class OllamaSidecarManager {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private child: ChildProcess | null = null;
  private binaryPath: string | null = null;
  private state: OllamaStatus = { state: "missing" };
  private readonly options: OllamaSidecarOptions;

  constructor(options: OllamaSidecarOptions = {}) {
    this.options = options;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  getStatus(): OllamaStatus {
    return this.state;
  }

  async refreshStatus(): Promise<OllamaStatus> {
    const running = await this.probeApi();
    if (running) {
      const models = await this.listModels().catch(() => [] as string[]);
      this.state = { state: "running", baseUrl: this.baseUrl, models };
      return this.state;
    }

    const binary = await this.detectBinary();
    if (binary) {
      this.binaryPath = binary;
      this.state = { state: "installed", binaryPath: binary, running: false };
      return this.state;
    }

    this.state = { state: "missing" };
    return this.state;
  }

  async detectBinary(): Promise<string | null> {
    const candidates =
      process.platform === "win32" ? windowsCandidates() : unixCandidates();
    for (const candidate of candidates) {
      if (candidate.includes(path.sep) || candidate.includes("/")) {
        if (existsSync(candidate)) return candidate;
        continue;
      }
      try {
        const whichCmd = process.platform === "win32" ? "where" : "which";
        const { stdout } = await execFileAsync(whichCmd, [candidate]);
        const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (first && existsSync(first)) return first;
      } catch {
        // not on PATH
      }
    }
    return null;
  }

  private async probeApi(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async requestInstall(): Promise<{ ok: boolean; error?: string }> {
    if (this.options.dryRun) {
      this.options.setInstallConsent?.(true);
      this.state = {
        state: "installed",
        binaryPath: "ollama-dry-run",
        running: false,
      };
      this.binaryPath = "ollama-dry-run";
      return { ok: true };
    }

    this.options.setInstallConsent?.(true);
    this.state = { state: "installing" };

    const url =
      process.platform === "win32"
        ? "https://ollama.com/download/OllamaSetup.exe"
        : process.platform === "darwin"
          ? "https://ollama.com/download/Ollama-darwin.zip"
          : "https://ollama.com/download/ollama-linux-amd64";

    try {
      if (this.options.openInstaller) {
        await this.options.openInstaller(url);
      } else {
        const opener =
          process.platform === "win32"
            ? "cmd"
            : process.platform === "darwin"
              ? "open"
              : "xdg-open";
        const args =
          process.platform === "win32" ? ["/c", "start", "", url] : [url];
        await execFileAsync(opener, args);
      }
      await this.refreshStatus();
      return { ok: true };
    } catch (err) {
      this.state = {
        state: "error",
        message: err instanceof Error ? err.message : String(err),
      };
      return { ok: false, error: this.state.message };
    }
  }

  async start(): Promise<{ ok: boolean; error?: string }> {
    if (!(this.options.hasInstallConsent?.() ?? true) && !this.binaryPath) {
      const detected = await this.detectBinary();
      if (!detected && !(await this.probeApi())) {
        return {
          ok: false,
          error: "Ollama is not installed. Grant install permission first.",
        };
      }
    }

    if (await this.probeApi()) {
      await this.refreshStatus();
      return { ok: true };
    }

    if (this.options.dryRun) {
      this.state = {
        state: "running",
        baseUrl: this.baseUrl,
        models: [],
      };
      return { ok: true };
    }

    const binary = this.binaryPath ?? (await this.detectBinary());
    if (!binary) {
      return { ok: false, error: "Ollama binary not found" };
    }

    this.state = { state: "starting" };
    try {
      this.child = spawn(binary, ["serve"], {
        detached: process.platform !== "win32",
        stdio: "ignore",
        windowsHide: true,
      });
      this.child.unref?.();

      const ready = await this.waitUntilReady(30_000);
      if (!ready) {
        this.state = { state: "error", message: "Ollama did not become ready" };
        return { ok: false, error: this.state.message };
      }
      await this.refreshStatus();
      return { ok: true };
    } catch (err) {
      this.state = {
        state: "error",
        message: err instanceof Error ? err.message : String(err),
      };
      return { ok: false, error: this.state.message };
    }
  }

  private async waitUntilReady(timeoutMs: number): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.probeApi()) return true;
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  }

  async stop(): Promise<void> {
    if (this.child && !this.child.killed) {
      try {
        this.child.kill();
      } catch {
        // ignore
      }
    }
    this.child = null;
    await this.refreshStatus();
  }

  async listModels(): Promise<string[]> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/tags`);
    if (!res.ok) throw new Error(`listModels failed: ${res.status}`);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }

  async pullModel(name: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, stream: false }),
      });
      if (!res.ok) return { ok: false, error: `pull failed: ${res.status}` };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async chat(
    messages: ChatMessage[],
    model = DEFAULT_CHAT_MODEL,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }> {
    try {
      const selectedModel = await this.resolveChatModel(model);
      if (!selectedModel) {
        return {
          ok: false,
          error:
            "No Ollama chat model is installed. Pull a model in Settings -> Integrations first.",
        };
      }

      const res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selectedModel, messages, stream: false }),
      });
      if (!res.ok) {
        const detail = await this.readOllamaError(res);
        return {
          ok: false,
          error: detail ? `chat failed: ${res.status} - ${detail}` : `chat failed: ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        message?: { content?: string };
      };
      return { ok: true, content: data.message?.content ?? "" };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private async resolveChatModel(requestedModel: string): Promise<string | null> {
    const models = await this.listModels().catch(() => [] as string[]);
    if (models.length === 0) return requestedModel;
    if (models.includes(requestedModel)) return requestedModel;
    return models.find((name) => !isEmbeddingModel(name)) ?? models[0] ?? null;
  }

  private async readOllamaError(response: Response): Promise<string> {
    const raw = await response.text().catch(() => "");
    if (!raw.trim()) return "";
    try {
      const data = JSON.parse(raw) as { error?: unknown };
      return typeof data.error === "string" ? data.error : raw.trim();
    } catch {
      return raw.trim();
    }
  }

  async embed(
    text: string,
    model = DEFAULT_EMBED_MODEL,
  ): Promise<number[] | null> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt: text }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { embedding?: number[] };
      return data.embedding ?? null;
    } catch {
      return null;
    }
  }

  async ensureBinaryAccessible(binaryPath: string): Promise<boolean> {
    try {
      await access(binaryPath);
      return true;
    } catch {
      return false;
    }
  }
}

function isEmbeddingModel(name: string): boolean {
  const normalized = name.toLowerCase();
  return EMBED_MODEL_FAMILIES.some((family) => normalized.includes(family));
}

export const OLLAMA_DEFAULTS = {
  baseUrl: DEFAULT_BASE_URL,
  embedModel: DEFAULT_EMBED_MODEL,
  chatModel: DEFAULT_CHAT_MODEL,
};
