import type { WorkhorseProcesses } from "../platform/types.ts";
import type { WorkAgentRuntime } from "./types.ts";

export type AgentRuntimeRequest = {
  runtime: WorkAgentRuntime;
  prompt: string;
  cwd?: string;
  signal: AbortSignal;
  allowChanges: boolean;
};

export interface AgentRuntime {
  run(request: AgentRuntimeRequest): Promise<{ text: string }>;
}

function extractCodexText(output: string): string {
  let latest = "";
  for (const line of output.split(/\r?\n/)) {
    try {
      const event = JSON.parse(line) as {
        type?: string;
        item?: { type?: string; text?: string };
      };
      if (event.item?.type === "agent_message" && event.item.text) latest = event.item.text;
    } catch {
      // Codex JSONL may contain non-event diagnostics; keep scanning.
    }
  }
  return latest || output.trim();
}

function extractClaudeText(output: string): string {
  try {
    const event = JSON.parse(output) as { result?: string };
    return event.result?.trim() || output.trim();
  } catch {
    return output.trim();
  }
}

export class SubscriptionCliRuntime implements AgentRuntime {
  private readonly processes: WorkhorseProcesses;

  constructor(processes: WorkhorseProcesses) {
    this.processes = processes;
  }

  async run(request: AgentRuntimeRequest): Promise<{ text: string }> {
    const isCodex = request.runtime === "codex";
    const result = await this.processes.run(
      isCodex ? "codex" : "claude",
      isCodex
        ? [
            "exec",
            "--json",
            "--sandbox",
            request.allowChanges ? "workspace-write" : "read-only",
            "--skip-git-repo-check",
            "-",
          ]
        : [
            "-p",
            "--output-format",
            "json",
            "--permission-mode",
            request.allowChanges ? "acceptEdits" : "plan",
          ],
      {
        ...(request.cwd ? { cwd: request.cwd } : {}),
        stdin: request.prompt,
        signal: request.signal,
      },
    );
    if (request.signal.aborted) throw new Error("Agent cancelled");
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim() || result.stdout.trim() || "runtime exited unexpectedly";
      throw new Error(`${request.runtime} runtime failed: ${detail}`);
    }
    const text = isCodex ? extractCodexText(result.stdout) : extractClaudeText(result.stdout);
    if (!text) throw new Error(`${request.runtime} runtime returned no output`);
    return { text };
  }
}
