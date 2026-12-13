import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Activity, Claim, Group, Membership, Participant, Session, Transfer, User } from "../src/lib/types";

/**
 * File-backed store. Collections are kept in memory; every mutation schedules
 * an atomic write (tmp file + rename). Only server/services.ts touches this,
 * so swapping it for Prisma/Postgres is a one-layer change.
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

function load(): DB {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) as DB;
  } catch {
    return {
      secret: randomBytes(32).toString("hex"),
      users: [], groups: [], memberships: [], sessions: [], participants: [], claims: [], transfers: [], activity: [],
    };
  }
}

export const db: DB = load();
let timer: NodeJS.Timeout | null = null;

export function persist() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  }, 150);
}
persist();

export const newId = () => randomBytes(9).toString("base64url");
export const newCode = (len = 6) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(len);
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
};
export const now = () => new Date().toISOString();
