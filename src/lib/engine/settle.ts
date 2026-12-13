import type { Balance, Paise, ParticipantBreakdown, Payer } from "../types";

export interface PlannedTransfer {
  from: string;
  to: string;
  amount: Paise;
}

/** paid − owed for every participant, in participant order. */
export function computeBalances(breakdown: ParticipantBreakdown[], payers: Payer[]): Balance[] {
  const paid = new Map<string, number>();
  for (const p of payers) paid.set(p.participantId, (paid.get(p.participantId) ?? 0) + p.amount);
  return breakdown.map((b) => {
    const pd = paid.get(b.participantId) ?? 0;
    return { participantId: b.participantId, owed: b.total, paid: pd, net: pd - b.total };
  });
}

/**
 * Turn net balances into as few payments as the greedy method gives (at most
 * n−1): repeatedly settle the biggest debtor against the biggest creditor.
 * Ties go to whoever comes first in the balances list, so results are stable.
 */
export function simplifyDebts(balances: Balance[]): PlannedTransfer[] {
  const sum = balances.reduce((a, b) => a + b.net, 0);
  if (sum !== 0) throw new Error(`simplifyDebts: balances must sum to zero, got ${sum}`);

  const idx = new Map(balances.map((b, i) => [b.participantId, i]));
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.participantId, amt: b.net }));
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.participantId, amt: -b.net }));
  const byAmount = (a: { id: string; amt: number }, b: { id: string; amt: number }) =>
    b.amt - a.amt || idx.get(a.id)! - idx.get(b.id)!;

  const transfers: PlannedTransfer[] = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.amt, d.amt);
    transfers.push({ from: d.id, to: c.id, amount });
    c.amt -= amount;
    d.amt -= amount;
    if (c.amt === 0) creditors.shift();
    if (d.amt === 0) debtors.shift();
  }
  return transfers;
}
