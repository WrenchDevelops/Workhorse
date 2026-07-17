import {
  CheckCircle2Icon,
  CircleAlertIcon,
  CopyIcon,
  ExternalLinkIcon,
  LoaderIcon,
  MoreHorizontalIcon,
  PlugIcon,
  RefreshCwIcon,
  SearchIcon,
  TerminalIcon,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import {
  workhorseFetch,
  type CliActionKind,
  type IntegrationCategory,
  type IntegrationDetectionResult,
  type IntegrationStatus,
  type PackageManagerState,
} from "~/lib/workhorseApi";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { IntegrationLogo } from "./integrationIcons";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  ai: "AI",
  code: "Code",
  deploy: "Deploy",
  infrastructure: "Infrastructure",
  database: "Database",
  productivity: "Productivity",
  apis: "APIs",
  browser: "Browser",
  secrets: "Secrets",
  utilities: "Utilities",
};

const STATUS_LABELS: Record<IntegrationStatus, string> = {
  installed: "Installed",
  not_installed: "Not installed",
  connected: "Connected",
  authentication_required: "Authentication required",
  update_available: "Update available",
  misconfigured: "Misconfigured",
  unsupported: "Unavailable on this system",
  error: "Error",
};

const ACTION_LABELS: Record<CliActionKind, string> = {
  install: "Install",
  uninstall: "Uninstall",
  update: "Update",
  connect: "Connect",
  authenticate: "Authenticate",
  reauthenticate: "Reauthenticate",
  disconnect: "Disconnect",
  open_terminal: "Open terminal",
  open_settings: "Open settings",
  test_connection: "Test connection",
  view_documentation: "View documentation",
  copy_command: "Copy command",
  view_logs: "View logs",
  repair_installation: "Repair installation",
  reveal_executable: "Reveal executable",
};

const STATUS_FILTERS: Array<"all" | IntegrationStatus> = [
  "all",
  "installed",
  "not_installed",
  "connected",
  "authentication_required",
  "update_available",
  "error",
];

const CATEGORY_FILTERS: Array<Exclude<IntegrationCategory, "ai">> = [
  "code",
  "deploy",
  "infrastructure",
  "database",
  "productivity",
  "apis",
  "browser",
  "secrets",
  "utilities",
];

function StatusChip({ status }: { readonly status: IntegrationStatus }) {
  const tone =
    status === "installed" || status === "connected"
      ? "ok"
      : status === "not_installed"
        ? "install"
        : status === "error" || status === "unsupported"
          ? "error"
          : status === "authentication_required" || status === "misconfigured"
            ? "warn"
            : "muted";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        tone === "ok" && "bg-emerald-500/15 text-emerald-300",
        tone === "install" && "border border-primary/30 bg-primary/15 text-primary",
        tone === "warn" && "bg-amber-500/15 text-amber-200",
        tone === "error" && "bg-destructive/15 text-destructive",
        tone === "muted" && "bg-muted/50 text-muted-foreground",
      )}
    >
      {tone === "ok" ? <CheckCircle2Icon className="size-3" /> : null}
      {tone === "install" ? <CircleAlertIcon className="size-3" /> : null}
      {tone === "warn" || tone === "error" ? <CircleAlertIcon className="size-3" /> : null}
      {STATUS_LABELS[status]}
    </span>
  );
}

function DetailRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 border-t border-border/40 py-2.5 first:border-t-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-xs text-foreground/90">{children}</dd>
    </div>
  );
}

function installCommand(
  integration: IntegrationDetectionResult,
  packageManagers: readonly PackageManagerState[],
) {
  const methods = integration.definition.installMethods;
  const available = packageManagers.find((manager) => manager.available && methods[manager.id]);
  const first = Object.keys(methods)[0] as keyof typeof methods | undefined;
  const method = available?.id ?? first;
  const rawCommand = method ? methods[method] : undefined;
  if (!method || !rawCommand) return null;
  return {
    method,
    command: normalizeInstallCommandForPlatform(rawCommand, integration.currentOperatingSystem),
  };
}

function normalizeInstallCommandForPlatform(command: string, os: string): string {
  if (os !== "windows") return command;
  const replacements: Array<[RegExp, string]> = [
    [/^npm(?=\s)/u, "npm.cmd"],
    [/^pnpm(?=\s)/u, "pnpm.cmd"],
    [/^bun(?=\s)/u, "bun.exe"],
    [/^pip(?=\s)/u, "pip.exe"],
    [/^cargo(?=\s)/u, "cargo.exe"],
  ];
  for (const [pattern, replacement] of replacements) {
    if (pattern.test(command)) return command.replace(pattern, replacement);
  }
  return command;
}

function primaryAction(result: IntegrationDetectionResult): CliActionKind {
  if (result.status === "not_installed") return "install";
  if (result.status === "authentication_required") return "authenticate";
  if (result.status === "misconfigured") return "repair_installation";
  if (result.availableActions.includes("test_connection")) return "test_connection";
  return result.availableActions[0] ?? "view_documentation";
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export function IntegrationsSettingsPanel() {
  const [integrations, setIntegrations] = useState<IntegrationDetectionResult[]>([]);
  const [packageManagers, setPackageManagers] = useState<PackageManagerState[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | IntegrationCategory>("all");
  const [status, setStatus] = useState<"all" | IntegrationStatus>("all");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const selected =
    integrations.find((integration) => integration.definition.id === selectedId) ??
    integrations[0] ??
    null;

  const refresh = useCallback(async (force = false) => {
    setBusy(true);
    try {
      const [nextIntegrations, nextManagers] = await Promise.all([
        workhorseFetch<IntegrationDetectionResult[]>(
          `/integrations${force ? "?refresh=true" : ""}`,
        ),
        workhorseFetch<PackageManagerState[]>("/integrations/package-managers"),
      ]);
      setIntegrations(nextIntegrations);
      setPackageManagers(nextManagers);
      setSelectedId((current) => current ?? nextIntegrations[0]?.definition.id ?? null);
      setLoadError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLoadError(message);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Integrations",
          description: message,
        }),
      );
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  const refreshOne = useCallback(async (id: string) => {
    setBusy(true);
    try {
      const next = await workhorseFetch<IntegrationDetectionResult>("/integrations/refresh", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      setIntegrations((current) =>
        current
          .map((integration) => (integration.definition.id === id ? next : integration))
          .toSorted((left, right) => left.definition.name.localeCompare(right.definition.name)),
      );
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not refresh integration",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return integrations.filter((integration) => {
      const definition = integration.definition;
      const haystack = [
        definition.name,
        definition.description,
        definition.category,
        integration.installedVersion ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return (
        (!normalized || haystack.includes(normalized)) &&
        (category === "all" || definition.category === category) &&
        (status === "all" || integration.status === status)
      );
    });
  }, [category, integrations, query, status]);

  const counts = useMemo(
    () => ({
      total: integrations.length,
      installed: integrations.filter((integration) => integration.status === "installed").length,
      connected: integrations.filter((integration) => integration.status === "connected").length,
      auth: integrations.filter((integration) => integration.status === "authentication_required")
        .length,
      errors: integrations.filter(
        (integration) => integration.status === "error" || integration.status === "misconfigured",
      ).length,
    }),
    [integrations],
  );

  const copyInstallCommand = useCallback(
    async (integration: IntegrationDetectionResult) => {
      const command = installCommand(integration, packageManagers)?.command;
      if (!command) return;
      await navigator.clipboard.writeText(command);
      toastManager.add({
        type: "success",
        title: "Command copied",
        description: command,
      });
    },
    [packageManagers],
  );

  return (
    <SettingsPageContainer className="max-w-[92rem] gap-5">
      <div className="flex flex-col gap-4 px-1 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Connections</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Connect and manage the accounts and tools Work agents can use.
          </p>
          <p className="text-xs text-muted-foreground/75">
            AI agents and model configuration live in{" "}
            <Link
              to="/settings/providers"
              className="text-foreground underline-offset-2 hover:underline"
            >
              Providers
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={busy}
            onClick={() => void refresh(true)}
          >
            {busy ? (
              <LoaderIcon className="size-3.5 animate-spin" />
            ) : (
              <RefreshCwIcon className="size-3.5" />
            )}
            Refresh
          </Button>
          <Button type="button" variant="outline" size="sm" disabled>
            Add custom CLI
          </Button>
        </div>
      </div>

      {loadError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {loadError}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-5">
        {[
          ["Tools", counts.total],
          ["Installed", counts.installed],
          ["Connected", counts.connected],
          ["Need auth", counts.auth],
          ["Issues", counts.errors],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border/60 bg-card/60 px-3 py-2.5">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <SettingsSection title="CLI catalog" icon={<PlugIcon className="size-3.5" />}>
          <div className="space-y-3 px-4 py-4 sm:px-5">
            <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_11rem_13rem]">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search integrations"
                  className="pl-8"
                />
              </div>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value as "all" | IntegrationCategory)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none"
              >
                <option value="all">All categories</option>
                {CATEGORY_FILTERS.map((id) => (
                  <option key={id} value={id}>
                    {CATEGORY_LABELS[id]}
                  </option>
                ))}
              </select>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as "all" | IntegrationStatus)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none"
              >
                {STATUS_FILTERS.map((filter) => (
                  <option key={filter} value={filter}>
                    {filter === "all" ? "All statuses" : STATUS_LABELS[filter]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              {filtered.map((integration) => {
                const definition = integration.definition;
                const action = primaryAction(integration);
                const isNotInstalled = integration.status === "not_installed";
                return (
                  <button
                    key={definition.id}
                    type="button"
                    className={cn(
                      "group grid cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)] gap-3 rounded-xl border border-border/60 bg-background/35 px-3 py-3 text-left transition-colors hover:border-border hover:bg-muted/20 lg:grid-cols-[2.25rem_minmax(16rem,1fr)_9rem_10rem_7rem]",
                      isNotInstalled && "hover:border-primary/40 hover:bg-primary/[0.035]",
                      selected?.definition.id === definition.id &&
                        "border-primary/45 bg-primary/[0.035]",
                    )}
                    onClick={() => setSelectedId(definition.id)}
                  >
                    <IntegrationLogo integrationId={definition.id} name={definition.name} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {definition.name}
                      </span>
                      <span className="mt-0.5 block line-clamp-2 text-xs text-muted-foreground">
                        {definition.description}
                      </span>
                    </span>
                    <span className="hidden items-center text-xs text-muted-foreground lg:flex">
                      {CATEGORY_LABELS[definition.category]}
                    </span>
                    <span className="hidden items-center lg:flex">
                      <StatusChip status={integration.status} />
                    </span>
                    <span className="hidden items-center justify-end gap-2 lg:flex">
                      <span
                        className={cn(
                          "inline-flex h-7 max-w-28 items-center justify-center truncate rounded-md border bg-background/70 px-2.5 text-[11px] font-medium shadow-xs transition-colors group-hover:text-foreground",
                          isNotInstalled
                            ? "border-primary/35 text-primary group-hover:border-primary/60 group-hover:bg-primary/10"
                            : "border-border/70 text-muted-foreground",
                        )}
                      >
                        {ACTION_LABELS[action]}
                      </span>
                      <MoreHorizontalIcon className="size-4 text-muted-foreground/70" />
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 ? (
                <div className="rounded-xl border border-border/60 px-3 py-8 text-center text-sm text-muted-foreground">
                  No integrations match the current filters.
                </div>
              ) : null}
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          title={selected ? selected.definition.name : "Details"}
          icon={<TerminalIcon className="size-3.5" />}
          headerAction={
            selected ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={busy}
                onClick={() => void refreshOne(selected.definition.id)}
                aria-label="Refresh selected integration"
              >
                <RefreshCwIcon className={cn("size-3", busy && "animate-spin")} />
              </Button>
            ) : null
          }
        >
          {selected ? (
            <div className="space-y-4 px-4 py-4 sm:px-5 xl:space-y-3 xl:px-3">
              <div className="flex items-start gap-3">
                <IntegrationLogo
                  integrationId={selected.definition.id}
                  name={selected.definition.name}
                  size="lg"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-foreground">
                      {selected.definition.name}
                    </h2>
                    <StatusChip status={selected.status} />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {selected.definition.description}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    if (selected.status === "not_installed") {
                      void copyInstallCommand(selected);
                    } else {
                      void refreshOne(selected.definition.id);
                    }
                  }}
                >
                  {selected.status === "not_installed" ? <CopyIcon className="size-3.5" /> : null}
                  {selected.status === "not_installed" ? "Copy command" : "Test connection"}
                </Button>
                {selected.definition.documentationUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => window.open(selected.definition.documentationUrl, "_blank")}
                  >
                    <ExternalLinkIcon className="size-3.5" />
                    Docs
                  </Button>
                ) : null}
              </div>

              <dl className="rounded-xl border border-border/60 px-3">
                <DetailRow label="Category">
                  {CATEGORY_LABELS[selected.definition.category]}
                </DetailRow>
                <DetailRow label="Version">{selected.installedVersion ?? "Unknown"}</DetailRow>
                <DetailRow label="Executable">
                  {selected.executablePath ?? "Not resolved"}
                </DetailRow>
                <DetailRow label="Auth">
                  {selected.authenticationStatus.replaceAll("_", " ")}
                </DetailRow>
                <DetailRow label="OS">
                  {selected.currentOperatingSystem} ·{" "}
                  {selected.supportedOperatingSystems.join(", ")}
                </DetailRow>
                <DetailRow label="Last checked">{formatTime(selected.lastChecked)}</DetailRow>
                <DetailRow label="Last command">
                  {selected.lastSuccessfulCommand ?? "None yet"}
                </DetailRow>
              </dl>

              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Install command
                </h3>
                <pre className="overflow-auto rounded-xl border border-border/60 bg-background/70 px-3 py-2 text-xs text-foreground">
                  {installCommand(selected, packageManagers)?.command ??
                    "No install command is registered."}
                </pre>
                {selected.currentOperatingSystem === "windows" ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Windows PowerShell uses the executable form, like npm.cmd, so it will not hit
                    the blocked npm.ps1 shim.
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Environment
                </h3>
                {selected.environmentVariables.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No variables registered.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {selected.environmentVariables.map((variable) => (
                      <div
                        key={variable.name}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-2 text-xs"
                      >
                        <span className="font-mono text-foreground">{variable.name}</span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5",
                            variable.present
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-200",
                          )}
                        >
                          {variable.present ? "Present" : "Missing"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Available actions
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {selected.availableActions.map((action) => (
                    <span
                      key={action}
                      className="rounded-full border border-border/60 px-2 py-1 text-[11px] text-muted-foreground"
                    >
                      {ACTION_LABELS[action]}
                    </span>
                  ))}
                </div>
              </div>

              {selected.recentErrors.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Recent errors
                  </h3>
                  {selected.recentErrors.map((error) => (
                    <pre
                      key={error}
                      className="max-h-32 overflow-auto rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {error}
                    </pre>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              Select an integration to inspect status and setup.
            </div>
          )}
        </SettingsSection>
      </div>
    </SettingsPageContainer>
  );
}
