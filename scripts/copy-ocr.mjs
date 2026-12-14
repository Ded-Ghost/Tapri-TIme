// Puts the receipt reader (Tesseract worker + engine) next to the English model in public/ocr,
// so scanning works offline and never depends on a CDN. Runs after `npm install` and before builds.
// The engine files come from node_modules, so they always match the installed tesseract.js.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = path.join(process.cwd(), "public", "ocr");
fs.mkdirSync(out, { recursive: true });

const files = [
  require.resolve("tesseract.js/dist/worker.min.js"),
  // LSTM-only engines (we use OEM 1). Tesseract picks the fastest one the phone supports.
  ...["lstm", "simd-lstm", "relaxedsimd-lstm"].map((v) => require.resolve(`tesseract.js-core/tesseract-core-${v}.wasm.js`)),
];
for (const f of files) fs.copyFileSync(f, path.join(out, path.basename(f)));

if (!fs.existsSync(path.join(out, "eng.traineddata.gz"))) {
  console.error("public/ocr/eng.traineddata.gz is missing: receipt scanning won't work.");
  process.exit(1);
}
console.log(`Receipt reader ready in public/ocr (${files.length + 1} files).`);
