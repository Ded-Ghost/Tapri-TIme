"use client";
import { parseReceiptText } from "../receipt/parseText";
import { grayToRgba, prepareForOcr } from "../receipt/preprocess";
import { TESSERACT_PARAMS } from "../receipt/tesseractParams";
import type { Receipt } from "../types";
import { api } from "./api";
import { errorText, loadImage } from "./image";

/** Draw the photo (browsers apply EXIF rotation here) at most `maxSide` px on its long edge. */
function draw(img: HTMLImageElement, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export type ScanProgress = (msg: string, pct?: number) => void;
export interface ScanResult {
  receipt: Receipt;
  note: string;
  /** Exactly what the OCR read, so people can see why a line was missed. */
  rawText: string | null;
}

export async function scanReceipt(sessionId: string, file: Blob, useGemini: boolean, progress: ScanProgress): Promise<ScanResult> {
  const img = await loadImage(file);
  if (useGemini) {
    try {
      progress("Reading the bill with Gemini…");
      const jpeg = draw(img, 1600).toDataURL("image/jpeg", 0.85);
      const r = await api<{ receipt: Receipt }>(`/api/sessions/${sessionId}/scan`, { body: { image: jpeg } });
      return { receipt: r.receipt, note: "Read by Gemini. Check every line before sharing.", rawText: null };
    } catch (e) {
      progress(`Gemini couldn't read it (${(e as Error).message}). Trying on-device OCR…`);
    }
  }

  progress("Cleaning up the photo…");
  const src = draw(img, 2400);
  const pixels = src.getContext("2d")!.getImageData(0, 0, src.width, src.height);
  const prepared = prepareForOcr(pixels.data, src.width, src.height);
  const canvas = document.createElement("canvas");
  canvas.width = prepared.width;
  canvas.height = prepared.height;
  canvas.getContext("2d")!.putImageData(new ImageData(grayToRgba(prepared) as Uint8ClampedArray<ArrayBuffer>, prepared.width, prepared.height), 0, 0);

  const { createWorker } = await import("tesseract.js");
  // The reader ships inside the app (public/ocr, see scripts/copy-ocr.mjs): no download, works offline.
  const ocr = new URL("/ocr/", window.location.href).href;
  let worker: Awaited<ReturnType<typeof createWorker>>;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    worker = await Promise.race([
      createWorker("eng", 1, {
        workerPath: `${ocr}worker.min.js`,
        corePath: ocr, // a folder: Tesseract picks the fastest engine this phone supports
        langPath: ocr,
        gzip: false, // the model ships unpacked (see scripts/copy-ocr.mjs)
        workerBlobURL: false,
        cacheMethod: "none", // already local; don't keep a second copy in the browser
        logger: (m: { status: string; progress: number }) => progress(m.status === "recognizing text" ? "Reading text…" : "Getting the reader ready…", m.progress),
      }),
      // Never leave people looking at a spinner: it starts in seconds, even on slow phones.
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("it took too long")), 60_000); }),
    ]);
  } catch (e) {
    throw new Error(`the text reader didn't start (${errorText(e)}). Close the app and try again`);
  } finally {
    clearTimeout(timer);
  }
  try {
    await worker.setParameters(TESSERACT_PARAMS as unknown as Record<string, string>);
    const { data } = await worker.recognize(canvas);
    const { unparsed, subtotal, ...receipt } = parseReceiptText(data.text);
    void subtotal;
    const found = receipt.items.length;
    return {
      receipt,
      rawText: data.text,
      note:
        (found ? `Found ${found} item${found === 1 ? "" : "s"} on this device (${Math.round(data.confidence)}% OCR confidence).` : "Couldn't find any items. Try a flatter, brighter photo, or type them in.") +
        (unparsed.length ? ` Skipped: ${unparsed.slice(0, 3).join(" · ")}.` : "") +
        " Check every line before sharing.",
    };
  } finally {
    await worker.terminate();
  }
}

export const SAMPLE_BILLS = [
  { file: "/samples/raju-tea-stall.png", label: "Raju Tea Stall", hint: "thermal print, GST" },
  { file: "/samples/momo-corner.png", label: "The Momo Corner", hint: "service charge, discount" },
  { file: "/samples/sharma-canteen-photo.jpg", label: "Sharma Ji Canteen", hint: "tilted phone photo" },
];
