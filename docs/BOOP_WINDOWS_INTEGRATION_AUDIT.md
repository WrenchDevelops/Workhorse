# Boop Windows Integration Audit

## Reference baseline

- Upstream: `https://github.com/raroque/boop-agent`
- Snapshot commit: `31979130b1371acd9defbea115279a06c63c1fb4`
- Snapshot date: 2026-07-16
- Preserved location: `third_party/boop-agent-reference/`
- License: MIT, copyright 2026 Chris Raroque. The upstream `LICENSE` is unchanged.
- Reference policy: read-only design input. Workhorse must never import, execute, package, or launch code from this directory.

## Workhorse baseline

The production application is the `t3code` Electron/web/server monorepo. The sibling `workhorse/`
folder identifies itself as a superseded prototype and is not an integration target. Existing Workhorse
provider drivers, model selection, WebSocket routing, Electron lifecycle, local storage, MCP permissions,
authentication, navigation, and UI remain authoritative.

On the Phase 1 baseline, `pnpm run build:desktop` succeeds on Windows. `pnpm exec vp check` fails on
63 pre-existing formatting findings and `pnpm exec vp run typecheck` fails on three pre-existing Effect
diagnostics in `DesktopClerk.ts`, `ElectronProtocol.test.ts`, and `DesktopWindow.ts`. These failures were
present before adapted runtime work and must not be hidden with unrelated bulk edits.

## Directory-by-directory classification

| Boop path                                          | Classification                             | Workhorse decision                                                                                                                                                                                     |
| -------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.agents/skills/`                                  | Portable, requires adaptation              | Extract only generally useful execution-skill content into a canonical Workhorse skill source. Exclude Convex and Boop-upgrade skills.                                                                 |
| `.agents/skills/convex*/`                          | Irrelevant                                 | Exclude; persistence is provider-neutral and Workhorse-owned.                                                                                                                                          |
| `.agents/skills/upgrade-boop/`                     | Irrelevant                                 | Exclude product-specific upgrade behavior.                                                                                                                                                             |
| `.agents/skills/youtube-script-writer/`            | Portable, optional                         | Deferred until Workhorse has a canonical skill registry.                                                                                                                                               |
| `.claude/skills/`                                  | Portable, requires adaptation              | Do not copy as a second source; generate provider mirrors from canonical Workhorse skills.                                                                                                             |
| `assets/`                                          | Irrelevant/macOS-only                      | Exclude Boop brand, mascot, screenshots, `.icns`, iMessage imagery, and desktop icons.                                                                                                                 |
| `convex/`                                          | Portable concepts, requires redesign       | Study schemas and lifecycle rules. Reimplement behind Workhorse stores; never couple renderer or domain services to Convex.                                                                            |
| `debug/`                                           | Portable UX concepts, requires adaptation  | Rebuild safe activity, memory, automation, connection, and usage views inside existing Workhorse routes/components. Exclude styling, mascot, Boop branding, Apple UI, and standalone socket dashboard. |
| `debug/public/integration-icons/`                  | Mixed                                      | Exclude Apple/iMessage icons. Prefer Workhorse's existing integration icon system for supported services.                                                                                              |
| `debug/src/components/`                            | Portable concepts, requires adaptation     | Agents, Automations, Browser, Connections, Consolidation, Dashboard, Events, and Memory panels are design references only. `AppleSection.tsx` is excluded.                                             |
| `docs/superpowers/specs/`                          | Portable concept                           | Image reference design informs controlled attachment IDs; do not copy unrestricted paths or provider-specific transport.                                                                               |
| `electron/`                                        | Irrelevant/unsafe                          | Exclude the entire second app, preload, status window, tray/process manager, packaging, setup, and branding.                                                                                           |
| `scripts/`                                         | Mostly irrelevant/unsafe                   | Exclude setup/dev/desktop/Sendblue/ngrok/deployment scripts. `preload-embeddings.ts` and generic command-resolution ideas may inform tests only after Windows review.                                  |
| `server/apple/`                                    | macOS-only                                 | Exclude every file and capability.                                                                                                                                                                     |
| `server/apple-routes.ts`                           | macOS-only                                 | Exclude.                                                                                                                                                                                               |
| `server/browser/`                                  | Portable, requires security redesign       | Deferred. Reimplement optional Patchright support using Workhorse data paths, Windows browser discovery, localhost-only control, session ownership, timeouts, and redaction.                           |
| `server/images/`                                   | Windows-compatible and useful              | Adapt MIME validation, content blocks, cleanup, and provider translation around Workhorse attachment IDs.                                                                                              |
| `server/integrations/`                             | Portable, requires adaptation              | Adapt registry/loader ideas to Workhorse MCP and native integrations with per-run scopes. Exclude `apple-loader.ts`.                                                                                   |
| `server/memory/`                                   | Portable, requires adaptation              | Adapt extraction, explicit-write tools, decay/cleanup, and tiers behind `MemoryStore`.                                                                                                                 |
| `server/runtimes/`                                 | Windows-compatible but requires adaptation | Reuse interface concepts and behavior tests. Workhorse's existing provider stack and generated Codex protocol remain canonical.                                                                        |
| `server/runtimes/codex-app-server-protocol/`       | Useful but duplicate                       | Do not copy into application code; Workhorse already owns `effect-codex-app-server` and provider contracts.                                                                                            |
| `server/interaction-agent.ts`                      | Useful architecture, unsafe if copied      | Reimplement a capability-free dispatcher that produces explicit task descriptions. Never grant general tools to it.                                                                                    |
| `server/execution-agent.ts`                        | Useful architecture, requires redesign     | Reimplement scoped runs, safe events, cancellation, usage, limits, and lifecycle in Workhorse.                                                                                                         |
| `server/heartbeat.ts`                              | Portable concept                           | Adapt heartbeat/crash detection into the Workhorse supervisor.                                                                                                                                         |
| `server/automations.ts`, `automation-tools.ts`     | Portable concept, unsafe scheduler         | Reimplement with persistent leases/idempotency and one authoritative scheduler. Remove iMessage delivery and Convex coupling.                                                                          |
| `server/draft-tools.ts`                            | Portable and useful                        | Reimplement structured draft, review, edit/reject, and separate commit. Prompt approval alone is insufficient.                                                                                         |
| `server/consolidation.ts`                          | Portable concept, requires redesign        | Adapt proposer/adversary/judge semantics behind `MemoryStore`; add deterministic guards and audit records.                                                                                             |
| `server/composio*.ts`                              | Portable, optional                         | Deferred until scoped registry and secret storage are complete. No automatic connections or webhook exposure.                                                                                          |
| `server/convex-client.ts`                          | Irrelevant                                 | Exclude.                                                                                                                                                                                               |
| `server/sendblue*.ts`                              | Prohibited                                 | Exclude all transport, signing, media, deduplication, and message-send behavior.                                                                                                                       |
| `server/proactive-email.ts`                        | External write                             | Deferred until draft approval and a scoped email integration exist. Never send directly.                                                                                                               |
| `server/index.ts`, `broadcast.ts`, `self-tools.ts` | Product-specific/unsafe                    | Do not transplant. Rebuild needed narrow behavior in the existing Workhorse server and typed contracts.                                                                                                |
| `server/local-access.ts`                           | Portable security concept                  | Adapt localhost/proxy rejection tests for any internal browser service.                                                                                                                                |
| `server/privacy.ts`, `error-format.ts`, `usage.ts` | Windows-compatible and useful              | Adapt redaction, safe error shaping, token accounting, cost estimates, and tests.                                                                                                                      |
| `server/runtime-config.ts`                         | Portable, requires adaptation              | Merge reasoning effort/runtime health into existing model settings. Exclude Apple settings and Boop paths.                                                                                             |
| `test/`                                            | Mixed                                      | Port deterministic runtime, image, browser-security, integration-scope, and memory-model tests. Exclude Apple, Sendblue, webhook, and Boop demo tests.                                                 |
| Root docs/config                                   | Reference only                             | Preserve unchanged. Do not use Boop's package scripts, dependencies, branding, environment schema, or packaging.                                                                                       |

## Explicit macOS and Apple exclusion ledger

The following reference paths and their associated behavior are permanently excluded from Workhorse:

- `server/apple/client.ts`, `contacts-local.ts`, `messages-local.ts`, `notes-local.ts`,
  `reminders-local.ts`, and `tools.ts`.
- `server/apple-routes.ts` and `server/integrations/apple-loader.ts`.
- `debug/src/components/AppleSection.tsx` and all Apple/iMessage integration icons.
- `test/apple-bridge.test.ts`.
- `assets/boop.icns` and the `build.mac` DMG/ZIP configuration in Boop's `package.json`.
- Every `~/Library/*` database path, AppleScript/`osascript` call, Full Disk Access flow,
  Automation permission prompt, `.app` installer, Dock behavior, Homebrew-only instruction, and
  macOS Chrome/process discovery branch.

These are not feature-flagged candidates. They must not enter application packages or dependencies.

## Unsafe behavior requiring redesign

- Boop's dispatcher safety is substantially prompt-driven; Workhorse requires code-enforced capability sets.
- Boop creates automations enabled by default and uses an in-process cron model without a durable lease.
- Boop draft approval is coupled to conversation text and a direct commit tool; Workhorse needs typed,
  immutable approval snapshots and authorization bound to the exact payload.
- Boop persistence is directly imported from Convex throughout domain modules.
- Browser settings allow risk-bearing flags such as `--no-sandbox`; Workhorse must use a strict allowlist,
  Workhorse-owned profiles, visible sessions, and process-tree cleanup.
- Tool results and agent logs need a single central redaction boundary before persistence or renderer delivery.
- The second Electron process, public tunnel, and webhook-oriented control plane are incompatible with the
  requested Workhorse process and network model.

## Phase gates

Each phase must add deterministic tests, pass affected-package tests, produce a successful Windows desktop
build, and update `AGENT_INTEGRATION_STATUS.md`. Browser automation, accounts, writes, and schedules remain
off until separately enabled by the user after their respective phase is complete.
