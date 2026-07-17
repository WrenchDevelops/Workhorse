import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { WorkAgentCommandCenter, type WorkView } from "../components/work/WorkAgentCommandCenter";

export const Route = createFileRoute("/_chat/work")({
  component: WorkRouteView,
});

function resolveWorkView(pathname: string): WorkView {
  const path = pathname.replace(/\/+$/, "") || "/";
  switch (path) {
    case "/work/agents":
      return "agents";
    case "/work/tasks":
      return "tasks";
    case "/work/approvals":
      return "approvals";
    case "/work/automations":
      return "automations";
    case "/work/finance":
      return "finance";
    case "/work/archive":
      return "archive";
    default:
      return "today";
  }
}

function WorkRouteView() {
  // Child routes under /work exist for URL matching, but this parent has no
  // <Outlet />, so those route components never mount. Derive the view from
  // the pathname here so /work/agents etc. actually switch the page.
  const view = useRouterState({
    select: (state) => resolveWorkView(state.location.pathname),
  });

  return <WorkAgentCommandCenter view={view} />;
}
