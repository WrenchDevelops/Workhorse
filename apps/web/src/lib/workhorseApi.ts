/** Shared Workhorse HTTP client for Chat / Work / Integrations. */

import { resolvePrimaryEnvironmentHttpUrl } from "../environments/primary";

function workhorseUrl(path: string): string {
  const apiPath = `/api/workhorse${path.startsWith("/") ? path : `/${path}`}`;
  try {
    // Prefer the primary environment base (desktop backend / Vite proxy).
    return resolvePrimaryEnvironmentHttpUrl(apiPath);
  } catch {
    // Fall back to same-origin so Electron protocol / Vite still route /api.
    return apiPath;
  }
}

function formatWorkhorseError(input: {
  readonly url: string;
  readonly status: number;
  readonly body: unknown;
  readonly raw: string;
}): string {
  const fromJson =
    input.body && typeof input.body === "object" && input.body !== null && "error" in input.body
      ? String((input.body as { error?: unknown }).error)
      : "";
  const detail = fromJson || input.raw.trim() || `HTTP ${input.status}`;
  if (input.status === 404) {
    return `Not Found at ${input.url}. Quit and relaunch the desktop app so Workhorse server routes reload.`;
  }
  return `${detail} (${input.url})`;
}

export async function workhorseFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = workhorseUrl(path);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body instanceof ArrayBuffer || init?.body instanceof Blob
          ? {}
          : { "content-type": "application/json" }),
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Workhorse unreachable (${url}): ${error.message}`
        : `Workhorse unreachable (${url})`,
    );
  }

  const raw = await response.text();
  let data: unknown = null;
  if (raw.trim()) {
    try {
      data = JSON.parse(raw) as unknown;
    } catch {
      if (!response.ok) {
        throw new Error(
          formatWorkhorseError({
            url,
            status: response.status,
            body: null,
            raw,
          }),
        );
      }
      throw new Error(`Unexpected non-JSON Workhorse response (${response.status}) at ${url}`);
    }
  }

  if (!response.ok) {
    throw new Error(
      formatWorkhorseError({
        url,
        status: response.status,
        body: data,
        raw,
      }),
    );
  }

  return data as T;
}

export type OllamaStatus =
  | { state: "missing"; installConsent?: boolean }
  | { state: "installed"; binaryPath: string; running: boolean; installConsent?: boolean }
  | { state: "running"; baseUrl: string; models: string[]; installConsent?: boolean }
  | { state: "starting"; installConsent?: boolean }
  | { state: "installing"; installConsent?: boolean }
  | { state: "error"; message: string; installConsent?: boolean };

export type McpServerRow = {
  id: string;
  name: string;
  connected: boolean;
  transport: string;
};

export type McpToolDescriptor = {
  serverId: string;
  toolName: string;
  description?: string;
  risk: "low" | "high";
};

export type PendingPermissionPrompt = {
  id: string;
  serverId: string;
  toolName: string;
  risk: "low" | "high";
  createdAt: number;
};

export type MemoryHit = {
  id: string;
  type: string;
  title: string;
  body: string;
  score: number;
  source: string;
};

export type OpenWhisprStatus =
  | { available: false }
  | { available: true; baseUrl: string; via: "configured" | "probed" };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type WorkAgentRuntime = "codex" | "claude";
export type WorkRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type WorkDashboard = {
  platform: "windows" | "macos" | "linux";
  counts: { active: number; pendingApprovals: number; todayTasks: number; automations: number };
  settings: { defaultRuntime: WorkAgentRuntime; workspace?: string };
  runs: Array<{
    id: string;
    taskId: string;
    title: string;
    prompt: string;
    runtime: WorkAgentRuntime;
    status: WorkRunStatus;
    integrations: string[];
    result?: string;
    error?: string;
    startedAt: number;
    completedAt?: number;
    timeline: Array<{
      id: string;
      kind: "planning" | "status" | "tool" | "output" | "error" | "approval";
      label: string;
      detail?: string;
      createdAt: number;
    }>;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    status: "todo" | "in_progress" | "completed" | "archived";
    source: "user" | "agent" | "automation";
    scheduledFor?: number;
    createdAt: number;
    updatedAt: number;
  }>;
  approvals: Array<{
    id: string;
    runId: string;
    kind: "external_action" | "file_write" | "account_change" | "purchase";
    title: string;
    summary: string;
    status: "pending" | "approved" | "rejected";
    createdAt: number;
  }>;
  automations: Array<{
    id: string;
    name: string;
    prompt: string;
    schedule: string;
    enabled: boolean;
    runtime: WorkAgentRuntime;
    nextRunAt?: number;
    lastRunAt?: number;
  }>;
};

export type IntegrationCategory =
  | "ai"
  | "code"
  | "deploy"
  | "infrastructure"
  | "database"
  | "productivity"
  | "apis"
  | "browser"
  | "secrets"
  | "utilities";

export type IntegrationStatus =
  | "installed"
  | "not_installed"
  | "connected"
  | "authentication_required"
  | "update_available"
  | "misconfigured"
  | "unsupported"
  | "error";

export type CliActionKind =
  | "install"
  | "uninstall"
  | "update"
  | "connect"
  | "authenticate"
  | "reauthenticate"
  | "disconnect"
  | "open_terminal"
  | "open_settings"
  | "test_connection"
  | "view_documentation"
  | "copy_command"
  | "view_logs"
  | "repair_installation"
  | "reveal_executable";

export type InstallMethods = Partial<
  Record<
    | "npm"
    | "pnpm"
    | "bun"
    | "brew"
    | "winget"
    | "scoop"
    | "chocolatey"
    | "cargo"
    | "pip"
    | "uv"
    | "custom",
    string
  >
>;

export type CliIntegrationDefinition = {
  id: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  logo: string;
  documentationUrl?: string;
  websiteUrl?: string;
  executableNames: Partial<Record<"windows" | "macos" | "linux", string[]>>;
  versionCommand?: string[];
  authCheckCommand?: string[];
  loginCommand?: string[];
  logoutCommand?: string[];
  updateCommand?: string[];
  uninstallCommand?: string[];
  installMethods: InstallMethods;
  requiredEnvironmentVariables?: string[];
  optionalEnvironmentVariables?: string[];
  supportedOperatingSystems?: Array<"windows" | "macos" | "linux">;
  supportsProjectDetection?: boolean;
  supportsBackgroundService?: boolean;
  projectSignals?: string[];
};

export type IntegrationDetectionResult = {
  definition: CliIntegrationDefinition;
  status: IntegrationStatus;
  executablePath?: string;
  installedVersion?: string;
  latestKnownVersion?: string;
  authenticationStatus: "unknown" | "connected" | "required" | "not_required" | "error";
  updateStatus: "unknown" | "current" | "available";
  supportedOperatingSystems: Array<"windows" | "macos" | "linux">;
  currentOperatingSystem: "windows" | "macos" | "linux";
  installationMethod?: keyof InstallMethods;
  lastChecked: string;
  lastSuccessfulCommand?: string;
  recentErrors: string[];
  environmentVariables: Array<{
    name: string;
    present: boolean;
    scope: "process" | "user" | "system" | "project" | "unknown";
    source: string;
    lastUpdated?: string;
  }>;
  availableActions: CliActionKind[];
};

export type PackageManagerState = {
  id: keyof InstallMethods;
  name: string;
  available: boolean;
  executablePath?: string;
};
