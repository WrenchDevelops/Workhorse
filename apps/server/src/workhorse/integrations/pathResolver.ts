// @effect-diagnostics nodeBuiltinImport:off
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

function splitPathEnv(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(path.delimiter).filter(Boolean);
}

function expandHome(input: string): string {
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

export function commonSearchDirectories(): string[] {
  const home = os.homedir();
  const appData = process.env.APPDATA;
  const localAppData = process.env.LOCALAPPDATA;
  const programFiles = process.env.ProgramFiles;
  const programFilesX86 = process.env["ProgramFiles(x86)"];

  const candidates = [
    ...splitPathEnv(process.env.PATH),
    appData && path.join(appData, "npm"),
    localAppData && path.join(localAppData, "pnpm"),
    localAppData && path.join(localAppData, "Microsoft", "WinGet", "Packages"),
    programFiles && path.join(programFiles, "nodejs"),
    programFiles && path.join(programFiles, "Git", "cmd"),
    programFiles && path.join(programFiles, "Docker", "Docker", "resources", "bin"),
    programFilesX86 && path.join(programFilesX86, "Git", "cmd"),
    "C:\\ProgramData\\chocolatey\\bin",
    path.join(home, "scoop", "shims"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".cargo", "bin"),
    expandHome("~/.local/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ].filter((entry): entry is string => Boolean(entry));

  return Array.from(new Set(candidates));
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

export async function findExecutable(names: string[]): Promise<string | undefined> {
  for (const name of names) {
    if (path.isAbsolute(name) && (await isExecutableFile(name))) return name;
  }

  for (const directory of commonSearchDirectories()) {
    for (const name of names) {
      const candidate = path.join(directory, name);
      if (await isExecutableFile(candidate)) return candidate;
    }
  }

  return undefined;
}
