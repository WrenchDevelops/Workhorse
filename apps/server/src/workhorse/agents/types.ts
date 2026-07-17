export type WorkAgentRuntime = "codex" | "claude";
export type WorkRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";
export type WorkTaskStatus = "todo" | "in_progress" | "completed" | "archived";

export type WorkTimelineEvent = {
  id: string;
  kind: "planning" | "status" | "tool" | "output" | "error" | "approval";
  label: string;
  detail?: string;
  createdAt: number;
};

export type WorkAgentRun = {
  id: string;
  taskId: string;
  title: string;
  prompt: string;
  runtime: WorkAgentRuntime;
  status: WorkRunStatus;
  integrations: string[];
  timeline: WorkTimelineEvent[];
  result?: string;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
  startedAt: number;
  completedAt?: number;
};

export type WorkTask = {
  id: string;
  title: string;
  description: string;
  status: WorkTaskStatus;
  source: "user" | "agent" | "automation";
  runId?: string;
  scheduledFor?: number;
  createdAt: number;
  updatedAt: number;
};

export type WorkApproval = {
  id: string;
  runId: string;
  kind: "external_action" | "file_write" | "account_change" | "purchase";
  title: string;
  summary: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  decidedAt?: number;
};

export type WorkAutomation = {
  id: string;
  name: string;
  prompt: string;
  schedule: string;
  enabled: boolean;
  runtime: WorkAgentRuntime;
  integrations: string[];
  nextRunAt?: number;
  lastRunAt?: number;
  createdAt: number;
};

export type WorkAgentSettings = {
  defaultRuntime: WorkAgentRuntime;
  workspace?: string;
};

export type WorkAgentState = {
  version: 1;
  runs: WorkAgentRun[];
  tasks: WorkTask[];
  approvals: WorkApproval[];
  automations: WorkAutomation[];
  settings: WorkAgentSettings;
};

export type WorkDashboard = WorkAgentState & {
  platform: "windows" | "macos" | "linux";
  counts: { active: number; pendingApprovals: number; todayTasks: number; automations: number };
};
