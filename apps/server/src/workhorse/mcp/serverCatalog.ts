export type ServerTransport =
  | { kind: "stdio"; command: string; args?: string[]; env?: Record<string, string> }
  | { kind: "http"; url: string; headers?: Record<string, string> };

export type ServerCatalogEntry = {
  id: string;
  name: string;
  description: string;
  transport: ServerTransport;
  /** Tools from this server default to high risk when true. */
  highRiskByDefault?: boolean;
  highRiskTools?: string[];
};

/** Built-in connector catalog — config only; surfaces never import these SDKs. */
export const BUILTIN_SERVER_CATALOG: ServerCatalogEntry[] = [
  {
    id: "files",
    name: "Files",
    description: "Workspace-scoped filesystem tools",
    transport: {
      kind: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
    },
  },
  {
    id: "github",
    name: "GitHub",
    description: "GitHub repository and issue tools",
    transport: {
      kind: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
    },
    highRiskTools: ["create_or_update_file", "push_files", "create_pull_request"],
  },
  {
    id: "calendar",
    name: "Calendar",
    description: "Calendar integration (configure transport in project settings)",
    transport: { kind: "http", url: "http://127.0.0.1:0/mcp" },
    highRiskByDefault: true,
  },
  {
    id: "email",
    name: "Email",
    description: "Email integration (configure transport in project settings)",
    transport: { kind: "http", url: "http://127.0.0.1:0/mcp" },
    highRiskByDefault: true,
    highRiskTools: ["send_email"],
  },
  {
    id: "databases",
    name: "Databases",
    description: "Database tools (connection strings stay in main process)",
    transport: {
      kind: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-postgres"],
    },
    highRiskTools: ["query"],
  },
  {
    id: "openwhispr",
    name: "OpenWhispr",
    description: "OpenWhispr notes and transcriptions via Streamable HTTP",
    transport: {
      kind: "http",
      url: "https://mcp.openwhispr.com/mcp",
    },
  },
  {
    id: "browser",
    name: "Browser tools",
    description: "Browser automation",
    transport: {
      kind: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-puppeteer"],
    },
    highRiskByDefault: true,
  },
];

export function mergeCatalog(
  builtin: ServerCatalogEntry[],
  projectExtras: ServerCatalogEntry[],
): ServerCatalogEntry[] {
  const byId = new Map<string, ServerCatalogEntry>();
  for (const entry of [...builtin, ...projectExtras]) {
    byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

export function toolRisk(
  entry: ServerCatalogEntry | undefined,
  toolName: string,
): "low" | "high" {
  if (!entry) return "high";
  if (entry.highRiskByDefault) return "high";
  if (entry.highRiskTools?.includes(toolName)) return "high";
  return "low";
}
