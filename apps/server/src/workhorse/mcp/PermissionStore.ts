// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PermissionGrant, PermissionMode } from "../types.ts";

const HIGH_RISK_DEFAULT: PermissionMode = "ask";

export class PermissionStore {
  private grants = new Map<string, PermissionGrant>();
  private sessionAllows = new Set<string>();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.load();
  }

  private key(serverId: string, toolName?: string): string {
    return `${serverId}::${toolName ?? "*"}`;
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as {
        grants?: PermissionGrant[];
      };
      for (const grant of raw.grants ?? []) {
        this.grants.set(this.key(grant.serverId, grant.toolName), grant);
      }
    } catch {
      // Corrupt file — start empty rather than crash.
    }
  }

  private persist(): void {
    const tmp = `${this.filePath}.${createHash("sha1").update(String(Date.now())).digest("hex").slice(0, 8)}.tmp`;
    const payload = JSON.stringify(
      { grants: [...this.grants.values()] },
      null,
      2,
    );
    writeFileSync(tmp, payload, "utf8");
    renameSync(tmp, this.filePath);
  }

  list(): PermissionGrant[] {
    return [...this.grants.values()];
  }

  set(grant: PermissionGrant): void {
    this.grants.set(this.key(grant.serverId, grant.toolName), grant);
    this.persist();
  }

  revoke(serverId: string, toolName?: string): void {
    this.grants.delete(this.key(serverId, toolName));
    this.sessionAllows.delete(this.key(serverId, toolName));
    this.persist();
  }

  allowForSession(serverId: string, toolName?: string): void {
    this.sessionAllows.add(this.key(serverId, toolName));
  }

  /**
   * Deny-by-default. High-risk tools without an explicit grant require ask.
   * Returns whether the call may proceed without prompting.
   */
  canProceed(input: {
    serverId: string;
    toolName: string;
    risk: "low" | "high";
    scope: "read" | "write";
  }): { allowed: boolean; needsPermission: boolean; mode?: PermissionMode } {
    const now = Date.now();
    const specific = this.grants.get(this.key(input.serverId, input.toolName));
    const wildcard = this.grants.get(this.key(input.serverId));
    const grant = specific ?? wildcard;

    if (!grant) {
      return {
        allowed: false,
        needsPermission: true,
        mode: input.risk === "high" ? HIGH_RISK_DEFAULT : "ask",
      };
    }

    if (grant.mode === "deny") {
      return { allowed: false, needsPermission: false, mode: "deny" };
    }

    if (grant.expiresAt && grant.expiresAt < now) {
      return { allowed: false, needsPermission: true, mode: "ask" };
    }

    if (!grant.scopes.includes(input.scope)) {
      return { allowed: false, needsPermission: true, mode: "ask" };
    }

    if (grant.mode === "always") {
      return { allowed: true, needsPermission: false, mode: "always" };
    }

    if (grant.mode === "session") {
      const sessionKey = this.key(input.serverId, input.toolName);
      if (this.sessionAllows.has(sessionKey) || this.sessionAllows.has(this.key(input.serverId))) {
        return { allowed: true, needsPermission: false, mode: "session" };
      }
      return { allowed: false, needsPermission: true, mode: "session" };
    }

    // ask every time
    return { allowed: false, needsPermission: true, mode: "ask" };
  }
}
