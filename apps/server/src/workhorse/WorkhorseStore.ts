// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export type WorkhorsePersistedState = {
  ollamaInstallConsent: boolean;
  openwhisprBaseUrl?: string;
};

const DEFAULT_STATE: WorkhorsePersistedState = {
  ollamaInstallConsent: false,
};

/**
 * Persistent Workhorse prefs (install consent, OpenWhispr base URL).
 * Lives beside permission grants under ~/.t3.
 */
export class WorkhorseStore {
  private state: WorkhorsePersistedState = { ...DEFAULT_STATE };
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as Partial<WorkhorsePersistedState>;
      this.state = {
        ollamaInstallConsent: Boolean(raw.ollamaInstallConsent),
        ...(typeof raw.openwhisprBaseUrl === "string"
          ? { openwhisprBaseUrl: raw.openwhisprBaseUrl }
          : {}),
      };
    } catch {
      this.state = { ...DEFAULT_STATE };
    }
  }

  private persist(): void {
    const tmp = `${this.filePath}.${createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8)}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }

  getOllamaInstallConsent(): boolean {
    return this.state.ollamaInstallConsent;
  }

  setOllamaInstallConsent(value: boolean): void {
    this.state.ollamaInstallConsent = value;
    this.persist();
  }

  getOpenwhisprBaseUrl(): string | undefined {
    return this.state.openwhisprBaseUrl;
  }

  setOpenwhisprBaseUrl(url: string | undefined): void {
    if (url?.trim()) {
      this.state.openwhisprBaseUrl = url.trim().replace(/\/+$/, "");
    } else {
      delete this.state.openwhisprBaseUrl;
    }
    this.persist();
  }
}
