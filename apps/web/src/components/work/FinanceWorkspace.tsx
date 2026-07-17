import {
  AlertTriangleIcon,
  Building2Icon,
  CalendarClockIcon,
  CheckCircle2Icon,
  CreditCardIcon,
  EyeOffIcon,
  FileUpIcon,
  LandmarkIcon,
  MailIcon,
  PlusIcon,
  RefreshCwIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SparklesIcon,
  WalletCardsIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import {
  FINANCE_DEMO_DATA,
  financeTotals,
  formatMoney,
  type FinanceWorkspaceData,
  type FinancialTransaction,
} from "../../finance/model";
import { workhorseFetch } from "../../lib/workhorseApi";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { stackedThreadToast, toastManager } from "../ui/toast";

type FinanceSection =
  | "overview"
  | "accounts"
  | "transactions"
  | "bills"
  | "subscriptions"
  | "budgets"
  | "insights"
  | "connections";

export type FinanceConnectionStatus = {
  flags: {
    financeWorkspaceEnabled: boolean;
    financeLiveBankConnectionsEnabled: boolean;
    financeGmailIngestionEnabled: boolean;
    financeImportsEnabled: boolean;
    financeAIInsightsEnabled: boolean;
    financeNotificationsEnabled: boolean;
  };
  google: { connected: boolean; oauthConfigured: boolean; email?: string; scopes: string[] };
  ledger: {
    hasData: boolean;
    lastSyncedAt?: string;
    transactionCount: number;
    billCount: number;
  };
};

const EMPTY_DATA: FinanceWorkspaceData = {
  accounts: [],
  transactions: [],
  recurring: [],
};

const SECTIONS: ReadonlyArray<{ id: FinanceSection; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "accounts", label: "Accounts" },
  { id: "transactions", label: "Transactions" },
  { id: "bills", label: "Bills" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "budgets", label: "Budgets" },
  { id: "insights", label: "Insights" },
  { id: "connections", label: "Connections" },
];

function useFinanceStatus() {
  const [status, setStatus] = useState<FinanceConnectionStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setStatus(await workhorseFetch<FinanceConnectionStatus>("/finance/status"));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  return { status, offline, refresh };
}

async function loadFinanceSnapshot(): Promise<FinanceWorkspaceData> {
  const snapshot = await workhorseFetch<FinanceWorkspaceData & { lastSyncedAt?: string }>(
    "/finance/snapshot",
  );
  return {
    accounts: snapshot.accounts ?? [],
    transactions: snapshot.transactions ?? [],
    recurring: snapshot.recurring ?? [],
    ...(snapshot.lastSyncedAt ? { lastSyncedAt: snapshot.lastSyncedAt } : {}),
  };
}

async function requestGmailSync(): Promise<FinanceWorkspaceData> {
  const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
  if (!bridge?.financeGmailFetch) {
    throw new Error(
      "Gmail sync requires Workhorse Desktop so mailbox access stays in Electron main.",
    );
  }
  const fetched = await bridge.financeGmailFetch();
  const result = await workhorseFetch<{
    ok: boolean;
    error?: string;
    snapshot?: FinanceWorkspaceData & {
      ingestStats?: {
        scanned: number;
        parsed: number;
        skippedDuplicate: number;
        skippedUnmatched: number;
      };
    };
  }>("/finance/gmail/ingest", {
    method: "POST",
    body: JSON.stringify({ messages: fetched.messages }),
  });
  if (!result.ok || !result.snapshot) {
    throw new Error(result.error ?? "Gmail ingest failed.");
  }
  const stats = result.snapshot.ingestStats;
  toastManager.add(
    stackedThreadToast({
      type: "success",
      title: "Gmail synced",
      description: stats
        ? `Scanned ${stats.scanned}, parsed ${stats.parsed}, skipped ${stats.skippedDuplicate} duplicates and ${stats.skippedUnmatched} unmatched.`
        : "Finance ledger updated from Gmail alerts.",
    }),
  );
  return {
    accounts: result.snapshot.accounts ?? [],
    transactions: result.snapshot.transactions ?? [],
    recurring: result.snapshot.recurring ?? [],
    ...(result.snapshot.lastSyncedAt ? { lastSyncedAt: result.snapshot.lastSyncedAt } : {}),
  };
}

async function requestGoogleConnection() {
  try {
    const connected = await (async () => {
      const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
      if (!bridge?.financeGoogleConnect) {
        throw new Error(
          "Google finance connect requires Workhorse Desktop so OAuth tokens can use Electron encrypted storage.",
        );
      }
      const result = await bridge.financeGoogleConnect();
      await workhorseFetch("/finance/google/connected", {
        method: "POST",
        body: JSON.stringify({
          email: result.email,
          scopes: result.scopes,
        }),
      });
      return result;
    })();
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: "Google connected",
        description: `Signed in as ${connected.email}. Sync Gmail to pull PSECU and related bill alerts.`,
      }),
    );
    return connected;
  } catch (error) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Google connection failed",
        description: error instanceof Error ? error.message : String(error),
      }),
    );
    throw error;
  }
}

async function requestGoogleDisconnect() {
  try {
    const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
    if (bridge?.financeGoogleDisconnect) {
      await bridge.financeGoogleDisconnect();
    }
    await workhorseFetch("/finance/google/disconnect", {
      method: "POST",
      body: "{}",
    });
  } catch (error) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Google disconnect failed",
        description: error instanceof Error ? error.message : String(error),
      }),
    );
    throw error;
  }
}

export function FinanceWorkspace() {
  const navigate = useNavigate();
  const { status, offline, refresh } = useFinanceStatus();
  const [section, setSection] = useState<FinanceSection>("overview");
  const [demoVisible, setDemoVisible] = useState(false);
  const [balancesHidden, setBalancesHidden] = useState(false);
  const [liveData, setLiveData] = useState<FinanceWorkspaceData>(EMPTY_DATA);
  const [syncing, setSyncing] = useState(false);
  const [autoSyncAttempted, setAutoSyncAttempted] = useState(false);
  const connected = status?.google.connected === true;
  const hasLiveLedger =
    liveData.transactions.length > 0 ||
    liveData.recurring.length > 0 ||
    liveData.accounts.length > 0;
  const hasData = connected || demoVisible;
  const data = demoVisible ? FINANCE_DEMO_DATA : liveData;

  const refreshSnapshot = useCallback(async () => {
    if (!connected || demoVisible) return;
    try {
      setLiveData(await loadFinanceSnapshot());
    } catch {
      // Keep prior snapshot if the service blips.
    }
  }, [connected, demoVisible]);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);

  useEffect(() => {
    if (!connected) setAutoSyncAttempted(false);
  }, [connected]);

  const syncGmail = useCallback(async () => {
    setSyncing(true);
    try {
      setLiveData(await requestGmailSync());
      await refresh();
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Gmail sync failed",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setSyncing(false);
    }
  }, [refresh]);

  useEffect(() => {
    if (!connected || demoVisible || hasLiveLedger || syncing || autoSyncAttempted) {
      return;
    }
    setAutoSyncAttempted(true);
    void syncGmail();
  }, [connected, demoVisible, hasLiveLedger, syncing, autoSyncAttempted, syncGmail]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">Finance</h1>
            {demoVisible ? (
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                Demo data
              </span>
            ) : connected ? (
              <span className="rounded-md border border-border/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Gmail
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Accounts, spending, bills, and cash flow in one private workspace.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {connected && !demoVisible ? (
            <Button size="sm" variant="outline" disabled={syncing} onClick={() => void syncGmail()}>
              <RefreshCwIcon className={syncing ? "animate-spin" : undefined} />{" "}
              {syncing ? "Syncing…" : "Sync Gmail"}
            </Button>
          ) : null}
          {hasData ? (
            <Button size="sm" variant="ghost" onClick={() => setBalancesHidden((value) => !value)}>
              <EyeOffIcon /> {balancesHidden ? "Show balances" : "Hide balances"}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void navigate({ to: "/settings/finance" })}
          >
            <Settings2Icon /> Settings
          </Button>
        </div>
      </div>

      <nav
        className="flex gap-1 overflow-x-auto border-b border-border/50"
        aria-label="Finance sections"
      >
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`cursor-pointer whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              section === item.id
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {offline ? (
        <Notice icon={AlertTriangleIcon} title="Finance service unavailable">
          Workhorse could not reach its local finance service. The page will not attempt a
          connection until the service returns.
        </Notice>
      ) : null}

      {!hasData ? (
        <FinanceOnboarding
          oauthConfigured={status?.google.oauthConfigured === true}
          onConnectGoogle={() =>
            void requestGoogleConnection()
              .then(() => refresh())
              .catch(() => undefined)
          }
          onPreview={() => setDemoVisible(true)}
        />
      ) : section === "overview" ? (
        <>
          {connected && !demoVisible && !hasLiveLedger ? (
            <Notice icon={MailIcon} title={syncing ? "Syncing Gmail alerts…" : "Add balances or sync Gmail"}>
              {syncing
                ? "Reading PSECU alerts and related bill/payment messages with deterministic parsers (no AI)."
                : "Enter share and certificate balances on Accounts, or tap Sync Gmail for purchase alerts."}
            </Notice>
          ) : null}
          <FinanceOverview data={data} hidden={balancesHidden} />
        </>
      ) : section === "accounts" ? (
        <AccountsView
          data={data}
          hidden={balancesHidden}
          demo={demoVisible}
          onChanged={(next) => setLiveData(next)}
        />
      ) : section === "transactions" ? (
        <TransactionsView data={data} hidden={balancesHidden} />
      ) : section === "bills" || section === "subscriptions" ? (
        <RecurringView
          data={data}
          hidden={balancesHidden}
          subscriptions={section === "subscriptions"}
        />
      ) : section === "budgets" ? (
        <Placeholder
          title="Budgets"
          description="Optional category budgets will appear here after accounts are connected."
        />
      ) : section === "insights" ? (
        <InsightsView data={data} demo={demoVisible} />
      ) : (
        <ConnectionsView
          status={status}
          demoVisible={demoVisible}
          onExitDemo={() => setDemoVisible(false)}
          onConnectGoogle={() =>
            void requestGoogleConnection()
              .then(() => refresh())
              .catch(() => undefined)
          }
          onSyncGmail={() => void syncGmail()}
          syncing={syncing}
        />
      )}
    </div>
  );
}

function FinanceOnboarding(props: {
  oauthConfigured: boolean;
  onConnectGoogle: () => void;
  onPreview: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border/60 bg-card/30">
      <div className="grid gap-8 p-6 lg:grid-cols-[1.1fr_0.9fr] lg:p-8">
        <div className="max-w-xl">
          <div className="mb-4 flex size-10 items-center justify-center rounded-lg border border-border/60 bg-background/70">
            <WalletCardsIcon className="size-5 text-muted-foreground" />
          </div>
          <h2 className="text-xl font-semibold tracking-tight">Connect your financial activity</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Start with Google and Gmail alerts for PSECU purchase, deposit, bill, and statement
            notices. Workhorse requests financial-message access only; bank credentials are never
            entered here.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={props.onConnectGoogle}>
              <MailIcon /> Connect Google &amp; Gmail
            </Button>
            <Button variant="outline" onClick={props.onPreview}>
              Preview demo workspace
            </Button>
          </div>
          {!props.oauthConfigured ? (
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
              Google OAuth is not configured in this build. The connection button will not request
              mailbox access or store a token.
            </p>
          ) : null}
        </div>
        <div className="divide-y divide-border/50 rounded-lg border border-border/50 bg-background/35">
          <ConnectionOption
            icon={LandmarkIcon}
            title="Connect bank securely"
            detail="Provider adapter · disabled until sandbox validation"
          />
          <ConnectionOption
            icon={MailIcon}
            title="Connect Gmail alerts"
            detail="PSECU fallback · least-privilege OAuth"
          />
          <ConnectionOption
            icon={FileUpIcon}
            title="Import statement"
            detail="CSV, OFX, or QFX · coming behind import flag"
          />
          <ConnectionOption
            icon={PlusIcon}
            title="Add manually"
            detail="Accounts and transactions · foundation ready"
          />
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-border/50 bg-background/25 px-6 py-3 text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-3.5" /> Financial AI access is disabled by default.
      </div>
    </section>
  );
}

function FinanceOverview({ data, hidden }: { data: FinanceWorkspaceData; hidden: boolean }) {
  const totals = financeTotals(data);
  const display = (value: number) => (hidden ? "••••••" : formatMoney(value));
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.75fr)]">
      <div className="flex flex-col gap-4">
        <section className="rounded-xl border border-border/60 bg-card/30 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Available financial position
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-[-0.04em]">
                {display(totals.remainingMinor)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Estimated after credit balance and upcoming bills
              </div>
            </div>
            <span className="rounded-md border border-border/60 px-2 py-1 text-[10px] text-muted-foreground">
              30 days
            </span>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border/50 pt-4 sm:grid-cols-3">
            <Metric label="Total cash" value={display(totals.cashMinor)} />
            <Metric label="Credit cards" value={display(totals.creditMinor)} />
            <Metric label="Income" value={display(totals.incomeMinor)} positive />
            <Metric label="Spending" value={display(totals.spendingMinor)} />
            <Metric label="Upcoming bills" value={display(totals.upcomingBillsMinor)} />
            <Metric label="Certificates" value={display(totals.investmentsMinor)} />
            <Metric
              label="Net cash flow"
              value={display(totals.incomeMinor - totals.spendingMinor)}
              positive
            />
          </div>
        </section>
        <TransactionsPanel transactions={data.transactions.slice(0, 6)} hidden={hidden} />
      </div>
      <div className="flex flex-col gap-4">
        <Panel title="Upcoming bills" icon={CalendarClockIcon}>
          <div className="divide-y divide-border/40">
            {data.recurring.length === 0 ? (
              <div className="py-2 text-xs text-muted-foreground">
                No upcoming bills parsed yet from Gmail.
              </div>
            ) : (
              data.recurring.map((item) => (
                <div key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{item.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(item.nextExpectedAt).toLocaleDateString()} ·{" "}
                      {item.autoPay ? "Auto-pay" : "Manual"}
                    </div>
                  </div>
                  <div className="text-sm font-medium">
                    {hidden ? "••••" : formatMoney(item.typicalAmountMinor)}
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>
        <Panel title="Spending breakdown" icon={CreditCardIcon}>
          <SpendingBreakdown transactions={data.transactions} hidden={hidden} />
        </Panel>
      </div>
    </div>
  );
}

function AccountsView({
  data,
  hidden,
  demo,
  onChanged,
}: {
  data: FinanceWorkspaceData;
  hidden: boolean;
  demo: boolean;
  onChanged: (data: FinanceWorkspaceData) => void;
}) {
  const [name, setName] = useState("");
  const [mask, setMask] = useState("");
  const [balance, setBalance] = useState("");
  const [group, setGroup] = useState<"Cash" | "Investments">("Cash");
  const [draftBalances, setDraftBalances] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const account of data.accounts) {
      next[account.id] = (account.currentBalanceMinor / 100).toFixed(2);
    }
    setDraftBalances(next);
  }, [data.accounts]);

  const applySnapshot = (snapshot: FinanceWorkspaceData) => {
    onChanged({
      accounts: snapshot.accounts ?? [],
      transactions: snapshot.transactions ?? [],
      recurring: snapshot.recurring ?? [],
      ...(snapshot.lastSyncedAt ? { lastSyncedAt: snapshot.lastSyncedAt } : {}),
    });
  };

  const saveAccount = async (input: {
    id?: string;
    name: string;
    mask?: string;
    balance: string;
    group: "Cash" | "Investments";
    institution?: string;
  }) => {
    if (demo) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Demo mode",
          description: "Exit demo to save real account balances.",
        }),
      );
      return;
    }
    setSaving(true);
    try {
      const result = await workhorseFetch<{
        ok: boolean;
        error?: string;
        snapshot?: FinanceWorkspaceData;
      }>("/finance/accounts", {
        method: "POST",
        body: JSON.stringify({
          ...(input.id ? { id: input.id } : {}),
          name: input.name,
          institution: input.institution ?? "PSECU",
          group: input.group,
          ...(input.mask ? { mask: input.mask } : {}),
          balance: input.balance,
        }),
      });
      if (!result.ok || !result.snapshot) {
        throw new Error(result.error ?? "Could not save account.");
      }
      applySnapshot(result.snapshot);
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Save failed",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  const removeAccount = async (id: string) => {
    if (demo) return;
    setSaving(true);
    try {
      const result = await workhorseFetch<{
        ok: boolean;
        error?: string;
        snapshot?: FinanceWorkspaceData;
      }>("/finance/accounts/delete", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      if (!result.ok || !result.snapshot) {
        throw new Error(result.error ?? "Could not delete account.");
      }
      applySnapshot(result.snapshot);
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Delete failed",
          description: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  const seedPsecuLayout = async () => {
    const seeds: Array<{
      name: string;
      mask: string;
      group: "Cash" | "Investments";
      balance: string;
    }> = [
      { name: "Youth Savings", mask: "0001", group: "Cash", balance: "10.29" },
      { name: "Checking", mask: "0002", group: "Cash", balance: "54.83" },
      { name: "Apartment", mask: "0003", group: "Cash", balance: "762.62" },
      {
        name: "6 Month Certificate",
        mask: "0004",
        group: "Investments",
        balance: "2028.07",
      },
    ];
    for (const seed of seeds) {
      const existing = data.accounts.find(
        (account) =>
          account.institution === "PSECU" &&
          account.name.toLowerCase() === seed.name.toLowerCase(),
      );
      await saveAccount({
        ...(existing ? { id: existing.id } : {}),
        name: seed.name,
        mask: seed.mask,
        group: seed.group,
        balance: existing
          ? ((existing.currentBalanceMinor / 100).toFixed(2) === "0.00"
              ? seed.balance
              : (existing.currentBalanceMinor / 100).toFixed(2))
          : seed.balance,
        institution: "PSECU",
      });
    }
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: "PSECU accounts saved",
        description: "Youth Savings, Checking, Apartment, and 6 Month Certificate are on Accounts.",
      }),
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Accounts" icon={Building2Icon}>
        {data.accounts.length === 0 ? (
          <div className="space-y-3 py-1">
            <p className="text-xs text-muted-foreground">
              No accounts yet. Add your PSECU shares and certificates so Overview can use real
              balances.
            </p>
            <Button size="sm" disabled={saving || demo} onClick={() => void seedPsecuLayout()}>
              Use my PSECU balances
            </Button>
          </div>
        ) : (
          data.accounts.map((account) => (
            <div
              key={account.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/40 py-3 last:border-0"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium">
                  {account.name} {account.mask ? `··${account.mask}` : ""}
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {account.institution} · {account.group} · {account.source}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {hidden ? (
                  <div className="text-sm font-semibold">••••••</div>
                ) : (
                  <Input
                    value={draftBalances[account.id] ?? ""}
                    onChange={(event) =>
                      setDraftBalances((prev) => ({ ...prev, [account.id]: event.target.value }))
                    }
                    className="h-8 w-28 text-right"
                    inputMode="decimal"
                    aria-label={`${account.name} balance`}
                  />
                )}
                {!demo ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving || hidden}
                      onClick={() =>
                        void saveAccount({
                          id: account.id,
                          name: account.name,
                          mask: account.mask,
                          group:
                            account.group === "Investments" ? "Investments" : "Cash",
                          balance: draftBalances[account.id] ?? "0",
                          institution: account.institution,
                        })
                      }
                    >
                      Save
                    </Button>
                    {account.source === "manual" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => void removeAccount(account.id)}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          ))
        )}
      </Panel>

      {!demo ? (
        <Panel title="Add account" icon={PlusIcon}>
          <div className="flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Name (e.g. Checking)"
              />
              <Input
                value={mask}
                onChange={(event) => setMask(event.target.value)}
                placeholder="Share # (e.g. 0002)"
              />
              <Input
                value={balance}
                onChange={(event) => setBalance(event.target.value)}
                placeholder="Balance (e.g. 54.83)"
                inputMode="decimal"
              />
              <select
                value={group}
                onChange={(event) =>
                  setGroup(event.target.value === "Investments" ? "Investments" : "Cash")
                }
                className="h-9 rounded-md border border-border/60 bg-background px-3 text-sm"
              >
                <option value="Cash">Cash / share</option>
                <option value="Investments">Certificate / investment</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={saving || !name.trim() || !balance.trim()}
                onClick={() =>
                  void saveAccount({
                    name,
                    mask: mask || undefined,
                    balance,
                    group,
                  }).then(() => {
                    setName("");
                    setMask("");
                    setBalance("");
                  })
                }
              >
                Add account
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => void seedPsecuLayout()}
              >
                Fill PSECU layout from banking
              </Button>
            </div>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

function TransactionsView({ data, hidden }: { data: FinanceWorkspaceData; hidden: boolean }) {
  const [query, setQuery] = useState("");
  const transactions = data.transactions.filter((transaction) =>
    `${transaction.merchantName} ${transaction.category}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="flex flex-col gap-3">
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search merchant or category"
        className="max-w-sm"
      />
      <TransactionsPanel transactions={transactions} hidden={hidden} />
    </div>
  );
}

function TransactionsPanel({
  transactions,
  hidden,
}: {
  transactions: FinancialTransaction[];
  hidden: boolean;
}) {
  return (
    <Panel title="Recent transactions" icon={RefreshCwIcon}>
      <div className="divide-y divide-border/40">
        {transactions.length === 0 ? (
          <div className="py-2 text-xs text-muted-foreground">No transactions yet.</div>
        ) : (
          transactions.map((transaction) => (
            <div
              key={transaction.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{transaction.merchantName}</span>
                  {transaction.pending ? (
                    <span className="rounded border border-border/60 px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      Pending
                    </span>
                  ) : null}
                  {transaction.source === "gmail" ? (
                    <span className="text-[10px] text-muted-foreground">
                      Gmail · {Math.round((transaction.confidence ?? 0) * 100)}%
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {transaction.category} · {new Date(transaction.postedAt).toLocaleDateString()}
                  {transaction.duplicateOfTransactionId ? " · possible duplicate linked" : ""}
                </div>
              </div>
              <div
                className={`text-sm font-medium ${transaction.direction === "income" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
              >
                {hidden
                  ? "••••"
                  : `${transaction.direction === "expense" ? "−" : transaction.direction === "income" ? "+" : ""}${formatMoney(transaction.amountMinor)}`}
              </div>
            </div>
          ))
        )}
      </div>
    </Panel>
  );
}

function RecurringView({
  data,
  hidden,
  subscriptions,
}: {
  data: FinanceWorkspaceData;
  hidden: boolean;
  subscriptions: boolean;
}) {
  const items = data.recurring.filter((item) => !subscriptions || !item.essential);
  return (
    <Panel title={subscriptions ? "Subscriptions" : "Bills"} icon={CalendarClockIcon}>
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center gap-3 border-b border-border/40 py-3 last:border-0"
        >
          <CheckCircle2Icon className="size-4 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{item.name}</div>
            <div className="text-xs text-muted-foreground">
              {item.frequency} · {Math.round(item.confidence * 100)}% confidence · {item.source}
            </div>
          </div>
          <div className="text-sm font-medium">
            {hidden ? "••••" : formatMoney(item.typicalAmountMinor)}
          </div>
        </div>
      ))}
    </Panel>
  );
}

function InsightsView({ data, demo }: { data: FinanceWorkspaceData; demo: boolean }) {
  const duplicates = data.transactions.filter((row) => row.duplicateOfTransactionId);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Notice icon={SparklesIcon} title="Deterministic insights only">
        AI access to financial records is disabled. Parsing uses sender, subject, and amount rules
        only — no models.
      </Notice>
      <Notice icon={AlertTriangleIcon} title="Possible duplicate charges">
        {demo
          ? "The demo Gmail purchase and provider transaction are linked for review rather than silently deleted."
          : duplicates.length > 0
            ? `${duplicates.length} linked duplicate${duplicates.length === 1 ? "" : "s"} kept for review (same amount, day, and merchant).`
            : "Soft duplicates (same amount, day, and merchant) are linked for review rather than deleted."}
      </Notice>
    </div>
  );
}

function ConnectionsView({
  status,
  demoVisible,
  onExitDemo,
  onConnectGoogle,
  onSyncGmail,
  syncing,
}: {
  status: FinanceConnectionStatus | null;
  demoVisible: boolean;
  onExitDemo: () => void;
  onConnectGoogle: () => void;
  onSyncGmail: () => void;
  syncing: boolean;
}) {
  return (
    <Panel title="Finance connections" icon={ShieldCheckIcon}>
      <div className="flex items-center gap-3 rounded-lg border border-border/50 p-3">
        <MailIcon className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Google &amp; Gmail</div>
          <div className="text-xs text-muted-foreground">
            {status?.google.connected ? status.google.email : "Not connected"}
            {status?.ledger.lastSyncedAt
              ? ` · last sync ${new Date(status.ledger.lastSyncedAt).toLocaleString()}`
              : ""}
          </div>
        </div>
        {status?.google.connected ? (
          <Button size="sm" variant="outline" disabled={syncing} onClick={onSyncGmail}>
            {syncing ? "Syncing…" : "Sync"}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={onConnectGoogle}>
            Connect
          </Button>
        )}
      </div>
      {demoVisible ? (
        <div className="mt-3 flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-sm">
          <span>Local demo fixture is visible. It is not saved to an account.</span>
          <Button size="sm" variant="ghost" onClick={onExitDemo}>
            Exit demo
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function SpendingBreakdown({
  transactions,
  hidden,
}: {
  transactions: FinancialTransaction[];
  hidden: boolean;
}) {
  const categories = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of transactions)
      if (transaction.direction === "expense" && !transaction.duplicateOfTransactionId)
        totals.set(
          transaction.category,
          (totals.get(transaction.category) ?? 0) + transaction.amountMinor,
        );
    return [...totals.entries()].toSorted((a, b) => b[1] - a[1]);
  }, [transactions]);
  const max = categories[0]?.[1] ?? 1;
  return (
    <div className="space-y-3">
      {categories.map(([category, amount]) => (
        <div key={category}>
          <div className="mb-1 flex justify-between text-xs">
            <span>{category}</span>
            <span>{hidden ? "••••" : formatMoney(amount)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-muted-foreground/50"
              style={{ width: `${Math.max(6, (amount / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function Metric({
  label,
  value,
  positive = false,
}: {
  label: string;
  value: string;
  positive?: boolean;
}) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div
        className={`mt-1 text-sm font-semibold ${positive ? "text-emerald-600 dark:text-emerald-400" : ""}`}
      >
        {value}
      </div>
    </div>
  );
}
function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof CreditCardIcon;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border/60 bg-card/30 p-4">
      <div className="mb-4 flex items-center gap-2">
        <Icon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}
function Notice({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof AlertTriangleIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3 rounded-lg border border-border/60 bg-card/25 p-4">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div>
        <div className="text-sm font-medium">{title}</div>
        <div className="mt-1 text-xs leading-5 text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
function ConnectionOption({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof LandmarkIcon;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-center gap-3 p-3.5">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <div>
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </div>
    </div>
  );
}
function Placeholder({ title, description }: { title: string; description: string }) {
  return (
    <section className="flex min-h-64 items-center justify-center rounded-xl border border-dashed border-border/60 p-8 text-center">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
    </section>
  );
}

export function FinanceConnectionSettings() {
  const { status, offline, refresh } = useFinanceStatus();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 overflow-y-auto px-6 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Finance connections</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Connect, replace, or disconnect the Google account used for financial alerts.
        </p>
      </div>
      <Panel title="Google & Gmail" icon={MailIcon}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">
              {status?.google.connected ? status.google.email : "No Google account connected"}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {offline
                ? "Finance service unavailable"
                : status?.google.connected
                  ? "OAuth tokens stay in Electron encrypted storage. Sync pulls PSECU alerts and related bill mail with deterministic parsers."
                  : "Connect in Workhorse Desktop. Tokens are stored with Electron encrypted storage."}
            </div>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              void requestGoogleConnection()
                .then(refresh)
                .catch(() => undefined)
            }
          >
            {status?.google.connected ? "Connect a different Google account" : "Connect Google"}
          </Button>
          {status?.google.connected ? (
            <Button
              variant="destructive"
              onClick={() =>
                void requestGoogleDisconnect()
                  .then(refresh)
                  .catch(() => undefined)
              }
            >
              Disconnect
            </Button>
          ) : null}
        </div>
      </Panel>
      <Notice icon={ShieldCheckIcon} title="Least-privilege connection">
        Workhorse will use restricted financial sender and subject searches. Full email bodies, bank
        credentials, and OAuth tokens are not exposed to the renderer.
      </Notice>
    </div>
  );
}
