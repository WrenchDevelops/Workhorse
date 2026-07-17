import { createFileRoute } from "@tanstack/react-router";

import { WorkAgentCommandCenter } from "../components/work/WorkAgentCommandCenter";

export const Route = createFileRoute("/_chat/work/archive")({
  component: () => <WorkAgentCommandCenter view="archive" />,
});
