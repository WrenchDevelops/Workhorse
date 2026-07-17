export type CommandCenterMode = "chat" | "work" | "code";

const LAST_CODE_PATH_KEY = "t3code:lastCodePath";

export function resolveCommandCenterMode(pathname: string): CommandCenterMode | "settings" {
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname === "/" || pathname === "") return "chat";
  if (pathname === "/work" || pathname.startsWith("/work/")) return "work";
  return "code";
}

export function isCommandCenterShellMode(mode: CommandCenterMode | "settings"): boolean {
  return mode === "chat" || mode === "work";
}

export function readLastCodePath(): string | null {
  try {
    const value = sessionStorage.getItem(LAST_CODE_PATH_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function rememberCodePath(pathname: string): void {
  if (resolveCommandCenterMode(pathname) !== "code") return;
  try {
    sessionStorage.setItem(LAST_CODE_PATH_KEY, pathname);
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export function resolveCodeLandingPath(): string {
  return readLastCodePath() ?? "/code";
}
