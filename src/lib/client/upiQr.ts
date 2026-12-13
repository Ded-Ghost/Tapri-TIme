"use client";
// Read a UPI QR (the one GPay, PhonePe, Paytm or BHIM shows as "my QR") from a photo or screenshot.

export interface UpiQr {
  upiId: string;
  name: string | null;
}

/** "upi://pay?pa=sid@okaxis&pn=Sid%20Kumar&..." → { upiId, name }. */
export function parseUpiUri(text: string): UpiQr | null {
  const t = text.trim();
  if (!/^upi:\/\//i.test(t)) return null;
  const query = t.slice(t.indexOf("?") + 1);
  const params = new URLSearchParams(query);
  const upiId = params.get("pa")?.trim();
  if (!upiId || !/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) return null;
  const name = params.get("pn")?.trim() || null;
  return { upiId, name };
}

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Finds a QR in the picture and returns the UPI details in it. */
export async function readUpiQr(file: Blob): Promise<UpiQr> {
  const { default: jsQR } = await import("jsqr");
  const img = await loadImage(file);
  // Screenshots are sharp at full size; camera photos decode faster and as well when smaller.
  for (const maxSide of [1000, 1600, 700]) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const code = jsQR(data, width, height, { inversionAttempts: "attemptBoth" });
    if (code) {
      const upi = parseUpiUri(code.data);
      if (upi) return upi;
      throw new Error("That QR isn't a UPI payment QR. Use the \"my QR\" / \"receive money\" code from your UPI app.");
    }
  }
  throw new Error("Couldn't find a QR in that picture. Try a screenshot of your UPI app's \"my QR\" screen.");
}
