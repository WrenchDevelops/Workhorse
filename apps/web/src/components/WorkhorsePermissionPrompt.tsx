import { useEffect, useRef } from "react";

import { Button } from "./ui/button";
import { toastManager } from "./ui/toast";
import {
  workhorseFetch,
  type PendingPermissionPrompt,
} from "~/lib/workhorseApi";

/**
 * Polls pending MCP permission prompts and surfaces a toast with allow/deny actions.
 */
export function WorkhorsePermissionPrompt() {
  const shown = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      try {
        const pending = await workhorseFetch<PendingPermissionPrompt[]>(
          "/mcp/permissions/pending",
        );
        if (cancelled) return;
        for (const prompt of pending) {
          if (shown.current.has(prompt.id)) continue;
          shown.current.add(prompt.id);
          toastManager.add({
            type: "default",
            title: "MCP permission",
            description: `${prompt.serverId}/${prompt.toolName} (${prompt.risk} risk)`,
            actionProps: {
              children: (
                <span className="flex gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void workhorseFetch("/mcp/permissions/respond", {
                        method: "POST",
                        body: JSON.stringify({ id: prompt.id, answer: "allow-once" }),
                      });
                    }}
                  >
                    Once
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void workhorseFetch("/mcp/permissions/respond", {
                        method: "POST",
                        body: JSON.stringify({ id: prompt.id, answer: "allow-always" }),
                      });
                    }}
                  >
                    Always
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      void workhorseFetch("/mcp/permissions/respond", {
                        method: "POST",
                        body: JSON.stringify({ id: prompt.id, answer: "deny" }),
                      });
                    }}
                  >
                    Deny
                  </Button>
                </span>
              ),
            },
          });
        }
      } catch {
        // Server may be offline during boot.
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
