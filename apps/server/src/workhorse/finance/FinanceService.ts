// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

import { linkSoftDuplicates } from "./dedup.ts";
import { parseFinanceEmail, type GmailIngestMessage } from "./psecuParse.ts";
import type {
  FinanceConnectionStatus,
  FinanceFeatureFlags,
  FinanceSnapshot,
  FinanceSnapshotAccount,
  FinanceSnapshotRecurring,
  FinanceSnapshotTransaction,
} from "./types.ts";

const enabled = (value: string | undefined, fallback = false) =>
  value === undefined ? fallback : value.trim().toLowerCase() === "true";

type GoogleConnectionMeta = {
  email: string;
  scopes: string[];
  connectedAt: string;
};

type PersistedFinanceState = {
  google?: GoogleConnectionMeta;
  lastSyncedAt?: string;
  ingestedGmailIds?: string[];
  accounts?: FinanceSnapshotAccount[];
  transactions?: FinanceSnapshotTransaction[];
  recurring?: FinanceSnapshotRecurring[];
};

const PSECU_ACCOUNT_ID = "gmail-psecu-checking";

function ensurePsecuAccount(
  accounts: FinanceSnapshotAccount[],
  syncedAt: string,
  balanceMinor?: number,
): FinanceSnapshotAccount[] {
  const existing = accounts.find((account) => account.id === PSECU_ACCOUNT_ID);
  if (existing) {
    return accounts.map((account) =>
      account.id === PSECU_ACCOUNT_ID
        ? {
            ...account,
            lastSyncedAt: syncedAt,
            ...(balanceMinor !== undefined
              ? {
                  currentBalanceMinor: balanceMinor,
                  availableBalanceMinor: balanceMinor,
                }
              : {}),
            health: "healthy" as const,
            source: "gmail" as const,
          }
        : account,
    );
  }
  // Prefer manual PSECU share/certificate rows over a synthetic Gmail checking account.
  const hasManualPsecu = accounts.some(
    (account) => account.source === "manual" && /psecu/i.test(account.institution),
  );
  if (hasManualPsecu || balanceMinor === undefined) return accounts;
  return [
    {
      id: PSECU_ACCOUNT_ID,
      name: "PSECU Checking",
      institution: "PSECU",
      group: "Cash",
      currentBalanceMinor: balanceMinor,
      availableBalanceMinor: balanceMinor,
      currency: "USD",
      source: "gmail",
      health: "healthy",
      lastSyncedAt: syncedAt,
    },
    ...accounts,
  ];
}

function parseBalanceToMinor(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Whole numbers from the form are dollars; fractional numbers are dollars too.
    return Math.round(raw * 100);
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[$,\s]/g, "").trim();
  if (!cleaned) return null;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

function upsertBill(
  recurring: FinanceSnapshotRecurring[],
  input: {
    name: string;
    amountMinor: number;
    nextExpectedAt: string;
    autoPay: boolean;
    confidence: number;
  },
): FinanceSnapshotRecurring[] {
  const key = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const existingIndex = recurring.findIndex(
    (item) =>
      item.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim() === key,
  );
  const row: FinanceSnapshotRecurring = {
    id:
      existingIndex >= 0
        ? recurring[existingIndex]!.id
        : `bill-${createHash("sha1").update(key).digest("hex").slice(0, 12)}`,
    name: input.name,
    typicalAmountMinor: input.amountMinor,
    nextExpectedAt: input.nextExpectedAt,
    frequency: "monthly",
    autoPay: input.autoPay,
    essential: !/stream|spotify|netflix|hulu|disney|subscription/i.test(input.name),
    confidence: input.confidence,
    source: "gmail",
  };
  if (existingIndex >= 0) {
    const next = [...recurring];
    next[existingIndex] = row;
    return next;
  }
  return [...recurring, row];
}

export class FinanceService {
  private readonly environment: NodeJS.ProcessEnv;
  private readonly statePath: string | null;
  private google: GoogleConnectionMeta | null = null;
  private lastSyncedAt: string | undefined;
  private ingestedGmailIds = new Set<string>();
  private accounts: FinanceSnapshotAccount[] = [];
  private transactions: FinanceSnapshotTransaction[] = [];
  private recurring: FinanceSnapshotRecurring[] = [];

  constructor(
    environment: NodeJS.ProcessEnv = process.env,
    statePath: string | null = null,
  ) {
    this.environment = environment;
    this.statePath = statePath;
    this.load();
  }

  private flags(): FinanceFeatureFlags {
    return {
      financeWorkspaceEnabled: enabled(this.environment.WORKHORSE_FINANCE_WORKSPACE_ENABLED, true),
      financeLiveBankConnectionsEnabled: enabled(
        this.environment.WORKHORSE_FINANCE_LIVE_BANK_CONNECTIONS_ENABLED,
      ),
      financeGmailIngestionEnabled: enabled(
        this.environment.WORKHORSE_FINANCE_GMAIL_INGESTION_ENABLED,
        true,
      ),
      financeImportsEnabled: enabled(this.environment.WORKHORSE_FINANCE_IMPORTS_ENABLED),
      financeAIInsightsEnabled: enabled(this.environment.WORKHORSE_FINANCE_AI_INSIGHTS_ENABLED),
      financeNotificationsEnabled: enabled(this.environment.WORKHORSE_FINANCE_NOTIFICATIONS_ENABLED),
    };
  }

  private oauthConfigured(): boolean {
    return Boolean(
      this.environment.WORKHORSE_GOOGLE_CLIENT_ID?.trim() &&
        this.environment.WORKHORSE_GOOGLE_CLIENT_SECRET?.trim(),
    );
  }

  private load(): void {
    if (!this.statePath || !existsSync(this.statePath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.statePath, "utf8")) as PersistedFinanceState;
      if (
        raw.google &&
        typeof raw.google.email === "string" &&
        raw.google.email.trim() &&
        Array.isArray(raw.google.scopes)
      ) {
        this.google = {
          email: raw.google.email.trim(),
          scopes: raw.google.scopes.filter((scope): scope is string => typeof scope === "string"),
          connectedAt:
            typeof raw.google.connectedAt === "string" && raw.google.connectedAt.trim()
              ? raw.google.connectedAt
              : new Date().toISOString(),
        };
      }
      if (typeof raw.lastSyncedAt === "string") this.lastSyncedAt = raw.lastSyncedAt;
      if (Array.isArray(raw.ingestedGmailIds)) {
        this.ingestedGmailIds = new Set(
          raw.ingestedGmailIds.filter(
            (id): id is string => typeof id === "string" && id.length > 0,
          ),
        );
      }
      if (Array.isArray(raw.accounts)) this.accounts = raw.accounts;
      if (Array.isArray(raw.transactions)) this.transactions = raw.transactions;
      if (Array.isArray(raw.recurring)) this.recurring = raw.recurring;
    } catch {
      this.google = null;
    }
  }

  private persist(): void {
    if (!this.statePath) return;
    mkdirSync(path.dirname(this.statePath), { recursive: true });
    const payload: PersistedFinanceState = {
      ...(this.google ? { google: this.google } : {}),
      ...(this.lastSyncedAt ? { lastSyncedAt: this.lastSyncedAt } : {}),
      ingestedGmailIds: [...this.ingestedGmailIds],
      accounts: this.accounts,
      transactions: this.transactions,
      recurring: this.recurring,
    };
    const tmp = `${this.statePath}.${createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8)}.tmp`;
    writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8");
    renameSync(tmp, this.statePath);
  }

  private clearLedger(): void {
    this.lastSyncedAt = undefined;
    this.ingestedGmailIds = new Set();
    this.accounts = [];
    this.transactions = [];
    this.recurring = [];
  }

  status(): FinanceConnectionStatus {
    return {
      flags: this.flags(),
      google: {
        connected: this.google !== null,
        oauthConfigured: this.oauthConfigured(),
        ...(this.google ? { email: this.google.email } : {}),
        scopes: this.google?.scopes ?? [],
      },
      ledger: {
        hasData:
          this.transactions.length > 0 || this.recurring.length > 0 || this.accounts.length > 0,
        ...(this.lastSyncedAt ? { lastSyncedAt: this.lastSyncedAt } : {}),
        transactionCount: this.transactions.length,
        billCount: this.recurring.length,
      },
    };
  }

  snapshot(): FinanceSnapshot {
    return {
      accounts: this.accounts,
      transactions: [...this.transactions].sort(
        (a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt),
      ),
      recurring: [...this.recurring].sort(
        (a, b) => Date.parse(a.nextExpectedAt) - Date.parse(b.nextExpectedAt),
      ),
      ...(this.lastSyncedAt ? { lastSyncedAt: this.lastSyncedAt } : {}),
    };
  }

  registerGoogleConnection(input: {
    email: string;
    scopes: readonly string[];
  }): { ok: true } | { ok: false; error: string } {
    const email = input.email.trim();
    if (!email) {
      return { ok: false, error: "A Google account email is required." };
    }
    this.google = {
      email,
      scopes: [...input.scopes],
      connectedAt: new Date().toISOString(),
    };
    this.persist();
    return { ok: true };
  }

  disconnectGoogle(): { ok: true; disconnected: boolean } {
    const wasConnected = this.google !== null;
    this.google = null;
    this.clearLedger();
    this.persist();
    return { ok: true, disconnected: wasConnected };
  }

  googleConnectionUnavailable(): { ok: false; error: string } {
    return {
      ok: false,
      error:
        "Use Workhorse Desktop to connect Google. OAuth tokens are stored with Electron encrypted storage and cannot be completed from a browser-only session.",
    };
  }

  upsertManualAccount(input: {
    id?: string;
    name: string;
    institution?: string;
    group?: FinanceSnapshotAccount["group"];
    mask?: string;
    balance: string | number;
  }): { ok: true; snapshot: FinanceSnapshot } | { ok: false; error: string } {
    const name = input.name.trim();
    if (!name) return { ok: false, error: "Account name is required." };
    const balanceMinor = parseBalanceToMinor(input.balance);
    if (balanceMinor === null || balanceMinor < 0) {
      return { ok: false, error: "Enter a valid balance like 54.83." };
    }
    const group = input.group ?? "Cash";
    const institution = (input.institution?.trim() || "PSECU").slice(0, 80);
    const mask = input.mask?.replace(/\D/g, "").slice(-4);
    const syncedAt = new Date().toISOString();
    const id =
      input.id?.trim() ||
      `manual-${createHash("sha1").update(`${institution}|${name}|${mask ?? ""}`).digest("hex").slice(0, 12)}`;

    const row: FinanceSnapshotAccount = {
      id,
      name,
      institution,
      group,
      ...(mask ? { mask } : {}),
      currentBalanceMinor: balanceMinor,
      availableBalanceMinor: balanceMinor,
      currency: "USD",
      source: "manual",
      health: "manual",
      lastSyncedAt: syncedAt,
    };

    const existingIndex = this.accounts.findIndex((account) => account.id === id);
    if (existingIndex >= 0) {
      const next = [...this.accounts];
      next[existingIndex] = {
        ...next[existingIndex]!,
        ...row,
        // Keep gmail source if this was the synthetic row being edited as manual replacement.
        source: next[existingIndex]!.source === "gmail" ? "manual" : next[existingIndex]!.source,
      };
      this.accounts = next;
    } else {
      this.accounts = [...this.accounts, row];
    }
    this.lastSyncedAt = syncedAt;
    this.persist();
    return { ok: true, snapshot: this.snapshot() };
  }

  deleteAccount(accountId: string): { ok: true; snapshot: FinanceSnapshot } | { ok: false; error: string } {
    const id = accountId.trim();
    if (!id) return { ok: false, error: "Account id is required." };
    const before = this.accounts.length;
    this.accounts = this.accounts.filter((account) => account.id !== id);
    if (this.accounts.length === before) {
      return { ok: false, error: "Account not found." };
    }
    this.lastSyncedAt = new Date().toISOString();
    this.persist();
    return { ok: true, snapshot: this.snapshot() };
  }

  ingestGmailMessages(
    messages: GmailIngestMessage[],
  ): { ok: true; snapshot: FinanceSnapshot } | { ok: false; error: string } {
    if (!this.google) {
      return { ok: false, error: "Connect Google before syncing Gmail alerts." };
    }

    const syncedAt = new Date().toISOString();
    let parsed = 0;
    let skippedDuplicate = 0;
    let skippedUnmatched = 0;
    let latestBalance: number | undefined;
    let accounts = [...this.accounts];
    let transactions = [...this.transactions];
    let recurring = [...this.recurring];

    for (const message of messages) {
      if (!message.gmailId?.trim()) {
        skippedUnmatched += 1;
        continue;
      }
      if (this.ingestedGmailIds.has(message.gmailId)) {
        skippedDuplicate += 1;
        continue;
      }

      const event = parseFinanceEmail(message);
      this.ingestedGmailIds.add(message.gmailId);

      if (!event) {
        skippedUnmatched += 1;
        continue;
      }

      parsed += 1;
      if (event.availableBalanceMinor !== undefined) {
        latestBalance = event.availableBalanceMinor;
      }

      if (event.kind === "bill") {
        recurring = upsertBill(recurring, {
          name: event.merchantName,
          amountMinor: event.amountMinor,
          nextExpectedAt: event.nextExpectedAt ?? event.postedAt,
          autoPay: event.autoPay === true,
          confidence: event.confidence,
        });
        // Bills also appear as upcoming obligations; skip expense double-count unless it looks posted.
        if (!/\b(paid|posted|completed)\b/i.test(`${event.subject} ${event.originalDescription}`)) {
          continue;
        }
      }

      const txId = `gmail-${createHash("sha1").update(message.gmailId).digest("hex").slice(0, 16)}`;
      transactions.push({
        id: txId,
        accountId: PSECU_ACCOUNT_ID,
        merchantName: event.merchantName,
        originalDescription: event.originalDescription,
        amountMinor: event.amountMinor,
        currency: event.currency,
        direction: event.direction,
        postedAt: event.postedAt,
        pending: event.pending,
        category: event.category,
        source: "gmail",
        confidence: event.confidence,
      });
    }

    transactions = linkSoftDuplicates(transactions);
    accounts = ensurePsecuAccount(accounts, syncedAt, latestBalance);

    this.accounts = accounts;
    this.transactions = transactions;
    this.recurring = recurring;
    this.lastSyncedAt = syncedAt;
    this.persist();

    return {
      ok: true,
      snapshot: {
        ...this.snapshot(),
        ingestStats: {
          scanned: messages.length,
          parsed,
          skippedDuplicate,
          skippedUnmatched,
        },
      },
    };
  }
}
