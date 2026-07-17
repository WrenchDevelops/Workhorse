// @effect-diagnostics globalDate:off
import type {
  CliActionKind,
  CliIntegrationDefinition,
  IntegrationDetectionResult,
  IntegrationStatus,
  OperatingSystem,
} from "./types.ts";
import { integrationRegistry } from "./registry.ts";
import { runCommand } from "./commandRunner.ts";
import { readEnvironmentVariables } from "./environment.ts";
import { findExecutable } from "./pathResolver.ts";

function currentOs(): OperatingSystem {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "macos";
  return "linux";
}

function commandWithResolvedExecutable(
  command: string[] | undefined,
  executablePath: string,
): string[] | undefined {
  if (!command || command.length === 0) return undefined;
  return [executablePath, ...command.slice(1)];
}

function firstVersionLine(output: string | undefined): string | undefined {
  return output
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, 160);
}

function actionsFor(definition: CliIntegrationDefinition, status: IntegrationStatus): CliActionKind[] {
  const actions: CliActionKind[] = [];
  if (status === "not_installed") actions.push("install", "view_documentation", "copy_command");
  if (status === "installed" || status === "connected" || status === "authentication_required") {
    actions.push("open_terminal", "test_connection", "reveal_executable");
    if (definition.updateCommand) actions.push("update");
    if (definition.loginCommand) actions.push(status === "connected" ? "reauthenticate" : "authenticate");
    if (definition.logoutCommand && status === "connected") actions.push("disconnect");
    if (definition.documentationUrl) actions.push("view_documentation");
  }
  if (status === "misconfigured" || status === "error") actions.push("repair_installation", "view_logs");
  return Array.from(new Set(actions));
}

export class IntegrationDetectionService {
  private cache: IntegrationDetectionResult[] | null = null;

  async listCachedOrDetect(force = false): Promise<IntegrationDetectionResult[]> {
    if (this.cache && !force) return this.cache;
    this.cache = await this.detectAll();
    return this.cache;
  }

  async detectAll(): Promise<IntegrationDetectionResult[]> {
    const results: IntegrationDetectionResult[] = [];
    const concurrency = 6;
    let index = 0;

    const workers = Array.from({ length: concurrency }, async () => {
      while (index < integrationRegistry.length) {
        const definition = integrationRegistry[index++];
        if (!definition) continue;
        results.push(await this.detectOne(definition));
      }
    });

    await Promise.all(workers);
    return results.sort((a, b) => a.definition.name.localeCompare(b.definition.name));
  }

  async detectOne(definition: CliIntegrationDefinition): Promise<IntegrationDetectionResult> {
    const osName = currentOs();
    const supportedOperatingSystems = definition.supportedOperatingSystems ?? ["windows", "macos", "linux"];
    const recentErrors: string[] = [];
    const envNames = [
      ...(definition.requiredEnvironmentVariables ?? []),
      ...(definition.optionalEnvironmentVariables ?? []),
    ];
    const environmentVariables = readEnvironmentVariables(envNames);

    if (!supportedOperatingSystems.includes(osName)) {
      return {
        definition,
        status: "unsupported",
        authenticationStatus: "unknown",
        updateStatus: "unknown",
        supportedOperatingSystems,
        currentOperatingSystem: osName,
        lastChecked: new Date().toISOString(),
        recentErrors: [`Unsupported on ${osName}`],
        environmentVariables,
        availableActions: ["view_documentation"],
      };
    }

    const executableNames = definition.executableNames[osName] ?? [];
    const executablePath = executableNames.length > 0 ? await findExecutable(executableNames) : undefined;
    let installedVersion: string | undefined;
    let authStatus: IntegrationDetectionResult["authenticationStatus"] =
      definition.loginCommand || definition.authCheckCommand ? "required" : "not_required";
    let status: IntegrationStatus = executableNames.length === 0 ? "not_installed" : "not_installed";
    let lastSuccessfulCommand: string | undefined;

    if (executablePath) {
      status = "installed";
      const versionCommand = commandWithResolvedExecutable(definition.versionCommand, executablePath);
      if (versionCommand) {
        const version = await runCommand({
          executablePath,
          args: versionCommand.slice(1),
          timeoutMs: 4000,
        });
        if (version.success) {
          installedVersion = firstVersionLine(version.stdout) ?? firstVersionLine(version.stderr);
          lastSuccessfulCommand = version.command;
        } else if (version.stderr) {
          recentErrors.push(version.stderr.slice(0, 300));
        }
      }

      const authCommand = commandWithResolvedExecutable(definition.authCheckCommand, executablePath);
      if (authCommand) {
        const auth = await runCommand({
          executablePath,
          args: authCommand.slice(1),
          timeoutMs: 5000,
        });
        if (auth.success) {
          authStatus = "connected";
          status = "connected";
          lastSuccessfulCommand = auth.command;
        } else {
          authStatus = "required";
          status = "authentication_required";
        }
      }
    }

    const requiredMissing = environmentVariables.some(
      (variable) =>
        (definition.requiredEnvironmentVariables ?? []).includes(variable.name) &&
        !variable.present,
    );
    if (status === "installed" && requiredMissing) status = "misconfigured";

    const result: IntegrationDetectionResult = {
      definition,
      status,
      authenticationStatus: authStatus,
      updateStatus: "unknown",
      supportedOperatingSystems,
      currentOperatingSystem: osName,
      lastChecked: new Date().toISOString(),
      recentErrors,
      environmentVariables,
      availableActions: actionsFor(definition, status),
    };
    if (executablePath) result.executablePath = executablePath;
    if (installedVersion) result.installedVersion = installedVersion;
    const installationMethod = Object.keys(definition.installMethods)[0] as
      | keyof CliIntegrationDefinition["installMethods"]
      | undefined;
    if (installationMethod) result.installationMethod = installationMethod;
    if (lastSuccessfulCommand) result.lastSuccessfulCommand = lastSuccessfulCommand;
    return result;
  }
}
