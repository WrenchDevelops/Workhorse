# Agent Notch for Windows

Agent Notch is an optional native Windows companion surface for T3 Code. It is deliberately a projection of T3 Code's orchestration state, not a second agent manager.

## Architecture

- `apps/server` projects the existing ordered orchestration shell snapshot onto an authenticated `/api/notch/ws` WebSocket.
- `packages/shared/notchProjection` reuses the same agent-awareness projection used elsewhere in T3 Code.
- `apps/notch` renders the latest snapshot in a native WinUI 3 top-center overlay. It has no session database, provider adapters, polling loop, or process discovery.
- Opening a row uses the exact `/threads/:environmentId/:threadId` route through T3 Code's desktop protocol handler.
- The desktop process owns the companion process and closes it during T3 Code shutdown.

The notch can show connection state, up to two compact session summaries, an expanded overview, and attention states for permissions, questions, or failures. All agent actions remain in T3 Code.

## Development

The native project targets Windows x64 with .NET 9 and the self-contained Windows App SDK.

```powershell
pnpm install
pnpm dev:notch
```

`pnpm dev:all` builds the native app and starts the desktop app with the notch enabled. The lower-level switch is `T3_NOTCH_ENABLED=true`; it defaults to `false` in `.env.example`.

The desktop app passes its local HTTP URL, an existing scoped bearer credential, and its custom protocol scheme to the child process through environment variables. These values are runtime-only and are not persisted by the notch.
