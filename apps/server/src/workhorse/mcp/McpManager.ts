// @effect-diagnostics globalDate:off
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  McpToolDescriptor,
  PermissionGrant,
  ToolCallRequest,
  ToolCallResult,
} from "../types.ts";
import { PermissionStore } from "./PermissionStore.ts";
import {
  BUILTIN_SERVER_CATALOG,
  mergeCatalog,
  toolRisk,
  type ServerCatalogEntry,
} from "./serverCatalog.ts";

type ConnectedServer = {
  entry: ServerCatalogEntry;
  client: Client;
  tools: McpToolDescriptor[];
};

export type PermissionPromptHandler = (input: {
  serverId: string;
  toolName: string;
  risk: "low" | "high";
}) => Promise<"allow-once" | "allow-session" | "allow-always" | "deny">;

/**
 * Single permission-controlled MCP manager.
 * Chat / Work / Code must never talk to MCP servers directly.
 */
export class McpManager {
  private catalog: ServerCatalogEntry[];
  private connected = new Map<string, ConnectedServer>();
  private permissionPrompt: PermissionPromptHandler | null = null;
  private readonly permissions: PermissionStore;

  constructor(permissions: PermissionStore, projectServers: ServerCatalogEntry[] = []) {
    this.permissions = permissions;
    this.catalog = mergeCatalog(BUILTIN_SERVER_CATALOG, projectServers);
  }

  setPermissionPrompt(handler: PermissionPromptHandler): void {
    this.permissionPrompt = handler;
  }

  listServers(): Array<{
    id: string;
    name: string;
    connected: boolean;
    transport: string;
  }> {
    return this.catalog.map((entry) => ({
      id: entry.id,
      name: entry.name,
      connected: this.connected.has(entry.id),
      transport: entry.transport.kind,
    }));
  }

  listTools(): McpToolDescriptor[] {
    return [...this.connected.values()].flatMap((s) => s.tools);
  }

  listPermissions(): PermissionGrant[] {
    return this.permissions.list();
  }

  setPermission(grant: PermissionGrant): void {
    this.permissions.set(grant);
    if (grant.mode === "session") {
      this.permissions.allowForSession(grant.serverId, grant.toolName);
    }
  }

  revokePermission(serverId: string, toolName?: string): void {
    this.permissions.revoke(serverId, toolName);
  }

  async connect(serverId: string): Promise<{ ok: boolean; error?: string }> {
    const entry = this.catalog.find((s) => s.id === serverId);
    if (!entry) return { ok: false, error: `Unknown server: ${serverId}` };
    if (this.connected.has(serverId)) return { ok: true };

    try {
      const client = new Client({ name: "workhorse", version: "0.1.0" });
      if (entry.transport.kind === "stdio") {
        const transport = new StdioClientTransport({
          command: entry.transport.command,
          args: entry.transport.args ?? [],
          ...(entry.transport.env ? { env: entry.transport.env } : {}),
        });
        await client.connect(transport);
      } else {
        const transport = new StreamableHTTPClientTransport(
          new URL(entry.transport.url),
          entry.transport.headers
            ? { requestInit: { headers: entry.transport.headers } }
            : {},
        );
        // SDK transport typing can lag protocol sessionId optionality.
        await client.connect(transport as never);
      }

      const listed = await client.listTools();
      const tools: McpToolDescriptor[] = (listed.tools ?? []).map((tool) => {
        const descriptor: McpToolDescriptor = {
          serverId,
          toolName: tool.name,
          risk: toolRisk(entry, tool.name),
        };
        if (tool.description !== undefined) descriptor.description = tool.description;
        if (tool.inputSchema !== undefined) {
          descriptor.inputSchema = tool.inputSchema as Record<string, unknown>;
        }
        return descriptor;
      });

      this.connected.set(serverId, { entry, client, tools });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async disconnect(serverId: string): Promise<void> {
    const existing = this.connected.get(serverId);
    if (!existing) return;
    try {
      await existing.client.close();
    } catch {
      // ignore close errors
    }
    this.connected.delete(serverId);
  }

  async disconnectAll(): Promise<void> {
    await Promise.all([...this.connected.keys()].map((id) => this.disconnect(id)));
  }

  /**
   * Register a local mock / in-process tool catalog without spawning a process.
   * Used by tests and built-in first-party bridges.
   */
  registerInProcess(
    entry: ServerCatalogEntry,
    tools: Omit<McpToolDescriptor, "serverId">[],
    handler: (toolName: string, args: Record<string, unknown>) => Promise<unknown>,
  ): void {
    if (!this.catalog.some((c) => c.id === entry.id)) {
      this.catalog = mergeCatalog(this.catalog, [entry]);
    }
    const client = {
      callTool: async (params: { name: string; arguments?: Record<string, unknown> }) => {
        const result = await handler(params.name, params.arguments ?? {});
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      },
      close: async () => undefined,
    } as unknown as Client;

    this.connected.set(entry.id, {
      entry,
      client,
      tools: tools.map((t) => ({
        ...t,
        serverId: entry.id,
        risk: t.risk ?? toolRisk(entry, t.toolName),
      })),
    });
  }

  async callTool(req: ToolCallRequest): Promise<ToolCallResult> {
    const connected = this.connected.get(req.serverId);
    if (!connected) {
      return { ok: false, error: `Server not connected: ${req.serverId}` };
    }

    const descriptor = connected.tools.find((t) => t.toolName === req.toolName);
    const risk = descriptor?.risk ?? toolRisk(connected.entry, req.toolName);
    const scope = risk === "high" ? "write" : "read";

    let decision = this.permissions.canProceed({
      serverId: req.serverId,
      toolName: req.toolName,
      risk,
      scope,
    });

    if (!decision.allowed && decision.needsPermission) {
      if (!this.permissionPrompt) {
        return {
          ok: false,
          error: "Permission required",
          needsPermission: true,
        };
      }
      const answer = await this.permissionPrompt({
        serverId: req.serverId,
        toolName: req.toolName,
        risk,
      });
      if (answer === "deny") {
        return { ok: false, error: "Permission denied" };
      }
      if (answer === "allow-always") {
        this.permissions.set({
          serverId: req.serverId,
          toolName: req.toolName,
          scopes: ["read", "write"],
          mode: "always",
          grantedAt: Date.now(),
        });
      } else if (answer === "allow-session") {
        this.permissions.set({
          serverId: req.serverId,
          toolName: req.toolName,
          scopes: ["read", "write"],
          mode: "session",
          grantedAt: Date.now(),
        });
        this.permissions.allowForSession(req.serverId, req.toolName);
      }
      // allow-once proceeds without persisting
      decision = { allowed: true, needsPermission: false };
    }

    if (!decision.allowed) {
      return { ok: false, error: "Permission denied" };
    }

    try {
      const result = await connected.client.callTool({
        name: req.toolName,
        arguments: req.args,
      });
      return { ok: true, result };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
