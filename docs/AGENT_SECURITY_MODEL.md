# Workhorse Agent Security Model

## Trust boundaries

The renderer and model output are untrusted. Secrets, OAuth tokens, browser cookies, unrestricted file paths,
process handles, and shell primitives remain in the Electron main/local server boundary. Local IPC and HTTP
requests use existing authenticated Workhorse channels and origin checks; browser-control services bind only
to loopback and reject forwarded public requests.

## Enforced controls

- Deny by default. A run has an immutable capability manifest containing specific tools, accounts, resource
  scopes, read/write classification, workspace roots, domains, and expiry.
- The dispatcher receives only dispatch, safe memory recall, and draft/schedule proposal abilities.
- External writes require a structured draft, user-visible exact payload, explicit approve/edit/reject
  decision, and a separate one-use commit authorization. Authorization is invalid after edits or expiry.
- Every run has maximum duration, tool-call count, token budget, spend budget, output size, and cancellation.
- Global maximum concurrency and emergency stop prevent new launches and terminate owned process trees.
- Commands use explicit executable plus argument arrays with `shell: false`; user input is never interpolated.
- Logs pass through central secret/path/form-value redaction before persistence or renderer delivery.
- Secrets use Electron `safeStorage`/Windows DPAPI or the existing encrypted Workhorse secret provider.
- Audit records cover grants, revocations, tool attempts, draft decisions/commits, automation claims, browser
  sessions, cancellation, failures, and recovery without storing raw secrets.

## Browser rules

Patchright is optional and disabled by default. Profiles live under Workhorse's `userData`/local data resolver
(normally `%LOCALAPPDATA%\Workhorse\browser-profiles`) and never reuse a primary Chrome profile by default.
Chrome, Edge, or isolated Chromium is launched visibly for login/MFA. Users type credentials in the browser,
not chat. Sessions show domains, deadline, owner run, and terminate control. Risky Chromium flags, remote
debugging exposure, access-control circumvention, and sensitive-value logging are prohibited.

## Recovery

On restart, running work becomes interrupted unless a runtime proves resumability. Pending drafts remain
uncommitted. Scheduler leases expire safely and idempotency keys prevent duplicate jobs. Browser and agent
process trees are reconciled and terminated when ownership cannot be proven.
