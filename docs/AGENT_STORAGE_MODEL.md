# Workhorse Agent Storage Model

## Provider interfaces

Application services depend on these interfaces rather than Convex or a concrete database:

| Store             | Primary records                                                                 |
| ----------------- | ------------------------------------------------------------------------------- |
| `MemoryStore`     | memories, tiers, importance, access, decay, lifecycle, supersession, embeddings |
| `MessageStore`    | conversations, messages, attachment references, extraction checkpoints          |
| `AgentRunStore`   | tasks, attempts, lifecycle, safe events, usage, cost, failures, origin          |
| `AutomationStore` | definitions, next run, leases, idempotency keys, run history                    |
| `DraftStore`      | immutable payload revisions, decisions, commit authorization, result            |
| `SettingsStore`   | runtime/model preferences, limits, opt-in feature flags, integration metadata   |

## Local layout

Use Electron/Workhorse data resolvers. Durable user data belongs under the resolved equivalent of
`%APPDATA%\Workhorse` or `%LOCALAPPDATA%\Workhorse`; caches, browser profiles, and disposable runtime files
belong in local data. Never hardcode a home directory or expose resolved paths to the renderer.

## Memory lifecycle

A memory contains content, short/long/permanent tier, segment, importance, decay rate, access count, last
access time, active/archived/pruned lifecycle, source, and supersession links. Writes are explicit or produced
by a post-conversation extractor and must be attributable. Recall updates access metadata. Consolidation can
merge duplicates, archive weak items, and link contradictions, but permanent/pinned memories require explicit
user action to remove or supersede. Deletion removes the record, embeddings, derived indexes, and attachment
links; cleanup must be testable and complete.

## Durability and concurrency

SQLite implementations use transactions, migrations, WAL-compatible recovery, busy timeouts, and bounded
retries for Windows antivirus/locked-file interference. Automation claims and draft commits are compare-and-
swap transactions. Persist canonical JSON/data rather than provider SDK objects. Sensitive fields are
encrypted or stored through the secret manager, and logs never contain credentials or browser form values.
