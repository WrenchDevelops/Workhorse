// @effect-diagnostics globalDate:off
import { randomUUID } from "node:crypto";

import type { WorkhorsePlatform } from "../platform/types.ts";
import type { AgentRuntime } from "./runtime.ts";
import { WorkAgentStore } from "./WorkAgentStore.ts";
import type {
  WorkAgentRuntime,
  WorkAgentState,
  WorkApproval,
  WorkAutomation,
  WorkDashboard,
  WorkTask,
} from "./types.ts";

const EXTERNAL_ACTION =
  /\b(send|post|publish|delete|remove|purchase|buy|pay|invite|create\s+(?:an?\s+)?(?:event|account)|modify\s+account)\b/i;
const FILE_WRITE = /\b(write|edit|rename|move|overwrite|save)\b.{0,30}\b(file|folder|document)\b/i;
const AUTOMATION =
  /\b(every|daily|weekly|monthly|each\s+(?:morning|day|week)|automate|recurring)\b/i;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function now(): number {
  return Date.now();
}

function titleFor(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  return cleaned.length > 72 ? `${cleaned.slice(0, 69)}…` : cleaned;
}

function approvalKind(prompt: string): WorkApproval["kind"] | undefined {
  if (/\b(purchase|buy|pay|spend)\b/i.test(prompt)) return "purchase";
  if (/\b(account|password|permission|member|invite)\b/i.test(prompt)) return "account_change";
  if (FILE_WRITE.test(prompt)) return "file_write";
  return EXTERNAL_ACTION.test(prompt) ? "external_action" : undefined;
}

function automationSchedule(
  prompt: string,
  from = new Date(),
): { label: string; nextRunAt: number } {
  const next = new Date(from);
  next.setSeconds(0, 0);
  const weekday = WEEKDAYS.findIndex((day) => new RegExp(`\\b${day}\\b`, "i").test(prompt));
  if (weekday >= 0 || /\bweekly\b|\bevery week\b/i.test(prompt)) {
    const target = weekday >= 0 ? weekday : next.getDay();
    let days = (target - next.getDay() + 7) % 7;
    if (days === 0) days = 7;
    next.setDate(next.getDate() + days);
    next.setHours(9, 0, 0, 0);
    return { label: `Weekly on ${WEEKDAYS[target]} at 9:00 AM`, nextRunAt: next.getTime() };
  }
  if (/\bmonthly\b|\bevery month\b/i.test(prompt)) {
    next.setMonth(next.getMonth() + 1, 1);
    next.setHours(9, 0, 0, 0);
    return { label: "Monthly on day 1 at 9:00 AM", nextRunAt: next.getTime() };
  }
  if (/\bhourly\b|\bevery hour\b/i.test(prompt)) {
    next.setHours(next.getHours() + 1, 0, 0, 0);
    return { label: "Hourly", nextRunAt: next.getTime() };
  }
  next.setDate(next.getDate() + 1);
  next.setHours(/\bmorning\b/i.test(prompt) ? 8 : 9, 0, 0, 0);
  return {
    label: /\bmorning\b/i.test(prompt) ? "Daily at 8:00 AM" : "Daily at 9:00 AM",
    nextRunAt: next.getTime(),
  };
}

export class WorkAgentEngine {
  private readonly running = new Map<string, AbortController>();
  private readonly store: WorkAgentStore;
  private readonly runtime: AgentRuntime;
  private readonly platform: WorkhorsePlatform;

  constructor(store: WorkAgentStore, runtime: AgentRuntime, platform: WorkhorsePlatform) {
    this.store = store;
    this.runtime = runtime;
    this.platform = platform;
  }

  dashboard(): WorkDashboard {
    const state = this.store.snapshot();
    const startOfToday = new Date().setHours(0, 0, 0, 0);
    return {
      ...state,
      platform: this.platform.kind,
      counts: {
        active: state.runs.filter((run) => run.status === "queued" || run.status === "running")
          .length,
        pendingApprovals: state.approvals.filter((approval) => approval.status === "pending")
          .length,
        todayTasks: state.tasks.filter(
          (task) => task.createdAt >= startOfToday && task.status !== "archived",
        ).length,
        automations: state.automations.filter((automation) => automation.enabled).length,
      },
    };
  }

  dispatch(input: { prompt: string; runtime?: WorkAgentRuntime; integrations?: string[] }): {
    kind: "run" | "approval" | "automation";
    id: string;
  } {
    const prompt = input.prompt.trim();
    if (!prompt) throw new Error("A work request is required");
    const runtime = input.runtime ?? this.store.snapshot().settings.defaultRuntime;
    if (AUTOMATION.test(prompt))
      return this.createAutomationFromPrompt(prompt, runtime, input.integrations ?? []);

    return this.createRun(prompt, runtime, input.integrations ?? [], "user");
  }

  private createRun(
    prompt: string,
    runtime: WorkAgentRuntime,
    integrations: string[],
    source: WorkTask["source"],
  ): { kind: "run" | "approval"; id: string } {
    const timestamp = now();
    const runId = randomUUID();
    const taskId = randomUUID();
    const kind = approvalKind(prompt);
    const task: WorkTask = {
      id: taskId,
      title: titleFor(prompt),
      description: prompt,
      status: kind ? "todo" : "in_progress",
      source,
      runId,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const approval: WorkApproval | undefined = kind
      ? {
          id: randomUUID(),
          runId,
          kind,
          title: titleFor(prompt),
          summary: `This request can change external state. Review it before ${runtime} continues.`,
          status: "pending",
          createdAt: timestamp,
        }
      : undefined;
    this.store.update((state) => {
      state.tasks.unshift(task);
      state.runs.unshift({
        id: runId,
        taskId,
        title: task.title,
        prompt,
        runtime,
        status: approval ? "awaiting_approval" : "queued",
        integrations,
        startedAt: timestamp,
        timeline: [
          { id: randomUUID(), kind: "planning", label: "Request classified", createdAt: timestamp },
          ...(approval
            ? [
                {
                  id: randomUUID(),
                  kind: "approval" as const,
                  label: "Approval required",
                  detail: approval.summary,
                  createdAt: timestamp,
                },
              ]
            : []),
        ],
      });
      if (approval) state.approvals.unshift(approval);
    });
    if (approval) return { kind: "approval", id: approval.id };
    void this.execute(runId);
    return { kind: "run", id: runId };
  }

  decideApproval(id: string, decision: "approve" | "reject"): boolean {
    const state = this.store.snapshot();
    const approval = state.approvals.find(
      (candidate) => candidate.id === id && candidate.status === "pending",
    );
    if (!approval) return false;
    this.store.update((draft) => {
      const target = draft.approvals.find((candidate) => candidate.id === id)!;
      target.status = decision === "approve" ? "approved" : "rejected";
      target.decidedAt = now();
      const run = draft.runs.find((candidate) => candidate.id === target.runId);
      const task = run ? draft.tasks.find((candidate) => candidate.id === run.taskId) : undefined;
      if (run) {
        run.timeline.push({
          id: randomUUID(),
          kind: "approval",
          label: decision === "approve" ? "Approved by user" : "Rejected by user",
          createdAt: now(),
        });
        run.status = decision === "approve" ? "queued" : "cancelled";
        if (decision === "reject") run.completedAt = now();
      }
      if (task) {
        task.status = decision === "approve" ? "in_progress" : "archived";
        task.updatedAt = now();
      }
    });
    if (decision === "approve") void this.execute(approval.runId);
    return true;
  }

  cancel(runId: string): boolean {
    const run = this.store.snapshot().runs.find((candidate) => candidate.id === runId);
    if (!run || ["completed", "failed", "cancelled"].includes(run.status)) return false;
    this.running.get(runId)?.abort();
    this.store.update((state) => {
      const target = state.runs.find((candidate) => candidate.id === runId)!;
      target.status = "cancelled";
      target.completedAt = now();
      target.timeline.push({
        id: randomUUID(),
        kind: "status",
        label: "Cancelled",
        createdAt: now(),
      });
      const task = state.tasks.find((candidate) => candidate.id === target.taskId);
      if (task) task.status = "todo";
    });
    return true;
  }

  updateTask(
    id: string,
    patch: Partial<Pick<WorkTask, "status" | "title" | "scheduledFor">>,
  ): boolean {
    if (!this.store.snapshot().tasks.some((task) => task.id === id)) return false;
    this.store.update((state) => {
      const task = state.tasks.find((candidate) => candidate.id === id)!;
      Object.assign(task, patch, { updatedAt: now() });
    });
    return true;
  }

  createTask(input: { title: string; description?: string; scheduledFor?: number }): WorkTask {
    const timestamp = now();
    const task: WorkTask = {
      id: randomUUID(),
      title: titleFor(input.title),
      description: input.description?.trim() || input.title.trim(),
      status: "todo",
      source: "user",
      ...(input.scheduledFor !== undefined ? { scheduledFor: input.scheduledFor } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.store.update((state) => state.tasks.unshift(task));
    return task;
  }

  setAutomationEnabled(id: string, enabled: boolean): boolean {
    if (!this.store.snapshot().automations.some((automation) => automation.id === id)) return false;
    this.store.update((state) => {
      state.automations.find((automation) => automation.id === id)!.enabled = enabled;
    });
    return true;
  }

  tickAutomations(at = now()): number {
    const due = this.store
      .snapshot()
      .automations.filter(
        (automation) =>
          automation.enabled && automation.nextRunAt !== undefined && automation.nextRunAt <= at,
      );
    for (const automation of due) {
      const next = automationSchedule(automation.prompt, new Date(at));
      this.store.update((state) => {
        const target = state.automations.find((candidate) => candidate.id === automation.id)!;
        target.lastRunAt = at;
        target.nextRunAt = next.nextRunAt;
        target.schedule = next.label;
      });
      this.createRun(automation.prompt, automation.runtime, automation.integrations, "automation");
    }
    return due.length;
  }

  updateSettings(patch: { defaultRuntime?: WorkAgentRuntime; workspace?: string }): WorkAgentState {
    return this.store.update((state) => Object.assign(state.settings, patch));
  }

  private createAutomationFromPrompt(
    prompt: string,
    runtime: WorkAgentRuntime,
    integrations: string[],
  ): { kind: "automation"; id: string } {
    const schedule = automationSchedule(prompt);
    const automation: WorkAutomation = {
      id: randomUUID(),
      name: titleFor(prompt),
      prompt,
      schedule: schedule.label,
      enabled: true,
      runtime,
      integrations,
      nextRunAt: schedule.nextRunAt,
      createdAt: now(),
    };
    this.store.update((state) => state.automations.unshift(automation));
    return { kind: "automation", id: automation.id };
  }

  private async execute(runId: string): Promise<void> {
    if (this.running.has(runId)) return;
    const controller = new AbortController();
    this.running.set(runId, controller);
    const run = this.store.snapshot().runs.find((candidate) => candidate.id === runId);
    if (!run) return;
    this.store.update((state) => {
      const target = state.runs.find((candidate) => candidate.id === runId)!;
      target.status = "running";
      target.timeline.push({
        id: randomUUID(),
        kind: "status",
        label: `Running with ${target.runtime}`,
        createdAt: now(),
      });
    });
    try {
      const allowChanges = this.store
        .snapshot()
        .approvals.some((approval) => approval.runId === runId && approval.status === "approved");
      const result = await this.runtime.run({
        runtime: run.runtime,
        prompt: `You are a Workhorse execution worker. Complete this single task and return a concise result. Do not perform any additional external action beyond what the user explicitly requested.\n\nTask: ${run.prompt}`,
        ...(this.store.snapshot().settings.workspace
          ? { cwd: this.store.snapshot().settings.workspace }
          : {}),
        signal: controller.signal,
        allowChanges,
      });
      if (controller.signal.aborted) return;
      this.store.update((state) => {
        const target = state.runs.find((candidate) => candidate.id === runId)!;
        target.status = "completed";
        target.result = result.text;
        target.completedAt = now();
        target.timeline.push({
          id: randomUUID(),
          kind: "output",
          label: "Result ready",
          detail: result.text,
          createdAt: now(),
        });
        const task = state.tasks.find((candidate) => candidate.id === target.taskId);
        if (task) {
          task.status = "completed";
          task.updatedAt = now();
        }
      });
      await this.platform.notifications.notify("Workhorse task complete", run.title);
    } catch (error) {
      if (controller.signal.aborted) return;
      this.store.update((state) => {
        const target = state.runs.find((candidate) => candidate.id === runId)!;
        target.status = "failed";
        target.error = error instanceof Error ? error.message : String(error);
        target.completedAt = now();
        target.timeline.push({
          id: randomUUID(),
          kind: "error",
          label: "Execution failed",
          detail: target.error,
          createdAt: now(),
        });
        const task = state.tasks.find((candidate) => candidate.id === target.taskId);
        if (task) task.status = "todo";
      });
    } finally {
      this.running.delete(runId);
    }
  }
}
