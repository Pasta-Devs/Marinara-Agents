// The combat voice file route hands a saved clip to the Engine's api.files.serve, which owns ranges, HEAD and file
// handles. The package decides which names reach it: a world digest, a clip digest with an audio extension, and a
// file inside the clip size limits.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createForgeCombatVoices } from "../packages/gacha-forge/src/combat-voices-server.mjs";
import { createPackageFiles, packageFilesRoot } from "./fixtures/package-files.mjs";

const root = await mkdtemp(join(tmpdir(), "forge-voice-file-"));
const world = "a".repeat(64);
const filename = `${"b".repeat(64)}.wav`;
const folder = join(packageFilesRoot(root), "combat-voices", world);
const bytes = Buffer.from("RIFF0000WAVEfixture");
const files = createPackageFiles(root);
const served = [];
const manager = createForgeCombatVoices({
  files: { ...files, serve: (...args) => (served.push(args), files.serve(...args)) },
});
const request = (method = "GET") =>
  new Request(`http://localhost/api/gacha-forge/combat-voices/file/${world}/${filename}`, { method });

try {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, filename), bytes);
  const get = await manager.serve(request(), { world, filename });
  assert.equal(get.status, 200);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), bytes);
  assert.equal(served.length, 1);
  assert.equal(served[0][0], `combat-voices/${world}/${filename}`);
  assert.deepEqual(served[0][2], { contentType: "audio/wav", cacheControl: "private, max-age=31536000, immutable" });
  process.stdout.write("ok 1 - a saved clip is served from its world's folder with its audio type and cache header\n");

  const head = await manager.serve(request("HEAD"), { world, filename });
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(served[1][1].method, "HEAD");
  process.stdout.write("ok 2 - HEAD reaches the Engine's serve, which answers without a body\n");

  const small = `${"c".repeat(64)}.ogg`;
  const large = `${"d".repeat(64)}.mp3`;
  await writeFile(join(folder, small), "OggS");
  await writeFile(join(folder, large), Buffer.alloc(512 * 1024 + 1));
  for (const params of [
    { world: "..", filename },
    { world, filename: `${"b".repeat(64)}.exe` },
    { world, filename: `${"e".repeat(64)}.wav` },
    { world, filename: small },
    { world, filename: large },
    {},
  ])
    assert.equal((await manager.serve(request(), params)).status, 404, JSON.stringify(params));
  manager.dispose();
  assert.equal((await manager.serve(request(), { world, filename })).status, 404);
  assert.equal(served.length, 2, "a refused name, a missing clip or a clip out of bounds never reaches serve");
  process.stdout.write("ok 3 - other names, missing clips, clips out of bounds and a disposed manager answer 404\n");
} finally {
  await rm(root, { recursive: true, force: true });
}
