// Puts the receipt reader in public/ocr so scanning works offline and never depends on a CDN:
// the Tesseract worker and engines (from node_modules, so they match the installed tesseract.js)
// and the English model, unpacked from scripts/ocr/eng.traineddata.gz.
// The model is shipped unpacked on purpose: Android's build tool silently strips ".gz" from
// assets, so a .gz file would end up under a different name inside the APK.
// Runs after `npm install` and before builds.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = path.join(process.cwd(), "public", "ocr");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const files = [
  require.resolve("tesseract.js/dist/worker.min.js"),
  // LSTM-only engines (we use OEM 1). Tesseract picks the fastest one the phone supports.
  ...["lstm", "simd-lstm", "relaxedsimd-lstm"].map((v) => require.resolve(`tesseract.js-core/tesseract-core-${v}.wasm.js`)),
];
for (const f of files) fs.copyFileSync(f, path.join(out, path.basename(f)));

const model = path.join(process.cwd(), "scripts", "ocr", "eng.traineddata.gz");
fs.writeFileSync(path.join(out, "eng.traineddata"), zlib.gunzipSync(fs.readFileSync(model)));
console.log(`Receipt reader ready in public/ocr (${files.length + 1} files).`);
