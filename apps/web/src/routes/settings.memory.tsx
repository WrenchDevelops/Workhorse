import { createFileRoute } from "@tanstack/react-router";

import { MemorySettingsPanel } from "../components/settings/WorkSettingsPanels";

export const Route = createFileRoute("/settings/memory")({
  component: MemorySettingsPanel,
});
