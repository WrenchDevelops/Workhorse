import { createFileRoute } from "@tanstack/react-router";

import { WorkAgentCommandCenter } from "../components/work/WorkAgentCommandCenter";

export const Route = createFileRoute("/_chat/work/finance")({
  component: () => <WorkAgentCommandCenter view="finance" />,
});
