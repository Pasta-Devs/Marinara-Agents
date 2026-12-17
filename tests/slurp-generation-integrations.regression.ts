import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

const build = read("scripts/build-feature-packages.mjs");
const entry = read("packages/slurp2/src/engine/packages/server/src/slp/slp-server-entry.ts");
const host = read("packages/slurp2/src/engine/packages/server/src/slp/base/host/slp-generation-integrations.ts");
const post = read("packages/slurp2/src/engine/packages/server/src/slp/features/feed/slp-generation-service.ts");
const images = read("packages/slurp2/src/engine/packages/server/src/slp/features/media/slp-images-service.ts");

assert.match(build, /capabilityApi: \{ major: 1, minor: 66 \}/u);
assert.match(entry, /if \(!integrations\)/u);
assert.match(entry, /setSlurpGenerationIntegrations\(integrations\)/u);
assert.match(host, /host\?\.llm\.createProvider/u);
assert.match(host, /host\?\.llm\.withFallback/u);
assert.match(host, /admissionMode: input\.admissionMode/u);
assert.match(host, /host\?\.images\.generate/u);
assert.match(post, /createSlurpPostProvider/u);
assert.match(images, /generateSlurpImageWithHost/u);
// Since 0.6.0 a picture is held until its rows are stored, then written into Slurp's own folder.
assert.match(images, /stageSlurpMedia\(/u);

console.log("slurp generation integrations regression passed");
