export type IntegrationCategory =
  | "ai"
  | "code"
  | "deploy"
  | "infrastructure"
  | "database"
  | "productivity"
  | "apis"
  | "browser"
  | "secrets"
  | "utilities";

export type IntegrationStatus =
  | "installed"
  | "not_installed"
  | "connected"
  | "authentication_required"
  | "update_available"
  | "misconfigured"
  | "unsupported"
  | "error";

export type OperatingSystem = "windows" | "macos" | "linux";

export type InstallMethods = Partial<
  Record<
    | "npm"
    | "pnpm"
    | "bun"
    | "brew"
    | "winget"
    | "scoop"
    | "chocolatey"
    | "cargo"
    | "pip"
    | "uv"
    | "custom",
    string
  >
>;

export type CliActionKind =
  | "install"
  | "uninstall"
  | "update"
  | "connect"
  | "authenticate"
  | "reauthenticate"
  | "disconnect"
  | "open_terminal"
  | "open_settings"
  | "test_connection"
  | "view_documentation"
  | "copy_command"
  | "view_logs"
  | "repair_installation"
  | "reveal_executable";

export type CliIntegrationDefinition = {
  id: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  logo: string;
  documentationUrl?: string;
  websiteUrl?: string;
  executableNames: Partial<Record<OperatingSystem, string[]>>;
  versionCommand?: string[];
  authCheckCommand?: string[];
  loginCommand?: string[];
  logoutCommand?: string[];
  updateCommand?: string[];
  uninstallCommand?: string[];
  installMethods: InstallMethods;
  requiredEnvironmentVariables?: string[];
  optionalEnvironmentVariables?: string[];
  supportedOperatingSystems?: OperatingSystem[];
  supportsProjectDetection?: boolean;
  supportsBackgroundService?: boolean;
  longRunningActions?: string[];
  projectSignals?: string[];
};

export type EnvironmentVariableState = {
  name: string;
  present: boolean;
  scope: "process" | "user" | "system" | "project" | "unknown";
  source: string;
  lastUpdated?: string;
};

export type CliCommandResult = {
  success: boolean;
  command: string;
  executablePath?: string;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  startedAt: string;
  completedAt?: string;
  timedOut?: boolean;
  cancelled?: boolean;
};

export type IntegrationDetectionResult = {
  definition: CliIntegrationDefinition;
  status: IntegrationStatus;
  executablePath?: string;
  installedVersion?: string;
  latestKnownVersion?: string;
  authenticationStatus: "unknown" | "connected" | "required" | "not_required" | "error";
  updateStatus: "unknown" | "current" | "available";
  supportedOperatingSystems: OperatingSystem[];
  currentOperatingSystem: OperatingSystem;
  installationMethod?: keyof InstallMethods;
  lastChecked: string;
  lastSuccessfulCommand?: string;
  recentErrors: string[];
  environmentVariables: EnvironmentVariableState[];
  availableActions: CliActionKind[];
};

export type IntegrationSummary = {
  total: number;
  installed: number;
  connected: number;
  authenticationRequired: number;
  errors: number;
};

export type PackageManagerState = {
  id: keyof InstallMethods;
  name: string;
  available: boolean;
  executablePath?: string;
};

