import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { analyzeBill, computeBalances, MAX_PAISE, simplifyDebts } from "../src/lib/engine";
import { interpretWithRules } from "../src/lib/interpret/rules";
import type { Participant, Receipt, Session, User } from "../src/lib/types";
import { demoEnabled, demoUsers, seedDemo } from "./demo";
import { geminiEnabled, interpretWithGemini, scanReceiptWithGemini } from "./gemini";
import { db, newCode, newId, now, persist } from "./store";

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}
const fail = (status: number, msg: string, details?: unknown): never => {
  throw new HttpError(status, msg, details);
};

// ---------------- identity (signed cookie) ----------------

const SECRET = process.env.SESSION_SECRET || db.secret;
const sign = (id: string) => createHmac("sha256", SECRET).update(id).digest("base64url");

export function userFromCookie(header: string | undefined, name = "cm_uid"): User | null {
  const raw = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(header ?? "")?.[1];
  if (!raw) return null;
  const [id, sig] = decodeURIComponent(raw).split(".");
  if (!id || !sig) return null;
  const expected = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return db.users.find((u) => u.id === id) ?? null;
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
function setCookie(req: IncomingMessage, res: ServerResponse, userId: string) {
  res.setHeader("Set-Cookie", cookie(req, "cm_uid", userId));
}

// ---------------- realtime hook (set by server/index.ts) ----------------

type Broadcast = (room: string, event: string, payload: unknown) => void;
let broadcast: Broadcast = () => {};
export const setBroadcast = (b: Broadcast) => (broadcast = b);

// ---------------- access helpers ----------------

const isMember = (groupId: string, userId: string) => db.memberships.some((m) => m.groupId === groupId && m.userId === userId);
const getGroup = (id: string) => db.groups.find((g) => g.id === id) ?? fail(404, "Group not found");
const getSession = (id: string) => db.sessions.find((s) => s.id === id) ?? fail(404, "Bill not found");
const sessionParticipants = (sessionId: string) =>
  db.participants.filter((p) => p.sessionId === sessionId).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.id.localeCompare(b.id));
const myParticipant = (sessionId: string, userId: string) => db.participants.find((p) => p.sessionId === sessionId && p.userId === userId);

export function canViewSession(session: Session, user: User) {
  return isMember(session.groupId, user.id) || Boolean(myParticipant(session.id, user.id));
}
function requireGroupMember(groupId: string, user: User) {
  const g = getGroup(groupId);
  if (!isMember(groupId, user.id)) fail(403, "You are not in this group");
  return g;
}
function requireSession(id: string, user: User) {
  const s = getSession(id);
  if (!canViewSession(s, user)) fail(403, "You are not on this bill");
  return s;
}
function requireHost(s: Session, user: User) {
  if (s.hostUserId !== user.id) fail(403, "Only the host can do that");
}
function ensureParticipant(s: Session, user: User): Participant {
  let p = myParticipant(s.id, user.id);
  if (!p) {
    if (s.status === "settling" || s.status === "settled") fail(409, "This bill is already closed");
    p = { id: newId(), sessionId: s.id, userId: user.id, name: user.name, kind: isMember(s.groupId, user.id) ? "member" : "guest", done: false, joinedAt: now() };
    db.participants.push(p);
    log(s.groupId, s.id, "joined", `${user.name} joined “${s.title}”`);
  }
  return p;
}
function log(groupId: string, sessionId: string | null, kind: string, message: string) {
  db.activity.push({ id: newId(), groupId, sessionId, kind, message, createdAt: now() });
  broadcast(`group:${groupId}`, "group:update", { groupId });
}

// ---------------- views ----------------

function analysisFor(s: Session) {
  const ps = sessionParticipants(s.id);
  return analyzeBill({
    receipt: s.receipt,
    participants: ps.map((p) => ({ id: p.id, name: p.name })),
    claims: db.claims.filter((c) => db.participants.some((p) => p.id === c.participantId && p.sessionId === s.id)),
    payers: s.payers,
    doneIds: ps.filter((p) => p.done).map((p) => p.id),
  });
}

export function sessionView(s: Session) {
  const ps = sessionParticipants(s.id);
  const users = new Map(db.users.map((u) => [u.id, u]));
  return {
    session: { ...s, joinCode: s.joinCode },
    group: (() => {
      const g = getGroup(s.groupId);
      return { id: g.id, name: g.name, emoji: g.emoji };
    })(),
    participants: ps.map((p) => ({ ...p, upiId: p.userId ? users.get(p.userId)?.upiId ?? null : null })),
    claims: db.claims.filter((c) => ps.some((p) => p.id === c.participantId)),
    transfers: db.transfers.filter((t) => t.sessionId === s.id),
    analysis: analysisFor(s),
    geminiEnabled,
  };
}
function pushSession(s: Session) {
  broadcast(`session:${s.id}`, "session:update", sessionView(s));
}

function groupSummary(groupId: string, me: User) {
  const g = getGroup(groupId);
  const members = db.memberships.filter((m) => m.groupId === groupId).map((m) => ({ ...m, name: db.users.find((u) => u.id === m.userId)?.name ?? "?" }));
  const sessions = db.sessions.filter((s) => s.groupId === groupId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // What I owe / am owed across this group's unconfirmed transfers.
  let iOwe = 0;
  let owedToMe = 0;
  for (const s of sessions) {
    const mine = myParticipant(s.id, me.id);
    if (!mine) continue;
    for (const t of db.transfers.filter((t) => t.sessionId === s.id && t.status !== "confirmed")) {
      if (t.fromParticipantId === mine.id) iOwe += t.amount;
      if (t.toParticipantId === mine.id) owedToMe += t.amount;
    }
  }
  return {
    ...g,
    members,
    iOwe,
    owedToMe,
    sessions: sessions.map((s) => {
      const ps = sessionParticipants(s.id);
      return {
        id: s.id,
        title: s.title,
        status: s.status,
        createdAt: s.createdAt,
        merchant: s.receipt.merchant,
        total: s.settlement?.billTotal ?? s.receipt.items.reduce((a, i) => a + i.lineTotal, 0) + s.receipt.charges.reduce((a, c) => a + c.amount, 0),
        participants: ps.length,
        done: ps.filter((p) => p.done).length,
        unassigned: s.status === "open" ? analysisFor(s).issues.filter((i) => i.code === "item-unassigned").map((i) => i.message) : [],
        receipt: s.receipt,
      };
    }),
  };
}

function groupInsights(groupId: string) {
  const settled = db.sessions.filter((s) => s.groupId === groupId && s.settlement);
  const itemCounts = new Map<string, number>();
  for (const s of settled) for (const i of s.receipt.items) itemCounts.set(i.name, (itemCounts.get(i.name) ?? 0) + i.quantity);
  const fav = [...itemCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const spent = settled.reduce((a, s) => a + (s.settlement?.billTotal ?? 0), 0);
  return { outings: settled.length, spent, favourite: fav ? { name: fav[0], count: fav[1] } : null, average: settled.length ? Math.round(spent / settled.length) : 0 };
}

// ---------------- validation ----------------

const paise = z.number().int().min(-MAX_PAISE).max(MAX_PAISE);
const ReceiptInput = z.object({
  merchant: z.string().trim().max(60),
  billDate: z.string().max(30).nullable(),
  items: z.array(z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1).max(60), quantity: z.number().int().min(1).max(500), lineTotal: paise.min(0) })).max(100),
  charges: z.array(z.object({ id: z.string().min(1).max(40), kind: z.enum(["tax", "service", "discount", "tip", "roundoff", "other"]), label: z.string().trim().min(1).max(40), amount: paise, split: z.enum(["proportional", "equal"]) })).max(30),
  printedTotal: paise.min(0).nullable(),
  source: z.enum(["gemini", "tesseract", "manual"]),
});
const UPI = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  if (!r.success) fail(400, r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data as T;
};

// ---------------- routes ----------------

type Ctx = { user: User | null; body: unknown; params: Record<string, string>; res: ServerResponse; req: IncomingMessage };
type Handler = (ctx: Ctx & { user: User }) => unknown | Promise<unknown>;
type Route = { method: string; pattern: RegExp; keys: string[]; handler: Handler; public?: boolean };
const routes: Route[] = [];
function route(method: string, path: string, handler: Handler, opts: { public?: boolean } = {}) {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:(\w+)/g, (_, k: string) => (keys.push(k), "([^/]+)")) + "$");
  routes.push({ method, pattern, keys, handler, public: opts.public });
}

route("GET", "/api/me", ({ user }) => ({ user, geminiEnabled, demoEnabled }), { public: true });

route(
  "POST",
  "/api/me",
  ({ user, body, res, req }) => {
    const input = parse(z.object({ name: z.string().trim().min(1).max(40), upiId: z.string().trim().max(256).nullable().optional() }), body);
    if (input.upiId && !UPI.test(input.upiId)) fail(400, "That doesn't look like a UPI ID (e.g. sid@okaxis)");
    if (user) {
      user.name = input.name;
      user.upiId = input.upiId || null;
      for (const p of db.participants.filter((p) => p.userId === user.id)) p.name = input.name;
      persist();
      return { user };
    }
    const u: User = { id: newId(), name: input.name, upiId: input.upiId || null, createdAt: now() };
    db.users.push(u);
    persist();
    setCookie(req, res, u.id);
    return { user: u };
  },
  { public: true },
);

route("GET", "/api/groups", ({ user }) => {
  const mine = db.memberships.filter((m) => m.userId === user.id).map((m) => groupSummary(m.groupId, user));
  return { groups: mine.sort((a, b) => (b.sessions[0]?.createdAt ?? b.createdAt).localeCompare(a.sessions[0]?.createdAt ?? a.createdAt)) };
});

route("POST", "/api/groups", ({ user, body }) => {
  const input = parse(z.object({ name: z.string().trim().min(1).max(40), emoji: z.string().max(8).default("☕") }), body);
  const g = { id: newId(), name: input.name, emoji: input.emoji || "☕", inviteCode: newCode(8), createdById: user.id, createdAt: now() };
  db.groups.push(g);
  db.memberships.push({ groupId: g.id, userId: user.id, role: "owner", joinedAt: now() });
  log(g.id, null, "created", `${user.name} started ${g.name}`);
  persist();
  return { group: g };
});

route("GET", "/api/groups/:id", ({ user, params }) => {
  requireGroupMember(params.id, user);
  return {
    group: groupSummary(params.id, user),
    insights: groupInsights(params.id),
    activity: db.activity.filter((a) => a.groupId === params.id).slice(-30).reverse(),
  };
});

route("GET", "/api/invites/:code", ({ params }) => {
  const g = db.groups.find((g) => g.inviteCode === params.code.toUpperCase()) ?? fail(404, "This invite link is not valid");
  return { group: { id: g.id, name: g.name, emoji: g.emoji, members: db.memberships.filter((m) => m.groupId === g.id).length } };
}, { public: true });

route("POST", "/api/invites/:code", ({ user, params }) => {
  const g = db.groups.find((g) => g.inviteCode === params.code.toUpperCase()) ?? fail(404, "This invite link is not valid");
  if (!isMember(g.id, user.id)) {
    db.memberships.push({ groupId: g.id, userId: user.id, role: "member", joinedAt: now() });
    log(g.id, null, "member", `${user.name} joined the group`);
    persist();
  }
  return { groupId: g.id };
});

route("POST", "/api/groups/:id/sessions", ({ user, params, body }) => {
  const g = requireGroupMember(params.id, user);
  const input = parse(z.object({ title: z.string().trim().min(1).max(60) }), body);
  const s: Session = {
    id: newId(), groupId: g.id, hostUserId: user.id, title: input.title, status: "draft", joinCode: newCode(6),
    receipt: { merchant: "", billDate: null, items: [], charges: [], printedTotal: null, source: "manual" },
    payers: [], createdAt: now(), finalizedAt: null, settledAt: null, settlement: null,
  };
  db.sessions.push(s);
  const p = ensureParticipant(s, user);
  s.payers = [{ participantId: p.id, amount: 0 }];
  log(g.id, s.id, "session", `${user.name} started a new bill: ${s.title}`);
  persist();
  return { sessionId: s.id };
});

route("GET", "/api/sessions/:id", ({ user, params }) => {
  const s = requireSession(params.id, user);
  if (s.status !== "settled" && s.status !== "settling" && isMember(s.groupId, user.id) && !myParticipant(s.id, user.id)) {
    ensureParticipant(s, user);
    persist();
    pushSession(s);
  }
  return sessionView(s);
});

route("GET", "/api/join/:code", ({ params }) => {
  const s = db.sessions.find((s) => s.joinCode === params.code.toUpperCase()) ?? fail(404, "This bill link is not valid");
  return { sessionId: s.id, title: s.title, group: getGroup(s.groupId).name, status: s.status };
}, { public: true });

route("POST", "/api/join/:code", ({ user, params }) => {
  const s = db.sessions.find((s) => s.joinCode === params.code.toUpperCase()) ?? fail(404, "This bill link is not valid");
  ensureParticipant(s, user);
  persist();
  pushSession(s);
  return { sessionId: s.id };
});

route("POST", "/api/sessions/:id/scan", async ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (!geminiEnabled) fail(501, "Gemini is not configured on this server");
  const { image } = parse(z.object({ image: z.string().min(100).max(12_000_000) }), body);
  try {
    return { receipt: await scanReceiptWithGemini(image.replace(/^data:image\/\w+;base64,/, "")) };
  } catch (e) {
    fail(502, `Couldn't read the bill with Gemini: ${(e as Error).message}`);
  }
});

route("PUT", "/api/sessions/:id/receipt", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "draft" && s.status !== "open") fail(409, "The bill is finalised. Reopen it to edit.");
  const receipt = parse(ReceiptInput, body) as Receipt;
  const ids = new Set(receipt.items.map((i) => i.id));
  if (ids.size !== receipt.items.length) fail(400, "Duplicate item ids");
  s.receipt = receipt;
  // Claims on removed items go away with them.
  db.claims = db.claims.filter((c) => !(sessionParticipants(s.id).some((p) => p.id === c.participantId) && !ids.has(c.itemId)));
  const total = receipt.items.reduce((a, i) => a + i.lineTotal, 0) + receipt.charges.reduce((a, c) => a + c.amount, 0);
  if (s.payers.length === 1) s.payers[0].amount = total; // single payer follows the bill
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/open", ({ user, params }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "draft") fail(409, "Already shared");
  if (!s.receipt.items.length) fail(400, "Add at least one item first");
  s.status = "open";
  log(s.groupId, s.id, "open", `${user.name} shared the bill “${s.title}”. Pick what you had!`);
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/participants", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "draft" && s.status !== "open") fail(409, "The bill is closed");
  const { name } = parse(z.object({ name: z.string().trim().min(1).max(40) }), body);
  db.participants.push({ id: newId(), sessionId: s.id, userId: null, name, kind: "offline", done: false, joinedAt: now() });
  persist();
  pushSession(s);
  return { ok: true };
});

route("PUT", "/api/sessions/:id/claims", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  if (s.status !== "open") fail(409, s.status === "draft" ? "The host hasn't shared the bill yet" : "The bill is finalised");
  const input = parse(z.object({ participantId: z.string(), itemId: z.string(), mode: z.enum(["units", "share"]), value: z.number().int().min(0).max(100_000) }), body);
  const p = sessionParticipants(s.id).find((p) => p.id === input.participantId) ?? fail(404, "Unknown participant");
  if (p.userId !== user.id && s.hostUserId !== user.id) fail(403, "You can only change your own picks");
  if (!s.receipt.items.some((i) => i.id === input.itemId)) fail(404, "That item is not on the bill");
  db.claims = db.claims.filter((c) => !(c.participantId === p.id && c.itemId === input.itemId));
  if (input.value > 0) db.claims.push({ id: newId(), participantId: p.id, itemId: input.itemId, mode: input.mode, value: input.value });
  p.done = false;
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/split-remaining", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "open") fail(409, "The bill is not open");
  const { itemId } = parse(z.object({ itemId: z.string() }), body);
  if (!s.receipt.items.some((i) => i.id === itemId)) fail(404, "That item is not on the bill");
  const ps = sessionParticipants(s.id);
  for (const p of ps) {
    if (!db.claims.some((c) => c.participantId === p.id && c.itemId === itemId)) {
      db.claims.push({ id: newId(), participantId: p.id, itemId, mode: "share", value: 100 });
    }
  }
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/done", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  if (s.status !== "open") fail(409, "The bill is not open");
  const input = parse(z.object({ participantId: z.string(), done: z.boolean() }), body);
  const p = sessionParticipants(s.id).find((p) => p.id === input.participantId) ?? fail(404, "Unknown participant");
  if (p.userId !== user.id && s.hostUserId !== user.id) fail(403, "Not yours to confirm");
  p.done = input.done;
  persist();
  pushSession(s);
  return { ok: true };
});

route("PUT", "/api/sessions/:id/payers", ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "draft" && s.status !== "open") fail(409, "The bill is finalised");
  const { payers } = parse(z.object({ payers: z.array(z.object({ participantId: z.string(), amount: paise.min(0) })).min(1).max(30) }), body);
  const ids = new Set(sessionParticipants(s.id).map((p) => p.id));
  if (payers.some((p) => !ids.has(p.participantId))) fail(400, "Unknown payer");
  s.payers = payers;
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/interpret", async ({ user, params, body }) => {
  const s = requireSession(params.id, user);
  const { text } = parse(z.object({ text: z.string().trim().min(1).max(500) }), body);
  const items = s.receipt.items.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity }));
  if (geminiEnabled) {
    try {
      return await interpretWithGemini(text, items);
    } catch (e) {
      console.warn("[interpret] Gemini failed, using rules:", (e as Error).message);
    }
  }
  return interpretWithRules(text, items);
});

route("POST", "/api/sessions/:id/finalize", ({ user, params }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "open") fail(409, "Only an open bill can be finalised");
  const analysis = analysisFor(s);
  const blocking = analysis.issues.filter((i) => i.severity === "block");
  if (blocking.length) fail(409, "Sort these out first", blocking);
  const balances = computeBalances(analysis.breakdown, s.payers);
  const plan = simplifyDebts(balances);
  s.settlement = { billTotal: analysis.computedTotal, breakdown: analysis.breakdown, balances };
  s.status = plan.length ? "settling" : "settled";
  s.finalizedAt = now();
  if (!plan.length) s.settledAt = now();
  db.transfers = db.transfers.filter((t) => t.sessionId !== s.id);
  for (const t of plan) {
    db.transfers.push({ id: newId(), sessionId: s.id, fromParticipantId: t.from, toParticipantId: t.to, amount: t.amount, status: "pending", sentAt: null, confirmedAt: null, confirmedByUserId: null });
  }
  log(s.groupId, s.id, "finalized", `“${s.title}” is final — ${plan.length} payment${plan.length === 1 ? "" : "s"} to settle`);
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/sessions/:id/reopen", ({ user, params }) => {
  const s = requireSession(params.id, user);
  requireHost(s, user);
  if (s.status !== "settling") fail(409, "Only a finalised bill can be reopened");
  if (db.transfers.some((t) => t.sessionId === s.id && t.status !== "pending")) fail(409, "Someone has already paid; it can't be reopened");
  db.transfers = db.transfers.filter((t) => t.sessionId !== s.id);
  s.status = "open";
  s.settlement = null;
  s.finalizedAt = null;
  persist();
  pushSession(s);
  return { ok: true };
});

route("POST", "/api/transfers/:id/:action", ({ user, params }) => {
  const t = db.transfers.find((t) => t.id === params.id) ?? fail(404, "Payment not found");
  const s = requireSession(t.sessionId, user);
  const from = db.participants.find((p) => p.id === t.fromParticipantId)!;
  const to = db.participants.find((p) => p.id === t.toParticipantId)!;
  const isHost = s.hostUserId === user.id;
  if (params.action === "sent") {
    // The sender says they paid. This is NOT confirmation: the money is unverified until the recipient confirms.
    if (from.userId !== user.id && !(isHost && from.kind === "offline")) fail(403, "Only the payer can mark this as sent");
    if (t.status !== "pending") fail(409, "Already marked");
    t.status = "sent";
    t.sentAt = now();
  } else if (params.action === "confirm") {
    if (to.userId !== user.id && !(isHost && to.kind === "offline")) fail(403, "Only the person receiving the money can confirm it");
    if (t.status === "confirmed") fail(409, "Already confirmed");
    t.status = "confirmed";
    t.confirmedAt = now();
    t.confirmedByUserId = user.id;
    log(s.groupId, s.id, "paid", `${to.name} received ${(t.amount / 100).toFixed(2).replace(/\.00$/, "")} rupees from ${from.name}`);
    if (db.transfers.filter((x) => x.sessionId === s.id).every((x) => x.status === "confirmed")) {
      s.status = "settled";
      s.settledAt = now();
      log(s.groupId, s.id, "settled", `“${s.title}” is fully settled. Hisaab barabar! ☕`);
    }
  } else if (params.action === "undo") {
    if (from.userId !== user.id && !isHost) fail(403, "Not allowed");
    if (t.status !== "sent") fail(409, "Only an unconfirmed payment can be undone");
    t.status = "pending";
    t.sentAt = null;
  } else fail(404, "Unknown action");
  persist();
  pushSession(s);
  return { ok: true };
});

// ---------------- demo mode ----------------

const requireDemo = () => {
  if (!demoEnabled) fail(404, "Demo mode is off on this server");
};

route("GET", "/api/demo", ({ user, req }) => ({
  enabled: demoEnabled,
  users: demoEnabled ? demoUsers() : [],
  current: user ? { id: user.id, name: user.name, demo: Boolean(user.demo) } : null,
  previous: (() => {
    const prev = userFromCookie(req.headers.cookie, "cm_prev");
    return prev ? { id: prev.id, name: prev.name } : null;
  })(),
}), { public: true });

route("POST", "/api/demo/seed", () => {
  requireDemo();
  return { users: seedDemo() };
}, { public: true });

route("POST", "/api/demo/login/:userId", ({ user, params, res, req }) => {
  requireDemo();
  const target = db.users.find((u) => u.id === params.userId && u.demo) ?? fail(404, "Not a demo persona");
  const cookies = [cookie(req, "cm_uid", target.id)];
  // Remember the real profile on this device so "switch back" works.
  if (user && !user.demo) cookies.push(cookie(req, "cm_prev", user.id));
  res.setHeader("Set-Cookie", cookies);
  return { user: target };
}, { public: true });

route("POST", "/api/demo/restore", ({ req, res }) => {
  const prev = userFromCookie(req.headers.cookie, "cm_prev");
  if (!prev) fail(404, "No saved profile on this device");
  res.setHeader("Set-Cookie", [cookie(req, "cm_uid", prev!.id), cookie(req, "cm_prev", null)]);
  return { user: prev };
}, { public: true });

route("POST", "/api/demo/logout", ({ res, req }) => {
  res.setHeader("Set-Cookie", [cookie(req, "cm_uid", null)]);
  return { ok: true };
}, { public: true });

// ---------------- dispatcher ----------------

async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === "GET") return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 12_500_000) fail(413, "Upload is too large");
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail(400, "Invalid JSON");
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
  const url = new URL(req.url ?? "/", "http://x");
  const send = (status: number, data: unknown) => {
    res.statusCode = status;
    // Tells the client to reconnect its live socket as the new identity.
    if (String(res.getHeader("set-cookie") ?? "").includes("cm_uid=")) res.setHeader("x-identity-changed", "1");
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(data));
  };
  try {
    // CSRF guard: state-changing requests must come from our own origin.
    if (req.method !== "GET" && req.headers.origin && originHost(req.headers.origin) !== req.headers.host) fail(403, "Cross-site request blocked");
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(url.pathname);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const user = userFromCookie(req.headers.cookie);
      if (!user && !r.public) fail(401, "Tell us your name first");
      const body = await readBody(req);
      const data = await r.handler({ user: user as User, body, params, res, req });
      return send(200, data ?? { ok: true });
    }
    fail(404, "Not found");
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, { error: e.message, details: e.details });
    console.error(e);
    send(500, { error: "Something went wrong" });
  }
}
