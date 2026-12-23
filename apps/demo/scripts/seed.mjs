#!/usr/bin/env node
/**
 * Resets the demo database. The Next.js app re-creates and re-seeds the
 * schema automatically on next start (src/lib/db.ts → seedIfEmpty).
 */
import fs from "node:fs";
import path from "node:path";

const dbPath = process.env.CHURCH_DB_PATH || path.join(process.cwd(), "data", "church.db");
for (const suffix of ["", "-wal", "-shm"]) {
  const p = dbPath + suffix;
  if (fs.existsSync(p)) {
    fs.rmSync(p);
    console.log("removed", p);
  }
}
console.log("Demo database reset. Start the app to re-seed HKM Ministries + Grace Community Church.");
