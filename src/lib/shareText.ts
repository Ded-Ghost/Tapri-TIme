import { formatINR } from "@/lib/engine/money";
import { formatUnits } from "@/lib/engine/quantity";
import type { Paise, ParticipantBreakdown } from "@/lib/types";

export interface PayLine {
  name: string;
  upiId: string | null;
  amount: Paise;
}

/**
 * The message a friend gets on WhatsApp or SMS: what they had, what it came to, and whom to pay.
 * Plain text, so it reads the same everywhere and the friend doesn't need the app.
 */
export function shareMessage(o: { name: string; billTitle: string; breakdown: ParticipantBreakdown | undefined; paid: Paise; pay: PayLine[] }): string {
  const lines = [`Hi ${o.name}! Your share for ${o.billTitle}:`, ""];
  const b = o.breakdown;
  if (b) {
    for (const i of b.items) lines.push(`${i.mode === "share" ? `${i.name} (shared)` : `${formatUnits(i.value)} × ${i.name}`}: ${formatINR(i.amount)}`);
    for (const c of b.charges) if (c.amount) lines.push(`${c.label}: ${formatINR(c.amount)}`);
    lines.push("", `Your share: ${formatINR(b.total)}`);
  }
  if (o.paid > 0) lines.push(`You already paid: ${formatINR(o.paid)}`);
  for (const p of o.pay) {
    lines.push("", `Please pay ${p.name} ${formatINR(p.amount)}`);
    if (p.upiId) lines.push(`UPI ID: ${p.upiId}`);
  }
  lines.push("", "Split with Chai Maths");
  return lines.join("\n");
}
