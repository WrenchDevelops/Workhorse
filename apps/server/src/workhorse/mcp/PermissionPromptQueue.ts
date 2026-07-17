// @effect-diagnostics globalDate:off globalTimers:off
import type { PermissionPromptHandler } from "./McpManager.ts";

export type PendingPermissionPrompt = {
  id: string;
  serverId: string;
  toolName: string;
  risk: "low" | "high";
  createdAt: number;
};

type PromptAnswer = "allow-once" | "allow-session" | "allow-always" | "deny";

type Waiter = {
  prompt: PendingPermissionPrompt;
  resolve: (answer: PromptAnswer) => void;
};

/**
 * Bridges MCP permission asks to the web UI over HTTP.
 * callTool awaits until the UI POSTs a response (or the prompt times out → deny).
 */
export class PermissionPromptQueue {
  private waiters = new Map<string, Waiter>();
  private seq = 0;
  private readonly timeoutMs: number;

  constructor(timeoutMs = 120_000) {
    this.timeoutMs = timeoutMs;
  }

  listPending(): PendingPermissionPrompt[] {
    return [...this.waiters.values()].map((w) => w.prompt);
  }

  createHandler(): PermissionPromptHandler {
    return (input) =>
      new Promise<PromptAnswer>((resolve) => {
        const id = `perm-${++this.seq}-${Date.now()}`;
        const prompt: PendingPermissionPrompt = {
          id,
          serverId: input.serverId,
          toolName: input.toolName,
          risk: input.risk,
          createdAt: Date.now(),
        };
        const timer = setTimeout(() => {
          if (!this.waiters.has(id)) return;
          this.waiters.delete(id);
          resolve("deny");
        }, this.timeoutMs);

        this.waiters.set(id, {
          prompt,
          resolve: (answer) => {
            clearTimeout(timer);
            resolve(answer);
          },
        });
      });
  }

  respond(id: string, answer: PromptAnswer): { ok: boolean; error?: string } {
    const waiter = this.waiters.get(id);
    if (!waiter) return { ok: false, error: "Unknown or expired permission prompt" };
    this.waiters.delete(id);
    waiter.resolve(answer);
    return { ok: true };
  }
}
