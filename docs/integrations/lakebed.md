# Lakebed Integration

Workhorse exposes Lakebed as the built-in `lakebed` MCP server. Agents should call the
Lakebed tools through the normal Workhorse MCP broker instead of shelling out in the
renderer or opening a separate terminal.

Use `lakebed_new` to create capsules, `lakebed_start_dev` for long-running local dev
servers, `lakebed_tail` / `lakebed_process_status` / `lakebed_stop` to manage those
servers, and `lakebed_deploy_state` before redeploying or claiming an app. Finite CLI
commands can use `lakebed_run`, which executes `npx -y lakebed ...` in the server
process with `shell: false`.

Do not read, print, summarize, or copy `.env.lakebed.server` through this integration.
It is a server-only secret file. Tool output is redacted for common token/secret shapes,
but agents should still avoid logging credentials returned by auth or token workflows.

## Lakebed v0 Limits

- A capsule has one server entry: `server/index.ts`.
- A capsule has one client entry: `client/index.tsx`.
- Shared code belongs in `shared/` and must stay pure TypeScript.
- Capsule code can import relative files, `lakebed/server`, `lakebed/client`, and
  Lakebed-provided Preact modules.
- Arbitrary npm imports inside capsule code are not supported yet.
- Node built-ins are not available inside capsule modules.
- Local state resets when `npx lakebed dev` restarts.
- Anonymous deploys disable outbound server-side `fetch`.
- Non-empty `.env.lakebed.server` files require a claimed deploy before hosted env sync.
