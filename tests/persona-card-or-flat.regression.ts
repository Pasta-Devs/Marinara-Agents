// Memory Nag and Long-Term Memory read a persona's `name` (and Long-Term Memory its `comment`) from
// api.runtime.resources.listPersonas(). Engines before Pasta-Devs/Marinara-Engine#10015's D2 hand `data` as the flat
// persona row; from D2 on it is the character card, with `comment` on the record. Both packages read these through
// code that already accepts both shapes, so they needed no change (Pasta-Devs/Marinara-Agents#2554). This pins it.
// Run: npx tsx tests/persona-card-or-flat.regression.ts
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadTrustedLtmSubjectCatalog } from "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/identity/subject-catalog.ts";
import { configurePackageRuntime } from "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts";
import { configureMemoryNagRuntime } from "../packages/memory-nag/src/engine/packages/server/src/services/memory-nag/package-runtime.ts";
import { contributeMemoryNags } from "../packages/memory-nag/src/engine/packages/server/src/services/memory-nag/prompt-context.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";

const flat = { id: "persona-flat", data: { id: "persona-flat", name: "Ines Flat", comment: "flat row", tags: "[]" } };
const card = {
  id: "persona-card",
  data: JSON.stringify({ name: "Ines Card", tags: [], extensions: { backstory: "Lighthouse." } }),
  comment: "card record",
  avatarPath: null,
};
const records = [flat, card];
const listPersonas = async (ids?: string[]) => records.filter((record) => !ids || ids.includes(record.id));
const silent = { debug() {}, info() {}, warn() {}, error() {} };

async function main() {
  // --- Memory Nag: {{user}} is the persona's name -----------------------------------------------------------------
  const vault = {
    chatId: "chat-1",
    memories: [
      { id: "m1", text: "A promise.", characterIds: ["c1"], status: "active", createdAt: "2026-12-01T00:00:00Z" },
    ],
    participants: [{ id: "c1", name: "Kai", current: true }],
    lastRecall: {
      nags: ["{{user}} promised {{char}} a lantern."],
      memoryIds: ["m1"],
      createdAt: "2026-12-01T00:00:00Z",
    },
  };
  const releaseNag = configureMemoryNagRuntime({
    logger: silent,
    resources: { listCharacters: async () => [{ id: "c1", data: { name: "Kai" }, comment: "" }], listPersonas },
    persistence: { documents: { getById: async () => ({ data: vault }) } },
  } as never);
  try {
    for (const [personaId, name] of [
      ["persona-flat", "Ines Flat"],
      ["persona-card", "Ines Card"],
    ]) {
      const context = await contributeMemoryNags({
        chatId: "chat-1",
        chatMeta: { enableAgents: true, activeAgentIds: ["memory-nag"] },
        mode: "roleplay",
        personaId,
        placedAgentTypes: ["memory-nag"],
      });
      assert.equal(context, `- ${name} promised Kai a lantern.`, `Memory Nag names the ${personaId} persona`);
    }
  } finally {
    releaseNag();
  }

  // --- Long-Term Memory: the persona roster reads the name of both shapes -------------------------------------------
  const dataDir = await mkdtemp(join(tmpdir(), "marinara-persona-card-or-flat-"));
  const releaseLtm = configurePackageRuntime({
    isDebugAgentsEnabled: () => false,
    logger: silent,
    ...ltmTestRuntime(dataDir),
    resources: { listCharacters: async () => [], listPersonas, listLorebooks: async () => [] },
    persistence: { getChat: async () => null, listChats: async () => [], updateChatMetadata: async () => {} },
  } as never);
  try {
    const catalog = await loadTrustedLtmSubjectCatalog(
      { personaIds: ["persona-flat", "persona-card"] },
      join(dataDir, "long-term-memory"),
      [],
    );
    const names = JSON.stringify(catalog);
    assert.ok(names.includes("Ines Flat"), "the flat persona joins the roster");
    assert.ok(names.includes("Ines Card"), "the card persona joins the roster");
  } finally {
    releaseLtm();
    await rm(dataDir, { recursive: true, force: true });
  }

  console.log("persona card-or-flat regression passed: Memory Nag and Long-Term Memory read both shapes.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
