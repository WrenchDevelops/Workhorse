# Finance workspace

The Finance workspace lives under Work > Finance and follows Workhorse's existing shell, sidebar,
typography, spacing, and settings navigation. The foundation contains provider-neutral account and
transaction types, integer minor-unit money handling, Google/Gmail onboarding, overview/accounts/
transactions/bills/subscriptions/budgets/insights/connections sections, and labeled local demo
fixtures.

## Connection state

Google is never shown as connected based on client configuration alone. In Workhorse Desktop,
**Connect Google & Gmail** runs authorization-code + PKCE in the Electron main process, opens the
system browser, validates state on a loopback callback (`http://127.0.0.1:17873/oauth/callback` by
default), encrypts refresh/access tokens with Electron `safeStorage`, and registers only account
display metadata (email + scopes) with the local Workhorse server.

Register that exact redirect URI on the Google OAuth Web client. Override with
`WORKHORSE_GOOGLE_REDIRECT_URI` if needed. Browser-only sessions cannot complete connect — tokens
must live in Electron encrypted storage.

Settings > Finance Connections is the permanent place to disconnect or replace the Google account.

## Gmail ingestion (deterministic, no AI)

With Gmail ingestion on by default (`WORKHORSE_FINANCE_GMAIL_INGESTION_ENABLED=true`, or
unset), **Sync Gmail**:

1. Desktop main process refreshes the access token and calls Gmail (`gmail.readonly`).
2. Restricted search prefers `alerts@notifications.psecu.com` / `psecu.com`, and also scans related
   bill/payment subjects.
3. Sanitized message payloads (no OAuth tokens) are posted to `/api/workhorse/finance/gmail/ingest`.
4. Server-side regex parsers extract purchase/deposit/withdrawal/bill fields. Unmatched mail is
   skipped — nothing is sent to an LLM.
5. Dedup: Gmail message ids are ingested once; soft duplicates (same amount, calendar day ±1,
   normalized merchant) are linked via `duplicateOfTransactionId` for review.

## Feature flags

- `WORKHORSE_FINANCE_WORKSPACE_ENABLED=true`
- `WORKHORSE_FINANCE_LIVE_BANK_CONNECTIONS_ENABLED=false`
- `WORKHORSE_FINANCE_GMAIL_INGESTION_ENABLED=true`
- `WORKHORSE_FINANCE_IMPORTS_ENABLED=false`
- `WORKHORSE_FINANCE_AI_INSIGHTS_ENABLED=false`
- `WORKHORSE_FINANCE_NOTIFICATIONS_ENABLED=false`

No live bank provider is selected in this phase. Plaid, Teller, MX, Finicity, and Akoya must be
evaluated against current live-account pricing and terms immediately before the sandbox-provider phase.
