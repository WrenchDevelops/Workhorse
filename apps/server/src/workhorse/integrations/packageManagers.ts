import type { PackageManagerState } from "./types.ts";
import { findExecutable } from "./pathResolver.ts";

const packageManagers: Array<{ id: PackageManagerState["id"]; name: string; executables: string[] }> = [
  { id: "npm", name: "npm", executables: ["npm.cmd", "npm"] },
  { id: "pnpm", name: "pnpm", executables: ["pnpm.cmd", "pnpm"] },
  { id: "bun", name: "Bun", executables: ["bun.exe", "bun"] },
  { id: "brew", name: "Homebrew", executables: ["brew"] },
  { id: "winget", name: "Winget", executables: ["winget.exe", "winget"] },
  { id: "scoop", name: "Scoop", executables: ["scoop.cmd", "scoop"] },
  { id: "chocolatey", name: "Chocolatey", executables: ["choco.exe", "choco"] },
  { id: "cargo", name: "Cargo", executables: ["cargo.exe", "cargo"] },
  { id: "pip", name: "pip", executables: ["pip.exe", "pip"] },
  { id: "uv", name: "uv", executables: ["uv.exe", "uv"] },
];

export async function detectPackageManagers(): Promise<PackageManagerState[]> {
  return Promise.all(
    packageManagers.map(async (manager) => {
      const executablePath = await findExecutable(manager.executables);
      const state: PackageManagerState = {
        id: manager.id,
        name: manager.name,
        available: Boolean(executablePath),
      };
      if (executablePath) state.executablePath = executablePath;
      return state;
    }),
  );
}
