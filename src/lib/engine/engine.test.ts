import { describe, expect, it } from "vitest";
import type { Charge, Claim, Payer, Receipt } from "../types";
import { allocate } from "./allocate";
import { analyzeBill } from "./bill";
import { formatINR, parseRupees } from "./money";
import { formatUnits } from "./quantity";
import { computeBalances, simplifyDebts } from "./settle";

const people = ["sid", "rahul", "aman", "priya", "neha"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));

let n = 0;
const claim = (participantId: string, itemId: string, mode: Claim["mode"], value: number): Claim => ({
  id: `c${n++}`,
  participantId,
  itemId,
  mode,
  value,
});
const charge = (id: string, kind: Charge["kind"], amount: number, split: Charge["split"] = "proportional"): Charge => ({
  id,
  kind,
  label: id,
  amount,
  split,
});
const receipt = (over: Partial<Receipt> = {}): Receipt => ({
  merchant: "Raju Tapri",
  billDate: null,
  items: [],
  charges: [],
  printedTotal: null,
  source: "manual",
  ...over,
});
const paidBy = (participantId: string, amount: number): Payer[] => [{ participantId, amount }];

describe("allocate", () => {
  it("splits exactly with largest remainders and stable ties", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(101, [1, 1, 1])).toEqual([34, 34, 33]);
    expect(allocate(10, [3, 0, 7])).toEqual([3, 0, 7]);
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(0, [0, 0])).toEqual([0, 0]);
  });
  it("gives remainders to the biggest fractional parts, not the first index", () => {
    // 10 × [1,2] / 3 = 3.33, 6.67 → [3, 7]
    expect(allocate(10, [1, 2])).toEqual([3, 7]);
  });
  it("refuses fractional or negative inputs", () => {
    expect(() => allocate(10.5, [1])).toThrow();
    expect(() => allocate(10, [-1, 2])).toThrow();
    expect(() => allocate(10, [0, 0])).toThrow();
  });
  it("stays exact for huge weights", () => {
    const parts = allocate(99_999_999, [9_999_999_999, 1, 7_777_777_777]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(99_999_999);
  });
});

describe("money helpers", () => {
  it("parses rupee strings without floats", () => {
    expect(parseRupees("1,234.5")).toBe(123450);
    expect(parseRupees("₹40")).toBe(4000);
    expect(parseRupees("Rs. 0.05")).toBe(5);
    expect(parseRupees("-12.05")).toBe(-1205);
    expect(parseRupees("12.345")).toBeNull();
    expect(parseRupees("abc")).toBeNull();
  });
  it("formats Indian grouping", () => {
    expect(formatINR(12345000)).toBe("₹1,23,450");
    expect(formatINR(12050)).toBe("₹120.50");
    expect(formatINR(-500)).toBe("−₹5");
    expect(formatUnits(250)).toBe("2½");
    expect(formatUnits(50)).toBe("½");
    expect(formatUnits(33)).toBe("0.33");
  });
});

describe("analyzeBill", () => {
  const chai = { id: "chai", name: "Masala Chai", quantity: 5, lineTotal: 10000 };
  const momo = { id: "momo", name: "Momos", quantity: 2, lineTotal: 24000 };
  const sandwich = { id: "sandwich", name: "Sandwich", quantity: 1, lineTotal: 9000 };

  it("charges individual orders by units", () => {
    const r = receipt({ items: [chai], printedTotal: 10000 });
    const a = analyzeBill({
      receipt: r,
      participants: people.slice(0, 3),
      claims: [claim("sid", "chai", "units", 200), claim("rahul", "chai", "units", 100), claim("aman", "chai", "units", 200)],
      payers: paidBy("sid", 10000),
    });
    expect(a.breakdown.map((b) => b.total)).toEqual([4000, 2000, 4000]);
    expect(a.canFinalize).toBe(true);
  });

  it("splits a shared dish equally and by ratio", () => {
    const equal = analyzeBill({
      receipt: receipt({ items: [momo] }),
      participants: people.slice(0, 3),
      claims: ["sid", "rahul", "aman"].map((p) => claim(p, "momo", "share", 100)),
      payers: paidBy("sid", 24000),
    });
    expect(equal.breakdown.map((b) => b.total)).toEqual([8000, 8000, 8000]);

    const ratio = analyzeBill({
      receipt: receipt({ items: [momo] }),
      participants: people.slice(0, 3),
      claims: [claim("sid", "momo", "share", 200), claim("rahul", "momo", "share", 100), claim("aman", "momo", "share", 100)],
      payers: paidBy("sid", 24000),
    });
    expect(ratio.breakdown.map((b) => b.total)).toEqual([12000, 6000, 6000]);
  });

  it("lets sharers split what is left after individual claims", () => {
    // Sid had one plate himself; Rahul and Aman shared the other.
    const a = analyzeBill({
      receipt: receipt({ items: [momo] }),
      participants: people.slice(0, 3),
      claims: [claim("sid", "momo", "units", 100), claim("rahul", "momo", "share", 100), claim("aman", "momo", "share", 100)],
      payers: paidBy("sid", 24000),
    });
    expect(a.breakdown.map((b) => b.total)).toEqual([12000, 6000, 6000]);
  });

  it("supports half portions", () => {
    const a = analyzeBill({
      receipt: receipt({ items: [sandwich] }),
      participants: people.slice(0, 2),
      claims: [claim("sid", "sandwich", "units", 50), claim("rahul", "sandwich", "units", 50)],
      payers: paidBy("sid", 9000),
    });
    expect(a.breakdown.map((b) => b.total)).toEqual([4500, 4500]);
  });

  it("flags unclaimed units and keeps their money visible", () => {
    const a = analyzeBill({
      receipt: receipt({ items: [chai] }),
      participants: people.slice(0, 2),
      claims: [claim("sid", "chai", "units", 200), claim("rahul", "chai", "units", 200)],
      payers: paidBy("sid", 10000),
    });
    expect(a.canFinalize).toBe(false);
    const issue = a.issues.find((i) => i.code === "item-unassigned");
    expect(issue?.message).toContain("1 of 5");
    expect(a.unassignedTotal).toBe(2000);
    expect(a.breakdown.reduce((s, b) => s + b.total, 0) + a.unassignedTotal).toBe(10000);
  });

  it("flags over-claimed items", () => {
    const a = analyzeBill({
      receipt: receipt({ items: [sandwich] }),
      participants: people.slice(0, 2),
      claims: [claim("sid", "sandwich", "units", 100), claim("rahul", "sandwich", "units", 100)],
      payers: paidBy("sid", 9000),
    });
    expect(a.items[0].state).toBe("overclaimed");
    expect(a.issues.map((i) => i.code)).toContain("item-overclaimed");
    expect(a.canFinalize).toBe(false);
  });

  it("allocates GST, service charge and discount proportionally, tip equally", () => {
    const r = receipt({
      items: [chai, sandwich],
      charges: [
        charge("cgst", "tax", 475),
        charge("sgst", "tax", 475),
        charge("svc", "service", 950),
        charge("disc", "discount", -1900),
        charge("tip", "tip", 1000, "equal"),
      ],
      printedTotal: 10000 + 9000 + 475 + 475 + 950 - 1900 + 1000,
    });
    const a = analyzeBill({
      receipt: r,
      participants: people.slice(0, 3),
      claims: [claim("sid", "chai", "units", 500), claim("rahul", "sandwich", "units", 100)],
      payers: paidBy("sid", 20000),
    });
    expect(a.canFinalize).toBe(true);
    const [sid, rahul, aman] = a.breakdown;
    // sid ate 100/190 of the food, rahul 90/190
    expect(sid.chargesTotal).toBe(250 + 250 + 500 - 1000 + 500);
    expect(rahul.chargesTotal).toBe(225 + 225 + 450 - 900 + 500);
    // Aman ate nothing, so he pays nothing — not even a share of the tip.
    expect(aman.total).toBe(0);
    expect(sid.total + rahul.total + aman.total).toBe(20000);
  });

  it("refuses to finalise when the printed total does not match", () => {
    const a = analyzeBill({
      receipt: receipt({ items: [chai], printedTotal: 10200 }),
      participants: people.slice(0, 1),
      claims: [claim("sid", "chai", "units", 500)],
      payers: paidBy("sid", 10000),
    });
    expect(a.issues.find((i) => i.code === "total-mismatch")?.message).toContain("+₹2");
    expect(a.canFinalize).toBe(false);
  });

  it("requires payments to match the bill", () => {
    const a = analyzeBill({
      receipt: receipt({ items: [chai] }),
      participants: people.slice(0, 1),
      claims: [claim("sid", "chai", "units", 500)],
      payers: paidBy("sid", 9000),
    });
    expect(a.issues.map((i) => i.code)).toContain("payers-mismatch");
  });

  it("distributes rounding deterministically", () => {
    // ₹100 shared three ways: the first participant in join order takes the extra paisa.
    const a = analyzeBill({
      receipt: receipt({ items: [{ id: "x", name: "Pizza", quantity: 1, lineTotal: 10000 }] }),
      participants: people.slice(0, 3),
      claims: ["sid", "rahul", "aman"].map((p) => claim(p, "x", "share", 100)),
      payers: paidBy("rahul", 10000),
    });
    expect(a.breakdown.map((b) => b.total)).toEqual([3334, 3333, 3333]);
    const again = analyzeBill({
      receipt: receipt({ items: [{ id: "x", name: "Pizza", quantity: 1, lineTotal: 10000 }] }),
      participants: people.slice(0, 3),
      claims: ["aman", "rahul", "sid"].map((p) => claim(p, "x", "share", 100)),
      payers: paidBy("rahul", 10000),
    });
    expect(again.breakdown.map((b) => b.total)).toEqual([3334, 3333, 3333]);
  });
});

describe("settlement", () => {
  it("collects everything for a single payer", () => {
    const breakdown = [6500, 12000, 18000, 9000, 11000].map((total, i) => ({
      participantId: people[i].id,
      items: [],
      charges: [],
      itemsSubtotal: total,
      chargesTotal: 0,
      total,
    }));
    const balances = computeBalances(breakdown, paidBy("sid", 56500));
    const transfers = simplifyDebts(balances);
    expect(transfers).toHaveLength(4);
    expect(transfers.every((t) => t.to === "sid")).toBe(true);
    expect(transfers.find((t) => t.from === "aman")?.amount).toBe(18000);
  });

  it("minimises transfers when several people paid", () => {
    const owed = [10000, 10000, 10000, 10000];
    const breakdown = owed.map((total, i) => ({
      participantId: people[i].id,
      items: [],
      charges: [],
      itemsSubtotal: total,
      chargesTotal: 0,
      total,
    }));
    const balances = computeBalances(breakdown, [
      { participantId: "sid", amount: 25000 },
      { participantId: "rahul", amount: 15000 },
    ]);
    const transfers = simplifyDebts(balances);
    expect(transfers).toEqual([
      { from: "aman", to: "sid", amount: 10000 },
      { from: "priya", to: "sid", amount: 5000 },
      { from: "priya", to: "rahul", amount: 5000 },
    ]);
  });
});

describe("invariants (randomised)", () => {
  // Small seeded PRNG so failures are reproducible.
  function rng(seed: number) {
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  }

  it("participant totals always add up to the bill total to the paisa", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
      const ps = people.slice(0, int(1, 5));
      const items = Array.from({ length: int(1, 6) }, (_, i) => ({
        id: `i${i}`,
        name: `Item ${i}`,
        quantity: int(1, 6),
        lineTotal: int(0, 500000),
      }));
      const claims: Claim[] = [];
      for (const item of items) {
        // Fully assign each item with a random mix of unit and share claims.
        let left = item.quantity * 100;
        const shuffled = [...ps].sort(() => r() - 0.5);
        for (const p of shuffled) {
          if (left === 0) break;
          if (r() < 0.5) {
            const v = Math.min(left, int(1, 4) * 25);
            claims.push(claim(p.id, item.id, "units", v));
            left -= v;
          } else {
            claims.push(claim(p.id, item.id, "share", int(1, 4) * 50));
          }
        }
        if (left > 0 && !claims.some((c) => c.itemId === item.id && c.mode === "share")) {
          claims.push(claim(ps[0].id, item.id, "share", 100));
        }
      }
      const charges: Charge[] = [
        charge("gst", "tax", int(0, 20000)),
        charge("disc", "discount", -int(0, 5000)),
        charge("tip", "tip", int(0, 3000), r() < 0.5 ? "equal" : "proportional"),
        charge("ro", "roundoff", int(-99, 99)),
      ];
      const total = items.reduce((a, i) => a + i.lineTotal, 0) + charges.reduce((a, c) => a + c.amount, 0);
      if (total < 0) continue;

      const a = analyzeBill({ receipt: receipt({ items, charges }), participants: ps, claims, payers: paidBy(ps[0].id, total) });
      const sum = a.breakdown.reduce((s, b) => s + b.total, 0) + a.unassignedTotal;
      expect(sum, `seed ${seed}`).toBe(total);
      for (const b of a.breakdown) {
        expect(Number.isInteger(b.total), `seed ${seed}`).toBe(true);
        expect(b.total, `seed ${seed}`).toBe(b.itemsSubtotal + b.chargesTotal);
      }
      if (a.items.every((i) => i.state === "complete")) {
        expect(a.unassignedTotal, `seed ${seed}`).toBe(0);
        const transfers = simplifyDebts(computeBalances(a.breakdown, paidBy(ps[0].id, total)));
        expect(transfers.length).toBeLessThanOrEqual(ps.length - 1);
      }
    }
  });
});
