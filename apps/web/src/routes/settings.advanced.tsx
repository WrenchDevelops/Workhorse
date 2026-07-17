import { createFileRoute } from "@tanstack/react-router";

import { AdvancedLogsSettingsPanel } from "../components/settings/WorkSettingsPanels";

export const Route = createFileRoute("/settings/advanced")({
  component: AdvancedLogsSettingsPanel,
});
