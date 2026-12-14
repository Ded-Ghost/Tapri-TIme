import { analyzeBill, computeBalances, simplifyDebts } from "../engine";
import type { Charge, Claim, Group, Participant, Receipt, Session, TransferStatus, User } from "../types";
import { type DB, newCode, newId } from "./db";

/**
 * Demo data for showing the app: five friends, two groups, and bills in every
 * stage (live claiming, settling, settled). Everything is flagged `demo` so a
 * reset never touches real people's data. UPI IDs use the made-up handle
 * "@chaidemo", which no UPI app will accept, so nobody can pay a stranger.
 */

const FRIENDS = ["Sid", "Rahul", "Aman", "Priya", "Neha"] as const;
type Friend = (typeof FRIENDS)[number];

const ago = (days: number, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString();

/** Removes the demo people and their groups, including gangs someone created while being a demo person. */
export function wipe(db: DB) {
  const users = new Set(db.users.filter((u) => u.demo).map((u) => u.id));
  // A gang belongs to someone real if a real person (not demo, not a friend added by name) is in it.
  const notReal = new Set(db.users.filter((u) => u.demo || u.offline).map((u) => u.id));
  const realMember = new Set(db.memberships.filter((m) => !notReal.has(m.userId)).map((m) => m.groupId));
  const groups = new Set(db.groups.filter((g) => g.demo || !realMember.has(g.id)).map((g) => g.id));
  const sessions = new Set(db.sessions.filter((s) => groups.has(s.groupId)).map((s) => s.id));
  const parts = new Set(db.participants.filter((p) => sessions.has(p.sessionId)).map((p) => p.id));
  db.claims = db.claims.filter((c) => !parts.has(c.participantId));
  db.transfers = db.transfers.filter((t) => !sessions.has(t.sessionId));
  db.participants = db.participants.filter((p) => !sessions.has(p.sessionId));
  db.sessions = db.sessions.filter((s) => !sessions.has(s.id));
  db.activity = db.activity.filter((a) => !groups.has(a.groupId));
  db.memberships = db.memberships.filter((m) => !groups.has(m.groupId) && !users.has(m.userId));
  db.groups = db.groups.filter((g) => !groups.has(g.id));
  // Demo people may have been added to real bills while someone was trying things out.
  db.participants = db.participants.filter((p) => !p.userId || !users.has(p.userId));
  db.users = db.users.filter((u) => !users.has(u.id));
  // Friends someone added to a demo group while trying it out.
  const stillMember = new Set(db.memberships.map((m) => m.userId));
  db.users = db.users.filter((u) => !u.offline || stillMember.has(u.id));
}

type ItemSpec = [id: string, name: string, quantity: number, rupees: number];
type ChargeSpec = [kind: Charge["kind"], label: string, paise: number, split?: Charge["split"]];
type ClaimSpec = [who: Friend, itemId: string, mode: Claim["mode"], centi: number];

interface BillSpec {
  group: Group;
  host: Friend;
  title: string;
  merchant: string;
  daysAgo: number;
  who: Friend[];
  items: ItemSpec[];
  charges?: ChargeSpec[];
  claims: ClaimSpec[];
  paid: [Friend, number][];
  stage: "open" | "settling" | "settled";
  done?: Friend[];
  /** For settling bills: status of the payment made by each friend. */
  transferStatus?: Partial<Record<Friend, TransferStatus>>;
}

function bill(db: DB, users: Record<Friend, User>, spec: BillSpec) {
  const createdAt = ago(spec.daysAgo, 2);
  const tag = Math.random().toString(36).slice(2, 6);
  const receipt: Receipt = {
    merchant: spec.merchant,
    billDate: new Date(createdAt).toLocaleDateString("en-IN"),
    items: spec.items.map(([id, name, quantity, rupees]) => ({ id: `${id}-${tag}`, name, quantity, lineTotal: rupees * 100 })),
    charges: (spec.charges ?? []).map(([kind, label, amount, split], i) => ({ id: `ch${i}-${tag}`, kind, label, amount, split: split ?? (kind === "tip" ? "equal" : "proportional") })),
    printedTotal: null,
    source: "manual",
  };
  receipt.printedTotal = receipt.items.reduce((a, i) => a + i.lineTotal, 0) + receipt.charges.reduce((a, c) => a + c.amount, 0);

  const s: Session = {
    id: newId(), groupId: spec.group.id, hostUserId: users[spec.host].id, title: spec.title, status: "open", joinCode: newCode(6),
    receipt, payers: [], createdAt, finalizedAt: null, settledAt: null, settlement: null,
  };
  db.sessions.push(s);

  const parts = {} as Record<Friend, Participant>;
  spec.who.forEach((f, i) => {
    const p: Participant = { id: newId(), sessionId: s.id, userId: users[f].id, name: f, kind: "member", done: spec.stage !== "open" || (spec.done ?? []).includes(f), joinedAt: new Date(Date.parse(createdAt) + i * 30_000).toISOString() };
    parts[f] = p;
    db.participants.push(p);
  });
  for (const [f, itemId, mode, value] of spec.claims) db.claims.push({ id: newId(), participantId: parts[f].id, itemId: `${itemId}-${tag}`, mode, value });
  s.payers = spec.paid.map(([f, rupees]) => ({ participantId: parts[f].id, amount: rupees }));

  const log = (kind: string, message: string, at: string) => db.activity.push({ id: newId(), groupId: s.groupId, sessionId: s.id, kind, message, createdAt: at });
  log("session", `${spec.host} started a new bill: ${s.title}`, createdAt);
  if (spec.stage === "open") return s;

  const ordered = spec.who.map((f) => parts[f]);
  const analysis = analyzeBill({ receipt, participants: ordered.map((p) => ({ id: p.id, name: p.name })), claims: db.claims.filter((c) => ordered.some((p) => p.id === c.participantId)), payers: s.payers });
  if (!analysis.canFinalize) throw new Error(`demo bill "${s.title}" does not balance: ${analysis.issues.map((i) => i.message).join("; ")}`);
  const balances = computeBalances(analysis.breakdown, s.payers);
  s.settlement = { billTotal: analysis.computedTotal, breakdown: analysis.breakdown, balances };
  s.finalizedAt = ago(spec.daysAgo, 1);
  const nameOf = (pid: string) => ordered.find((p) => p.id === pid)!.name as Friend;
  for (const t of simplifyDebts(balances)) {
    const status: TransferStatus = spec.stage === "settled" ? "confirmed" : spec.transferStatus?.[nameOf(t.from)] ?? "pending";
    db.transfers.push({
      id: newId(), sessionId: s.id, fromParticipantId: t.from, toParticipantId: t.to, amount: t.amount, status,
      sentAt: status === "pending" ? null : ago(spec.daysAgo, 0.5), confirmedAt: status === "confirmed" ? ago(spec.daysAgo, 0.2) : null,
      confirmedByUserId: status === "confirmed" ? users[nameOf(t.to)].id : null,
    });
  }
  log("finalized", `“${s.title}” is final`, s.finalizedAt);
  if (spec.stage === "settled") {
    s.status = "settled";
    s.settledAt = ago(spec.daysAgo, 0.1);
    log("settled", `“${s.title}” is fully settled. Hisaab barabar! ☕`, s.settledAt);
  } else s.status = "settling";
  return s;
}

export function seedDemo(db: DB) {
  wipe(db);
  const users = {} as Record<Friend, User>;
  FRIENDS.forEach((name, i) => {
    const u: User = { id: newId(), name, upiId: `${name.toLowerCase()}@chaidemo`, createdAt: ago(30, i), demo: true };
    users[name] = u;
    db.users.push(u);
  });

  const mkGroup = (name: string, emoji: string, members: Friend[], daysAgo: number) => {
    const g: Group = { id: newId(), name, emoji, inviteCode: newCode(8), createdById: users[members[0]].id, createdAt: ago(daysAgo), demo: true };
    db.groups.push(g);
    members.forEach((m, i) => db.memberships.push({ groupId: g.id, userId: users[m].id, role: i === 0 ? "owner" : "member", joinedAt: ago(daysAgo, -i) }));
    db.activity.push({ id: newId(), groupId: g.id, sessionId: null, kind: "created", message: `${members[0]} started ${name}`, createdAt: ago(daysAgo) });
    return g;
  };

  const gang = mkGroup("College Chai Gang", "☕", [...FRIENDS], 25);
  const hostel = mkGroup("Hostel Roommates", "🏠", ["Aman", "Sid", "Neha"], 20);

  bill(db, users, {
    group: gang, host: "Rahul", title: "Cutting chai after exams", merchant: "Sharma Ji Ki Canteen", daysAgo: 12, stage: "settled",
    who: ["Rahul", "Sid", "Aman", "Priya", "Neha"],
    items: [["chai", "Cutting Chai", 6, 60], ["vada", "Vada Pav", 3, 75], ["maggi", "Maggi", 2, 90], ["omelette", "Bread Omelette", 2, 80], ["soda", "Nimbu Soda", 1, 30]],
    claims: [
      ["Sid", "chai", "units", 200], ["Rahul", "chai", "units", 100], ["Aman", "chai", "units", 100], ["Priya", "chai", "units", 100], ["Neha", "chai", "units", 100],
      ["Rahul", "vada", "units", 100], ["Aman", "vada", "units", 200], ["Priya", "maggi", "units", 100], ["Neha", "maggi", "units", 100],
      ["Sid", "omelette", "units", 100], ["Rahul", "omelette", "units", 100], ["Neha", "soda", "units", 100],
    ],
    paid: [["Rahul", 33500]],
  });

  bill(db, users, {
    group: gang, host: "Priya", title: "Sunday momos", merchant: "The Momo Corner", daysAgo: 6, stage: "settled",
    who: ["Priya", "Sid", "Rahul", "Aman"],
    items: [["veg", "Veg Steamed Momos", 2, 240], ["chicken", "Chicken Fried Momos", 1, 180], ["thukpa", "Thukpa", 2, 300], ["tea", "Lemon Iced Tea", 3, 225], ["brownie", "Brownie With Ice Cream", 1, 160]],
    charges: [["discount", "Discount 10%", -11050], ["service", "Service Charge 5%", 4973], ["tax", "CGST 2.5%", 2611], ["tax", "SGST 2.5%", 2611], ["roundoff", "Round Off", -45]],
    claims: [
      ["Sid", "veg", "share", 100], ["Priya", "veg", "share", 100], ["Rahul", "chicken", "units", 100], ["Aman", "thukpa", "units", 100], ["Rahul", "thukpa", "units", 100],
      ["Sid", "tea", "units", 100], ["Priya", "tea", "units", 100], ["Aman", "tea", "units", 100],
      ["Sid", "brownie", "share", 100], ["Rahul", "brownie", "share", 100], ["Aman", "brownie", "share", 100], ["Priya", "brownie", "share", 100],
    ],
    paid: [["Priya", 60000], ["Aman", 49600]],
  });

  bill(db, users, {
    group: hostel, host: "Aman", title: "Late night parathas", merchant: "Punjabi Dhaba", daysAgo: 9, stage: "settled",
    who: ["Aman", "Sid", "Neha"],
    items: [["aloo", "Aloo Paratha", 4, 200], ["paneer", "Paneer Paratha", 2, 140], ["lassi", "Sweet Lassi", 3, 180]],
    charges: [["tax", "CGST 2.5%", 1300], ["tax", "SGST 2.5%", 1300]],
    claims: [["Sid", "aloo", "units", 200], ["Aman", "aloo", "units", 200], ["Neha", "paneer", "units", 200], ["Sid", "lassi", "units", 100], ["Aman", "lassi", "units", 100], ["Neha", "lassi", "units", 100]],
    paid: [["Aman", 54600]],
  });

  bill(db, users, {
    group: gang, host: "Neha", title: "Maggi night at the hostel canteen", merchant: "Hostel Canteen", daysAgo: 2, stage: "settling",
    who: ["Neha", "Sid", "Rahul", "Aman"],
    items: [["masala", "Masala Maggi", 4, 240], ["cheese", "Cheese Maggi", 2, 160], ["coffee", "Cold Coffee", 3, 270], ["pakoda", "Bread Pakoda", 2, 60]],
    charges: [["other", "Packing", 2000]],
    claims: [
      ["Sid", "masala", "units", 200], ["Rahul", "masala", "units", 100], ["Neha", "masala", "units", 100], ["Aman", "cheese", "units", 200],
      ["Sid", "coffee", "units", 100], ["Rahul", "coffee", "units", 100], ["Aman", "coffee", "units", 100],
      ["Sid", "pakoda", "share", 100], ["Rahul", "pakoda", "share", 100], ["Aman", "pakoda", "share", 100], ["Neha", "pakoda", "share", 100],
    ],
    paid: [["Neha", 75000]],
    transferStatus: { Rahul: "confirmed", Aman: "sent", Sid: "pending" },
  });

  // The live one, exactly like the mock-up: ₹650, Samosa Pav left over, 4 of 5 ready.
  bill(db, users, {
    group: gang, host: "Sid", title: "Chai & Bun Maska at Raju Tapri", merchant: "Raju Tapri", daysAgo: 0, stage: "open",
    who: ["Sid", "Rahul", "Aman", "Priya", "Neha"],
    items: [["chai", "Masala Chai", 5, 100], ["bun", "Bun Maska", 2, 80], ["samosa", "Samosa Pav", 4, 120], ["sandwich", "Cheese Grill Sandwich", 1, 140], ["coffee", "Cold Coffee", 1, 90]],
    charges: [["tax", "Tax & Cess", 4500], ["tip", "Tip", 7500, "equal"]],
    claims: [
      ["Aman", "chai", "units", 200], ["Sid", "chai", "units", 100], ["Priya", "chai", "units", 100], ["Neha", "chai", "units", 100],
      ["Rahul", "bun", "units", 100], ["Priya", "bun", "share", 100], ["Sid", "bun", "share", 100],
      ["Aman", "samosa", "units", 200], ["Rahul", "samosa", "units", 100],
      ["Rahul", "sandwich", "units", 100], ["Neha", "coffee", "units", 100],
    ],
    paid: [["Sid", 65000]],
    done: ["Rahul", "Aman", "Priya", "Neha"],
  });

  return FRIENDS.map((f) => ({ id: users[f].id, name: f }));
}

export function demoUsers(db: DB) {
  return db.users.filter((u) => u.demo).map((u) => ({ id: u.id, name: u.name, upiId: u.upiId }));
}
