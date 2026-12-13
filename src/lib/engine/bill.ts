import type {
  Charge,
  ChargeLine,
  Claim,
  ItemLine,
  Paise,
  ParticipantBreakdown,
  Payer,
  Receipt,
  ReceiptItem,
} from "../types";
import { allocate } from "./allocate";
import { formatINR } from "./money";
import { formatUnits } from "./quantity";

export interface EngineParticipant {
  id: string;
  name: string;
}

export type ItemState = "complete" | "unassigned" | "overclaimed";

export interface ItemStatus {
  itemId: string;
  quantityCenti: number;
  unitsClaimedCenti: number;
  remainingCenti: number;
  unitClaims: { participantId: string; value: number }[];
  shareClaims: { participantId: string; value: number }[];
  state: ItemState;
  unassignedAmount: Paise;
}

export type IssueCode =
  | "no-items"
  | "item-unassigned"
  | "item-overclaimed"
  | "share-empty"
  | "total-mismatch"
  | "negative-total"
  | "no-payer"
  | "payers-mismatch"
  | "not-done";

export interface Issue {
  code: IssueCode;
  /** block = finalising is refused; warn = shown, but the host may go ahead. */
  severity: "block" | "warn";
  message: string;
  itemId?: string;
  participantIds?: string[];
}

export interface BillAnalysis {
  itemsTotal: Paise;
  chargesTotal: Paise;
  /** items + charges: what the people on this bill will pay between them. */
  computedTotal: Paise;
  items: ItemStatus[];
  /** One entry per participant, in participant order. Includes partial results while claiming. */
  breakdown: ParticipantBreakdown[];
  /** Money not yet on anyone's plate (unclaimed items and their share of charges). */
  unassignedTotal: Paise;
  paidTotal: Paise;
  issues: Issue[];
  canFinalize: boolean;
}

export interface AnalyzeInput {
  receipt: Receipt;
  /** In join order: this order breaks rounding ties, so it must be stable. */
  participants: EngineParticipant[];
  claims: Claim[];
  payers: Payer[];
  /** Ids of participants who have marked themselves done (for the warning only). */
  doneIds?: string[];
}

const UNASSIGNED = "__unassigned__";

function itemQuantityCenti(item: ReceiptItem) {
  return item.quantity * 100;
}

export function analyzeBill(input: AnalyzeInput): BillAnalysis {
  const { receipt, participants, payers } = input;
  const order = new Map(participants.map((p, i) => [p.id, i]));
  // Claims from people who are no longer on the bill are ignored.
  const claims = input.claims.filter((c) => order.has(c.participantId) && c.value > 0);
  const issues: Issue[] = [];

  // slot index = participant index; the extra last slot collects unassigned money.
  const slots = participants.length + 1;
  const U = participants.length;
  const itemLines: ItemLine[][] = participants.map(() => []);
  const subtotals = new Array<number>(slots).fill(0);

  const items: ItemStatus[] = receipt.items.map((item) => {
    const Q = itemQuantityCenti(item);
    const mine = claims.filter((c) => c.itemId === item.id).sort((a, b) => order.get(a.participantId)! - order.get(b.participantId)!);
    const unitClaims = mine.filter((c) => c.mode === "units").map((c) => ({ participantId: c.participantId, value: c.value }));
    const shareClaims = mine.filter((c) => c.mode === "share").map((c) => ({ participantId: c.participantId, value: c.value }));
    const unitsClaimed = unitClaims.reduce((a, c) => a + c.value, 0);
    const W = shareClaims.reduce((a, c) => a + c.value, 0);
    const remaining = Math.max(0, Q - unitsClaimed);

    const weights = new Array<number>(slots).fill(0);
    let state: ItemState;
    if (unitsClaimed > Q) {
      // Over-claimed: preview by scaling everyone's units down; finalising is blocked.
      state = "overclaimed";
      for (const c of unitClaims) weights[order.get(c.participantId)!] += c.value;
      issues.push({
        code: "item-overclaimed",
        severity: "block",
        itemId: item.id,
        participantIds: unitClaims.map((c) => c.participantId),
        message: `${item.name}: ${formatUnits(unitsClaimed)} claimed but the bill has ${formatUnits(Q)}`,
      });
    } else if (remaining > 0 && W > 0) {
      // Sharers split whatever is left after individual claims, by weight.
      state = "complete";
      for (const c of unitClaims) weights[order.get(c.participantId)!] += c.value * W;
      for (const s of shareClaims) weights[order.get(s.participantId)!] += remaining * s.value;
    } else {
      state = remaining > 0 ? "unassigned" : "complete";
      for (const c of unitClaims) weights[order.get(c.participantId)!] += c.value;
      weights[U] += remaining;
      if (remaining > 0) {
        issues.push({
          code: "item-unassigned",
          severity: "block",
          itemId: item.id,
          message:
            unitsClaimed === 0
              ? `Nobody has claimed ${item.name} (${formatINR(item.lineTotal)})`
              : `${formatUnits(remaining)} of ${formatUnits(Q)} ${item.name} unclaimed`,
        });
      }
      if (W > 0) {
        issues.push({
          code: "share-empty",
          severity: "warn",
          itemId: item.id,
          participantIds: shareClaims.map((s) => s.participantId),
          message: `${item.name}: marked as shared, but individual claims already cover all ${formatUnits(Q)}`,
        });
      }
    }

    const amounts = Q === 0 && item.lineTotal === 0 ? weights.map(() => 0) : allocateOrUnassigned(item.lineTotal, weights, U);
    amounts.forEach((amt, slot) => {
      subtotals[slot] += amt;
      if (slot === U) return;
      const pid = participants[slot].id;
      const claim = mine.find((c) => c.participantId === pid);
      if (claim) itemLines[slot].push({ itemId: item.id, name: item.name, mode: claim.mode, value: claim.value, amount: amt });
    });

    return {
      itemId: item.id,
      quantityCenti: Q,
      unitsClaimedCenti: unitsClaimed,
      remainingCenti: remaining,
      unitClaims,
      shareClaims,
      state,
      unassignedAmount: amounts[U],
    };
  });

  // ---- charges ----
  const chargeLines: ChargeLine[][] = participants.map(() => []);
  const chargeTotals = new Array<number>(slots).fill(0);
  for (const charge of receipt.charges) {
    const amounts = allocateCharge(charge, subtotals, U);
    amounts.forEach((amt, slot) => {
      chargeTotals[slot] += amt;
      if (slot === U) return;
      if (amt !== 0 || subtotals[slot] !== 0) {
        chargeLines[slot].push({ chargeId: charge.id, kind: charge.kind, label: charge.label, amount: amt });
      }
    });
  }

  const itemsTotal = receipt.items.reduce((a, i) => a + i.lineTotal, 0);
  const chargesTotal = receipt.charges.reduce((a, c) => a + c.amount, 0);
  const computedTotal = itemsTotal + chargesTotal;

  const breakdown: ParticipantBreakdown[] = participants.map((p, slot) => ({
    participantId: p.id,
    items: itemLines[slot],
    charges: chargeLines[slot],
    itemsSubtotal: subtotals[slot],
    chargesTotal: chargeTotals[slot],
    total: subtotals[slot] + chargeTotals[slot],
  }));

  // ---- bill-level checks ----
  if (receipt.items.length === 0) {
    issues.unshift({ code: "no-items", severity: "block", message: "The bill has no items yet" });
  }
  if (receipt.printedTotal !== null && receipt.printedTotal !== computedTotal) {
    const diff = receipt.printedTotal - computedTotal;
    issues.push({
      code: "total-mismatch",
      severity: "block",
      message: `The bill says ${formatINR(receipt.printedTotal)} but items and charges add up to ${formatINR(computedTotal)} (${formatINR(diff, { signed: true })} difference)`,
    });
  }
  if (computedTotal < 0) {
    issues.push({ code: "negative-total", severity: "block", message: "Discounts are larger than the bill" });
  }

  const validPayers = payers.filter((p) => order.has(p.participantId) && p.amount > 0);
  const paidTotal = validPayers.reduce((a, p) => a + p.amount, 0);
  if (validPayers.length === 0) {
    issues.push({ code: "no-payer", severity: "block", message: "Choose who paid the bill" });
  } else if (paidTotal !== computedTotal) {
    issues.push({
      code: "payers-mismatch",
      severity: "block",
      message: `Payments add up to ${formatINR(paidTotal)}, but the bill is ${formatINR(computedTotal)}`,
    });
  }

  if (input.doneIds) {
    const done = new Set(input.doneIds);
    const waiting = participants.filter((p) => !done.has(p.id));
    if (waiting.length > 0) {
      issues.push({
        code: "not-done",
        severity: "warn",
        participantIds: waiting.map((p) => p.id),
        message: `Still picking: ${waiting.map((p) => p.name).join(", ")}`,
      });
    }
  }

  return {
    itemsTotal,
    chargesTotal,
    computedTotal,
    items,
    breakdown,
    unassignedTotal: subtotals[U] + chargeTotals[U],
    paidTotal,
    issues,
    canFinalize: !issues.some((i) => i.severity === "block"),
  };
}

/** Allocate, and if nobody has any weight park the whole amount as unassigned. */
function allocateOrUnassigned(amount: number, weights: number[], U: number): number[] {
  if (weights.every((w) => w === 0)) {
    const out = weights.map(() => 0);
    out[U] = amount;
    return out;
  }
  return allocate(amount, weights);
}

function allocateCharge(charge: Charge, subtotals: number[], U: number): number[] {
  if (charge.split === "equal") {
    // Equal split among people who actually ordered something.
    const weights = subtotals.map((s, slot) => (slot !== U && s > 0 ? 1 : 0));
    return allocateOrUnassigned(charge.amount, weights, U);
  }
  // Proportional to what each person ate; unassigned food carries its share too,
  // so live previews never over-charge the people who have already picked.
  const weights = subtotals.map((s) => Math.max(0, s));
  return allocateOrUnassigned(charge.amount, weights, U);
}

export { UNASSIGNED };
