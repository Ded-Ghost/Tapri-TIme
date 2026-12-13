// Domain types shared by the server, the client and the money engine.
// Every amount is an integer number of paise. Every quantity on a claim is an
// integer number of centi-units (100 = one plate, 50 = half a plate).

export type Paise = number;

export type ChargeKind = "tax" | "service" | "discount" | "tip" | "roundoff" | "other";
export type SplitRule = "proportional" | "equal";
export type ReceiptSource = "gemini" | "tesseract" | "manual";

export interface ReceiptItem {
  id: string;
  name: string;
  /** Whole units printed on the bill (5 chai). */
  quantity: number;
  /** Amount printed for the whole line, in paise. Authoritative. */
  lineTotal: Paise;
}

export interface Charge {
  id: string;
  kind: ChargeKind;
  label: string;
  /** Signed paise: discounts and negative round-offs are below zero. */
  amount: Paise;
  split: SplitRule;
}

export interface Receipt {
  merchant: string;
  billDate: string | null;
  items: ReceiptItem[];
  charges: Charge[];
  /** Grand total printed on the bill, if known. */
  printedTotal: Paise | null;
  source: ReceiptSource;
}

export type ClaimMode = "units" | "share";

export interface Claim {
  id: string;
  participantId: string;
  itemId: string;
  mode: ClaimMode;
  /** units: centi-units eaten. share: centi-weight in the sharing pool (100 = 1×). */
  value: number;
}

export interface Payer {
  participantId: string;
  amount: Paise;
}

export type SessionStatus = "draft" | "open" | "settling" | "settled";
export type ParticipantKind = "member" | "guest" | "offline";
export type TransferStatus = "pending" | "sent" | "confirmed";

export interface User {
  id: string;
  name: string;
  upiId: string | null;
  createdAt: string;
  /** Seeded demo persona (see src/lib/core/demo.ts). */
  demo?: boolean;
  /** A friend added by someone else, without the app. Others pick and pay for them. */
  offline?: boolean;
}

export interface Group {
  id: string;
  name: string;
  emoji: string;
  inviteCode: string;
  createdById: string;
  createdAt: string;
  demo?: boolean;
}

export interface Membership {
  groupId: string;
  userId: string;
  role: "owner" | "member";
  joinedAt: string;
}

export interface Participant {
  id: string;
  sessionId: string;
  userId: string | null;
  name: string;
  kind: ParticipantKind;
  done: boolean;
  joinedAt: string;
}

export interface Transfer {
  id: string;
  sessionId: string;
  fromParticipantId: string;
  toParticipantId: string;
  amount: Paise;
  status: TransferStatus;
  sentAt: string | null;
  confirmedAt: string | null;
  confirmedByUserId: string | null;
}

export interface Session {
  id: string;
  groupId: string;
  hostUserId: string;
  title: string;
  status: SessionStatus;
  joinCode: string;
  receipt: Receipt;
  payers: Payer[];
  createdAt: string;
  finalizedAt: string | null;
  settledAt: string | null;
  /** Frozen engine output written at finalisation. */
  settlement: SettlementSnapshot | null;
}

export interface Activity {
  id: string;
  groupId: string;
  sessionId: string | null;
  kind: string;
  message: string;
  createdAt: string;
}

// ---- engine output ----

export interface ItemLine {
  itemId: string;
  name: string;
  mode: ClaimMode;
  value: number;
  amount: Paise;
}

export interface ChargeLine {
  chargeId: string;
  kind: ChargeKind;
  label: string;
  amount: Paise;
}

export interface ParticipantBreakdown {
  participantId: string;
  items: ItemLine[];
  charges: ChargeLine[];
  itemsSubtotal: Paise;
  chargesTotal: Paise;
  total: Paise;
}

export interface SettlementSnapshot {
  billTotal: Paise;
  breakdown: ParticipantBreakdown[];
  balances: Balance[];
}

export interface Balance {
  participantId: string;
  owed: Paise;
  paid: Paise;
  /** paid − owed: positive means others owe this person. */
  net: Paise;
}
