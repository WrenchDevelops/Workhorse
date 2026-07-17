// @effect-diagnostics globalDate:off
import { describe, expect, it, vi } from "@effect/vitest";

import type { WorkhorseFiles, WorkhorsePlatform } from "../platform/types.ts";
import type { AgentRuntime, AgentRuntimeRequest } from "./runtime.ts";
import { WorkAgentEngine } from "./WorkAgentEngine.ts";
import { WorkAgentStore } from "./WorkAgentStore.ts";

class MemoryFiles implements WorkhorseFiles {
  private value: unknown;

  readJson<T>(_filePath: string, fallback: T): T {
    return (this.value === undefined ? fallback : structuredClone(this.value)) as T;
  }

  writeJsonAtomic(_filePath: string, value: unknown): void {
    this.value = structuredClone(value);
  }
}

const platform: WorkhorsePlatform = {
  kind: "windows",
  files: new MemoryFiles(),
  notifications: { notify: async () => undefined },
  calendar: { available: false },
  processes: {
    run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
  },
};

function engineWith(runtime: AgentRuntime): WorkAgentEngine {
  const files = new MemoryFiles();
  return new WorkAgentEngine(new WorkAgentStore("memory.json", files), runtime, {
    ...platform,
    files,
  });
}

describe("WorkAgentEngine", () => {
  it("runs safe work through the selected execution runtime", async () => {
    const requests: AgentRuntimeRequest[] = [];
    const engine = engineWith({
      run: async (request) => {
        requests.push(request);
        return { text: "Finished research" };
      },
    });

    const dispatched = engine.dispatch({ prompt: "Research the release notes", runtime: "codex" });
    expect(dispatched.kind).toBe("run");
    await vi.waitFor(() => expect(engine.dashboard().runs[0]?.status).toBe("completed"));
    expect(requests[0]?.runtime).toBe("codex");
    expect(engine.dashboard().runs[0]?.result).toBe("Finished research");
    expect(engine.dashboard().tasks[0]?.status).toBe("completed");
  });

  it("stages external actions until the user approves", async () => {
    const run = vi.fn(async () => ({ text: "Email sent" }));
    const engine = engineWith({ run });

    const dispatched = engine.dispatch({ prompt: "Send the report by email" });
    expect(dispatched.kind).toBe("approval");
    expect(engine.dashboard().runs[0]?.status).toBe("awaiting_approval");
    expect(run).not.toHaveBeenCalled();

    expect(engine.decideApproval(dispatched.id, "approve")).toBe(true);
    await vi.waitFor(() => expect(engine.dashboard().runs[0]?.status).toBe("completed"));
    expect(run).toHaveBeenCalledOnce();
  });

  it("captures recurring requests as disabled-safe automation definitions", () => {
    const engine = engineWith({ run: async () => ({ text: "unused" }) });

    const dispatched = engine.dispatch({ prompt: "Every Friday generate a weekly report" });

    expect(dispatched.kind).toBe("automation");
    expect(engine.dashboard().automations[0]).toMatchObject({
      enabled: true,
      runtime: "codex",
    });
    expect(engine.dashboard().runs).toHaveLength(0);
    expect(engine.dashboard().automations[0]?.nextRunAt).toBeGreaterThan(Date.now());
  });

  it("runs due automations through the normal worker path", async () => {
    const run = vi.fn(async () => ({ text: "Brief ready" }));
    const engine = engineWith({ run });
    engine.dispatch({ prompt: "Every morning summarize my priorities" });
    const scheduled = engine.dashboard().automations[0]!.nextRunAt!;

    expect(engine.tickAutomations(scheduled)).toBe(1);
    await vi.waitFor(() => expect(engine.dashboard().runs[0]?.status).toBe("completed"));
    expect(engine.dashboard().tasks[0]?.source).toBe("automation");
    expect(run).toHaveBeenCalledOnce();
  });

  it("creates manual tasks without starting an agent", () => {
    const run = vi.fn(async () => ({ text: "unused" }));
    const engine = engineWith({ run });

    const task = engine.createTask({ title: "Review the launch checklist" });

    expect(task).toMatchObject({ status: "todo", source: "user" });
    expect(engine.dashboard().tasks[0]?.title).toBe("Review the launch checklist");
    expect(engine.dashboard().runs).toHaveLength(0);
    expect(run).not.toHaveBeenCalled();
  });
});
