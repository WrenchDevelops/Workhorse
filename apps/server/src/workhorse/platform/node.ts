// @effect-diagnostics nodeBuiltinImport:off
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import type {
  PlatformKind,
  ProcessResult,
  WorkhorseFiles,
  WorkhorsePlatform,
  WorkhorseProcesses,
} from "./types.ts";

class NodeFiles implements WorkhorseFiles {
  readJson<T>(filePath: string, fallback: T): T {
    try {
      return JSON.parse(readFileSync(filePath, "utf8")) as T;
    } catch {
      return fallback;
    }
  }

  writeJsonAtomic(filePath: string, value: unknown): void {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(value, null, 2), "utf8");
    renameSync(temporaryPath, filePath);
  }
}

class NodeProcesses implements WorkhorseProcesses {
  run(
    command: string,
    args: ReadonlyArray<string>,
    options: { cwd?: string; stdin?: string; signal?: AbortSignal },
  ): Promise<ProcessResult> {
    return new Promise((resolve, reject) => {
      const onWindows = process.platform === "win32";
      const child = onWindows
        ? spawn("cmd.exe", ["/d", "/s", "/c", command, ...args], {
            cwd: options.cwd,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
          })
        : spawn(command, [...args], {
            cwd: options.cwd,
            stdio: ["pipe", "pipe", "pipe"],
          });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
      child.once("error", reject);
      child.once("close", (exitCode) => resolve({ exitCode, stdout, stderr }));
      options.signal?.addEventListener("abort", () => child.kill(), { once: true });
      child.stdin.end(options.stdin ?? "");
    });
  }
}

function platformKind(): PlatformKind {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "macos";
  return "linux";
}

/**
 * Portable Node provider used for the Windows-first release. Native providers
 * can replace individual capabilities without leaking OS APIs into agents/UI.
 */
export function createNodePlatform(): WorkhorsePlatform {
  return {
    kind: platformKind(),
    files: new NodeFiles(),
    processes: new NodeProcesses(),
    notifications: { notify: async () => undefined },
    calendar: { available: false },
  };
}
