import { z } from "zod";
import { rupeeNumberToPaise } from "../src/lib/engine/money";
import type { InterpretItem, InterpretResult } from "../src/lib/interpret/types";
import type { Charge, Receipt } from "../src/lib/types";
import { newId } from "./store";

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
export const geminiEnabled = Boolean(KEY);

async function generate(parts: unknown[], schema: unknown): Promise<unknown> {
  if (!KEY) throw new Error("Gemini is not configured");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned no content");
  return JSON.parse(text);
}

// ---------- receipt scanning ----------

const ScanSchema = z.object({
  merchant: z.string().default(""),
  date: z.string().nullable().optional(),
  items: z.array(z.object({ name: z.string(), quantity: z.number(), lineTotal: z.number() })),
  charges: z.array(z.object({ kind: z.enum(["tax", "service", "discount", "tip", "roundoff", "other"]), label: z.string(), amount: z.number() })).default([]),
  total: z.number().nullable().optional(),
});

export async function scanReceiptWithGemini(base64Jpeg: string): Promise<Receipt> {
  const prompt = `You read Indian restaurant / chai stall bills. Extract ONLY what is printed or written on this bill.
- items: each ordered line. quantity = whole number of units (default 1). lineTotal = amount in rupees for the whole line.
- charges: CGST/SGST/GST/VAT/cess as "tax", service charge as "service", discounts as "discount" with a NEGATIVE amount, tip as "tip", round off as "roundoff" (signed), packing etc as "other".
- total: the final payable amount printed (grand total), or null.
Never invent items or prices. If a line is unreadable, skip it.`;
  const raw = await generate(
    [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: base64Jpeg } }],
    {
      type: "OBJECT",
      properties: {
        merchant: { type: "STRING" },
        date: { type: "STRING", nullable: true },
        items: { type: "ARRAY", items: { type: "OBJECT", properties: { name: { type: "STRING" }, quantity: { type: "NUMBER" }, lineTotal: { type: "NUMBER" } }, required: ["name", "quantity", "lineTotal"] } },
        charges: { type: "ARRAY", items: { type: "OBJECT", properties: { kind: { type: "STRING", enum: ["tax", "service", "discount", "tip", "roundoff", "other"] }, label: { type: "STRING" }, amount: { type: "NUMBER" } }, required: ["kind", "label", "amount"] } },
        total: { type: "NUMBER", nullable: true },
      },
      required: ["merchant", "items", "charges"],
    },
  );
  const parsed = ScanSchema.parse(raw);
  const items = parsed.items
    .map((i) => ({ id: newId(), name: i.name.trim().slice(0, 60), quantity: Math.max(1, Math.round(i.quantity)), lineTotal: rupeeNumberToPaise(i.lineTotal) ?? 0 }))
    .filter((i) => i.name && i.lineTotal >= 0);
  const charges: Charge[] = parsed.charges
    .map((c) => ({ id: newId(), kind: c.kind, label: c.label.slice(0, 40), amount: rupeeNumberToPaise(c.amount) ?? 0, split: c.kind === "tip" ? ("equal" as const) : ("proportional" as const) }))
    .filter((c) => c.amount !== 0);
  return {
    merchant: parsed.merchant.slice(0, 60),
    billDate: parsed.date ?? null,
    items,
    charges,
    printedTotal: parsed.total == null ? null : rupeeNumberToPaise(parsed.total),
    source: "gemini",
  };
}

// ---------- order understanding ----------

const InterpretSchema = z.object({
  matches: z.array(z.object({ itemId: z.string(), mode: z.enum(["units", "share"]), amount: z.number(), phrase: z.string(), confidence: z.number() })),
  clarifications: z.array(z.object({ phrase: z.string(), question: z.string(), candidateItemIds: z.array(z.string()) })),
});

export async function interpretWithGemini(text: string, items: InterpretItem[]): Promise<InterpretResult> {
  const prompt = `A friend is telling us what they ate from a shared bill. Match their words to the bill items below.
Rules:
- Use ONLY itemIds from the list. Never invent items, prices or quantities.
- mode "units": they had a definite amount. amount = number of units (0.5 for half, 1.5 for one and a half).
- mode "share": they shared a dish with others without saying an amount. amount = 1.
- If a phrase is ambiguous (several items fit) or not on the bill, or the quantity exceeds the bill quantity, add a clarification instead of a match.
- confidence 0..1.
Bill items: ${JSON.stringify(items.map((i) => ({ itemId: i.id, name: i.name, quantityOnBill: i.quantity })))}
They said: ${JSON.stringify(text)}`;
  const raw = await generate([{ text: prompt }], {
    type: "OBJECT",
    properties: {
      matches: { type: "ARRAY", items: { type: "OBJECT", properties: { itemId: { type: "STRING" }, mode: { type: "STRING", enum: ["units", "share"] }, amount: { type: "NUMBER" }, phrase: { type: "STRING" }, confidence: { type: "NUMBER" } }, required: ["itemId", "mode", "amount", "phrase", "confidence"] } },
      clarifications: { type: "ARRAY", items: { type: "OBJECT", properties: { phrase: { type: "STRING" }, question: { type: "STRING" }, candidateItemIds: { type: "ARRAY", items: { type: "STRING" } } }, required: ["phrase", "question", "candidateItemIds"] } },
    },
    required: ["matches", "clarifications"],
  });
  const parsed = InterpretSchema.parse(raw);
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: InterpretResult = { matches: [], clarifications: [], engine: "gemini" };
  for (const m of parsed.matches) {
    const item = byId.get(m.itemId);
    const value = Math.round(m.amount * 100);
    // The model is untrusted: unknown ids, silly amounts and low confidence become questions.
    if (!item || value <= 0) continue;
    if (m.confidence < 0.6 || (m.mode === "units" && value > item.quantity * 100)) {
      result.clarifications.push({ phrase: m.phrase, question: `Did you mean ${item.name}? How much did you have?`, candidateItemIds: [item.id] });
      continue;
    }
    result.matches.push({ itemId: item.id, mode: m.mode, value: m.mode === "share" ? 100 : value, phrase: m.phrase, confidence: m.confidence });
  }
  for (const c of parsed.clarifications) {
    result.clarifications.push({ ...c, candidateItemIds: c.candidateItemIds.filter((id) => byId.has(id)) });
  }
  return result;
}
