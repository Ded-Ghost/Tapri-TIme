import type { Charge, ChargeKind, Receipt, ReceiptItem } from "../types";
import { parseRupees } from "../engine/money";

/**
 * Turn raw OCR text from a printed bill into a draft receipt. This is the
 * offline path (Tesseract). It is deliberately conservative: anything it is
 * unsure about is left out and the person fixes it in the editor.
 *
 * Guards against the usual traps on Indian bills:
 *  - shop header (address, PIN code, phone, GSTIN, FSSAI) is never read as items
 *  - times (17:45), dates (12/12/2026) and invoice numbers are not prices
 *  - item names that wrap onto a second line are joined back together
 *  - nothing after the grand total (footers, UPI/phone lines) becomes an item
 */
export interface ParsedReceipt extends Receipt {
  /** Lines that looked like they had a price but could not be placed. */
  unparsed: string[];
  subtotal: number | null;
}

// A price token: 1,234.50 | 120.00 | 60 | -0.50. Must not be glued to a
// letter, colon, slash, dot or dash on its left (that would be a time, date or code).
const AMOUNT = String.raw`-?\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|-?\d+(?:\.\d{1,2})?`;
const TRAILING_AMOUNT = new RegExp(String.raw`(?:^|(?<=[\s₹(]))(?:₹|rs\.?\s*|inr\s*)?(${AMOUNT})\s*(?:/-|\))?\s*$`, "i");

const HEADER_INFO =
  /\b(gstin|gst\s*no|fssai|cin|pan|invoice|inv|bill\s*no|bill\s*#|receipt\s*no|kot|token|order\s*(?:no|id)|table|tbl|covers?|pax|steward|waiter|server|cashier|captain|date|time|dt|phone|ph|mob|mobile|tel|contact|whatsapp|email|e-mail|www|pin|pincode|pin\s*code|zip)\b|@|\.com\b/i;
const ADDRESS =
  /\b(road|rd|street|st|lane|ln|marg|chowk|nagar|vihar|colony|sector|sec|plot|shop\s*no|building|bldg|complex|floor|market|bazaar|bazar|near|opp|opposite|behind|beside|gate|square|sq|circle|cross|main|highway|nh|dist|district|taluk|state|india|odisha|orissa|maharashtra|karnataka|delhi|bengal|tamil\s*nadu|kerala|gujarat|rajasthan|punjab|telangana|andhra|bihar|uttar|madhya|assam|jharkhand|haryana)\b/i;
const FOOTER = /\b(thank|thanks|visit|again|welcome|have\s*a|goods\s*once|e\s*&\s*o\s*e|powered|software|cash|card|upi|paytm|gpay|phonepe|change|tender(?:ed)?|paid|balance|you\s*saved)\b/i;
const COLUMN_HEADER = /\b(item|items|particulars|description|desc|dish|product)\b.*\b(qty|quantity|rate|amt|amount|price|total|value)\b/i;

const CHARGE_RULES: { re: RegExp; kind: ChargeKind }[] = [
  { re: /\bround(?:ed)?\s*-?\s*off\b|\brounding\b|\br\/off\b/i, kind: "roundoff" },
  { re: /\b(discount|disc\.?|less|offer|coupon|promo)\b/i, kind: "discount" },
  { re: /\bservice\s*(charge|chg|chrg|fee)?\b|\bs\.?\s*c(?:harge)?\.?\s*@?\s*\d/i, kind: "service" },
  { re: /\b(tip|gratuity)\b/i, kind: "tip" },
  { re: /\b(c\.?gst|s\.?gst|i\.?gst|u\.?gst|gst|vat|cess|tax)\b/i, kind: "tax" },
  { re: /\b(packing|packaging|parcel|delivery|container)\s*(charge|chg)?\b/i, kind: "other" },
];
const TOTAL = /\b(grand\s*total|g\.?\s*total|net\s*(?:amt|amount|payable|total|bill)|total\s*(?:amt|amount|payable|due|bill)|amount\s*(?:payable|due)|bill\s*amount|to\s*pay|payable|net\s*total)\b/i;
const PLAIN_TOTAL = /^\s*total\b/i;
const SUBTOTAL = /\b(sub\s*-?\s*total|sub\s*tot|food\s*total|item\s*total|items\s*total|gross\s*(?:amt|amount|total)?|taxable\s*(?:amt|amount|value))\b/i;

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
    .replace(/[|_~*=—–]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s.:\-x×@]+$/i, "")
    .trim()
    .replace(/\b([a-z])([a-z]*)/gi, (_, a: string, b: string) => a.toUpperCase() + b.toLowerCase());
}

/** Clean a charge label but keep its case: "CGST @2.5%" stays as printed. */
function tidyLabel(raw: string): string {
  return raw.replace(/[|_~*=—–]+/g, " ").replace(/\s{2,}/g, " ").replace(/[\s.:\-@]+$/, "").trim().slice(0, 40);
}

/** Looks like real words, not OCR noise from a table edge ("TT ———EEEEE"). */
function isWordy(line: string): boolean {
  const chars = line.replace(/\s/g, "");
  if (chars.length < 3) return false;
  const letters = (chars.match(/[a-z]/gi) ?? []).length;
  if (letters / chars.length < 0.6) return false;
  if (/(.)\1{3,}/i.test(chars)) return false;
  return line.split(/\s+/).some((w) => /^[a-z'&]{3,}$/i.test(w) && /[aeiou]/i.test(w));
}

/** Numbers that are never prices on a bill line: PIN codes, phones, long codes. */
function isCodeLike(token: string): boolean {
  const digits = token.replace(/[^\d]/g, "");
  const plainInteger = /^-?\d+$/.test(token);
  return plainInteger && digits.length >= 6;
}

let seq = 0;
const nextId = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function parseReceiptText(text: string): ParsedReceipt {
  const lines = text
    .split(/\r?\n/)
    .map((l) => normaliseDigits(l.replace(/\t/g, " ").trim()))
    .filter((l) => l.length > 0 && !/^[\s\-=_*~.—–]+$/.test(l));

  const items: ReceiptItem[] = [];
  const charges: Charge[] = [];
  const unparsed: string[] = [];
  let printedTotal: number | null = null;
  let subtotal: number | null = null;
  let merchant = "";
  let billDate: string | null = null;

  // Items live between the column header (if the bill has one) and the first total line.
  const headerIdx = lines.findIndex((l) => COLUMN_HEADER.test(l));
  let inItems = headerIdx < 0;
  let afterTotal = false;
  let pendingName: string | null = null;

  lines.forEach((line, idx) => {
    const dateMatch = /\b(\d{1,2}[/\-.](?:\d{1,2}|[a-z]{3})[/\-.]\d{2,4})\b/i.exec(line);
    if (dateMatch && !billDate) billDate = dateMatch[1];

    if (!merchant && items.length === 0 && (headerIdx < 0 || idx < headerIdx) && isWordy(line) && !HEADER_INFO.test(line) && !ADDRESS.test(line) && !TRAILING_AMOUNT.test(line)) {
      merchant = tidyName(line).slice(0, 60);
      return;
    }
    if (idx === headerIdx) {
      inItems = true;
      return;
    }

    const amt = TRAILING_AMOUNT.exec(line);
    const label = amt ? line.slice(0, amt.index).trim() : line;
    const amount = amt && !isCodeLike(amt[1]) ? parseRupees(amt[1]) : null;

    if (amount === null) {
      // A name with no price, inside the item list: probably wraps onto the next line.
      pendingName = inItems && !afterTotal && isWordy(line) && !HEADER_INFO.test(line) && !FOOTER.test(line) ? line : null;
      return;
    }

    if (SUBTOTAL.test(label)) {
      subtotal = amount;
      pendingName = null;
      return;
    }
    if (TOTAL.test(label) || (PLAIN_TOTAL.test(label) && (items.length > 0 || subtotal !== null))) {
      // Keep the last total: grand totals come after subtotals.
      printedTotal = amount;
      afterTotal = true;
      pendingName = null;
      return;
    }
    const rule = CHARGE_RULES.find((r) => r.re.test(label));
    if (rule && !afterTotal) {
      pendingName = null;
      if (amount === 0) return;
      const signed = rule.kind === "discount" ? -Math.abs(amount) : amount;
      charges.push({ id: nextId("ch"), kind: rule.kind, label: tidyLabel(label) || rule.kind, amount: signed, split: rule.kind === "tip" ? "equal" : "proportional" });
      return;
    }

    // Anything below can only be an item.
    let itemLabel = label;
    if (!/[a-z]{2,}/i.test(itemLabel) && pendingName) itemLabel = `${pendingName} ${itemLabel}`;
    pendingName = null;
    if (!inItems || afterTotal) return;
    if (HEADER_INFO.test(itemLabel) || ADDRESS.test(itemLabel) || FOOTER.test(itemLabel)) return;
    if (!/[a-z]{2,}/i.test(itemLabel)) return;

    const item = parseItemLine(itemLabel, amount);
    if (item) items.push(item);
    else unparsed.push(line);
  });

  // If the bill printed a subtotal but no grand total and no charges, the subtotal is the total.
  if (printedTotal === null && subtotal !== null && charges.length === 0) printedTotal = subtotal;
  // A line can't cost more than the whole bill: that's a misread, not an item.
  const cap = printedTotal ?? subtotal;
  const kept = cap !== null ? items.filter((i) => i.lineTotal <= cap) : items;
  for (const i of items) if (!kept.includes(i)) unparsed.push(`${i.name} ${i.lineTotal / 100}`);

  // Round-off is the balancing figure and is always under ₹1. If OCR mangled
  // it ("-0.45" → "-90.45"), recompute it from the printed total.
  const roundoffs = charges.filter((c) => c.kind === "roundoff");
  if (printedTotal !== null && roundoffs.length <= 1) {
    const others = kept.reduce((a, i) => a + i.lineTotal, 0) + charges.filter((c) => c.kind !== "roundoff").reduce((a, c) => a + c.amount, 0);
    const balancing = printedTotal - others;
    const current = roundoffs[0];
    if (current && Math.abs(current.amount) >= 100) {
      if (Math.abs(balancing) < 100) current.amount = balancing;
      else charges.splice(charges.indexOf(current), 1);
    }
  }

  return { merchant, billDate, items: kept, charges: charges.filter((c) => c.amount !== 0), printedTotal, subtotal, source: "tesseract", unparsed };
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

  const nameQtyRate = new RegExp(String.raw`^(.*?[a-z].*?)\s+(\d{1,3}(?:\.\d+)?)\s+(?:x\s*)?(?:₹|rs\.?)?\s*(${AMOUNT})$`, "i").exec(label);
  const nameQty = /^(.*?[a-z].*?)\s+(?:x\s*)?(\d{1,3})$/i.exec(label);
  const qtyName = /^(\d{1,3})\s*(?:x|nos?\.?|pcs?\.?)?\s+(.*[a-z].*)$/i.exec(label);

  if (nameQtyRate) {
    const q = Math.round(Number(nameQtyRate[2]));
    const rate = parseRupees(nameQtyRate[3]);
    name = nameQtyRate[1];
    // Trust the qty column when qty × rate agrees with the line amount.
    quantity = q > 0 && rate !== null && Math.abs(rate * q - lineTotal) <= q ? q : q > 0 && q <= 50 ? q : 1;
  } else if (nameQty && Number(nameQty[2]) > 0 && Number(nameQty[2]) <= 50) {
    name = nameQty[1];
    quantity = Number(nameQty[2]);
  } else if (qtyName && Number(qtyName[1]) > 0 && Number(qtyName[1]) <= 50) {
    name = qtyName[2];
    quantity = Number(qtyName[1]);
  }

  const clean = tidyName(name);
  if (clean.length < 2 || !isWordy(clean)) return null;
  return { id: nextId("it"), name: clean.slice(0, 60), quantity, lineTotal };
}
