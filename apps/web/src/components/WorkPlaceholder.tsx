import { BriefcaseIcon, LoaderIcon, WrenchIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

import { SidebarInset } from "./ui/sidebar";
import { WorkspaceAtmosphere } from "./WorkspaceAtmosphere";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { isElectron } from "../env";
import {
  workhorseFetch,
  type MemoryHit,
  type McpToolDescriptor,
  type PendingPermissionPrompt,
} from "~/lib/workhorseApi";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

export function WorkPlaceholder() {
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [hits, setHits] = useState<MemoryHit[]>([]);
  const [tools, setTools] = useState<McpToolDescriptor[]>([]);
  const [toolArgs, setToolArgs] = useState("{}");
  const [selectedTool, setSelectedTool] = useState<string>("");
  const [pending, setPending] = useState<PendingPermissionPrompt[]>([]);
  const [lastResult, setLastResult] = useState<string>("");

  const refresh = useCallback(async () => {
    try {
      const [nextTools, nextPending] = await Promise.all([
        workhorseFetch<McpToolDescriptor[]>("/mcp/tools"),
        workhorseFetch<PendingPermissionPrompt[]>("/mcp/permissions/pending"),
      ]);
      setTools(nextTools);
      setPending(nextPending);
      if (!selectedTool && nextTools[0]) {
        setSelectedTool(`${nextTools[0].serverId}::${nextTools[0].toolName}`);
      }
    } catch {
      // Work surface is best-effort when server is offline.
    }
  }, [selectedTool]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const withBusy = async (fn: () => Promise<void>) => {
    setBusy(true);
    document.body.style.cursor = "wait";
    try {
      await fn();
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Work",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setBusy(false);
      document.body.style.cursor = "";
    }
  };

  return (
    <SidebarInset className="command-center-surface h-dvh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <WorkspaceAtmosphere />
        <header
          className={cn(
            "relative z-10 px-4 transition-[padding-left] duration-200 ease-linear motion-reduce:transition-none sm:px-6",
            isElectron ? "workspace-topbar drag-region" : "workspace-topbar",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
        >
          <span className="text-xs text-muted-foreground/60">Work</span>
        </header>
        <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 overflow-y-auto px-6 pb-16 pt-4">
          <div className="flex flex-col items-start gap-2">
            <div className="flex items-center gap-2 text-muted-foreground">
              <BriefcaseIcon className="size-4" />
              <h1 className="command-center-greeting text-3xl tracking-tight text-foreground">
                Work
              </h1>
            </div>
            <p className="max-w-xl text-sm text-muted-foreground">
              Memory search and MCP tool invoke via the Workhorse manager. Connect connectors in{" "}
              <Link to="/settings/integrations" className="underline-offset-2 hover:underline">
                Integrations
              </Link>
              .
            </p>
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Memory</h2>
            <div className="flex flex-wrap gap-2">
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search notes and decisions…"
                disabled={busy}
                className="min-w-[14rem] flex-1"
              />
              <Button
                size="sm"
                disabled={busy || !searchQuery.trim()}
                onClick={() =>
                  void withBusy(async () => {
                    const results = await workhorseFetch<MemoryHit[]>("/memory/search", {
                      method: "POST",
                      body: JSON.stringify({ text: searchQuery.trim(), limit: 20 }),
                    });
                    setHits(results);
                  })
                }
              >
                Search
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              {hits.map((hit) => (
                <div key={hit.id} className="rounded-md border border-border/60 px-3 py-2 text-sm">
                  <div className="font-medium">{hit.title}</div>
                  <p className="mt-1 line-clamp-3 text-muted-foreground">{hit.body}</p>
                </div>
              ))}
              {hits.length === 0 && (
                <p className="text-sm text-muted-foreground">No results yet.</p>
              )}
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <WrenchIcon className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-medium">MCP tools</h2>
            </div>
            {pending.length > 0 && (
              <div className="rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
                Permission requested — respond in Integrations or here:
                {pending.map((prompt) => (
                  <div key={prompt.id} className="mt-2 flex flex-wrap gap-1">
                    <span className="mr-2">
                      {prompt.serverId}/{prompt.toolName}
                    </span>
                    {(
                      [
                        ["allow-once", "Once"],
                        ["allow-session", "Session"],
                        ["allow-always", "Always"],
                        ["deny", "Deny"],
                      ] as const
                    ).map(([answer, label]) => (
                      <Button
                        key={answer}
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void withBusy(async () => {
                            await workhorseFetch("/mcp/permissions/respond", {
                              method: "POST",
                              body: JSON.stringify({ id: prompt.id, answer }),
                            });
                            await refresh();
                          })
                        }
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {tools.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No connected tools. Connect a connector in Integrations first.
              </p>
            ) : (
              <>
                <select
                  className="h-9 cursor-pointer rounded-md border border-border bg-background px-2 text-sm"
                  value={selectedTool}
                  onChange={(event) => setSelectedTool(event.target.value)}
                  disabled={busy}
                >
                  {tools.map((tool) => (
                    <option
                      key={`${tool.serverId}::${tool.toolName}`}
                      value={`${tool.serverId}::${tool.toolName}`}
                    >
                      {tool.serverId}/{tool.toolName} ({tool.risk})
                    </option>
                  ))}
                </select>
                <Textarea
                  value={toolArgs}
                  onChange={(event) => setToolArgs(event.target.value)}
                  rows={4}
                  disabled={busy}
                  className="font-mono text-xs"
                  placeholder='{"key":"value"}'
                />
                <Button
                  size="sm"
                  disabled={busy || !selectedTool}
                  onClick={() =>
                    void withBusy(async () => {
                      const [serverId, toolName] = selectedTool.split("::");
                      let args: Record<string, unknown> = {};
                      try {
                        args = JSON.parse(toolArgs || "{}") as Record<string, unknown>;
                      } catch {
                        throw new Error("Tool args must be valid JSON");
                      }
                      const result = await workhorseFetch<{
                        ok: boolean;
                        result?: unknown;
                        error?: string;
                        needsPermission?: boolean;
                      }>("/mcp/call", {
                        method: "POST",
                        body: JSON.stringify({
                          surface: "work",
                          serverId,
                          toolName,
                          args,
                        }),
                      });
                      if (!result.ok) {
                        if (result.needsPermission) {
                          await refresh();
                          throw new Error("Permission required — approve the pending prompt");
                        }
                        throw new Error(result.error ?? "Tool call failed");
                      }
                      setLastResult(JSON.stringify(result.result, null, 2));
                      await refresh();
                    })
                  }
                >
                  {busy ? <LoaderIcon className="size-3.5 animate-spin" /> : null}
                  Invoke tool
                </Button>
                {lastResult && (
                  <pre className="max-h-64 overflow-auto rounded-md border border-border/60 bg-muted/20 p-3 text-xs">
                    {lastResult}
                  </pre>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </SidebarInset>
  );
}
