import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ROOT } from './config.js';

export const SCHEMA_PATH = path.join(ROOT, 'db', 'schema.sql');

/** Open a SQLite DB. file = path or ':memory:'. FK enforcement always on. */
export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  if (file !== ':memory:') db.pragma('journal_mode = WAL');
  return db;
}

/** Apply db/schema.sql (idempotent). */
export function migrate(db) {
  db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  return db;
}
