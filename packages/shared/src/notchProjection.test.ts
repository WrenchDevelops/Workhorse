import type { EnvironmentId, OrchestrationShellSnapshot } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import { projectNotchSnapshot } from "./notchProjection.ts";

const snapshot = {
  snapshotSequence: 42,
  projects: [
    {
      id: "project-1",
      title: "HeadHunt API",
      workspaceRoot: "C:/Projects/HeadHunt",
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-07-11T10:00:00.000Z",
      updatedAt: "2026-07-11T10:00:00.000Z",
    },
  ],
  threads: [
    {
      id: "thread-1",
      projectId: "project-1",
      title: "Fix authentication",
      modelSelection: { instanceId: "codex", model: "gpt-5" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      latestTurn: {
        turnId: "turn-1",
        state: "running",
        requestedAt: "2026-07-11T10:00:01.000Z",
        startedAt: "2026-07-11T10:00:02.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      createdAt: "2026-07-11T10:00:00.000Z",
      updatedAt: "2026-07-11T10:00:03.000Z",
      archivedAt: null,
      session: {
        threadId: "thread-1",
        status: "running",
        providerName: "Codex",
        providerInstanceId: "codex",
        runtimeMode: "full-access",
        activeTurnId: "turn-1",
        lastError: null,
        updatedAt: "2026-07-11T10:00:03.000Z",
      },
      latestUserMessageAt: "2026-07-11T10:00:01.000Z",
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      hasActionableProposedPlan: false,
    },
  ],
  updatedAt: "2026-07-11T10:00:03.000Z",
} as unknown as OrchestrationShellSnapshot;

describe("projectNotchSnapshot", () => {
  it("projects only T3 Code-owned session data", () => {
    const projected = projectNotchSnapshot({
      environmentId: "primary" as EnvironmentId,
      snapshot,
    });

    expect(projected.sequence).toBe(42);
    expect(projected.sessions).toEqual([
      expect.objectContaining({
        id: "thread-1",
        provider: "codex",
        projectName: "HeadHunt API",
        title: "Fix authentication",
        status: "running",
        deepLink: "/threads/primary/thread-1",
      }),
    ]);
  });

  it("surfaces pending approval through the shared T3 projection", () => {
    const approvalSnapshot = {
      ...snapshot,
      threads: [{ ...snapshot.threads[0]!, hasPendingApprovals: true }],
    } as unknown as OrchestrationShellSnapshot;
    const [session] = projectNotchSnapshot({
      environmentId: "primary" as EnvironmentId,
      snapshot: approvalSnapshot,
    }).sessions;

    expect(session?.status).toBe("permission");
    expect(session?.attention?.kind).toBe("permission");
  });
});
