import { describe, expect, it } from "vitest";
import { parseReceiptText } from "./parseText";

describe("parseReceiptText", () => {
  it("reads a typical tapri bill", () => {
    const text = `
      RAJU TEA STALL
      Near Gate 2, KIIT Road
      GSTIN: 21ABCDE1234F1Z5
      Bill No: 482   Date: 12/12/2026
      Item            Qty  Rate   Amt
      Masala Chai      5   20.00  100.00
      Bun Maska        2   40.00   80.00
      Samosa Pav       4   30.00  120.00
      Cheese Grill Sandwich 1 140.00 140.00
      Cold Coffee      1   90.00   90.00
      Sub Total                 530.00
      CGST @2.5%                 13.25
      SGST @2.5%                 13.25
      Service Charge             18.50
      Round Off                  -0.00
      Grand Total               575.00
      Thank you visit again
    `;
    const r = parseReceiptText(text);
    expect(r.merchant).toBe("Raju Tea Stall");
    expect(r.billDate).toBe("12/12/2026");
    expect(r.items.map((i) => [i.name, i.quantity, i.lineTotal])).toEqual([
      ["Masala Chai", 5, 10000],
      ["Bun Maska", 2, 8000],
      ["Samosa Pav", 4, 12000],
      ["Cheese Grill Sandwich", 1, 14000],
      ["Cold Coffee", 1, 9000],
    ]);
    expect(r.subtotal).toBe(53000);
    expect(r.charges.map((c) => [c.kind, c.amount])).toEqual([
      ["tax", 1325],
      ["tax", 1325],
      ["service", 1850],
    ]);
    expect(r.printedTotal).toBe(57500);
  });

  it("handles qty-first lines, discounts and OCR digit noise", () => {
    const text = `Momo Corner
2 x Veg Momos 24O.00
Paneer Roll 1 l20
Discount 10% 36.00
TOTAL 324`;
    const r = parseReceiptText(text);
    expect(r.items.map((i) => [i.name, i.quantity, i.lineTotal])).toEqual([
      ["Veg Momos", 2, 24000],
      ["Paneer Roll", 1, 12000],
    ]);
    expect(r.charges).toEqual([expect.objectContaining({ kind: "discount", amount: -3600 })]);
    expect(r.printedTotal).toBe(32400);
  });
});
