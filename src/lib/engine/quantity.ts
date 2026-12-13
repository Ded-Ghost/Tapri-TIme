/** Quantities on claims are integer centi-units: 100 = one, 50 = half. */

const FRACTIONS: Record<number, string> = { 25: "¼", 50: "½", 75: "¾" };

/** 250 → "2½", 33 → "0.33", 100 → "1" */
export function formatUnits(centi: number): string {
  const whole = Math.floor(centi / 100);
  const frac = centi % 100;
  if (frac === 0) return String(whole);
  if (FRACTIONS[frac]) return whole === 0 ? FRACTIONS[frac] : `${whole}${FRACTIONS[frac]}`;
  return (centi / 100).toFixed(2).replace(/0$/, "");
}

/** 1.5 → 150. Rejects anything finer than a hundredth. */
export function toCenti(units: number): number | null {
  if (!Number.isFinite(units) || units < 0) return null;
  const c = Math.round(units * 100);
  if (Math.abs(c - units * 100) > 1e-6) return null;
  return c;
}
