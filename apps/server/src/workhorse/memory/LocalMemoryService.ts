// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type {
  MemoryEntity,
  MemoryEntityType,
  MemorySearchHit,
  MemorySearchQuery,
} from "../types.ts";
import {
  bufferToFloat32,
  cosineSimilarity,
  float32ToBuffer,
  reciprocalRankFusion,
} from "./hybridSearch.ts";
import { EMBEDDING_DIM, ensureVecTable, migrateSchema } from "./schema.ts";

export type EmbedFn = (text: string) => Promise<number[] | null>;

export type LocalMemoryOptions = {
  dbPath: string;
  embed: EmbedFn;
  disableVec?: boolean;
  embeddingDim?: number;
};

type EntityRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  project_id: string | null;
  created_at: number;
  updated_at: number;
};

function rowToEntity(row: EntityRow): MemoryEntity {
  const entity: MemoryEntity = {
    id: row.id,
    type: row.type as MemoryEntityType,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_id !== null) entity.projectId = row.project_id;
  return entity;
}

function resolveSqliteVecPath(): string | null {
  try {
    const require = createRequire(import.meta.url);
    const sqliteVec = require("sqlite-vec") as {
      getLoadablePath?: () => string;
    };
    if (typeof sqliteVec.getLoadablePath === "function") {
      const p = sqliteVec.getLoadablePath();
      if (p.includes("app.asar") && !p.includes("app.asar.unpacked")) {
        return p.replace("app.asar", "app.asar.unpacked");
      }
      return p;
    }
  } catch {
    // optional
  }
  return null;
}

/**
 * Local memory: FTS5 for exact text, sqlite-vec for semantic search.
 */
export class LocalMemoryService {
  private db: DatabaseSync;
  private vecEnabled = false;
  private readonly dim: number;
  private embedQueue: Promise<void> = Promise.resolve();
  private readonly options: LocalMemoryOptions;

  constructor(options: LocalMemoryOptions) {
    this.options = options;
    this.dim = options.embeddingDim ?? EMBEDDING_DIM;
    mkdirSync(path.dirname(options.dbPath), { recursive: true });
    this.db = new DatabaseSync(options.dbPath);
    migrateSchema(this.db);
    this.loadVecExtension();
  }

  private loadVecExtension(): void {
    if (this.options.disableVec) {
      ensureVecTable(this.db, this.dim);
      this.vecEnabled = false;
      return;
    }

    try {
      this.db.enableLoadExtension(true);
      const require = createRequire(import.meta.url);
      const sqliteVec = require("sqlite-vec") as {
        getLoadablePath?: () => string;
      };
      const extPath =
        (typeof sqliteVec.getLoadablePath === "function"
          ? sqliteVec.getLoadablePath()
          : null) ?? resolveSqliteVecPath();

      if (extPath && existsSync(extPath)) {
        const remapped =
          extPath.includes("app.asar") && !extPath.includes("app.asar.unpacked")
            ? extPath.replace("app.asar", "app.asar.unpacked")
            : extPath;
        this.db.loadExtension(remapped);
      }
      this.vecEnabled = ensureVecTable(this.db, this.dim);
    } catch {
      this.vecEnabled = ensureVecTable(this.db, this.dim);
    }
  }

  get isVecEnabled(): boolean {
    return this.vecEnabled;
  }

  close(): void {
    this.db.close();
  }

  upsert(
    entity: Omit<MemoryEntity, "createdAt" | "updatedAt"> & {
      createdAt?: number;
      updatedAt?: number;
    },
  ): MemoryEntity {
    const now = Date.now();
    const existing = this.get(entity.id);
    const createdAt = entity.createdAt ?? existing?.createdAt ?? now;
    const updatedAt = entity.updatedAt ?? now;

    this.db
      .prepare(
        `INSERT INTO entities (id, type, title, body, project_id, created_at, updated_at, embed_pending)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET
           type = excluded.type,
           title = excluded.title,
           body = excluded.body,
           project_id = excluded.project_id,
           updated_at = excluded.updated_at,
           embed_pending = 1`,
      )
      .run(
        entity.id,
        entity.type,
        entity.title,
        entity.body,
        entity.projectId ?? null,
        createdAt,
        updatedAt,
      );

    const saved = this.get(entity.id)!;
    this.enqueueEmbed(saved);
    return saved;
  }

  get(id: string): MemoryEntity | null {
    const row = this.db
      .prepare(
        `SELECT id, type, title, body, project_id, created_at, updated_at
         FROM entities WHERE id = ?`,
      )
      .get(id) as EntityRow | undefined;
    return row ? rowToEntity(row) : null;
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM entities WHERE id = ?`).run(id);
    try {
      if (this.vecEnabled) {
        this.db.prepare(`DELETE FROM entities_vec WHERE entity_id = ?`).run(id);
      } else {
        this.db
          .prepare(`DELETE FROM entities_vec_fallback WHERE entity_id = ?`)
          .run(id);
      }
    } catch {
      // ignore
    }
  }

  private enqueueEmbed(entity: MemoryEntity): void {
    this.embedQueue = this.embedQueue
      .then(async () => {
        const text = `${entity.title}\n${entity.body}`.trim();
        const embedding = await this.options.embed(text);
        if (!embedding || embedding.length === 0) return;

        const vector =
          embedding.length === this.dim
            ? embedding
            : embedding.length > this.dim
              ? embedding.slice(0, this.dim)
              : [...embedding, ...Array(this.dim - embedding.length).fill(0)];

        if (this.vecEnabled) {
          this.db
            .prepare(`DELETE FROM entities_vec WHERE entity_id = ?`)
            .run(entity.id);
          // sqlite-vec accepts a Float32Array / Buffer depending on binding
          this.db
            .prepare(
              `INSERT INTO entities_vec (entity_id, embedding) VALUES (?, ?)`,
            )
            .run(entity.id, float32ToBuffer(vector));
        } else {
          this.db
            .prepare(
              `INSERT INTO entities_vec_fallback (entity_id, embedding)
               VALUES (?, ?)
               ON CONFLICT(entity_id) DO UPDATE SET embedding = excluded.embedding`,
            )
            .run(entity.id, float32ToBuffer(vector));
        }

        this.db
          .prepare(`UPDATE entities SET embed_pending = 0 WHERE id = ?`)
          .run(entity.id);
      })
      .catch(() => {
        // leave embed_pending = 1 for retry
      });
  }

  async flushEmbeds(): Promise<void> {
    await this.embedQueue;
  }

  private toFtsQuery(text: string): string {
    const tokens = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 1);
    if (tokens.length === 0) return "";
    return tokens.map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ");
  }

  private searchFts(
    text: string,
    types: MemoryEntityType[] | undefined,
    limit: number,
  ): Array<{ id: string; rank: number }> {
    const safe = this.toFtsQuery(text);
    if (!safe) return [];

    const typeFilter =
      types && types.length > 0
        ? `AND e.type IN (${types.map(() => "?").join(",")})`
        : "";

    const rows = this.db
      .prepare(
        `SELECT e.id AS id
         FROM entities_fts f
         JOIN entities e ON e.rowid = f.rowid
         WHERE entities_fts MATCH ?
         ${typeFilter}
         ORDER BY bm25(entities_fts)
         LIMIT ?`,
      )
      .all(safe, ...(types ?? []), limit) as Array<{ id: string }>;

    return rows.map((r, i) => ({ id: r.id, rank: i + 1 }));
  }

  private searchVec(
    queryEmbedding: number[],
    types: MemoryEntityType[] | undefined,
    limit: number,
  ): Array<{ id: string; rank: number; score: number }> {
    if (this.vecEnabled) {
      try {
        const rows = this.db
          .prepare(
            `SELECT entity_id AS id, distance
             FROM entities_vec
             WHERE embedding MATCH ?
             ORDER BY distance
             LIMIT ?`,
          )
          .all(float32ToBuffer(queryEmbedding), limit) as Array<{
          id: string;
          distance: number;
        }>;

        let filtered = rows;
        if (types && types.length > 0) {
          const allowed = new Set(
            (
              this.db
                .prepare(
                  `SELECT id FROM entities WHERE type IN (${types.map(() => "?").join(",")})`,
                )
                .all(...types) as Array<{ id: string }>
            ).map((r) => r.id),
          );
          filtered = rows.filter((r) => allowed.has(r.id));
        }

        return filtered.map((r, i) => ({
          id: r.id,
          rank: i + 1,
          score: 1 / (1 + r.distance),
        }));
      } catch {
        // fall through
      }
    }

    const rows = this.db
      .prepare(`SELECT entity_id AS id, embedding FROM entities_vec_fallback`)
      .all() as Array<{ id: string; embedding: Buffer | Uint8Array }>;

    const scored = rows
      .map((r) => ({
        id: r.id,
        score: cosineSimilarity(
          queryEmbedding,
          bufferToFloat32(Buffer.from(r.embedding)),
        ),
      }))
      .filter((r) => r.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (types && types.length > 0) {
      const allowed = new Set(
        (
          this.db
            .prepare(
              `SELECT id FROM entities WHERE type IN (${types.map(() => "?").join(",")})`,
            )
            .all(...types) as Array<{ id: string }>
        ).map((r) => r.id),
      );
      return scored
        .filter((r) => allowed.has(r.id))
        .map((r, i) => ({ id: r.id, rank: i + 1, score: r.score }));
    }

    return scored.map((r, i) => ({ id: r.id, rank: i + 1, score: r.score }));
  }

  private toHit(
    item: { id: string; score: number },
    source: MemorySearchHit["source"],
  ): MemorySearchHit | null {
    const entity = this.get(item.id);
    if (!entity) return null;
    return {
      id: entity.id,
      type: entity.type,
      title: entity.title,
      body: entity.body,
      score: item.score,
      source,
    };
  }

  async search(query: MemorySearchQuery): Promise<MemorySearchHit[]> {
    const limit = query.limit ?? 20;
    const fts = this.searchFts(query.text, query.types, limit);

    let vec: Array<{ id: string; rank: number; score: number }> = [];
    const embedding = await this.options.embed(query.text);
    if (embedding && embedding.length > 0) {
      const vector =
        embedding.length === this.dim
          ? embedding
          : embedding.length > this.dim
            ? embedding.slice(0, this.dim)
            : [...embedding, ...Array(this.dim - embedding.length).fill(0)];
      vec = this.searchVec(vector, query.types, limit);
    }

    if (vec.length === 0) {
      return fts
        .map((item) => this.toHit({ id: item.id, score: 1 / (60 + item.rank) }, "fts"))
        .filter((x): x is MemorySearchHit => x !== null);
    }

    if (fts.length === 0) {
      return vec
        .map((item) => this.toHit({ id: item.id, score: item.score }, "vec"))
        .filter((x): x is MemorySearchHit => x !== null);
    }

    const merged = reciprocalRankFusion([fts, vec]).slice(0, limit);
    return merged
      .map((item) => this.toHit(item, "hybrid"))
      .filter((x): x is MemorySearchHit => x !== null);
  }
}
