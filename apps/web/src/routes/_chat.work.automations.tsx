import { createFileRoute } from "@tanstack/react-router";

import { WorkAgentCommandCenter } from "../components/work/WorkAgentCommandCenter";

export const Route = createFileRoute("/_chat/work/automations")({
  component: () => <WorkAgentCommandCenter view="automations" />,
});
