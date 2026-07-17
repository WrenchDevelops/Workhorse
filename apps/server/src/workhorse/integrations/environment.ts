import type { EnvironmentVariableState } from "./types.ts";

export function readEnvironmentVariables(names: string[] = []): EnvironmentVariableState[] {
  return names.map((name) => ({
    name,
    present: Boolean(process.env[name]),
    scope: "process",
    source: "Current process environment",
  }));
}

