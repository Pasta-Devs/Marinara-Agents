import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PROFESSOR_MARI_CHARACTER_ID } from "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/sources/interop.ts";
import { runWithSafeCleanup } from "./regression-helpers.ts";

// Long-Term Memory reads these Engine-owned chat metadata fields and the built-in assistant id directly.
// The list is documented in packages/long-term-memory/docs/ARCHITECTURE.md (Boundaries); keep both in step.
const chatMetadataFields = [
  "daySummaries",
  "weekSummaries",
  "summaryEntries",
  "summary",
  "gamePreviousSessionSummaries",
];

const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));

// The clock isn't declared on ChatMetadata. Check what the Engine actually saves after a Game turn.
async function assertGameClock() {
  const dataDir = mkdtempSync(join(tmpdir(), "marinara-ltm-clock-"));
  const cleanup: Array<() => unknown> = [() => rmSync(dataDir, { recursive: true, force: true })];
  await runWithSafeCleanup(
    "LTM Game clock",
    async () => {
      process.env.DATA_DIR = dataDir;
      process.env.FILE_STORAGE_DIR = join(dataDir, "storage");
      process.env.MARINARA_ENV_FILE = join(dataDir, ".env");
      process.env.MARINARA_LITE = "true";
      process.env.LOG_LEVEL = "silent";
      process.env.NODE_ENV = "test";
      const serverRoot = join(engineRoot, "packages/server");
      const engine = (path: string) => import(pathToFileURL(join(serverRoot, "src", path)).href);
      const { getDB, closeDB } = await engine("db/connection.ts");
      cleanup.unshift(closeDB);
      const app = createRequire(join(serverRoot, "package.json"))("fastify")();
      cleanup.unshift(() => app.close());
      const { gameRoutes } = await engine("routes/game.routes.ts");
      const { createChatsStorage } = await engine("services/storage/chats.storage.ts");
      const db = await getDB();
      app.decorate("db", db);
      await app.register(gameRoutes, { prefix: "/api/game" });
      const chats = createChatsStorage(db);
      const chat = await chats.create({ name: "Clock", mode: "game", characterIds: [] });
      await chats.patchMetadata(chat.id, { gameTime: { day: 2, hour: 23, minute: 55 } });
      const advanced = await app.inject({
        method: "POST",
        url: "/api/game/time/advance",
        payload: { chatId: chat.id, minutes: 17 },
      });
      assert.equal(advanced.statusCode, 200, advanced.body);
      const saved = await chats.getById(chat.id);
      const clock = JSON.parse(saved.metadata).gameTime;
      const { time } = advanced.json();
      for (const [field, expected] of Object.entries({ day: 3, hour: 0, minute: 12 })) {
        assert.ok(Number.isInteger(clock?.[field]), `Game chat metadata must store gameTime.${field}`);
        assert.equal(clock[field], expected, `gameTime.${field} after 17 minutes across midnight`);
        assert.equal(clock[field], time[field]);
      }
    },
    cleanup,
  );
}

async function main() {
  const defaults = await import(pathToFileURL(join(engineRoot, "packages/shared/src/constants/defaults.ts")).href);
  assert.equal(
    PROFESSOR_MARI_CHARACTER_ID,
    defaults.PROFESSOR_MARI_ID,
    "the Engine's built-in assistant id changed; Long-Term Memory would list the assistant as a source and place",
  );

  // The summary fields exist only as TypeScript types, so read the ChatMetadata declaration itself.
  const chatTypes = readFileSync(join(engineRoot, "packages/shared/src/types/chat.ts"), "utf8");
  const declaration = /^export interface ChatMetadata \{\n([\s\S]*?)^\}/mu.exec(chatTypes)?.[1];
  assert.ok(declaration, "ChatMetadata is no longer declared in packages/shared/src/types/chat.ts");
  const missing = chatMetadataFields.filter((field) => !new RegExp(`^ {2}${field}\\??:`, "mu").test(declaration));
  assert.deepEqual(
    missing,
    [],
    `the Engine's ChatMetadata no longer declares ${missing.join(", ")}; Sources would stop finding those summaries`,
  );

  await assertGameClock();
  console.log(
    `Long-Term Memory Engine fields ok: ${chatMetadataFields.length} chat fields, the game clock and the assistant id`,
  );
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
});
