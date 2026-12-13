// HTTP front for the shared core (src/lib/core/api.ts): signed login cookies,
// the cross-site check and request bodies. All the app's rules live in the core.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createCore, HttpError } from "../src/lib/core/api";
import { geminiEnabled, interpretWithGemini, scanReceiptWithGemini } from "./gemini";
import { db, persist } from "./store";

export const demoEnabled = process.env.DEMO_MODE === "1" || (process.env.NODE_ENV !== "production" && process.env.DEMO_MODE !== "0");

// ---------------- realtime hook (set by server/index.ts) ----------------

type Broadcast = (room: string, event: string, payload: unknown) => void;
let broadcast: Broadcast = () => {};
export const setBroadcast = (b: Broadcast) => (broadcast = b);

export const core = createCore({
  db,
  persist,
  broadcast: (room, event, payload) => broadcast(room, event, payload),
  demoEnabled,
  ai: geminiEnabled ? { scan: scanReceiptWithGemini, interpret: interpretWithGemini } : null,
  mode: "server",
});

// ---------------- identity (signed cookie) ----------------

const SECRET = process.env.SESSION_SECRET || db.secret;
const sign = (id: string) => createHmac("sha256", SECRET).update(id).digest("base64url");

/** The user id in a signed cookie, if the signature checks out and the user exists. */
export function userIdFromCookie(header: string | undefined, name = "cm_uid"): string | null {
  const raw = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(header ?? "")?.[1];
  if (!raw) return null;
  const [id, sig] = decodeURIComponent(raw).split(".");
  if (!id || !sig) return null;
  const expected = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return core.userById(id)?.id ?? null;
}

/**
 * Secure cookies are dropped by browsers on plain http, which would log
 * everyone out when the app is served over a LAN IP. So mark them Secure
 * only when the request really arrived over https (directly or via a proxy).
 */
const isHttps = (req: IncomingMessage) =>
  Boolean((req.socket as { encrypted?: boolean }).encrypted) ||
  String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https";
const cookie = (req: IncomingMessage, name: string, userId: string | null) => {
  const secure = isHttps(req) ? "; Secure" : "";
  return userId
    ? `${name}=${encodeURIComponent(`${userId}.${sign(userId)}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`
    : `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
};

// ---------------- dispatcher ----------------

async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === "GET") return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 12_500_000) throw new HttpError(413, "Upload is too large");
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}

const originHost = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return null; // "null" and other opaque origins
  }
};

export async function handleApi(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, data: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(data));
  };
  try {
    // CSRF guard: state-changing requests must come from our own origin.
    if (req.method !== "GET" && req.headers.origin && originHost(req.headers.origin) !== req.headers.host) throw new HttpError(403, "Cross-site request blocked");
    const body = await readBody(req);
    const r = await core.dispatch({
      method: req.method ?? "GET",
      path: new URL(req.url ?? "/", "http://x").pathname,
      body,
      userId: userIdFromCookie(req.headers.cookie),
      prevUserId: userIdFromCookie(req.headers.cookie, "cm_prev"),
    });
    const cookies: string[] = [];
    if (r.setUser !== undefined) cookies.push(cookie(req, "cm_uid", r.setUser));
    if (r.setPrev !== undefined) cookies.push(cookie(req, "cm_prev", r.setPrev));
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    // Tells the client to reconnect its live socket as the new identity.
    if (r.setUser !== undefined) res.setHeader("x-identity-changed", "1");
    send(r.status, r.data);
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, { error: e.message, details: e.details });
    console.error(e);
    send(500, { error: "Something went wrong" });
  }
}
