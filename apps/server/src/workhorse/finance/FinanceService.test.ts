// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { describe, expect, it } from "@effect/vitest";
import * as NodeFs from "node:fs";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";

import { FinanceService } from "./FinanceService.ts";

describe("FinanceService", () => {
  it("enables the workspace and Gmail ingestion by default", () => {
    const status = new FinanceService({}).status();
    expect(status.flags).toEqual({
      financeWorkspaceEnabled: true,
      financeLiveBankConnectionsEnabled: false,
      financeGmailIngestionEnabled: true,
      financeImportsEnabled: false,
      financeAIInsightsEnabled: false,
      financeNotificationsEnabled: false,
    });
    expect(status.google.connected).toBe(false);
    expect(status.ledger.hasData).toBe(false);
  });

  it("can disable Gmail ingestion via env", () => {
    const status = new FinanceService({
      WORKHORSE_FINANCE_GMAIL_INGESTION_ENABLED: "false",
    }).status();
    expect(status.flags.financeGmailIngestionEnabled).toBe(false);
  });

  it("never claims Google is connected merely because OAuth is configured", () => {
    const status = new FinanceService({
      WORKHORSE_GOOGLE_CLIENT_ID: "client-id",
      WORKHORSE_GOOGLE_CLIENT_SECRET: "client-secret",
    }).status();
    expect(status.google.oauthConfigured).toBe(true);
    expect(status.google.connected).toBe(false);
  });

  it("persists Google connection metadata without treating env as connected", () => {
    const dir = NodeFs.mkdtempSync(NodePath.join(NodeOs.tmpdir(), "finance-google-"));
    const statePath = NodePath.join(dir, "google.json");
    const service = new FinanceService(
      {
        WORKHORSE_GOOGLE_CLIENT_ID: "client-id",
        WORKHORSE_GOOGLE_CLIENT_SECRET: "client-secret",
      },
      statePath,
    );

    expect(service.registerGoogleConnection({ email: "you@gmail.com", scopes: ["email"] })).toEqual(
      { ok: true },
    );
    expect(service.status().google).toEqual({
      connected: true,
      oauthConfigured: true,
      email: "you@gmail.com",
      scopes: ["email"],
    });

    const reloaded = new FinanceService(
      {
        WORKHORSE_GOOGLE_CLIENT_ID: "client-id",
        WORKHORSE_GOOGLE_CLIENT_SECRET: "client-secret",
      },
      statePath,
    );
    expect(reloaded.status().google.connected).toBe(true);
    expect(reloaded.disconnectGoogle()).toEqual({ ok: true, disconnected: true });
    expect(reloaded.status().google.connected).toBe(false);
  });

  it("ingests PSECU and related emails with message-id and soft dedup", () => {
    const dir = NodeFs.mkdtempSync(NodePath.join(NodeOs.tmpdir(), "finance-ingest-"));
    const statePath = NodePath.join(dir, "ledger.json");
    const service = new FinanceService(
      {
        WORKHORSE_GOOGLE_CLIENT_ID: "client-id",
        WORKHORSE_GOOGLE_CLIENT_SECRET: "client-secret",
        WORKHORSE_FINANCE_GMAIL_INGESTION_ENABLED: "true",
      },
      statePath,
    );
    service.registerGoogleConnection({ email: "you@gmail.com", scopes: ["gmail.readonly"] });

    const first = service.ingestGmailMessages([
      {
        gmailId: "m1",
        from: "PSECU <alerts@notifications.psecu.com>",
        subject: "Debit Card Purchase",
        internalDate: "2026-07-15T12:00:00.000Z",
        snippet: "",
        bodyText: "A debit card purchase of $6.75 was made at Coffee House on 07/15/2026.",
      },
      {
        gmailId: "m2",
        from: "Billing <bills@fiber.example>",
        subject: "Payment due",
        internalDate: "2026-07-12T12:00:00.000Z",
        snippet: "",
        bodyText: "Your Fiber Internet bill of $79.99 is due on 07/22/2026. Autopay is on.",
      },
    ]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.snapshot.transactions).toHaveLength(1);
    expect(first.snapshot.recurring).toHaveLength(1);
    expect(first.snapshot.ingestStats).toEqual({
      scanned: 2,
      parsed: 2,
      skippedDuplicate: 0,
      skippedUnmatched: 0,
    });

    const second = service.ingestGmailMessages([
      {
        gmailId: "m1",
        from: "PSECU <alerts@notifications.psecu.com>",
        subject: "Debit Card Purchase",
        internalDate: "2026-07-15T12:00:00.000Z",
        snippet: "",
        bodyText: "A debit card purchase of $6.75 was made at Coffee House on 07/15/2026.",
      },
      {
        gmailId: "m3",
        from: "PSECU <alerts@notifications.psecu.com>",
        subject: "Debit Card Purchase",
        internalDate: "2026-07-15T18:00:00.000Z",
        snippet: "",
        bodyText: "A debit card purchase of $6.75 was made at COFFEE HOUSE 0182 on 07/15/2026.",
      },
    ]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.snapshot.ingestStats?.skippedDuplicate).toBe(1);
    expect(second.snapshot.transactions).toHaveLength(2);
    expect(second.snapshot.transactions.some((row) => row.duplicateOfTransactionId)).toBe(true);
  });

  it("upserts manual PSECU share balances", () => {
    const dir = NodeFs.mkdtempSync(NodePath.join(NodeOs.tmpdir(), "finance-manual-"));
    const service = new FinanceService({}, NodePath.join(dir, "ledger.json"));
    const saved = service.upsertManualAccount({
      name: "Checking",
      institution: "PSECU",
      mask: "0002",
      group: "Cash",
      balance: "54.83",
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.snapshot.accounts).toHaveLength(1);
    expect(saved.snapshot.accounts[0]).toMatchObject({
      name: "Checking",
      currentBalanceMinor: 5483,
      source: "manual",
      mask: "0002",
    });
  });
});
