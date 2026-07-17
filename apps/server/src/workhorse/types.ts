/** Shared Workhorse service types used by Chat/Work/Code via ToolBroker HTTP API. */

export type SurfaceId = "chat" | "work" | "code";

export type OllamaStatus =
  | { state: "missing" }
  | { state: "installed"; binaryPath: string; running: boolean }
  | { state: "running"; baseUrl: string; models: string[] }
  | { state: "starting" }
  | { state: "installing" }
  | { state: "error"; message: string };

export type PermissionMode = "ask" | "session" | "always" | "deny";

export type PermissionGrant = {
  serverId: string;
  toolName?: string;
  scopes: Array<"read" | "write">;
  mode: PermissionMode;
  grantedAt: number;
  expiresAt?: number;
};

export type McpToolDescriptor = {
  serverId: string;
  toolName: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  risk: "low" | "high";
};

export type ToolCallRequest = {
  surface: SurfaceId;
  serverId: string;
  toolName: string;
  args: Record<string, unknown>;
};

export type ToolCallResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string; needsPermission?: boolean };

export type MemoryEntityType =
  | "note"
  | "chat"
  | "project"
  | "file"
  | "decision"
  | "knowledge";

export type MemoryEntity = {
  id: string;
  type: MemoryEntityType;
  title: string;
  body: string;
  projectId?: string;
  createdAt: number;
  updatedAt: number;
};

export type MemorySearchHit = {
  id: string;
  type: MemoryEntityType;
  title: string;
  body: string;
  score: number;
  source: "fts" | "vec" | "hybrid";
};

export type MemorySearchQuery = {
  text: string;
  types?: MemoryEntityType[];
  limit?: number;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};
