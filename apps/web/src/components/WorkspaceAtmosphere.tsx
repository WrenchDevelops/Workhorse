import type { AmbientBloomIntensity } from "@t3tools/contracts/settings";
import { useClientSettings } from "~/hooks/useSettings";

/** Shared ambient bloom used by Command Center and Code surfaces. */
export function WorkspaceAtmosphere() {
  const intensity = useClientSettings<AmbientBloomIntensity>(
    (settings) => settings.ambientBloomIntensity,
  );

  if (intensity === "off") {
    return null;
  }

  return (
    <div
      className="command-center-glow pointer-events-none absolute inset-0"
      data-bloom={intensity}
      aria-hidden
    >
      <div className="command-center-glow-edge" />
    </div>
  );
}
