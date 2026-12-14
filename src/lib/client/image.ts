"use client";

async function decode(blob: Blob): Promise<HTMLImageElement> {
  if (!blob.size) throw new Error("empty file");
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Opens a picked photo. On Android a photo that was only just saved or synced
 * can fail to open the first time, so on failure wait a moment and retry from a
 * copy of its bytes before giving up with a message people can act on.
 */
export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  try {
    return await decode(file);
  } catch {
    await new Promise((r) => setTimeout(r, 400));
    try {
      return await decode(new Blob([await file.arrayBuffer()], { type: file.type }));
    } catch {
      throw new Error("Couldn't open that picture. Pick it again, or try a JPG or PNG");
    }
  }
}

/** A readable reason from anything thrown (workers often reject with plain strings). */
export function errorText(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === "string" && e) return e;
  return "something went wrong";
}
