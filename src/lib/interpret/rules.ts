import type { Clarification, InterpretItem, InterpretMatch, InterpretResult } from "./types";

/**
 * Deterministic order matcher, used when no Gemini key is configured (and to
 * double-check nothing). It only ever points at items that exist on the bill.
 */

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, ek: 1, two: 2, do: 2, couple: 2, pair: 2, three: 3, teen: 3, four: 4, char: 4,
  five: 5, paanch: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12,
};
const FRACTION_WORDS: Record<string, number> = { half: 50, aadha: 50, adha: 50, quarter: 25 };

const FILLER = new Set([
  "i", "had", "have", "ate", "eat", "drank", "drink", "took", "got", "ordered", "my", "me", "mine", "for", "just", "only",
  "also", "the", "of", "some", "cup", "cups", "glass", "glasses", "plate", "plates", "piece", "pieces", "pcs", "pc",
  "bowl", "bowls", "portion", "portions", "serving", "servings", "bottle", "bottles", "kulhad", "please", "maine",
  "liya", "li", "khaya", "khayi", "piya", "pi", "aur", "bhi", "x", "nos", "no", "and", "with", "it", "that", "this",
]);
const SHARE_WORDS = /\b(shared?|sharing|split|splitting|together|between|among|baant|baanta|from|bit|bite|taste)\b/;

/** Words people say → words on bills. Both sides go through `stem`. */
const SYNONYMS: Record<string, string[]> = {
  chai: ["tea", "cha", "cutting", "chaa"],
  tea: ["chai"],
  coffee: ["kaapi", "kofi", "cofee", "coffe"],
  momo: ["dumpling", "momos"],
  sandwich: ["sandwhich", "sandwitch", "sandwhich"],
  maggi: ["noodle", "maggie"],
  coke: ["cola", "pepsi", "thums"],
  water: ["bisleri", "pani"],
  vada: ["wada", "vadai"],
  pav: ["pao", "bun"],
  bun: ["pav"],
  paratha: ["parantha", "parotta"],
  biscuit: ["cookie", "biskut"],
  lassi: ["lussi"],
};

function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(ches|shes|xes|oes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s½¼¾./]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

function wordMatches(said: string, onBill: string): number {
  const a = stem(said);
  const b = stem(onBill);
  if (a === b) return 1;
  if ((SYNONYMS[a] ?? []).map(stem).includes(b) || (SYNONYMS[b] ?? []).map(stem).includes(a)) return 0.9;
  const tolerance = b.length >= 7 ? 2 : b.length >= 4 ? 1 : 0;
  if (tolerance && editDistance(a, b) <= tolerance) return 0.8;
  if (a.length >= 4 && b.startsWith(a)) return 0.7;
  return 0;
}

/** How well a spoken phrase points at an item name, 0..1. */
function score(phraseWords: string[], itemName: string): number {
  const itemWords = tokens(itemName).filter((w) => !/^\d+$/.test(w));
  if (!itemWords.length || !phraseWords.length) return 0;
  let hit = 0;
  for (const pw of phraseWords) hit += Math.max(0, ...itemWords.map((iw) => wordMatches(pw, iw)));
  const coverage = hit / phraseWords.length;
  // Saying every word of the item name is the strongest signal; one word of a long name is weaker.
  const covered = itemWords.filter((iw) => phraseWords.some((pw) => wordMatches(pw, iw) > 0)).length / itemWords.length;
  return coverage * (0.75 + 0.25 * covered);
}

interface Quantity {
  mode: "units" | "share";
  value: number;
}

function readQuantity(words: string[], raw: string): { qty: Quantity; rest: string[] } {
  const rest: string[] = [];
  let whole: number | null = null;
  let frac = 0;
  for (const w of words) {
    if (/^\d+(\.\d{1,2})?$/.test(w) && whole === null) whole = Number(w);
    else if (/^\d+\/\d+$/.test(w)) {
      const [n, d] = w.split("/").map(Number);
      if (d) frac += Math.round((n / d) * 100);
    } else if (w === "½") frac += 50;
    else if (w === "¼") frac += 25;
    else if (w === "¾") frac += 75;
    else if (w in FRACTION_WORDS) frac += FRACTION_WORDS[w];
    else if (w in NUMBER_WORDS && whole === null) whole = NUMBER_WORDS[w];
    else rest.push(w);
  }
  if (SHARE_WORDS.test(raw) && whole === null && frac === 0) return { qty: { mode: "share", value: 100 }, rest };
  // "one and a half chai" arrives here as one + half
  const centi = Math.round((whole ?? (frac ? 0 : 1)) * 100) + frac;
  return { qty: { mode: "units", value: centi }, rest };
}

export function interpretWithRules(text: string, items: InterpretItem[]): InterpretResult {
  const matches: InterpretMatch[] = [];
  const clarifications: Clarification[] = [];
  const fragments = text
    .toLowerCase()
    .replace(/one and a half|1 and a half|ek aur aadha/g, "1.5")
    .replace(/(\d)\s*½/g, (_, d: string) => `${d}.5`)
    .split(/,|;|\n|\band\b|\baur\b|&|\+|\bplus\b|\balso\b|\bthen\b/)
    .map((f) => f.trim())
    .filter(Boolean);

  for (const fragment of fragments) {
    const { qty, rest } = readQuantity(tokens(fragment), fragment);
    const phraseWords = rest.filter((w) => !FILLER.has(w) && !SHARE_WORDS.test(w));
    if (!phraseWords.length) continue;

    const ranked = items
      .map((it) => ({ it, s: score(phraseWords, it.name) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s);
    const phrase = fragment.trim();

    if (!ranked.length || ranked[0].s < 0.5) {
      clarifications.push({ phrase, question: `I couldn't find “${phraseWords.join(" ")}” on this bill. Which item did you mean?`, candidateItemIds: ranked.slice(0, 3).map((r) => r.it.id) });
      continue;
    }
    const close = ranked.filter((r) => r.s >= ranked[0].s - 0.08);
    if (close.length > 1) {
      clarifications.push({
        phrase,
        question: `Which one — ${close.map((r) => r.it.name).join(" or ")}?`,
        candidateItemIds: close.map((r) => r.it.id),
      });
      continue;
    }
    const best = ranked[0].it;
    if (qty.value <= 0) continue;
    if (qty.mode === "units" && qty.value > best.quantity * 100) {
      clarifications.push({ phrase, question: `The bill only has ${best.quantity} ${best.name}. How many did you have?`, candidateItemIds: [best.id] });
      continue;
    }
    const existing = matches.find((m) => m.itemId === best.id && m.mode === qty.mode);
    if (existing) existing.value += qty.value;
    else matches.push({ itemId: best.id, mode: qty.mode, value: qty.value, phrase, confidence: Math.min(1, ranked[0].s) });
  }

  return { matches, clarifications, engine: "rules" };
}
