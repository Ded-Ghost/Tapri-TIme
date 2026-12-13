import fs from "node:fs";
import path from "node:path";
import { type DB, emptyDB, newSecret } from "../src/lib/core/db";

export { newCode, newId, now } from "../src/lib/core/db";
export type { DB };

/**
 * File-backed store for the server. Collections are kept in memory; every
 * mutation schedules an atomic write (tmp file + rename). The app's rules live
 * in src/lib/core and only see the DB object, so swapping this for
 * Prisma/Postgres stays a change to this file.
 */

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "chai-maths.json");

const empty = () => emptyDB(newSecret());

function load(): DB {
  let text: string;
  try {
    text = fs.readFileSync(FILE, "utf8");
  } catch {
    return empty(); // first run
  }
  try {
    return { ...empty(), ...(JSON.parse(text) as Partial<DB>) };
  } catch (e) {
    // Never overwrite a file we couldn't read: keep it aside so nothing is lost.
    const aside = `${FILE}.corrupt-${Date.now()}`;
    fs.renameSync(FILE, aside);
    console.error(`[store] ${FILE} was unreadable (${(e as Error).message}). Moved it to ${aside} and started fresh.`);
    return empty();
  }
}

export const db: DB = load();
let timer: NodeJS.Timeout | null = null;

function writeNow() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE); // atomic: readers see the old file or the new one, never half
}

/** Schedule a save. Batches bursts of changes; retries if the file is briefly locked (antivirus, indexer). */
export function persist(attempt = 0) {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try {
      writeNow();
    } catch (e) {
      console.error(`[store] Couldn't save (${(e as Error).message}); retrying.`);
      if (attempt < 20) persist(attempt + 1);
    }
  }, attempt ? 500 : 150);
}

// Don't lose the last few changes on Ctrl+C.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    try {
      if (timer) writeNow();
    } finally {
      process.exit(0);
    }
  });
}
persist();
