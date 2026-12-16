import "server-only";
import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["jpeg", "png", "webp", "heif"]);

export class ImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageError";
  }
}

/**
 * Checks an uploaded image by its real content (not the file name or browser MIME type), applies
 * the EXIF rotation, strips all metadata (GPS etc.), caps the size and re-encodes as WebP.
 */
export async function sanitizeImage(input: Buffer, maxSide = 2000): Promise<{ bytes: Buffer; contentType: "image/webp"; width: number; height: number }> {
  if (input.byteLength === 0) throw new ImageError("The file is empty.");
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new ImageError("Images must be 8 MB or smaller.");
  let meta;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageError("That file isn't an image we can read.");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new ImageError("Use a JPEG, PNG, WebP or HEIC photo.");
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, contentType: "image/webp", width: info.width, height: info.height };
}
