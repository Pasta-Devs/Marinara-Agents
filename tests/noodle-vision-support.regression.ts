import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { VISION_MAX_DIMENSION, VISION_MAX_IMAGES, VISION_MAX_SOURCE_BYTES } from "@social-kit/vision";
import { requireHostMember } from "../sources/host-runtime-overlay/packages/server/src/lib/host-runtime.js";
import {
  noodleModelRejectsVisionInput,
  noodleVisionModelKey,
  rememberNoodleVisionRejection,
} from "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-vision-support";

assert.equal(noodleVisionModelKey("nanogpt", "zai-org/glm-5.2"), '["nanogpt","zai-org/glm-5.2"]');
assert.notEqual(
  noodleVisionModelKey("nanogpt:team", "glm-5.2"),
  noodleVisionModelKey("nanogpt", "team:glm-5.2"),
  "provider and model separators must not create key collisions",
);
assert.equal(noodleModelRejectsVisionInput("nanogpt", "zai-org/glm-5.2"), false);

rememberNoodleVisionRejection("nanogpt", "zai-org/glm-5.2");
assert.equal(
  noodleModelRejectsVisionInput("nanogpt", "zai-org/glm-5.2"),
  true,
  "a model that rejected image input once must start text-only on the next refresh",
);
assert.equal(
  noodleModelRejectsVisionInput("nanogpt", "openai/gpt-5"),
  false,
  "one model's refusal must not disable image input for every other model",
);
assert.equal(
  noodleModelRejectsVisionInput("openrouter", "zai-org/glm-5.2"),
  false,
  "the same model name on another provider must keep its own capability",
);

type Media = {
  stat(url: string): Promise<{ mimeType: string; size: number; lastModified: number } | null>;
  read(url: string): Promise<{ mimeType: string; size: number; lastModified: number; bytes: Uint8Array } | null>;
};
type Candidate = { key: string; imageUrl: string; postId: string; interactionId: null; createdAt: string };

/** noodle-vision.ts as written, with the Engine's image check, a sharp that passes the bytes through and a logger. */
function loadNoodleVision(warnings: unknown[]) {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const security = read("../sources/engine/packages/server/src/utils/security.ts");
  const imageCheck = security.slice(
    security.indexOf("export function isAllowedImageBuffer"),
    security.indexOf("export function extensionFromImageMime"),
  );
  const vision = read("../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-vision.ts");
  const code = stripTypeScriptTypes(`${imageCheck}\n${vision}`)
    .replace(/^import [\s\S]*?;\n/gmu, "")
    .replace(/^export \{[^}]*\} from [^;]+;\n/gmu, "")
    .replace(/^export /gmu, "");
  const passThrough = (buffer: Buffer) => {
    const chain = { rotate: () => chain, resize: () => chain, jpeg: () => chain, toBuffer: async () => buffer };
    return chain;
  };
  return runInNewContext(`${code}\n({ bindNoodleMedia, prepareNoodleVisionAttachments });`, {
    Buffer,
    requireHostMember,
    getSharp: async () => passThrough,
    logger: { warn: (error: unknown) => warnings.push(error) },
    NOODLE_VISION_MAX_DIMENSION: VISION_MAX_DIMENSION,
    NOODLE_VISION_MAX_IMAGES: VISION_MAX_IMAGES,
    NOODLE_VISION_MAX_SOURCE_BYTES: VISION_MAX_SOURCE_BYTES,
  }) as {
    bindNoodleMedia(media: Media): () => void;
    prepareNoodleVisionAttachments(candidates: Candidate[]): Promise<Array<Candidate & { dataUrl: string }>>;
  };
}

// Timeline pictures reach the model through the Engine's api.media (Capability API 1.867), not node:fs: gallery
// pictures only, as before, and none larger than the vision limit.
async function main() {
  const warnings: unknown[] = [];
  const { bindNoodleMedia, prepareNoodleVisionAttachments } = loadNoodleVision(warnings);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const avif = new Uint8Array([0, 0, 0, 16, ...Buffer.from("ftypavif"), 0, 0, 0, 0, 4, 5]);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 6, 7]);
  const pictures: Record<string, { bytes: Uint8Array; mimeType: string; size?: number }> = {
    "/api/gallery/file/noodle/post.png": { bytes: png, mimeType: "image/png" },
    "/api/characters/c1/gallery/file/photo.avif": { bytes: avif, mimeType: "image/avif" },
    "/api/characters/personas/p1/gallery/file/selfie.png": { bytes: png, mimeType: "image/png" },
    "/api/gallery/file/chat-1/photo.jpg?v=2": { bytes: jpeg, mimeType: "image/jpeg" },
    "/api/global-gallery/file/huge.png": { bytes: png, mimeType: "image/png", size: VISION_MAX_SOURCE_BYTES + 1 },
    "/api/avatars/file/avatar.png": { bytes: png, mimeType: "image/png" },
    "/sprites/mari/Mari_profile.png": { bytes: png, mimeType: "image/png" },
  };
  const calls: string[] = [];
  const media: Media = {
    async stat(url) {
      calls.push(`stat ${url}`);
      const picture = pictures[url];
      return picture
        ? { mimeType: picture.mimeType, size: picture.size ?? picture.bytes.length, lastModified: 1 }
        : null;
    },
    async read(url) {
      calls.push(`read ${url}`);
      const picture = pictures[url];
      return picture
        ? { mimeType: picture.mimeType, size: picture.bytes.length, lastModified: 1, bytes: picture.bytes }
        : null;
    },
  };
  const candidates = [...Object.keys(pictures), "/api/gallery/file/noodle/missing.png"].map((imageUrl, index) => ({
    key: `image-${index}`,
    imageUrl,
    postId: `post-${index}`,
    interactionId: null,
    createdAt: new Date(Date.UTC(2026, 11, 18, 12, 0, 60 - index)).toISOString(),
  }));

  const unbind = bindNoodleMedia(media);
  const attachments = await prepareNoodleVisionAttachments(candidates);
  assert.deepEqual(
    // Array.from: the attachments list comes from the module's own realm.
    Array.from(attachments, (attachment) => [attachment.imageUrl, attachment.dataUrl]),
    [
      ["/api/gallery/file/noodle/post.png", `data:image/jpeg;base64,${Buffer.from(png).toString("base64")}`],
      ["/api/characters/c1/gallery/file/photo.avif", `data:image/jpeg;base64,${Buffer.from(avif).toString("base64")}`],
      [
        "/api/characters/personas/p1/gallery/file/selfie.png",
        `data:image/jpeg;base64,${Buffer.from(png).toString("base64")}`,
      ],
      ["/api/gallery/file/chat-1/photo.jpg?v=2", `data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`],
    ],
    "chat (gallery/noodle and a chat's own), character and persona gallery pictures, an AVIF and a JPEG among them, must reach the model",
  );
  assert.ok(calls.includes("stat /api/global-gallery/file/huge.png"));
  assert.ok(!calls.includes("read /api/global-gallery/file/huge.png"), "a picture over the limit must not be read");
  assert.ok(
    calls.every((call) => !call.includes("/avatars/") && !call.includes("/sprites/")),
    "avatars and sprites were never timeline pictures and must not be read",
  );
  assert.deepEqual(warnings, []);

  unbind();
  calls.length = 0;
  assert.equal((await prepareNoodleVisionAttachments(candidates.slice(0, 1))).length, 0);
  assert.deepEqual(calls, [], "after the cleanup, Noodle must not keep reading through the Engine's api.media");
  assert.match(String(warnings[0]), /needs a newer Marinara Engine/u);

  console.log("Noodle vision support regressions passed.");
}

void main();
