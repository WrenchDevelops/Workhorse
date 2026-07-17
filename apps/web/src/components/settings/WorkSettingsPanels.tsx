import {
  BellIcon,
  BotIcon,
  BrainIcon,
  Clock3Icon,
  FileClockIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  workhorseFetch,
  type MemoryHit,
  type WorkAgentRuntime,
  type WorkDashboard,
} from "../../lib/workhorseApi";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

type StoredPreferences = {
  completionAlerts: boolean;
  approvalAlerts: boolean;
  automationFailureAlerts: boolean;
  quietHours: boolean;
  timezone: string;
  maxConcurrentAgents: number;
};

const DEFAULT_PREFERENCES: StoredPreferences = {
  completionAlerts: true,
  approvalAlerts: true,
  automationFailureAlerts: true,
  quietHours: false,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  maxConcurrentAgents: 3,
};

function useWorkPreferences() {
  const [preferences, setPreferences] = useState<StoredPreferences>(() => {
    try {
      const value = localStorage.getItem("workhorse:preferences");
      return value
        ? { ...DEFAULT_PREFERENCES, ...(JSON.parse(value) as Partial<StoredPreferences>) }
        : DEFAULT_PREFERENCES;
    } catch {
      return DEFAULT_PREFERENCES;
    }
  });
  const update = (patch: Partial<StoredPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      localStorage.setItem("workhorse:preferences", JSON.stringify(next));
      return next;
    });
  };
  return { preferences, update };
}

export function WorkAgentRuntimeSettings() {
  const [runtime, setRuntime] = useState<WorkAgentRuntime>("codex");
  const [workspace, setWorkspace] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void workhorseFetch<WorkDashboard>("/agents/dashboard")
      .then((dashboard) => {
        setRuntime(dashboard.settings.defaultRuntime);
        setWorkspace(dashboard.settings.workspace ?? "");
      })
      .catch(() => undefined);
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      await workhorseFetch("/agents/settings", {
        method: "POST",
        body: JSON.stringify({ defaultRuntime: runtime, workspace }),
      });
      toastManager.add({ type: "success", title: "Work agent settings saved" });
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not save Work agent settings",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection title="Work agents" icon={<BotIcon className="size-3.5" />}>
      <SettingsRow
        title="Default Work runtime"
        description="Used by Work agents only. Chat and Code model selection are unchanged."
        control={
          <select
            value={runtime}
            onChange={(event) => setRuntime(event.target.value as WorkAgentRuntime)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="codex">Codex subscription</option>
            <option value="claude">Claude Code subscription</option>
          </select>
        }
      />
      <SettingsRow
        title="Default workspace"
        description="Optional folder used as the starting directory for Work agents."
        control={
          <Input
            value={workspace}
            onChange={(event) => setWorkspace(event.target.value)}
            placeholder="Local folder"
            className="w-72"
          />
        }
      />
      <div className="flex justify-end border-t border-border/40 px-5 py-3">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          Save Work settings
        </Button>
      </div>
    </SettingsSection>
  );
}

type PermissionGrant = {
  serverId: string;
  toolName?: string;
  scopes: string[];
  mode: string;
};

export function PermissionsSettingsPanel() {
  const [permissions, setPermissions] = useState<PermissionGrant[]>([]);
  const refresh = useCallback(async () => {
    setPermissions(await workhorseFetch<PermissionGrant[]>("/mcp/permissions"));
  }, []);
  useEffect(() => void refresh().catch(() => undefined), [refresh]);
  return (
    <SettingsPageContainer>
      <PageIntro
        title="Permissions"
        description="Control what Work agents can access and change."
      />
      <SettingsSection title="Agent permissions" icon={<ShieldCheckIcon className="size-3.5" />}>
        {permissions.map((permission) => (
          <SettingsRow
            key={`${permission.serverId}:${permission.toolName ?? "*"}`}
            title={`${permission.serverId}${permission.toolName ? ` / ${permission.toolName}` : ""}`}
            description={`${permission.scopes.join(", ")} access · ${permission.mode}`}
            control={
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void workhorseFetch("/mcp/permissions/revoke", {
                    method: "POST",
                    body: JSON.stringify({
                      serverId: permission.serverId,
                      toolName: permission.toolName,
                    }),
                  }).then(refresh)
                }
              >
                <Trash2Icon />
                Revoke
              </Button>
            }
          />
        ))}
        {permissions.length === 0 ? (
          <SettingsRow
            title="No persistent grants"
            description="Workhorse will ask before a tool accesses protected data or changes external state."
          />
        ) : null}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function MemorySettingsPanel() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MemoryHit[]>([]);
  return (
    <SettingsPageContainer>
      <PageIntro
        title="Memory"
        description="Inspect Work memory and keep long-term context under your control."
      />
      <SettingsSection title="Stored memory" icon={<BrainIcon className="size-3.5" />}>
        <div className="flex gap-2 p-4">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search projects, preferences, and decisions"
          />
          <Button
            disabled={!query.trim()}
            onClick={() =>
              void workhorseFetch<MemoryHit[]>("/memory/search", {
                method: "POST",
                body: JSON.stringify({ text: query, limit: 20 }),
              }).then(setHits)
            }
          >
            Search
          </Button>
        </div>
        {hits.map((hit) => (
          <SettingsRow
            key={hit.id}
            title={hit.title}
            description={hit.body}
            status={`${hit.type} · ${hit.source}`}
          />
        ))}
        {hits.length === 0 ? (
          <SettingsRow
            title="No memory selected"
            description="Search to review stored Work context. Memory remains isolated from Chat."
          />
        ) : null}
      </SettingsSection>
      <SettingsSection title="Maintenance" icon={<FileClockIcon className="size-3.5" />}>
        <SettingsRow
          title="Consolidation"
          description="Duplicate cleanup and conflict resolution will live here rather than in Work navigation."
          status="Maintenance controls are prepared for the consolidation service."
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function NotificationsSettingsPanel() {
  const { preferences, update } = useWorkPreferences();
  return (
    <SettingsPageContainer>
      <PageIntro
        title="Notifications"
        description="Choose when Workhorse should get your attention."
      />
      <SettingsSection title="Work alerts" icon={<BellIcon className="size-3.5" />}>
        <ToggleRow
          title="Agent completion"
          description="Notify when a delegated job finishes."
          checked={preferences.completionAlerts}
          onChange={(completionAlerts) => update({ completionAlerts })}
        />
        <ToggleRow
          title="Approval requests"
          description="Notify when an external action needs confirmation."
          checked={preferences.approvalAlerts}
          onChange={(approvalAlerts) => update({ approvalAlerts })}
        />
        <ToggleRow
          title="Automation failures"
          description="Notify when recurring work cannot complete."
          checked={preferences.automationFailureAlerts}
          onChange={(automationFailureAlerts) => update({ automationFailureAlerts })}
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function AutomationDefaultsSettingsPanel() {
  const { preferences, update } = useWorkPreferences();
  return (
    <SettingsPageContainer>
      <PageIntro
        title="Automation Defaults"
        description="Set background execution behavior without cluttering the automation list."
      />
      <SettingsSection title="Scheduling" icon={<Clock3Icon className="size-3.5" />}>
        <SettingsRow
          title="Timezone"
          description="Used when recurring schedules are interpreted."
          control={
            <Input
              value={preferences.timezone}
              onChange={(event) => update({ timezone: event.target.value })}
              className="w-64"
            />
          }
        />
        <SettingsRow
          title="Maximum concurrent agents"
          description="Limits how many background jobs may run at once."
          control={
            <Input
              type="number"
              min={1}
              max={10}
              value={preferences.maxConcurrentAgents}
              onChange={(event) => update({ maxConcurrentAgents: Number(event.target.value) || 1 })}
              className="w-24"
            />
          }
        />
        <ToggleRow
          title="Quiet hours"
          description="Suppress non-critical automation notifications overnight."
          checked={preferences.quietHours}
          onChange={(quietHours) => update({ quietHours })}
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function AdvancedLogsSettingsPanel() {
  const [dashboard, setDashboard] = useState<WorkDashboard | null>(null);
  useEffect(
    () =>
      void workhorseFetch<WorkDashboard>("/agents/dashboard")
        .then(setDashboard)
        .catch(() => undefined),
    [],
  );
  const events = useMemo(
    () =>
      dashboard?.runs
        .flatMap((run) => run.timeline.map((event) => ({ ...event, run: run.title })))
        .toSorted((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50) ?? [],
    [dashboard],
  );
  return (
    <SettingsPageContainer>
      <PageIntro
        title="Advanced / Logs"
        description="Technical Work events for diagnostics and troubleshooting."
      />
      <SettingsSection title="Recent events" icon={<FileClockIcon className="size-3.5" />}>
        {events.map((event) => (
          <SettingsRow
            key={event.id}
            title={event.label}
            description={event.detail ?? event.run}
            status={`${event.run} · ${new Date(event.createdAt).toLocaleString()}`}
          />
        ))}
        {events.length === 0 ? (
          <SettingsRow
            title="No Work events"
            description="Agent timelines and automation events will appear here."
          />
        ) : null}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function ToggleRow(props: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <SettingsRow
      title={props.title}
      description={props.description}
      control={
        <Switch
          checked={props.checked}
          onCheckedChange={(checked) => props.onChange(Boolean(checked))}
        />
      }
    />
  );
}

function PageIntro({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
