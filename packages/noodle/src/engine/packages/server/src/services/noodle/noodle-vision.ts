import { isAllowedImageBuffer } from "../../utils/security.js";
import { getSharp } from "../../utils/sharp.js";
import { logger } from "../../lib/logger.js";
import { requireHostMember, type HostMedia } from "../../lib/host-runtime.js";
import type { NoodlePromptImageCandidate } from "./noodle-prompt.js";
import {
  VISION_MAX_DIMENSION as NOODLE_VISION_MAX_DIMENSION,
  VISION_MAX_IMAGES as NOODLE_VISION_MAX_IMAGES,
  VISION_MAX_SOURCE_BYTES as NOODLE_VISION_MAX_SOURCE_BYTES,
} from "@social-kit/vision";

export { isUnsupportedVisionInputError as isUnsupportedNoodleVisionInputError } from "@social-kit/vision";

export interface NoodleVisionAttachment extends NoodlePromptImageCandidate {
  dataUrl: string;
}

let media: HostMedia | null = null;

/** Hands this module the Engine's api.media (Capability API 1.867). Returns the cleanup that takes it back. */
export function bindNoodleMedia(engineMedia: HostMedia): () => void {
  media = engineMedia;
  return () => {
    if (media === engineMedia) media = null;
  };
}

// The chat, character, persona and Global Gallery pictures (gallery/noodle among the chat ones) Noodle shows the model.
// api.media also reads avatars and sprites, which Noodle never sent to the model.
const GALLERY_PICTURE_URL = /^\/api\/(?:gallery|global-gallery|characters)\//u;

function decodeImageDataUrl(imageUrl: string): { buffer: Buffer; expectedExt: string } | null {
  const match = imageUrl.match(/^data:image\/(png|jpe?g|webp|gif|avif);base64,([\s\S]+)$/i);
  if (!match?.[1] || !match[2]) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length > NOODLE_VISION_MAX_SOURCE_BYTES) return null;
  const subtype = match[1].toLowerCase();
  return { buffer, expectedExt: `.${subtype === "jpeg" ? "jpg" : subtype}` };
}

async function optimizeNoodleVisionImage(buffer: Buffer, expectedExt?: string): Promise<string | null> {
  if (!isAllowedImageBuffer(buffer, expectedExt)) return null;
  const sharp = await getSharp();
  if (!sharp) return null;
  try {
    const optimized = await sharp(buffer, {
      animated: false,
      limitInputPixels: 268_402_689,
    })
      .rotate()
      .resize({
        width: NOODLE_VISION_MAX_DIMENSION,
        height: NOODLE_VISION_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    return `data:image/jpeg;base64,${optimized.toString("base64")}`;
  } catch (error) {
    logger.warn(error, "[noodle/vision] Failed to optimize a timeline image");
    return null;
  }
}

async function readNoodleVisionImage(imageUrl: string): Promise<string | null> {
  const dataUrlImage = decodeImageDataUrl(imageUrl);
  if (dataUrlImage) return optimizeNoodleVisionImage(dataUrlImage.buffer, dataUrlImage.expectedExt);

  if (!GALLERY_PICTURE_URL.test(imageUrl)) return null;
  const engineMedia = requireHostMember("Showing Noodle pictures to the model", media);
  const info = await engineMedia.stat(imageUrl);
  if (!info || info.size > NOODLE_VISION_MAX_SOURCE_BYTES) return null;
  const picture = await engineMedia.read(imageUrl);
  if (!picture) return null;
  const { bytes } = picture;
  // isAllowedImageBuffer takes an AVIF only when the expected extension says so.
  return optimizeNoodleVisionImage(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    `.${picture.mimeType.slice("image/".length)}`,
  );
}

export async function prepareNoodleVisionAttachments(
  candidates: NoodlePromptImageCandidate[],
): Promise<NoodleVisionAttachment[]> {
  const ordered = candidates.slice().sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const attachments: NoodleVisionAttachment[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of ordered) {
    if (attachments.length >= NOODLE_VISION_MAX_IMAGES) break;
    if (seenKeys.has(candidate.key)) continue;
    seenKeys.add(candidate.key);
    try {
      const dataUrl = await readNoodleVisionImage(candidate.imageUrl);
      if (dataUrl) attachments.push({ ...candidate, dataUrl });
    } catch (error) {
      logger.warn(error, "[noodle/vision] Could not attach timeline image %s", candidate.key);
    }
  }
  return attachments;
}

export function formatNoodleVisionManifest(attachments: NoodleVisionAttachment[]): string {
  if (attachments.length === 0) return "";
  return [
    "# Attached Noodle Images",
    "The image inputs are attached in the same order as this list. Use each key to associate pixels with the correct post or reply.",
    ...attachments.map((attachment, index) =>
      attachment.interactionId
        ? `- image ${index + 1}: ${attachment.key}, reply ${attachment.interactionId} on post ${attachment.postId}`
        : `- image ${index + 1}: ${attachment.key}, post ${attachment.postId}`,
    ),
  ].join("\n");
}
