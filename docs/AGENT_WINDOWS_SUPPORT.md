# Workhorse Agent Windows Support

## Supported environment

The production target is Windows desktop under the existing Workhorse Electron application. Agent data uses
Workhorse/Electron path resolvers, supports spaces and long paths, and distinguishes packaged resources from
writable user data.

## Runtime and process behavior

- Resolve Codex and Claude executables as `.exe`, `.cmd`, or direct binaries through existing provider and
  environment discovery. Prefer direct executables; invoke `.cmd` through a controlled Windows command shim
  only when unavoidable and never concatenate user input.
- Spawn with explicit argument arrays, controlled environment/cwd, hidden helper windows, bounded output,
  abort signals, and `shell: false` by default.
- Cancellation, timeout, emergency stop, app quit, and crash recovery terminate the complete owned Windows
  process tree and record the reason.
- Runtime health distinguishes missing binary, authentication needed, incompatible version, startup failure,
  unhealthy protocol, and ready state.
- Reconcile runtimes and schedules after app update, restart, Windows sleep/resume, clock changes, and locked
  files. A missed automation is claimed once according to its catch-up policy.

## Browser support

Discover installed Edge and Chrome through supported Windows locations/registry plus an isolated Chromium
installation. Profiles default to `%LOCALAPPDATA%\Workhorse\browser-profiles\<profile-id>`. Never select the
user's main Chrome profile automatically. Login/MFA handoff is visible and browser sessions are inspectable
and terminable.

## Exclusions

No Apple frameworks, AppleScript, `osascript`, macOS databases, Full Disk Access, `.app`, `.icns`, DMG,
Homebrew-only flows, Dock integration, or macOS-specific discovery/process management may enter the Windows
agent implementation, even behind disabled flags.

## Verification matrix

Each phase tests Windows paths with spaces, `.cmd` resolution, missing runtimes, abort and timeout cleanup,
packaged resource paths, persistence recovery, and current Workhorse regression suites. Production hardening
also covers clean install, update, sleep/resume, forced shutdown, antivirus/locked-file failure, browser
profile cleanup, and scheduler recovery.
