// @effect-diagnostics nodeBuiltinImport:off
import fs from "node:fs/promises";
import path from "node:path";
import { integrationRegistry } from "./registry.ts";

export type ProjectIntegrationSignal = {
  integrationId: string;
  integrationName: string;
  signals: string[];
};

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function hasGlobLikeSignal(root: string, signal: string): Promise<boolean> {
  if (signal === "*.tf") {
    const entries = await fs.readdir(root).catch(() => []);
    return entries.some((entry) => entry.endsWith(".tf"));
  }
  return exists(path.join(root, signal));
}

export async function detectProjectIntegrations(projectRoot: string): Promise<ProjectIntegrationSignal[]> {
  const results: ProjectIntegrationSignal[] = [];
  for (const definition of integrationRegistry) {
    const signals = definition.projectSignals ?? [];
    const matched: string[] = [];
    for (const signal of signals) {
      if (await hasGlobLikeSignal(projectRoot, signal)) matched.push(signal);
    }
    if (matched.length > 0) {
      results.push({
        integrationId: definition.id,
        integrationName: definition.name,
        signals: matched,
      });
    }
  }
  return results;
}
