import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Activity, Claim, Group, Membership, Participant, Session, Transfer, User } from "../src/lib/types";

/**
 * File-backed store. Collections are kept in memory; every mutation schedules
 * an atomic write (tmp file + rename). Only server/api.ts and server/demo.ts
 * touch this, so swapping it for Prisma/Postgres stays a server-only change.
 */
export interface DB {
  secret: string;
  users: User[];
  groups: Group[];
  memberships: Membership[];
  sessions: Session[];
  participants: Participant[];
  claims: Claim[];
  transfers: Transfer[];
  activity: Activity[];
}

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "chai-maths.json");

const empty = (): DB => ({
  secret: randomBytes(32).toString("hex"),
  users: [], groups: [], memberships: [], sessions: [], participants: [], claims: [], transfers: [], activity: [],
});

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

export const newId = () => randomBytes(9).toString("base64url");
export const newCode = (len = 6) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(len);
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
};
export const now = () => new Date().toISOString();
