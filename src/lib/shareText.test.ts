import { describe, expect, it } from "vitest";
import { shareMessage } from "./shareText";

const breakdown = {
  participantId: "aman",
  items: [
    { itemId: "naan", name: "Butter Naan", mode: "units" as const, value: 200, amount: 8000 },
    { itemId: "tikka", name: "Paneer Tikka", mode: "share" as const, value: 1, amount: 12050 },
  ],
  charges: [
    { chargeId: "gst", kind: "tax" as const, label: "GST 5%", amount: 1003 },
    { chargeId: "svc", kind: "service" as const, label: "Service", amount: 0 },
    { chargeId: "off", kind: "discount" as const, label: "Discount", amount: -500 },
  ],
  itemsSubtotal: 20050,
  chargesTotal: 503,
  total: 20553,
};

describe("shareMessage", () => {
  it("lists what they had, their share, and whom to pay on which UPI ID", () => {
    const text = shareMessage({ name: "Aman", billTitle: "Raju Dhaba", breakdown, paid: 0, pay: [{ name: "Sid", upiId: "sid@chaidemo", amount: 20553 }] });
    expect(text).toBe(
      [
        "Hi Aman! Your share for Raju Dhaba:",
        "",
        "2 × Butter Naan: ₹80",
        "Paneer Tikka (shared): ₹120.50",
        "GST 5%: ₹10.03",
        "Discount: −₹5",
        "",
        "Your share: ₹205.53",
        "",
        "Please pay Sid ₹205.53",
        "UPI ID: sid@chaidemo",
        "",
        "Split with Chai Maths",
      ].join("\n"),
    );
  });

  it("skips zero charges, shows what they already paid, and works without a UPI ID", () => {
    const text = shareMessage({
      name: "Aman",
      billTitle: "Raju Dhaba",
      breakdown,
      paid: 10000,
      pay: [
        { name: "Sid", upiId: null, amount: 6000 },
        { name: "Priya", upiId: "priya@chaidemo", amount: 4553 },
      ],
    });
    expect(text).not.toContain("Service");
    expect(text).toContain("You already paid: ₹100\n\nPlease pay Sid ₹60\n\nPlease pay Priya ₹45.53\nUPI ID: priya@chaidemo");
  });
});
