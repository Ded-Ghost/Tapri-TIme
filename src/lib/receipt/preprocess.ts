/**
 * Image cleanup for OCR, as pure functions over raw pixels so the browser
 * (canvas ImageData) and Node (evaluation script) run identical code.
 *
 * Pipeline: grayscale → find the paper and crop away the table → rescale so
 * text is a size Tesseract likes → local (adaptive) threshold, which copes with
 * shadows and uneven light far better than one global threshold.
 */

export interface GrayImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function rgbaToGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
  return { data, width, height };
}

export function grayToRgba(img: GrayImage): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.width * img.height * 4);
  for (let i = 0, p = 0; i < img.data.length; i++, p += 4) {
    out[p] = out[p + 1] = out[p + 2] = img.data[i];
    out[p + 3] = 255;
  }
  return out;
}

function otsu(hist: number[], total: number): number {
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0, wB = 0, best = -1, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Bounding box of the receipt paper: the paper is the bright region, the
 * table/background is darker. Works on a downsampled copy using row/column
 * projections. Returns null when there's no clear paper (e.g. a flat scan).
 */
export function findPaper(img: GrayImage): { x: number; y: number; width: number; height: number } | null {
  const step = Math.max(1, Math.floor(Math.max(img.width, img.height) / 400));
  const w = Math.floor(img.width / step);
  const h = Math.floor(img.height / step);
  const small = new Uint8ClampedArray(w * h);
  const hist = new Array<number>(256).fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = img.data[y * step * img.width + x * step];
      small[y * w + x] = v;
      hist[v]++;
    }
  const t = otsu(hist, w * h);
  const bright = (x: number, y: number) => small[y * w + x] > t;

  // If the image border is mostly bright, the photo is already just paper
  // (a flat scan or a tight crop): nothing to cut away.
  const frame = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  let edge = 0, edgeBright = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= frame && x < w - frame && y >= frame && y < h - frame) continue;
      edge++;
      if (bright(x, y)) edgeBright++;
    }
  if (edgeBright / edge > 0.55) return null;

  // Smooth projections so dense rows of text or "=====" separators don't
  // split the paper into pieces.
  const smooth = (fr: number[], k: number) => fr.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(fr.length - 1, i + k); j++) { s += fr[j]; n++; }
    return s / n;
  });
  const rowFrac = smooth(Array.from({ length: h }, (_, y) => {
    let n = 0;
    for (let x = 0; x < w; x++) n += bright(x, y) ? 1 : 0;
    return n / w;
  }), Math.max(2, Math.round(h * 0.02)));
  const colFrac = smooth(Array.from({ length: w }, (_, x) => {
    let n = 0;
    for (let y = 0; y < h; y++) n += bright(x, y) ? 1 : 0;
    return n / h;
  }), Math.max(2, Math.round(w * 0.02)));
  const span = (fr: number[], min: number) => {
    // longest run of rows/cols that are mostly paper
    let bestStart = 0, bestLen = 0, start = -1;
    fr.forEach((f, i) => {
      if (f >= min) {
        if (start < 0) start = i;
        if (i - start + 1 > bestLen) {
          bestLen = i - start + 1;
          bestStart = start;
        }
      } else start = -1;
    });
    return { start: bestStart, len: bestLen };
  };
  const maxRow = Math.max(...rowFrac);
  const maxCol = Math.max(...colFrac);
  const rows = span(rowFrac, maxRow * 0.5);
  const cols = span(colFrac, maxCol * 0.5);
  const area = (rows.len * cols.len) / (w * h);
  if (area < 0.12 || area > 0.92) return null;
  const pad = 2;
  const x0 = Math.max(0, cols.start - pad) * step;
  const y0 = Math.max(0, rows.start - pad) * step;
  const x1 = Math.min(img.width, (cols.start + cols.len + pad) * step);
  const y1 = Math.min(img.height, (rows.start + rows.len + pad) * step);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function crop(img: GrayImage, box: { x: number; y: number; width: number; height: number }): GrayImage {
  const data = new Uint8ClampedArray(box.width * box.height);
  for (let y = 0; y < box.height; y++) data.set(img.data.subarray((box.y + y) * img.width + box.x, (box.y + y) * img.width + box.x + box.width), y * box.width);
  return { data, width: box.width, height: box.height };
}

/** Area-average when shrinking, bilinear when enlarging. */
export function resize(img: GrayImage, width: number, height: number): GrayImage {
  const out = new Uint8ClampedArray(width * height);
  const sx = img.width / width;
  const sy = img.height / height;
  if (sx >= 1 && sy >= 1) {
    for (let y = 0; y < height; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < width; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let s = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) s += img.data[yy * img.width + xx];
        out[y * width + x] = s / ((y1 - y0) * (x1 - x0));
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      const fy = Math.min(img.height - 1, (y + 0.5) * sy - 0.5);
      const y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(img.height - 1, y0 + 1), wy = Math.max(0, fy - y0);
      for (let x = 0; x < width; x++) {
        const fx = Math.min(img.width - 1, (x + 0.5) * sx - 0.5);
        const x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(img.width - 1, x0 + 1), wx = Math.max(0, fx - x0);
        const a = img.data[y0 * img.width + x0], b = img.data[y0 * img.width + x1];
        const c = img.data[y1 * img.width + x0], d = img.data[y1 * img.width + x1];
        out[y * width + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      }
    }
  }
  return { data: out, width, height };
}

/**
 * Bradley–Roth adaptive threshold: a pixel is ink if it is `t` darker than the
 * mean of its neighbourhood. Handles shadows across the bill.
 */
export function adaptiveThreshold(img: GrayImage, windowFrac = 1 / 12, t = 0.16): GrayImage {
  const { width: w, height: h, data } = img;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += data[(y - 1) * w + (x - 1)];
      integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + row;
    }
  }
  const r = Math.max(8, Math.round((w * windowFrac) / 2));
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      out[y * w + x] = data[y * w + x] < mean * (1 - t) ? 0 : 255;
    }
  }
  return { data: out, width: w, height: h };
}

/** White border: Tesseract misreads text that touches the image edge. */
export function pad(img: GrayImage, px: number): GrayImage {
  const w = img.width + px * 2, h = img.height + px * 2;
  const data = new Uint8ClampedArray(w * h).fill(255);
  for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width, (y + 1) * img.width), (y + px) * w + px);
  return { data, width: w, height: h };
}

/** Full pipeline used before Tesseract. */
export function prepareForOcr(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, targetWidth = 1300): GrayImage {
  let img = rgbaToGray(rgba, width, height);
  const paper = findPaper(img);
  if (paper) img = crop(img, paper);
  const scale = Math.min(3, Math.max(0.35, targetWidth / img.width));
  if (Math.abs(scale - 1) > 0.05) img = resize(img, Math.round(img.width * scale), Math.round(img.height * scale));
  return pad(adaptiveThreshold(img), 24);
}
