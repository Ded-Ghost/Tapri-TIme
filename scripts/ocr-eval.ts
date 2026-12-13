/**
 * Measure the offline OCR path on the sample bills.
 *
 *   npx tsx scripts/ocr-eval.ts            # score every sample
 *   npx tsx scripts/ocr-eval.ts --verbose  # also print the raw OCR text
 *
 * Runs the exact preprocessing + Tesseract settings + parser the browser uses,
 * and compares the result with scripts/samples/*.expected.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { createWorker } from "tesseract.js";
import { parseReceiptText } from "../src/lib/receipt/parseText";
import { prepareForOcr } from "../src/lib/receipt/preprocess";
import { TESSERACT_PARAMS } from "../src/lib/receipt/tesseractParams";

const root = path.resolve(import.meta.dirname, "..");
const verbose = process.argv.includes("--verbose");

type Expected = { merchant: string; items: { name: string; quantity: number; lineTotal: number }[]; charges: { kind: string; amount: number }[]; printedTotal: number };

function decode(file: string) {
  const buf = fs.readFileSync(file);
  if (file.endsWith(".png")) {
    const png = PNG.sync.read(buf);
    return { data: new Uint8ClampedArray(png.data), width: png.width, height: png.height };
  }
  const j = jpeg.decode(buf, { useTArray: true });
  return { data: new Uint8ClampedArray(j.data), width: j.width, height: j.height };
}

function toPng(gray: { data: Uint8ClampedArray; width: number; height: number }) {
  const png = new PNG({ width: gray.width, height: gray.height });
  for (let i = 0; i < gray.data.length; i++) {
    png.data[i * 4] = png.data[i * 4 + 1] = png.data[i * 4 + 2] = gray.data[i];
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

async function main() {
  const worker = await createWorker("eng", 1, { cachePath: path.join(os.tmpdir(), "chai-maths-tesseract") });
  await worker.setParameters(TESSERACT_PARAMS);
  const samples = fs.readdirSync(path.join(root, "public/samples"));
  let totalScore = 0, totalMax = 0;

  for (const file of samples) {
    const name = file.replace(/\.(png|jpg)$/, "");
    const expected = JSON.parse(fs.readFileSync(path.join(root, "scripts/samples", `${name}.expected.json`), "utf8")) as Expected;
    const img = decode(path.join(root, "public/samples", file));
    const prepared = prepareForOcr(img.data, img.width, img.height);
    if (verbose) fs.writeFileSync(path.join(os.tmpdir(), `${name}.prepared.png`), toPng(prepared));
    const { data } = await worker.recognize(toPng(prepared));
    const parsed = parseReceiptText(data.text);

    let score = 0;
    const max = expected.items.length * 2 + expected.charges.length + 2;
    const notes: string[] = [];
    for (const e of expected.items) {
      const got = parsed.items.find((i) => norm(i.name) === norm(e.name)) ?? parsed.items.find((i) => i.lineTotal === e.lineTotal);
      if (!got) { notes.push(`missing item ${e.name}`); continue; }
      if (got.lineTotal === e.lineTotal) score++; else notes.push(`${e.name}: amount ${got.lineTotal} ≠ ${e.lineTotal}`);
      if (got.quantity === e.quantity && norm(got.name) === norm(e.name)) score++; else notes.push(`${e.name}: got "${got.name}" ×${got.quantity}`);
    }
    for (const extra of parsed.items.filter((i) => !expected.items.some((e) => norm(e.name) === norm(i.name) || e.lineTotal === i.lineTotal))) {
      score -= 1;
      notes.push(`SPURIOUS item "${extra.name}" ${extra.lineTotal}`);
    }
    for (const c of expected.charges) {
      if (parsed.charges.some((p) => p.kind === c.kind && p.amount === c.amount)) score++; else notes.push(`missing ${c.kind} ${c.amount}`);
    }
    if (parsed.printedTotal === expected.printedTotal) score++; else notes.push(`total ${parsed.printedTotal} ≠ ${expected.printedTotal}`);
    if (norm(parsed.merchant) === norm(expected.merchant)) score++; else notes.push(`merchant "${parsed.merchant}"`);

    totalScore += score;
    totalMax += max;
    console.log(`\n${file}: ${score}/${max}  (tesseract confidence ${Math.round(data.confidence)}%)`);
    for (const n of notes) console.log("   -", n);
    if (verbose) console.log(data.text.split("\n").map((l) => "   | " + l).join("\n"));
  }
  console.log(`\nTOTAL ${totalScore}/${totalMax}`);
  await worker.terminate();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
