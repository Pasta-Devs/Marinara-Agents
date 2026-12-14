import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = join(root, "sources/engine");
const callsEngine = join(root, "packages/conversation-calls/src/engine");
const runtimeOverlay = join(root, "sources/host-runtime-overlay");
// The Calls server build stacks its own files and the host runtime overlay over sources/engine.
const stack = [callsEngine, runtimeOverlay, engine];
const server = join(engine, "packages/server/src");
const serviceUrl = pathToFileURL(
  join(callsEngine, "packages/server/src/services/conversation/call-character-videos.service.ts"),
).href;
const fsGate = join(server, "services/conversation/__fs-promises-gate.js");
const storage = await mkdtemp(join(tmpdir(), "calls-swarm-"));
const requests = [];
const mp4 = Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex");
let providerGate;
let atProvider;

// Keep the Calls disk/job lifecycle; the Engine's video service (api.runtime.integrations.videos), storage paths and
// prompt overrides are fixture boundaries.
const mocks = new Map([
  [join(server, "utils/data-dir.js"), `export const DATA_DIR = ${JSON.stringify(storage)};`],
  [join(server, "utils/id-generator.js"), 'export { randomUUID as newId } from "node:crypto";'],
  [
    join(server, "utils/security.js"),
    `
    import { resolve, relative } from "node:path";
    export function assertInsideDir(root, path) { const target = resolve(path); if (relative(root, target).startsWith("..")) throw Error("Unsafe path"); return target; }
    export function isAllowedImageBuffer(){ throw Error("Unexpected avatar decoding"); }
  `,
  ],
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
  // The service's own fs: a test can hold one manifest read open after its data was read.
  [
    fsGate,
    `
    import * as fs from "node:fs/promises";
    export * from "node:fs/promises";
    export async function readFile(path, ...rest) {
      const data = await fs.readFile(path, ...rest);
      const hook = globalThis.__afterManifestRead;
      if (hook && String(path).endsWith("manifest.json")) { globalThis.__afterManifestRead = undefined; await hook(); }
      return data;
    }
  `,
  ],
]);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "node:fs/promises" && context.parentURL === serviceUrl) {
      return { url: pathToFileURL(fsGate).href, shortCircuit: true };
    }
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
try {
  const calls = await import(serviceUrl);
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
  let manifest;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    manifest = await calls.getConversationCallCharacterVideoManifest(input);
    if (!manifest.generating) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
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
  const file = calls.getConversationCallCharacterVideoFile(input.characterId, "idle");
  assert.deepEqual(await readFile(file), mp4);
  console.log("Calls SwarmUI character-clip regressions passed.");
} finally {
  unbind();
  hooks.deregister();
  delete globalThis.__callsJobFinished;
  delete globalThis.__afterManifestRead;
  await rm(storage, { recursive: true, force: true });
}
