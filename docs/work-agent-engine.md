# Work agent engine

The Work page uses a Workhorse-specific dispatcher/worker architecture inspired by the MIT-licensed
[`raroque/boop-agent`](https://github.com/raroque/boop-agent) project. It does not import Boop code,
storage, UI, branding, Apple integrations, or chat behavior.

## Boundaries

- `apps/server/src/workhorse/agents/` owns dispatch, runs, tasks, approvals, automations, timelines,
  cancellation, and subscription CLI runtimes.
- `apps/server/src/workhorse/platform/` owns access to processes, files, notifications, and calendars.
  Agent code depends only on these interfaces.
- `apps/web/src/components/work/` is the Work command center. It communicates through the Workhorse
  HTTP API and never imports native APIs.
- Chat routing and Chat model selection are unchanged.

The current provider is a portable Node implementation validated first on Windows. Notifications and
calendar are intentionally capability stubs. Future native Windows or macOS providers should replace
those capabilities behind `WorkhorsePlatform`; native imports must not move into agent or Work UI code.

## Safety model

Ordinary runs start Codex in a read-only sandbox or Claude in plan mode. Requests that can change
external state are persisted as pending approvals and do not start a worker. After explicit approval,
the worker receives the least broader mode needed for changes (`workspace-write` for Codex or
`acceptEdits` for Claude). Every transition is persisted in the run timeline, and active processes can
be cancelled from the Work page.

Automations use the same dispatch path, so a scheduled external action still creates an approval
instead of executing silently.
