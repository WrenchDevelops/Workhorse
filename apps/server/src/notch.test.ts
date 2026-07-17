import type { OrchestrationEvent } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import { shouldRefreshNotchProjection } from "./notch.ts";

describe("shouldRefreshNotchProjection", () => {
  it("ignores streaming message fragments", () => {
    expect(
      shouldRefreshNotchProjection({
        type: "thread.message-sent",
        payload: { streaming: true },
      } as OrchestrationEvent),
    ).toBe(false);
  });

  it("refreshes permission changes", () => {
    expect(
      shouldRefreshNotchProjection({
        type: "thread.activity-appended",
        payload: { activity: { kind: "approval.requested" } },
      } as OrchestrationEvent),
    ).toBe(true);
  });
});
