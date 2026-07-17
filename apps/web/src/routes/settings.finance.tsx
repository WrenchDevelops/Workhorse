import { createFileRoute } from "@tanstack/react-router";

import { FinanceConnectionSettings } from "../components/work/FinanceWorkspace";

export const Route = createFileRoute("/settings/finance")({
  component: FinanceConnectionSettings,
});
