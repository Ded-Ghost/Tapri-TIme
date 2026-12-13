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

  it("never reads the PIN code, phone, GSTIN, date or time as a price", () => {
    const text = `RAJU TEA STALL
Plot 42, Patia Main Road
Bhubaneswar, Odisha - 751024
Bhubaneswar 751007
PIN 751024  Mob 9437012345
Ph: 9876543210
GSTIN: 21ABCDE1234F1Z5
Inv: MC/2026/1187   12-Dec-26 20:14
Table: 3        Time: 17:45
Item            Qty   Rate    Amt
Masala Chai      5   20.00  100.00
TOTAL                       100.00
Pay via UPI 9876543210
Thank you visit again 2026`;
    const r = parseReceiptText(text);
    expect(r.merchant).toBe("Raju Tea Stall");
    expect(r.items.map((i) => [i.name, i.quantity, i.lineTotal])).toEqual([["Masala Chai", 5, 10000]]);
    expect(r.charges).toEqual([]);
    expect(r.printedTotal).toBe(10000);
  });

  it("still finds items on a chit with no column header", () => {
    const r = parseReceiptText(`Sharma Ji Ki Canteen
Near KIIT Gate 3, Bhubaneswar 751024
Cutting Chai  6  60
Vada Pav  3  75
TOTAL 135`);
    expect(r.items.map((i) => [i.name, i.quantity, i.lineTotal])).toEqual([
      ["Cutting Chai", 6, 6000],
      ["Vada Pav", 3, 7500],
    ]);
    expect(r.printedTotal).toBe(13500);
  });

  it("joins item names that wrap onto the next line", () => {
    const r = parseReceiptText(`Item  Qty  Rate  Amt
Cheese Grill Sandwich
        1  140.00  140.00
Cold Coffee  1  90.00  90.00
Grand Total 230.00`);
    expect(r.items.map((i) => i.name)).toEqual(["Cheese Grill Sandwich", "Cold Coffee"]);
  });

  it("repairs a misread round-off from the printed total", () => {
    const r = parseReceiptText(`Item Qty Amount
Thukpa 2 300.00
CGST 2.5% 7.50
SGST 2.5% 7.50
Round Off -90.45
Net Payable 315.00`);
    expect(r.charges.find((c) => c.kind === "roundoff")).toBeUndefined();
    const r2 = parseReceiptText(`Item Qty Amount
Thukpa 2 300.00
CGST 2.5% 7.61
Round Off -90.61
Net Payable 307.00`);
    expect(r2.charges.find((c) => c.kind === "roundoff")?.amount).toBe(-61);
  });

  it("ignores OCR noise from the table edge when picking the shop name", () => {
    const r = parseReceiptText(`TT ———EEEEE
SHARMA JI KI CANTEEN
Maggi 2 90
TOTAL 90`);
    expect(r.merchant).toBe("Sharma Ji Ki Canteen");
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
