import { createFileRoute } from "@tanstack/react-router";

import { AutomationDefaultsSettingsPanel } from "../components/settings/WorkSettingsPanels";

export const Route = createFileRoute("/settings/automations")({
  component: AutomationDefaultsSettingsPanel,
});
