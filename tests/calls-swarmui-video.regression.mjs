import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = join(root, "sources/engine");
const callsEngine = join(root, "packages/conversation-calls/src/engine");
const runtimeOverlay = join(root, "sources/host-runtime-overlay");
// The Calls server build stacks its own files and the host runtime overlay over sources/engine.
const stack = [callsEngine, runtimeOverlay, engine];
const server = join(engine, "packages/server/src");
const conversation = join(callsEngine, "packages/server/src/services/conversation");
const requests = [];
const mp4 = Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex");
let providerGate;
let atProvider;

// Keep the Calls job lifecycle; the Engine's video service (api.runtime.integrations.videos), api.media and prompt
// overrides are fixture boundaries.
const mocks = new Map([
  [join(server, "utils/id-generator.js"), 'export { randomUUID as newId } from "node:crypto";'],
  [
    join(server, "services/prompt-overrides/index.js"),
    `
    export const CONVERSATION_CALL_CUSTOM_VIDEO_PROMPT = {};
    export const CONVERSATION_CALL_VIDEO_CLIP_INSTRUCTION_BY_KIND = new Map();
    export const CONVERSATION_CALL_VIDEO_CLIP_LABEL_BY_KIND = new Map();
    export const CONVERSATION_CALL_VIDEO_PROMPT_BY_KIND = new Map();
    export async function loadPrompt(_storage, _definition, values){return JSON.stringify(values)}
  `,
  ],
]);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@marinara-engine/shared") {
      return { url: pathToFileURL(join(root, "sources/package-shared.ts")).href, shortCircuit: true };
    }
    if (specifier.startsWith(".") && context.parentURL) {
      const path = fileURLToPath(new URL(specifier, context.parentURL));
      const layer = stack.find((base) => path.startsWith(`${base}${sep}`));
      if (layer) {
        // As in the build, the first layer that has the file wins.
        const relativePath = relative(layer, path);
        if (mocks.has(join(engine, relativePath))) {
          return { url: pathToFileURL(join(engine, relativePath)).href, shortCircuit: true };
        }
        for (const base of stack) {
          const candidate = join(base, relativePath);
          for (const file of [candidate, candidate.replace(/\.js$/u, ".ts")]) {
            if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true };
          }
        }
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    const source = url.startsWith("file:") ? mocks.get(fileURLToPath(url)) : undefined;
    return source === undefined ? next(url, context) : { source, format: "module", shortCircuit: true };
  },
});

/**
 * The Engine's api.files as far as Calls uses it, in memory. `legacy` holds the data folder's old folders. Adoption
 * follows the Engine's contract (Capability API 1.866): it copies a folder into an empty `into` once, records the
 * outcome, never touches the old folder, and on a failed check removes its copy and throws.
 */
function packageFiles(legacy, { failCheck } = {}) {
  const files = new Map();
  const records = new Map();
  const adoptions = [];
  const text = (bytes) => (bytes ? new TextDecoder().decode(bytes) : null);
  return {
    files,
    adoptions,
    async read(path) {
      return files.get(path) ?? null;
    },
    async readText(path) {
      const bytes = files.get(path) ?? null;
      // A test can hold one manifest read open after its data was read.
      const hook = globalThis.__afterManifestRead;
      if (hook && path.endsWith("manifest.json")) {
        globalThis.__afterManifestRead = undefined;
        await hook();
      }
      return text(bytes);
    },
    async write(path, data) {
      files.set(path, typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data));
    },
    async move(from, to) {
      const bytes = files.get(from);
      if (!bytes) throw new Error(`Package file path ${JSON.stringify(from)} names nothing to move`);
      files.delete(from);
      files.set(to, bytes);
    },
    async remove(path) {
      const inside = [...files.keys()].filter((key) => key === path || key.startsWith(`${path}/`));
      for (const key of inside) files.delete(key);
      return inside.length > 0;
    },
    async list(prefix = "") {
      return [...files.keys()]
        .filter((path) => path.startsWith(prefix))
        .sort()
        .map((path) => ({ path, kind: "file", size: files.get(path).byteLength, lastModified: 0 }));
    },
    async stat(path) {
      const bytes = files.get(path);
      return bytes ? { path, kind: "file", size: bytes.byteLength, lastModified: 0 } : null;
    },
    async adoptLegacyFolder(folder, { into = "" } = {}) {
      adoptions.push([folder, into]);
      const done = records.get(folder);
      if (done) return { status: "already-done", files: done.files, bytes: done.bytes, skipped: [] };
      const sources = [...legacy].filter(([path]) => path.startsWith(`${folder}/`));
      if (!sources.length) {
        records.set(folder, { files: 0, bytes: 0 });
        return { status: "nothing-to-copy", files: 0, bytes: 0, skipped: [] };
      }
      if ([...files.keys()].some((path) => path.startsWith(`${into}/`))) throw new Error(`${into} is not empty`);
      let bytes = 0;
      for (const [path, data] of sources) {
        files.set(`${into}/${path.slice(folder.length + 1)}`, new Uint8Array(data));
        bytes += data.byteLength;
        if (failCheck === folder) {
          for (const key of [...files.keys()]) if (key.startsWith(`${into}/`)) files.delete(key);
          throw new Error(`The copy of ${path} does not match the original`);
        }
      }
      records.set(folder, { files: sources.length, bytes });
      return { status: "copied", files: sources.length, bytes, skipped: [] };
    },
  };
}

const host = await import(pathToFileURL(join(runtimeOverlay, "packages/server/src/lib/host-runtime.ts")).href);
const log = (message) => {
  if (String(message).includes("Finished call video generation")) globalThis.__callsJobFinished = true;
};
const unbind = host.bindHostRuntime({
  logger: { debug() {}, info: log, warn() {}, error() {}, debugOverride() {} },
  persistence: {},
  integrations: {
    videos: {
      async generate(source, baseUrl, apiKey, serviceHint, request) {
        requests.push({ source, baseUrl, apiKey, serviceHint, request });
        if (providerGate) {
          atProvider();
          await providerGate;
        }
        return { base64: mp4.toString("base64"), mimeType: "video/mp4", ext: "mp4" };
      },
      resolveDuration: (_source, _serviceHint, request) => request.durationSeconds,
      resolveReferenceUpload: () => null,
    },
  },
});
let stopFiles = () => {};
let stopMedia = () => {};
try {
  const calls = await import(pathToFileURL(join(conversation, "call-character-videos.service.ts")).href);
  const { bindCallMedia, callFiles, soundStorePath, startCallFiles } = await import(
    pathToFileURL(join(conversation, "call-files.ts")).href
  );
  const settled = async (input) => {
    let manifest;
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      manifest = await calls.getConversationCallCharacterVideoManifest(input);
      if (!manifest.generating) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return manifest;
  };

  // Calls 1.4.0 moves its files into the Engine's package folder (api.files).
  const legacyManifest = {
    version: 1,
    characterId: "legacy-character",
    characterName: "Legacy",
    sourceAvatarPath: null,
    sourceAvatarDigest: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    clips: { idle: { status: "ready", updatedAt: "2026-12-01T00:00:00.000Z", origin: "uploaded" } },
    customClips: {},
  };
  const legacy = new Map([
    ["conversation-call-character-videos/legacy-character/manifest.json", Buffer.from(JSON.stringify(legacyManifest))],
    ["conversation-call-character-videos/legacy-character/idle.mp4", mp4],
    ["conversation-call-sounds/old-sound.mp3", Buffer.from("ding")],
  ]);
  const snapshot = () => [...legacy].map(([path, data]) => [path, Buffer.from(data).toString("hex")]);
  const legacyBefore = snapshot();
  const legacyInput = { characterId: "legacy-character", characterName: "Legacy", avatarPath: null };

  // An Engine before Capability API 1.866 has no api.files: Calls says so instead of starting without its files.
  await assert.rejects(startCallFiles(undefined), /capability API 1\.866/u);

  // A copy that fails the Engine's check stops Calls with the reason, and nothing reads or writes its files: a blank
  // clip list would look like the clips were lost.
  const failing = packageFiles(legacy, { failCheck: "conversation-call-sounds" });
  await assert.rejects(
    startCallFiles(failing),
    /Calls did not start: it could not copy its files from conversation-call-sounds .*does not match the original.*The old folder is unchanged/u,
  );
  assert.throws(() => callFiles(), /has not started/u);
  await assert.rejects(calls.getConversationCallCharacterVideoManifest(legacyInput), /has not started/u);
  assert.equal(
    [...failing.files.keys()].some((path) => path.startsWith("sounds/")),
    false,
    "no partial copy",
  );
  assert.deepEqual(snapshot(), legacyBefore, "the old folders stay as they were");

  // An existing install: both old folders are copied in, and Calls reads its clips and sounds from the copies.
  const store = packageFiles(legacy);
  stopFiles = await startCallFiles(store);
  assert.deepEqual(store.adoptions, [
    ["conversation-call-character-videos", "character-videos"],
    ["conversation-call-sounds", "sounds"],
  ]);
  const adopted = await calls.getConversationCallCharacterVideoManifest(legacyInput);
  const adoptedIdle = adopted.clips.find((clip) => clip.kind === "idle");
  assert.equal(adoptedIdle?.status, "ready", "a clip from before the move plays");
  assert.match(
    adoptedIdle?.url ?? "",
    /^\/api\/conversation-calls\/character-videos\/legacy-character\/file\/idle\?v=/u,
  );
  const adoptedFile = await calls.getConversationCallCharacterVideoFile("legacy-character", "idle");
  assert.deepEqual(Buffer.from(await store.read(adoptedFile)), mp4);
  // A sound saved before the move recorded its absolute path in conversation-call-sounds, on any platform.
  for (const filePath of [
    "/srv/data/conversation-call-sounds/old-sound.mp3",
    "C:\\data\\conversation-call-sounds\\old-sound.mp3",
  ]) {
    assert.equal(soundStorePath(filePath), "sounds/old-sound.mp3");
  }
  assert.equal(Buffer.from(await store.read(soundStorePath("sounds/old-sound.mp3"))).toString(), "ding");
  assert.equal(soundStorePath("C:\\data\\conversation-call-sounds\\.."), null);

  // A clip deleted after the move goes from the package folder only; the old folder keeps its file.
  await calls.deleteConversationCallCharacterVideoClip({ ...legacyInput, kind: "idle" });
  assert.equal(await calls.getConversationCallCharacterVideoFile("legacy-character", "idle"), null);
  assert.deepEqual(snapshot(), legacyBefore, "the old folders stay as they were");

  // The next start copies nothing again, so a change made since the move is kept.
  stopFiles();
  stopFiles = await startCallFiles(store);
  assert.deepEqual(store.adoptions.slice(2), [
    ["conversation-call-character-videos", "character-videos"],
    ["conversation-call-sounds", "sounds"],
  ]);
  assert.equal(await calls.getConversationCallCharacterVideoFile("legacy-character", "idle"), null, "copied once");
  assert.equal(
    (await calls.getConversationCallCharacterVideoManifest(legacyInput)).clips.find((clip) => clip.kind === "idle")
      ?.status,
    "missing",
  );

  // A damaged clip list is kept aside under a new name, not saved over: the next update starts a new list.
  const damagedInput = { characterId: "damaged-character", characterName: "Damaged", avatarPath: null };
  const damagedPath = "character-videos/damaged-character/manifest.json";
  const damagedTexts = ['{"clips": {"idle": ', "[]"];
  for (const damaged of damagedTexts) {
    await store.write(damagedPath, damaged);
    await calls.getConversationCallCharacterVideoManifest(damagedInput);
    assert.equal(await store.readText(damagedPath), damaged, "a read leaves the file as it is");
    await calls.deleteConversationCallCharacterVideoClip({ ...damagedInput, kind: "idle" });
    const saved = JSON.parse(await store.readText(damagedPath));
    assert.equal(saved.characterId, "damaged-character");
    assert.equal(saved.clips.idle.status, "missing");
  }
  const kept = await store.list("character-videos/damaged-character/manifest.corrupt-");
  assert.deepEqual(
    (await Promise.all(kept.map(({ path }) => store.readText(path)))).sort(),
    [...damagedTexts].sort(),
    "every damaged list is kept",
  );

  // A SwarmUI connection generates a character's clips.
  const workflow = JSON.stringify({
    node: { inputs: { text: "%prompt%", fps: "%fps%", frames: "%length%", width: "%width%", lora: "%LORA_1%" } },
  });
  const input = {
    characterId: "swarm-character",
    characterName: "Fixture",
    avatarPath: null,
    includeAvatarReference: false,
    clipKinds: ["idle"],
    promptOverridesStorage: {},
    connection: {
      id: "swarm",
      videoGenerationSource: "swarmui",
      videoService: "comfyui",
      baseUrl: "http://swarm:7801",
      model: "workflow-model",
      comfyuiWorkflow: workflow,
      defaultParameters: JSON.stringify({
        videoGeneration: {
          service: "comfyui",
          comfyui: { fps: 30, resolution: "480p", loras: [{ model: "portrait.safetensors", strength: 0.8 }] },
        },
      }),
    },
  };
  const reached = new Promise((resolve) => (atProvider = resolve));
  let releaseProvider;
  providerGate = new Promise((resolve) => (releaseProvider = resolve));
  assert.equal((await calls.startConversationCallCharacterVideoGeneration(input)).generating, true);
  await reached;
  // Hold one manifest read open while the job finishes (#2132): the read must not report the finished clip missing.
  globalThis.__afterManifestRead = async () => {
    releaseProvider();
    const until = Date.now() + 500;
    while (!globalThis.__callsJobFinished && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 1));
    await new Promise((resolve) => setImmediate(resolve));
  };
  const overlapped = await calls.getConversationCallCharacterVideoManifest(input);
  const overlappedIdle = overlapped.clips.find((clip) => clip.kind === "idle")?.status;
  assert.ok(
    overlapped.generating || overlappedIdle === "ready",
    `finished generation reported idle '${overlappedIdle}'`,
  );
  const manifest = await settled(input);
  assert.equal(manifest.generating, false);
  assert.equal(manifest.clips.find((clip) => clip.kind === "idle")?.status, "ready");
  // A SwarmUI connection hands the Engine its workflow, model and the connection's ComfyUI defaults.
  assert.equal(requests.length, 1);
  const [sent] = requests;
  assert.equal(sent.source, "swarmui");
  assert.equal(sent.serviceHint, "swarmui");
  assert.equal(sent.baseUrl, "http://swarm:7801");
  assert.equal(sent.request.model, "workflow-model");
  assert.equal(sent.request.comfyWorkflow, workflow);
  assert.equal(sent.request.aspectRatio, "16:9");
  assert.equal(sent.request.resolution, "480p");
  assert.equal(sent.request.fps, 30);
  assert.deepEqual(
    sent.request.comfyLoras.map(({ model, strength }) => ({ model, strength })),
    [{ model: "portrait.safetensors", strength: 0.8 }],
  );
  // The clip is written into Calls' package folder.
  const file = await calls.getConversationCallCharacterVideoFile(input.characterId, "idle");
  assert.equal(file, "character-videos/swarm-character/idle.mp4");
  assert.deepEqual(Buffer.from(await store.read(file)), mp4);

  // Calls 1.5.0 reads the avatar a clip starts from through api.media, by its file name in the Engine's avatars folder.
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const mediaReads = [];
  stopMedia = bindCallMedia({
    async stat() {
      throw new Error("Calls reads avatars whole");
    },
    async read(url) {
      mediaReads.push(url);
      if (url !== "/api/avatars/file/fixture.png") return null;
      return { bytes: new Uint8Array(png), mimeType: "image/png", size: png.byteLength, lastModified: 0 };
    },
  });
  const avatarInput = {
    ...input,
    characterId: "avatar-character",
    avatarPath: "/api/avatars/file/fixture.png?v=2",
    includeAvatarReference: true,
  };
  providerGate = undefined;
  await calls.startConversationCallCharacterVideoGeneration(avatarInput);
  const avatarIdle = (await settled(avatarInput)).clips.find((clip) => clip.kind === "idle");
  assert.equal(avatarIdle?.status, "ready");
  assert.deepEqual([...new Set(mediaReads)], ["/api/avatars/file/fixture.png"]);
  const { referenceImage } = requests.at(-1).request;
  assert.equal(referenceImage?.mimeType, "image/png");
  assert.equal(referenceImage?.url, "/api/avatars/file/fixture.png");
  // The clip is tied to the avatar's bytes, so a new avatar shows it as out of date.
  assert.ok(avatarIdle.url.includes(createHash("sha256").update(png).digest("hex")));
  console.log("Calls package files, avatar and SwarmUI character-clip regressions passed.");
} finally {
  stopMedia();
  stopFiles();
  unbind();
  hooks.deregister();
  delete globalThis.__callsJobFinished;
  delete globalThis.__afterManifestRead;
}
