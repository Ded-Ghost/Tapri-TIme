// The app's data, shared by both places it can live:
//  - server/store.ts keeps it in a JSON file on the laptop or server (live, many phones)
//  - src/lib/client/device.ts keeps it in the phone's storage (this phone only)
// Nothing here may import Node modules: it also runs in the browser.
import type { Activity, Claim, Group, Membership, Participant, Session, Transfer, User } from "../types";

export interface DB {
  /** HMAC key for login cookies (server only; empty on a phone). */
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

export const emptyDB = (secret = ""): DB => ({
  secret,
  users: [], groups: [], memberships: [], sessions: [], participants: [], claims: [], transfers: [], activity: [],
});

/** Cryptographically random bytes (Web Crypto: Node 19+ and every browser). */
export function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const newSecret = () => toHex(randomBytes(32));

export const newId = () =>
  btoa(String.fromCharCode(...randomBytes(9)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export const newCode = (len = 6) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
  return Array.from(randomBytes(len), (b) => abc[b % abc.length]).join("");
};

export const now = () => new Date().toISOString();
