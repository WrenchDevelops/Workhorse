import type {
  EnvironmentId,
  NotchSession,
  NotchSessionStatus,
  NotchSnapshot,
  OrchestrationShellSnapshot,
  OrchestrationThreadShell,
} from "@t3tools/contracts";

import { projectThreadAwareness, type AgentAwarenessPhase } from "./agentAwareness.ts";

const STATUS_BY_PHASE: Readonly<Record<AgentAwarenessPhase, NotchSessionStatus>> = {
  starting: "starting",
  running: "running",
  waiting_for_approval: "permission",
  waiting_for_input: "question",
  completed: "completed",
  failed: "failed",
  stale: "needs_attention",
};

function attentionForPhase(
  phase: AgentAwarenessPhase,
  activityText: string,
): NotchSession["attention"] {
  switch (phase) {
    case "waiting_for_approval":
      return { kind: "permission", summary: activityText };
    case "waiting_for_input":
      return { kind: "question", summary: activityText };
    case "failed":
      return { kind: "failure", summary: activityText };
    default:
      return undefined;
  }
}

function providerForThread(thread: OrchestrationThreadShell): string {
  return (
    thread.session?.providerInstanceId ??
    thread.session?.providerName ??
    thread.modelSelection.instanceId
  );
}

export function projectNotchSnapshot(input: {
  readonly environmentId: EnvironmentId;
  readonly snapshot: OrchestrationShellSnapshot;
}): NotchSnapshot {
  const projectById = new Map(input.snapshot.projects.map((project) => [project.id, project]));
  const sessions = input.snapshot.threads.flatMap((thread): ReadonlyArray<NotchSession> => {
    const project = projectById.get(thread.projectId);
    if (!project) return [];
    const awareness = projectThreadAwareness({
      environmentId: input.environmentId,
      project,
      thread,
    });
    if (awareness === null) return [];

    const activityText = awareness.detail ?? awareness.headline;
    const attention = attentionForPhase(awareness.phase, activityText);
    const completedAt = thread.latestTurn?.completedAt ?? undefined;
    return [
      {
        id: thread.id,
        environmentId: input.environmentId,
        provider: providerForThread(thread),
        model: thread.modelSelection.model,
        projectName: project.title,
        title: thread.title,
        activityText,
        status: STATUS_BY_PHASE[awareness.phase],
        startedAt: thread.latestTurn?.startedAt ?? thread.latestTurn?.requestedAt,
        updatedAt: thread.updatedAt,
        ...(completedAt === undefined || completedAt === null ? {} : { completedAt }),
        unread: attention !== undefined || awareness.phase === "completed",
        ...(attention === undefined ? {} : { attention }),
        deepLink: awareness.deepLink,
      },
    ];
  });

  return {
    version: 1,
    sequence: input.snapshot.snapshotSequence,
    sessions: sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    updatedAt: input.snapshot.updatedAt,
  };
}
