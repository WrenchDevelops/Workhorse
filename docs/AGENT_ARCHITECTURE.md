# Workhorse Agent Architecture

## Ownership

Workhorse remains one product. The existing renderer, routes, model picker, provider drivers, server,
authentication, persistence, and Electron lifecycle are authoritative. The Boop snapshot is never executed.

```text
Workhorse renderer
  -> existing typed client/WebSocket contracts
  -> Workhorse server inside the Electron-supervised local backend
       -> Dispatcher (no ambient tools)
       -> AgentSupervisor (limits, lifecycle, cancellation, retry)
            -> RuntimeAdapter (Codex app-server or Claude)
            -> CapabilityBroker (per-run read/write tool grants)
            -> AttachmentBroker (opaque IDs, checked reads)
            -> ApprovalManager (draft snapshot -> user decision -> commit token)
       -> Scheduler (single authority + persistent lease)
       -> provider-neutral stores
```

## Runtime contract

A runtime receives an explicit task, selected model, optional Codex reasoning effort, controlled working
directory, abort signal, deadline, and an already-filtered tool catalog. It emits user-safe progress,
tool-start/tool-result, usage, warning, completion, and failure events. It never emits hidden reasoning.

Codex must use Workhorse's existing app-server package/provider path. Claude support is an adapter behind the
same contract. Model discovery and selection extend the current Workhorse model system; there is no second
settings hierarchy.

## Dispatcher and execution

The dispatcher can classify intent, recall approved memory, create explicit task specifications, select an
allowed runtime, request a narrow integration set, and ask the supervisor to spawn work. It has no browser,
filesystem, shell, email, calendar, or arbitrary MCP access.

The supervisor validates the task and capabilities, applies concurrency/tool/token/cost/time limits, records
the run before launch, streams safe events, and owns cancellation and process-tree cleanup. Retry creates a
new attempt linked to the original; it does not silently repeat writes.

## Stores

Domain code depends on `MemoryStore`, `MessageStore`, `AgentRunStore`, `AutomationStore`, `DraftStore`, and
`SettingsStore`. SQLite or another Workhorse provider implements those interfaces. Renderers receive DTOs,
never database handles, credentials, cookies, child processes, or unrestricted paths.

## Feature boundaries

- Integrations are registered once but materialized only for an approved run scope and account.
- Attachments enter prompts as opaque IDs translated by the main/server boundary after permission checks.
- External writes are impossible without a persisted draft and a one-use commit authorization for its exact
  canonical payload.
- Automation runs use the same supervisor and approval rules as interactive runs.
- Browser automation is an optional capability managed by the Electron/main-owned browser manager and is
  disabled by default.
