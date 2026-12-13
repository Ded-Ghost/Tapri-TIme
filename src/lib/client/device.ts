"use client";
// "On this phone" mode, used by the Android app: the same core that runs on the
// server, but in the page, with the data in this phone's storage. No laptop,
// no internet needed (except to download the OCR model the first time).
import { createCore, type Core } from "../core/api";
import { type DB, emptyDB } from "../core/db";

const DATA = "chaiMaths.device.v1";
const UID = "chaiMaths.uid";
const PREV = "chaiMaths.prevUid";

type Listener = (event: string, payload: unknown) => void;
const rooms = new Map<string, Set<Listener>>();
let core: Core | null = null;
let db: DB | null = null;
let timer: number | null = null;

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function load(): DB {
  try {
    const raw = localStorage.getItem(DATA);
    if (raw) return { ...emptyDB(), ...(JSON.parse(raw) as Partial<DB>) };
  } catch {
    // unreadable: start fresh below (the old value is left in place until the next save)
  }
  return emptyDB();
}

function flush() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (db) localStorage.setItem(DATA, JSON.stringify(db));
}

function getCore(): Core {
  if (core) return core;
  db = load();
  core = createCore({
    db,
    persist: () => {
      if (timer === null) timer = window.setTimeout(flush, 120);
    },
    broadcast: (room, event, payload) => {
      const copy = clone(payload);
      // After the current call returns, like a message arriving over the network.
      queueMicrotask(() => rooms.get(room)?.forEach((fn) => fn(event, copy)));
    },
    demoEnabled: true,
    ai: null,
    mode: "device",
  });
  // Android can close a backgrounded app at any time: save straight away when hidden.
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  return core;
}

/** Same contract as fetch()ing the server's /api: returns the status and the JSON body. */
export async function deviceRequest(method: string, path: string, body: unknown): Promise<{ status: number; data: unknown }> {
  const c = getCore();
  const r = await c.dispatch({
    method,
    path,
    body: clone(body),
    userId: localStorage.getItem(UID),
    prevUserId: localStorage.getItem(PREV),
  });
  const keep = (key: string, value: string | null | undefined) => {
    if (value === undefined) return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  };
  keep(UID, r.setUser);
  keep(PREV, r.setPrev);
  if (timer !== null) flush(); // this request changed something: save it now
  return { status: r.status, data: clone(r.data) };
}

/** Live updates on this phone (another screen of the app changed something). */
export function subscribeRoom(room: string, listener: Listener) {
  getCore();
  let set = rooms.get(room);
  if (!set) rooms.set(room, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) rooms.delete(room);
  };
}
