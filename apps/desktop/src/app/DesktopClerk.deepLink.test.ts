import { describe, expect, it } from "@effect/vitest";

import {
  resolveDesktopDeepLink,
  resolveProtocolClientRegistration,
} from "./DesktopClerk.ts";

describe("resolveDesktopDeepLink", () => {
  it("accepts an exact T3 Code session route", () => {
    expect(
      resolveDesktopDeepLink(["T3 Code.exe", "t3code://app/threads/primary/thread-123"], "t3code"),
    ).toBe("t3code://app/threads/primary/thread-123");
  });

  it("rejects foreign schemes and hosts", () => {
    expect(
      resolveDesktopDeepLink(["https://example.com/threads/primary/thread-123"], "t3code"),
    ).toBeNull();
    expect(
      resolveDesktopDeepLink(["t3code://other/threads/primary/thread-123"], "t3code"),
    ).toBeNull();
  });
});

describe("resolveProtocolClientRegistration", () => {
  it("keeps packaged installs on the default Electron registration", () => {
    expect(
      resolveProtocolClientRegistration({
        isPackaged: true,
        scheme: "t3code",
        execPath: "C:\\T3 Code.exe",
        argv: ["C:\\T3 Code.exe"],
      }),
    ).toEqual({});
  });

  it("absolutizes unpackaged launch args and drops deep-link URLs", () => {
    expect(
      resolveProtocolClientRegistration({
        isPackaged: false,
        scheme: "t3code-dev",
        execPath: "C:\\electron.exe",
        argv: [
          "C:\\electron.exe",
          "--t3code-dev-root=apps\\desktop",
          "dist-electron\\main.cjs",
          "t3code-dev://app/",
        ],
        cwd: "C:\\repo",
      }),
    ).toEqual({
      path: "C:\\electron.exe",
      args: ["--t3code-dev-root=C:\\repo\\apps\\desktop", "C:\\repo\\dist-electron\\main.cjs"],
    });
  });
});
