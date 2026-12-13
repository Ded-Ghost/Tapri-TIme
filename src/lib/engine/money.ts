import type { Paise } from "../types";

/** Largest bill we accept: ₹10,00,000. Keeps every product well inside BigInt-free ranges for display code. */
export const MAX_PAISE = 100_000_000;

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** ₹1,234.50, or ₹120 when there are no paise. */
export function formatINR(paise: Paise, opts: { forcePaise?: boolean; signed?: boolean } = {}): string {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const body = rem === 0 && !opts.forcePaise ? inr.format(rupees) : `${inr.format(rupees)}.${String(rem).padStart(2, "0")}`;
  const sign = negative ? "−" : opts.signed && paise > 0 ? "+" : "";
  return `${sign}₹${body}`;
}

/** Plain decimal string for inputs and UPI links: 120.50 */
export function paiseToDecimal(paise: Paise): string {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  return `${negative ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Parse what a person (or OCR) wrote as a rupee amount into paise without
 * floating point: "1,234.5" → 123450, "₹40" → 4000, "-12.05" → -1205.
 * Returns null for anything that is not a clean amount.
 */
export function parseRupees(input: string): Paise | null {
  const cleaned = input.replace(/[₹,\s]|rs\.?|inr/gi, "").replace(/^−/, "-");
  const m = /^(-)?(\d{1,7})(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m) return null;
  const rupees = Number(m[2]);
  const frac = (m[3] ?? "").padEnd(2, "0");
  const value = rupees * 100 + Number(frac || "0");
  return m[1] ? -value : value;
}

/** Convert a model-produced rupee number to paise. Used only at the AI boundary. */
export function rupeeNumberToPaise(value: number): Paise | null {
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}
