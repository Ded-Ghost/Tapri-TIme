import type { Charge, ChargeKind, Receipt, ReceiptItem } from "../types";
import { parseRupees } from "../engine/money";

/**
 * Turn raw OCR text from a printed bill into a draft receipt. This is the
 * offline path (Tesseract); it is deliberately conservative: anything it is
 * unsure about is left out and the person fixes it in the editor.
 */
export interface ParsedReceipt extends Receipt {
  /** Lines that looked like they had a price but could not be placed. */
  unparsed: string[];
  subtotal: number | null;
}

const AMOUNT = String.raw`-?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|-?\d+(?:\.\d{1,2})?`;
const TRAILING_AMOUNT = new RegExp(String.raw`(?:₹|rs\.?|inr)?\s*(${AMOUNT})\s*(?:/-)?\s*$`, "i");

const SKIP =
  /\b(gstin|fssai|invoice|bill\s*no|inv\s*no|table|tbl|kot|date|time|phone|ph\.?|mob|tel|cashier|steward|waiter|server|cover|pax|thank|visit|cash|card|upi|change|tender|paid|balance|hsn|sac|token|order\s*no|www\.|\.com|@)\b/i;
const HEADER = /\b(item|particulars|description)\b.*\b(qty|rate|amt|amount|price)\b/i;

const CHARGE_RULES: { re: RegExp; kind: ChargeKind }[] = [
  { re: /\bround(?:ed)?\s*-?\s*off\b|\brounding\b/i, kind: "roundoff" },
  { re: /\b(discount|disc\.?|less|offer|coupon|promo)\b/i, kind: "discount" },
  { re: /\bservice\s*(charge|chg|chrg|fee)?\b|\bs\.?\s*c\.?\s*\d/i, kind: "service" },
  { re: /\b(tip|gratuity)\b/i, kind: "tip" },
  { re: /\b(c\.?gst|s\.?gst|i\.?gst|u\.?gst|gst|vat|cess|tax)\b/i, kind: "tax" },
  { re: /\b(packing|packaging|parcel|delivery|container)\b/i, kind: "other" },
];
const TOTAL = /\b(grand\s*total|net\s*(?:amt|amount|payable|total)|total\s*(?:amt|amount|payable|due)|amount\s*(?:payable|due)|bill\s*amount|to\s*pay|payable)\b/i;
const PLAIN_TOTAL = /^\s*total\b/i;
const SUBTOTAL = /\b(sub\s*-?\s*total|sub\s*tot|food\s*total|item\s*total|gross\s*(?:amt|amount|total)?)\b/i;

/** Fix the usual OCR confusions inside numbers only: O→0, l/I→1, S→5, B→8. */
function normaliseDigits(line: string): string {
  return line
    .replace(/(?<=[\d.,])[oO](?=[\d.,\s]|$)|(?<=\s|^)[oO](?=[\d.,])/g, "0")
    .replace(/(?<=\d)[lI|](?=\d)|(?<=\s)[lI|](?=\d)/g, "1")
    .replace(/(?<=\d)[sS](?=\d)/g, "5")
    .replace(/(?<=\d)B(?=\d)/g, "8")
    .replace(/(\d)\s+\.\s*(\d{2})\b/g, "$1.$2")
    .replace(/(\d),(\d{2})$/, "$1.$2");
}

function tidyName(raw: string): string {
  return raw
    .replace(/^[\s\d.)\-*#:]+(?=[a-z])/i, "")
    .replace(/[|_~*=]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s.:\-x×@]+$/i, "")
    .trim()
    .replace(/\b([a-z])([a-z]*)/gi, (_, a: string, b: string) => a.toUpperCase() + b.toLowerCase());
}

let seq = 0;
const nextId = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function parseReceiptText(text: string): ParsedReceipt {
  const lines = text
    .split(/\r?\n/)
    .map((l) => normaliseDigits(l.replace(/\t/g, " ").trim()))
    .filter((l) => l.length > 0);

  const items: ReceiptItem[] = [];
  const charges: Charge[] = [];
  const unparsed: string[] = [];
  let printedTotal: number | null = null;
  let subtotal: number | null = null;
  let merchant = "";
  let billDate: string | null = null;
  let seenItem = false;

  for (const line of lines) {
    const dateMatch = /\b(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4})\b/.exec(line);
    if (dateMatch && !billDate) billDate = dateMatch[1];

    if (!merchant && !seenItem && /[a-z]{3,}/i.test(line) && !SKIP.test(line) && !HEADER.test(line) && !TRAILING_AMOUNT.test(line)) {
      merchant = tidyName(line).slice(0, 60);
      continue;
    }
    if (HEADER.test(line)) continue;

    const amt = TRAILING_AMOUNT.exec(line);
    if (!amt) continue;
    const amount = parseRupees(amt[1]);
    if (amount === null) continue;
    const label = line.slice(0, amt.index).trim();

    if (SUBTOTAL.test(label)) {
      subtotal = amount;
      continue;
    }
    if (TOTAL.test(label) || (PLAIN_TOTAL.test(label) && seenItem)) {
      // Keep the last "total" on the bill: grand totals come after subtotals.
      printedTotal = amount;
      continue;
    }
    const rule = CHARGE_RULES.find((r) => r.re.test(label));
    if (rule) {
      if (amount === 0) continue;
      const signed = rule.kind === "discount" ? -Math.abs(amount) : rule.kind === "roundoff" && /-|less/i.test(line) ? -Math.abs(amount) : amount;
      charges.push({ id: nextId("ch"), kind: rule.kind, label: tidyName(label) || rule.kind, amount: signed, split: rule.kind === "tip" ? "equal" : "proportional" });
      continue;
    }
    if (SKIP.test(label) || !/[a-z]{2,}/i.test(label)) {
      if (/[a-z]{3,}/i.test(label)) unparsed.push(line);
      continue;
    }

    const item = parseItemLine(label, amount);
    if (item) {
      items.push(item);
      seenItem = true;
    } else unparsed.push(line);
  }

  // If the bill printed a subtotal but no grand total and no charges, the subtotal is the total.
  if (printedTotal === null && subtotal !== null && charges.length === 0) printedTotal = subtotal;

  return { merchant, billDate, items, charges, printedTotal, subtotal, source: "tesseract", unparsed };
}

/**
 * `label` is everything left of the line amount. Recognises:
 *   "Masala Chai 5 20.00"  (name qty rate)   "Masala Chai 5"  (name qty)
 *   "2 x Samosa" / "2 Samosa"                "Samosa"         (qty 1)
 */
function parseItemLine(label: string, lineTotal: number): ReceiptItem | null {
  if (lineTotal < 0) return null;
  let name = label;
  let quantity = 1;

  const nameQtyRate = new RegExp(String.raw`^(.*?[a-z].*?)\s+(\d{1,3})\s+(?:x\s*)?(?:₹|rs\.?)?\s*(${AMOUNT})$`, "i").exec(label);
  const nameQty = /^(.*?[a-z].*?)\s+(?:x\s*)?(\d{1,3})$/i.exec(label);
  const qtyName = /^(\d{1,3})\s*(?:x|nos?\.?|pcs?\.?)?\s+(.*[a-z].*)$/i.exec(label);

  if (nameQtyRate) {
    const q = Number(nameQtyRate[2]);
    const rate = parseRupees(nameQtyRate[3]);
    if (q > 0 && rate !== null && Math.abs(rate * q - lineTotal) <= q) {
      name = nameQtyRate[1];
      quantity = q;
    } else if (q > 0 && rate !== null && rate === lineTotal) {
      // "Chai 2 20 20" style where rate column equals amount for qty 1 is ambiguous: trust qty×rate if close.
      name = nameQtyRate[1];
      quantity = 1;
    } else {
      name = nameQtyRate[1];
      quantity = q > 0 && q <= 50 ? q : 1;
    }
  } else if (nameQty && Number(nameQty[2]) > 0 && Number(nameQty[2]) <= 50) {
    name = nameQty[1];
    quantity = Number(nameQty[2]);
  } else if (qtyName && Number(qtyName[1]) > 0 && Number(qtyName[1]) <= 50) {
    name = qtyName[2];
    quantity = Number(qtyName[1]);
  }

  const clean = tidyName(name);
  if (clean.length < 2) return null;
  return { id: nextId("it"), name: clean.slice(0, 60), quantity, lineTotal };
}
