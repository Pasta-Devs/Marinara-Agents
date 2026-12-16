// Otome Hearth: a picture the player uploads for the protagonist (#2570), made small in the browser before it is sent
// The picture is drawn on a canvas at no more than LONG_SIDE pixels on its long side and encoded again (WebP, or JPEG
// where the browser cannot write WebP), so what leaves the device is a data URL of at most about 1.5 MB (usually a few
// hundred kilobytes) whatever the camera made. The server checks the type by the picture's own bytes and its size
// again (S/art/player-avatar.ts).
import { PLAYER_AVATAR_MAX_BYTES } from "../shared/player-bible";

/** What the file picker offers, and what the server keeps. */
export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const LONG_SIDE = 1024;
/** Encoded again at a lower quality until the data URL is no longer than this. */
const TARGET_LENGTH = 1_500_000;
const QUALITIES = [0.9, 0.75, 0.6];

export type PictureProblem = "unreadable" | "tooLarge";

/** How many bytes a base64 data URL decodes to. */
const decodedBytes = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);

/** The picture as a data URL small enough to send, or why it cannot be used. */
export async function downsizePicture(file: Blob): Promise<{ dataUrl: string } | { problem: PictureProblem }> {
  if (!(PICTURE_TYPES as readonly string[]).includes(file.type)) return { problem: "unreadable" };
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, LONG_SIDE / Math.max(image.naturalWidth, image.naturalHeight, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return { problem: "unreadable" };
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // A browser that cannot write WebP answers with a PNG: JPEG then, over white, since JPEG has no transparency.
    const webp = canvas.toDataURL("image/webp", QUALITIES[0]).startsWith("data:image/webp");
    if (!webp) {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    let dataUrl = "";
    for (const quality of QUALITIES) {
      dataUrl = canvas.toDataURL(webp ? "image/webp" : "image/jpeg", quality);
      if (dataUrl.length <= TARGET_LENGTH) break;
    }
    return decodedBytes(dataUrl) <= PLAYER_AVATAR_MAX_BYTES ? { dataUrl } : { problem: "tooLarge" };
  } catch {
    return { problem: "unreadable" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * #2925: the picture at `url` as a data URL an upload could be: as it is when it already is a PNG, JPEG or WebP small
 * enough, else made small. Null when it cannot be read.
 */
export async function pictureDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if ((PICTURE_TYPES as readonly string[]).includes(blob.type) && blob.size <= PLAYER_AVATAR_MAX_BYTES) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    const small = await downsizePicture(blob);
    return "dataUrl" in small ? small.dataUrl : null;
  } catch {
    return null;
  }
}
