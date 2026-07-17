import {
  ArrowRightIcon,
  BotIcon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  ChevronDownIcon,
  CircleIcon,
  Clock3Icon,
  InboxIcon,
  LoaderCircleIcon,
  MailIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SquareIcon,
  ZapIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";

import { isElectron } from "../../env";
import { workhorseFetch, type WorkDashboard } from "../../lib/workhorseApi";
import { cn } from "../../lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { WorkspaceAtmosphere } from "../WorkspaceAtmosphere";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { FinanceWorkspace } from "./FinanceWorkspace";

export type WorkView =
  | "today"
  | "agents"
  | "tasks"
  | "approvals"
  | "automations"
  | "finance"
  | "archive";

const EMPTY: WorkDashboard = {
  platform: "windows",
  counts: { active: 0, pendingApprovals: 0, todayTasks: 0, automations: 0 },
  settings: { defaultRuntime: "codex" },
  runs: [],
  tasks: [],
  approvals: [],
  automations: [],
};

const VIEW_COPY: Record<
  Exclude<WorkView, "today" | "finance">,
  { title: string; description: string }
> = {
  agents: { title: "Agents", description: "Follow active work and review completed agent jobs." },
  tasks: { title: "Tasks", description: "Manage manual, scheduled, and agent-created work." },
  approvals: {
    title: "Approvals",
    description: "Review actions before Workhorse changes external state.",
  },
  automations: {
    title: "Automations",
    description: "Create and manage recurring background work.",
  },
  archive: { title: "Archive", description: "Review completed and archived Work content." },
};

function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

function DashboardCard({
  icon: Icon,
  title,
  action,
  children,
  footer,
}: {
  icon: typeof BotIcon;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="work-dashboard-card flex min-h-56 flex-col overflow-hidden rounded-xl border border-border/50 bg-card/30">
      <header className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-medium text-foreground/90">{title}</h2>
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1 px-3 pb-3">{children}</div>
      {footer ? <footer className="border-t border-border/40 px-4 py-2.5">{footer}</footer> : null}
    </section>
  );
}

function EmptyCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed border-border/50 px-4 text-center text-sm text-muted-foreground/80">
      {children}
    </div>
  );
}

export function WorkAgentCommandCenter({ view = "today" }: { view?: WorkView }) {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(EMPTY);
  const [prompt, setPrompt] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [automationPrompt, setAutomationPrompt] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDashboard(await workhorseFetch<WorkDashboard>("/agents/dashboard"));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (composerOpen) composerRef.current?.focus();
  }, [composerOpen]);

  const mutate = async (path: string, body: unknown) => {
    setBusy(true);
    try {
      await workhorseFetch(path, { method: "POST", body: JSON.stringify(body) });
      await refresh();
      return true;
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Work",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const delegate = async (request: string) => {
    if (!request.trim()) return;
    if (
      await mutate("/agents/dispatch", {
        prompt: request.trim(),
        runtime: dashboard.settings.defaultRuntime,
      })
    ) {
      setPrompt("");
      setComposerOpen(false);
    }
  };

  return (
    <SidebarInset className="command-center-surface h-dvh min-h-0 overflow-hidden bg-background text-foreground">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <WorkspaceAtmosphere />
        <header
          className={cn(
            "relative z-10 flex items-center justify-between px-4 transition-[padding-left] duration-200 sm:px-6",
            isElectron ? "workspace-topbar drag-region" : "workspace-topbar",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
        >
          <span className="text-xs text-muted-foreground/60">Work</span>
          <span className="text-[11px] text-muted-foreground/55">
            {offline ? "Agent service offline" : `${dashboard.counts.active} active`}
          </span>
        </header>
        <main className="relative z-10 mx-auto w-full max-w-[1040px] flex-1 overflow-y-auto px-5 pb-20 pt-5 sm:px-8">
          {view === "finance" ? (
            <FinanceWorkspace />
          ) : view === "today" ? (
            <TodayView
              dashboard={dashboard}
              busy={busy}
              composerOpen={composerOpen}
              prompt={prompt}
              composerRef={composerRef}
              setPrompt={setPrompt}
              setComposerOpen={setComposerOpen}
              delegate={delegate}
              navigate={(to) => void navigate({ to })}
            />
          ) : (
            <div className="flex flex-col gap-7">
              <div>
                <h1 className="text-3xl font-semibold tracking-[-0.035em]">
                  {VIEW_COPY[view].title}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">{VIEW_COPY[view].description}</p>
              </div>
              {view === "agents" ? (
                <AgentsView dashboard={dashboard} busy={busy} mutate={mutate} />
              ) : null}
              {view === "tasks" ? (
                <TasksView
                  dashboard={dashboard}
                  busy={busy}
                  taskTitle={taskTitle}
                  setTaskTitle={setTaskTitle}
                  mutate={mutate}
                />
              ) : null}
              {view === "approvals" ? (
                <ApprovalsView dashboard={dashboard} busy={busy} mutate={mutate} />
              ) : null}
              {view === "automations" ? (
                <AutomationsView
                  dashboard={dashboard}
                  busy={busy}
                  prompt={automationPrompt}
                  setPrompt={setAutomationPrompt}
                  mutate={mutate}
                />
              ) : null}
              {view === "archive" ? <ArchiveView dashboard={dashboard} /> : null}
            </div>
          )}
        </main>
      </div>
    </SidebarInset>
  );
}

function TodayView(props: {
  dashboard: WorkDashboard;
  busy: boolean;
  composerOpen: boolean;
  prompt: string;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  setPrompt: (value: string) => void;
  setComposerOpen: (value: boolean) => void;
  delegate: (request: string) => Promise<void>;
  navigate: (to: "/work/tasks" | "/work/agents" | "/work/approvals" | "/work/automations") => void;
}) {
  const activeRuns = props.dashboard.runs.filter(
    (run) => run.status === "running" || run.status === "queued",
  );
  const approvals = props.dashboard.approvals.filter((approval) => approval.status === "pending");
  const tasks = props.dashboard.tasks.filter(
    (task) => task.status !== "archived" && task.status !== "completed",
  );
  const automations = props.dashboard.automations.filter((automation) => automation.enabled);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-foreground/90">Today</h1>
          <p className="mt-1 text-sm text-muted-foreground">What&apos;s on your plate.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <QuickAction
            icon={CalendarDaysIcon}
            label="Daily Brief"
            onClick={() =>
              void props.delegate("Create my daily brief from today's tasks and priorities")
            }
          />
          <QuickAction
            icon={CheckCircle2Icon}
            label="Review Tasks"
            onClick={() => props.navigate("/work/tasks")}
          />
          <QuickAction
            icon={MailIcon}
            label="Check Email"
            onClick={() =>
              void props.delegate("Check my unread email and summarize what needs attention")
            }
          />
          <QuickAction
            icon={SearchIcon}
            label="Ask anything"
            onClick={() => props.setComposerOpen(true)}
          />
        </div>
      </section>

      {props.composerOpen ? (
        <section className="rounded-xl border border-border/50 bg-card/40 p-3">
          <Textarea
            ref={props.composerRef}
            value={props.prompt}
            onChange={(event) => props.setPrompt(event.target.value)}
            placeholder="What should Workhorse take care of?"
            className="min-h-20 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          <div className="flex justify-end gap-2 border-t border-border/40 pt-3">
            <Button size="sm" variant="ghost" onClick={() => props.setComposerOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={props.busy || !props.prompt.trim()}
              onClick={() => void props.delegate(props.prompt)}
            >
              {props.busy ? <LoaderCircleIcon className="animate-spin" /> : <SparklesIcon />}
              Delegate
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <DashboardCard
          icon={CalendarDaysIcon}
          title="Tasks"
          action={<CardLink label="View all" onClick={() => props.navigate("/work/tasks")} />}
          footer={
            <FooterLink label="See all tasks" onClick={() => props.navigate("/work/tasks")} />
          }
        >
          {tasks.length === 0 ? (
            <EmptyCard>No tasks for today.</EmptyCard>
          ) : (
            <div className="divide-y divide-border/40 rounded-lg border border-border/40">
              {tasks.slice(0, 3).map((task) => (
                <div
                  key={task.id}
                  className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="size-1.5 rounded-full bg-muted-foreground/50" />
                    {task.scheduledFor
                      ? new Date(task.scheduledFor).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "Today"}
                  </div>
                  <div>
                    <div className="truncate text-sm">{task.title}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground/80">
                      {task.source} task
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          icon={BotIcon}
          title="Agents"
          action={<CardLink label="View all" onClick={() => props.navigate("/work/agents")} />}
          footer={<FooterLink label="Open agents" onClick={() => props.navigate("/work/agents")} />}
        >
          {activeRuns.length === 0 ? (
            <EmptyCard>No agents running.</EmptyCard>
          ) : (
            <div className="rounded-lg border border-border/40 p-3">
              <div className="flex items-center gap-3">
                <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{activeRuns[0]!.title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    Agent · {activeRuns[0]!.runtime}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Working</span>
              </div>
              <div className="mt-4 h-1 overflow-hidden rounded-full bg-muted/80">
                <div className="h-full w-2/3 rounded-full bg-muted-foreground/40" />
              </div>
              <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">
                {activeRuns[0]!.timeline.at(-1)?.label ?? "Preparing the next step"}
              </p>
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          icon={ShieldCheckIcon}
          title="Approvals"
          action={<CardLink label="View all" onClick={() => props.navigate("/work/approvals")} />}
          footer={
            <FooterLink label="Review now" onClick={() => props.navigate("/work/approvals")} />
          }
        >
          {approvals.length === 0 ? (
            <EmptyCard>Nothing waiting for approval.</EmptyCard>
          ) : (
            <div className="divide-y divide-border/40 rounded-lg border border-border/40">
              {approvals.slice(0, 3).map((approval) => (
                <div key={approval.id} className="flex items-center gap-3 px-3 py-2.5">
                  <InboxIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{approval.title}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {relativeTime(approval.createdAt)}
                    </div>
                  </div>
                  <span className="rounded-md border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                    Needs review
                  </span>
                </div>
              ))}
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          icon={ZapIcon}
          title="Automations"
          action={<CardLink label="Manage" onClick={() => props.navigate("/work/automations")} />}
          footer={
            <FooterLink
              label="View all automations"
              onClick={() => props.navigate("/work/automations")}
            />
          }
        >
          {automations.length === 0 ? (
            <EmptyCard>No automations enabled.</EmptyCard>
          ) : (
            <div className="divide-y divide-border/40 rounded-lg border border-border/40">
              {automations.slice(0, 3).map((automation) => (
                <div key={automation.id} className="flex items-center gap-3 px-3 py-2.5">
                  <ZapIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{automation.name}</div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {automation.schedule}
                    </div>
                  </div>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-1.5 rounded-full bg-muted-foreground/50" />
                    Active
                  </span>
                </div>
              ))}
            </div>
          )}
        </DashboardCard>
      </div>
    </div>
  );
}

function QuickAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof SearchIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-border/60 bg-card/40 px-3 text-sm text-foreground/85 transition-colors hover:bg-accent"
      onClick={onClick}
    >
      <Icon className="size-3.5 text-muted-foreground" />
      {label}
    </button>
  );
}

function CardLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="text-xs text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function FooterLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-between text-left text-xs text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      {label}
      <ArrowRightIcon className="size-3.5" />
    </button>
  );
}

function AgentsView({ dashboard, busy, mutate }: ViewProps) {
  return (
    <div className="flex flex-col gap-3">
      {dashboard.runs.map((run) => (
        <details
          key={run.id}
          className="group rounded-2xl border border-border/60 bg-card/45 px-5 py-4 backdrop-blur-xl"
        >
          <summary className="flex cursor-pointer list-none items-center gap-3">
            {run.status === "running" || run.status === "queued" ? (
              <LoaderCircleIcon className="size-5 animate-spin text-primary" />
            ) : (
              <CheckCircle2Icon className="size-5 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{run.title}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {run.runtime} · {run.status.replaceAll("_", " ")} · {relativeTime(run.startedAt)}
              </div>
            </div>
            {run.status === "running" || run.status === "queued" ? (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={(event) => {
                  event.preventDefault();
                  void mutate("/agents/cancel", { id: run.id });
                }}
              >
                <SquareIcon />
                Cancel
              </Button>
            ) : null}
            <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="ml-2 mt-4 border-l border-border/60 pl-6">
            {run.timeline.map((event) => (
              <div key={event.id} className="relative pb-4 text-xs">
                <CircleIcon className="absolute -left-[1.72rem] top-0.5 size-2 fill-background text-border" />
                <div className="font-medium">{event.label}</div>
                {event.detail ? (
                  <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{event.detail}</p>
                ) : null}
              </div>
            ))}
          </div>
        </details>
      ))}
      {dashboard.runs.length === 0 ? <EmptyPage icon={BotIcon} text="No agent jobs yet." /> : null}
    </div>
  );
}

type ViewProps = {
  dashboard: WorkDashboard;
  busy: boolean;
  mutate: (path: string, body: unknown) => Promise<boolean>;
};

function TasksView(
  props: ViewProps & { taskTitle: string; setTaskTitle: (value: string) => void },
) {
  const tasks = props.dashboard.tasks.filter((task) => task.status !== "archived");
  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-2 rounded-2xl border border-border/60 bg-card/45 p-3 backdrop-blur-xl">
        <Input
          value={props.taskTitle}
          onChange={(event) => props.setTaskTitle(event.target.value)}
          placeholder="Add a task…"
          className="border-0 bg-transparent shadow-none focus-visible:ring-0"
        />
        <Button
          disabled={props.busy || !props.taskTitle.trim()}
          onClick={() =>
            void (async () => {
              if (await props.mutate("/agents/tasks/create", { title: props.taskTitle }))
                props.setTaskTitle("");
            })()
          }
        >
          <PlusIcon />
          Create task
        </Button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/45 backdrop-blur-xl">
        {tasks.map((task) => (
          <div
            key={task.id}
            className="flex items-center gap-3 border-b border-border/50 px-5 py-4 last:border-0"
          >
            <button
              type="button"
              onClick={() =>
                void props.mutate("/agents/tasks/update", {
                  id: task.id,
                  status: task.status === "completed" ? "todo" : "completed",
                })
              }
            >
              {task.status === "completed" ? (
                <CheckCircle2Icon className="size-5 text-emerald-500" />
              ) : (
                <CircleIcon className="size-5 text-muted-foreground" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div
                className={cn(
                  "truncate text-sm font-medium",
                  task.status === "completed" && "text-muted-foreground line-through",
                )}
              >
                {task.title}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {task.source} · {relativeTime(task.createdAt)}
              </div>
            </div>
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                void props.mutate("/agents/tasks/update", { id: task.id, status: "archived" })
              }
            >
              Archive
            </Button>
          </div>
        ))}
        {tasks.length === 0 ? (
          <div className="p-10">
            <EmptyPage icon={CheckSquareIcon} text="No open tasks." />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ApprovalsView({ dashboard, busy, mutate }: ViewProps) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {dashboard.approvals.map((approval) => (
        <div
          key={approval.id}
          className="rounded-2xl border border-border/60 bg-card/45 p-5 backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {approval.kind.replaceAll("_", " ")}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-1 text-[10px]",
                approval.status === "pending"
                  ? "bg-amber-500/10 text-amber-500"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {approval.status}
            </span>
          </div>
          <h2 className="mt-3 text-sm font-medium">{approval.title}</h2>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{approval.summary}</p>
          {approval.status === "pending" ? (
            <div className="mt-5 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void mutate("/agents/approvals/respond", { id: approval.id, decision: "reject" })
                }
              >
                Reject
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void mutate("/agents/approvals/respond", { id: approval.id, decision: "approve" })
                }
              >
                Approve
              </Button>
            </div>
          ) : null}
        </div>
      ))}
      {dashboard.approvals.length === 0 ? (
        <div className="md:col-span-2">
          <EmptyPage icon={ShieldCheckIcon} text="No approval history yet." />
        </div>
      ) : null}
    </div>
  );
}

function AutomationsView(
  props: ViewProps & { prompt: string; setPrompt: (value: string) => void },
) {
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-border/60 bg-card/45 p-4 backdrop-blur-xl">
        <label className="text-xs font-medium" htmlFor="automation-request">
          Create recurring work
        </label>
        <div className="mt-2 flex gap-2">
          <Input
            id="automation-request"
            value={props.prompt}
            onChange={(event) => props.setPrompt(event.target.value)}
            placeholder="Every weekday morning, create my daily brief"
          />
          <Button
            disabled={props.busy || !props.prompt.trim()}
            onClick={() =>
              void (async () => {
                if (await props.mutate("/agents/dispatch", { prompt: props.prompt }))
                  props.setPrompt("");
              })()
            }
          >
            <PlusIcon />
            Create
          </Button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {props.dashboard.automations.map((automation) => (
          <div
            key={automation.id}
            className="rounded-2xl border border-border/60 bg-card/45 p-5 backdrop-blur-xl"
          >
            <div className="flex items-start gap-3">
              <ZapIcon className="mt-0.5 size-5 text-primary" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-medium">{automation.name}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{automation.schedule}</p>
              </div>
              <Button
                size="xs"
                variant={automation.enabled ? "secondary" : "outline"}
                onClick={() =>
                  void props.mutate("/agents/automations/toggle", {
                    id: automation.id,
                    enabled: !automation.enabled,
                  })
                }
              >
                {automation.enabled ? "Enabled" : "Paused"}
              </Button>
            </div>
            {automation.nextRunAt ? (
              <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
                <Clock3Icon className="size-3.5" />
                Next run {new Date(automation.nextRunAt).toLocaleString()}
              </div>
            ) : null}
          </div>
        ))}
        {props.dashboard.automations.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyPage icon={ZapIcon} text="No automations yet." />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ArchiveView({ dashboard }: { dashboard: WorkDashboard }) {
  const tasks = dashboard.tasks.filter((task) => task.status === "archived");
  const runs = dashboard.runs.filter(
    (run) => run.status === "completed" || run.status === "cancelled" || run.status === "failed",
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <DashboardCard icon={CheckSquareIcon} title="Archived Tasks">
        {tasks.length ? (
          tasks.map((task) => (
            <div
              key={task.id}
              className="border-b border-border/50 px-2 py-3 text-sm last:border-0"
            >
              {task.title}
            </div>
          ))
        ) : (
          <EmptyCard>No archived tasks.</EmptyCard>
        )}
      </DashboardCard>
      <DashboardCard icon={BotIcon} title="Completed Agents">
        {runs.length ? (
          runs.slice(0, 10).map((run) => (
            <div key={run.id} className="border-b border-border/50 px-2 py-3 last:border-0">
              <div className="truncate text-sm">{run.title}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {run.status} · {relativeTime(run.startedAt)}
              </div>
            </div>
          ))
        ) : (
          <EmptyCard>No completed agent runs.</EmptyCard>
        )}
      </DashboardCard>
    </div>
  );
}

function EmptyPage({ icon: Icon, text }: { icon: typeof BotIcon; text: string }) {
  return (
    <div className="flex min-h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 text-center text-muted-foreground">
      <Icon className="size-6" />
      <p className="mt-3 text-sm">{text}</p>
    </div>
  );
}
