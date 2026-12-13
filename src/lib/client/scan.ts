"use client";
import { parseReceiptText } from "../receipt/parseText";
import type { Receipt } from "../types";
import { api } from "./api";

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function canvasFor(img: HTMLImageElement, maxSide: number, minSide = 0) {
  let scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (minSide && Math.min(img.width, img.height) * scale < minSide) scale = minSide / Math.min(img.width, img.height);
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** Grayscale → contrast stretch → Otsu threshold. Helps Tesseract a lot on phone photos. */
function binarise(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d")!;
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  const gray = new Uint8ClampedArray(px.length / 4);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < gray.length; i++) {
    const g = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    gray[i] = g;
    hist[gray[i]]++;
  }
  // stretch between 2nd and 98th percentile
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > gray.length * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > gray.length * 0.02) { hi = v; break; } }
  const span = Math.max(1, hi - lo);
  hist.fill(0);
  for (let i = 0; i < gray.length; i++) { gray[i] = ((gray[i] - lo) * 255) / span; hist[gray[i]]++; }
  // Otsu
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0, wB = 0, best = 0, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = gray.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i] > threshold ? 255 : 0;
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

export type ScanProgress = (msg: string, pct?: number) => void;

export async function scanReceipt(sessionId: string, file: File, useGemini: boolean, progress: ScanProgress): Promise<{ receipt: Receipt; note: string }> {
  const img = await loadImage(file);
  if (useGemini) {
    try {
      progress("Reading the bill with Gemini…");
      const jpeg = canvasFor(img, 1600).toDataURL("image/jpeg", 0.85);
      const r = await api<{ receipt: Receipt }>(`/api/sessions/${sessionId}/scan`, { body: { image: jpeg } });
      return { receipt: r.receipt, note: "Read by Gemini. Check every line before sharing." };
    } catch (e) {
      progress(`Gemini couldn't read it (${(e as Error).message}). Trying on-device OCR…`);
    }
  }
  progress("Cleaning up the photo…");
  const canvas = binarise(canvasFor(img, 2200, 1200));
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m: { status: string; progress: number }) => progress(m.status === "recognizing text" ? "Reading text…" : "Loading OCR…", m.progress),
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(canvas);
    const parsed = parseReceiptText(data.text);
    const { unparsed, subtotal, ...receipt } = parsed;
    void subtotal;
    return {
      receipt,
      note: `On-device OCR (${Math.round(data.confidence)}% confident).${unparsed.length ? ` Couldn't place: ${unparsed.slice(0, 3).join(" · ")}` : ""} Please check every line.`,
    };
  } finally {
    await worker.terminate();
  }
}
