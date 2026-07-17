import type { DatabaseSync } from "node:sqlite";

export const EMBEDDING_DIM = 768;

export function migrateSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS entities (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      project_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      embed_pending INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(type);
    CREATE INDEX IF NOT EXISTS idx_entities_project ON entities(project_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
      title,
      body,
      content='entities',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS entities_ai AFTER INSERT ON entities BEGIN
      INSERT INTO entities_fts(rowid, title, body)
      VALUES (new.rowid, new.title, new.body);
    END;

    CREATE TRIGGER IF NOT EXISTS entities_ad AFTER DELETE ON entities BEGIN
      INSERT INTO entities_fts(entities_fts, rowid, title, body)
      VALUES ('delete', old.rowid, old.title, old.body);
    END;

    CREATE TRIGGER IF NOT EXISTS entities_au AFTER UPDATE ON entities BEGIN
      INSERT INTO entities_fts(entities_fts, rowid, title, body)
      VALUES ('delete', old.rowid, old.title, old.body);
      INSERT INTO entities_fts(rowid, title, body)
      VALUES (new.rowid, new.title, new.body);
    END;
  `);
}

export function ensureVecTable(db: DatabaseSync, dim: number): boolean {
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS entities_vec USING vec0(
        entity_id TEXT PRIMARY KEY,
        embedding float[${dim}]
      );
    `);
    return true;
  } catch {
    db.exec(`
      CREATE TABLE IF NOT EXISTS entities_vec_fallback (
        entity_id TEXT PRIMARY KEY,
        embedding BLOB NOT NULL
      );
    `);
    return false;
  }
}
