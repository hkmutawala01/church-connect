/**
 * Offline cache — a small SQLite store for content the member browses often
 * (announcements, upcoming events, sermons). Read-through: fresh data
 * replaces the cache; on network failure the last copy renders with a
 * "offline" hint. No confidential data (giving, pastoral, prayer) is ever
 * cached here.
 */
import * as SQLite from 'expo-sqlite';

export interface CachedItem {
  key: string;
  payload: string;
  cached_at: string;
}

let db: SQLite.SQLiteDatabase | null = null;

async function open(): Promise<SQLite.SQLiteDatabase> {
  if (!db) {
    db = await SQLite.openDatabaseAsync('church-connect-cache.db');
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS cache (
        key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        cached_at TEXT NOT NULL
      );
    `);
  }
  return db;
}

export async function cachePut(key: string, payload: unknown): Promise<void> {
  const handle = await open();
  await handle.runAsync(
    'INSERT OR REPLACE INTO cache (key, payload, cached_at) VALUES (?, ?, ?)',
    key,
    JSON.stringify(payload),
    new Date().toISOString(),
  );
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const handle = await open();
  const row = await handle.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM cache WHERE key = ?',
    key,
  );
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}
