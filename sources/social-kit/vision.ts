// Limits on the pictures Noodle and Slurp show a vision model, and how they read a provider's vision answers.

export const VISION_MAX_IMAGES = 8;
export const VISION_MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const VISION_MAX_DIMENSION = 1568;

export function isUnsupportedVisionInputError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    /(?:image|vision|multimodal|image_url).{0,100}(?:not supported|unsupported|does not support|invalid content type)/i.test(
      message,
    ) ||
    /(?:not supported|unsupported|does not support|invalid content type).{0,100}(?:image|vision|multimodal|image_url)/i.test(
      message,
    ) ||
    /no (?:available )?endpoints? found.{0,80}(?:image|vision|multimodal|image_url)/i.test(message) ||
    /(?:expected|must be).{0,60}(?:content|message).{0,60}(?:string|text)|(?:expected|must be).{0,60}(?:string|text).{0,60}(?:content|message)|(?:content|message).{0,60}(?:expected|must be).{0,60}(?:string|text)/i.test(
      message,
    )
  );
}

export function readRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
