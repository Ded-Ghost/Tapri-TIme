/**
 * Split an integer amount across weights so the parts always add back to the
 * amount exactly. Largest-remainder method: everyone gets floor(total·w/Σw),
 * then leftover paise go to the biggest remainders, ties to the lower index.
 * Weights are non-negative integers; the maths runs in BigInt so it stays
 * exact however large the intermediate products get.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!Number.isInteger(total)) throw new Error(`allocate: total must be an integer, got ${total}`);
  for (const w of weights) {
    if (!Number.isInteger(w) || w < 0) throw new Error(`allocate: weights must be non-negative integers, got ${w}`);
  }
  if (weights.length === 0) {
    if (total !== 0) throw new Error("allocate: no weights to receive a non-zero total");
    return [];
  }
  if (total < 0) return allocate(-total, weights).map((v) => (v === 0 ? 0 : -v));

  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (sum === 0n) {
    if (total !== 0) throw new Error("allocate: all weights are zero for a non-zero total");
    return weights.map(() => 0);
  }

  const T = BigInt(total);
  const parts = weights.map((w) => (T * BigInt(w)) / sum);
  const remainders = weights.map((w, i) => ({ i, r: (T * BigInt(w)) % sum }));
  let left = Number(T - parts.reduce((a, b) => a + b, 0n));

  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (let k = 0; left > 0; k++, left--) parts[remainders[k % remainders.length].i] += 1n;

  return parts.map(Number);
}
