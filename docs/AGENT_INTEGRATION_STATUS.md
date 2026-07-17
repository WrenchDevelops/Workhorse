# Workhorse Agent Integration Status

Status reflects application code only. The preserved reference snapshot is not an integration.

| Component                                          | Status        | Notes                                                                                                      |
| -------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| Preserved upstream source and MIT license          | Integrated    | Read-only snapshot at commit `31979130b1371acd9defbea115279a06c63c1fb4`.                                   |
| Existing Workhorse Codex app-server/provider stack | Integrated    | Remains canonical; Boop's generated protocol is duplicate reference material.                              |
| Runtime-independent execution interface            | Adapted       | Early `WorkAgentEngine` interface exists; needs streaming, limits, health, and provider-stack convergence. |
| Claude execution runtime                           | Deferred      | Existing Claude provider behavior must be adapted behind the supervisor contract.                          |
| Runtime/model selection                            | Adapted       | Merge agent settings into the existing Workhorse provider/model picker.                                    |
| Codex reasoning effort                             | Deferred      | Add through existing model/provider contracts, not a second settings system.                               |
| Runtime health checks                              | Deferred      | Must distinguish missing/auth/version/protocol/startup states.                                             |
| Token, usage, and cost accounting                  | Deferred      | Schema and safe display required; subscription cost must not be fabricated.                                |
| Capability-free dispatcher                         | Reimplemented | Early prompt classifier exists but is not yet a hardened dispatcher.                                       |
| Focused execution agents                           | Reimplemented | Early task/run engine exists; capability manifests and provider integration remain.                        |
| Streaming safe progress                            | Deferred      | No hidden chain-of-thought.                                                                                |
| Cancellation                                       | Adapted       | Abort exists; Windows process-tree proof and crash recovery remain.                                        |
| Retry/timeouts/crash detection                     | Deferred      | Required before Phase 3 completion.                                                                        |
| Lifecycle/activity diagnostics                     | Adapted       | Early Work UI and timeline exist; tool, usage, cost, origin, approval, retry fields remain.                |
| Persistence interfaces                             | Deferred      | Existing JSON/SQLite services need explicit store boundaries.                                              |
| Memory explicit writes/search                      | Adapted       | Workhorse local memory exists; lifecycle controls are incomplete.                                          |
| Memory extraction, tiers, decay, access, pruning   | Deferred      | Reimplement behind `MemoryStore`.                                                                          |
| Memory consolidation/contradictions/supersession   | Deferred      | Reimplement with auditable decisions.                                                                      |
| Memory inspect/edit/pin/delete UI                  | Deferred      | Complete deletion must remove indexes and embeddings.                                                      |
| Scoped integration registry                        | Adapted       | Workhorse registry/MCP permissions exist; per-run materialization is incomplete.                           |
| Existing Workhorse native integrations             | Integrated    | Preserve and scope; do not auto-load all tools.                                                            |
| Optional Composio                                  | Deferred      | Requires secret manager, account scoping, and explicit connect flow.                                       |
| Custom MCP servers/local tools                     | Adapted       | Existing MCP layer; capability binding and read/write metadata remain.                                     |
| Multiple integration accounts                      | Deferred      | Account identity must be explicit per tool/run.                                                            |
| Patchright browser automation                      | Deferred      | Experimental, off by default; Windows manager/security work required.                                      |
| Structured draft approval                          | Reimplemented | Early approval classification is not the required prepare/review/commit workflow.                          |
| External write commit gate                         | Blocked       | Blocked until typed drafts and capability broker exist.                                                    |
| Natural-language automations                       | Reimplemented | Early parser/store exists; current auto-enable and scheduler semantics are not production-safe.            |
| Scheduler leases/idempotency/recovery              | Deferred      | Must have one authority and sleep/restart recovery.                                                        |
| Automation run history/UI                          | Deferred      | Definitions are visible; durable attempts and previous/upcoming runs remain.                               |
| Controlled images/attachments                      | Deferred      | Adapt MIME/content-block concepts around opaque Workhorse attachment IDs.                                  |
| Canonical cross-runtime skills                     | Deferred      | Define source and build-time provider mirrors.                                                             |
| Boop Electron shell/UI/branding/setup/packaging    | Excluded      | Workhorse shell and UI remain primary.                                                                     |
| Convex-coupled domain/persistence code             | Excluded      | Concepts only; no renderer or domain coupling to Convex.                                                   |
| Sendblue/iMessage/SMS/webhooks/typing/phone IDs    | Excluded      | Entire communication transport is prohibited.                                                              |
| Public ngrok startup/registration for Sendblue     | Excluded      | No automatic public control plane.                                                                         |
| Apple local data, bridges, permissions, and tools  | Excluded      | See explicit file ledger in the audit.                                                                     |
| macOS packaging/assets/process/discovery code      | Excluded      | Not permitted even behind flags.                                                                           |
| Boop debug styling/mascot/second dashboard         | Excluded      | Rebuild useful diagnostics in Workhorse-native surfaces.                                                   |

## Phase state

- Phase 1 — Audit and preserve reference: integrated; documentation and baseline verification complete.
- Phase 2 — Runtime abstraction: in progress in pre-existing Workhorse agent code; not yet phase-complete.
- Phases 3–9 — deferred until their preceding phase passes its Windows build and test gate.
