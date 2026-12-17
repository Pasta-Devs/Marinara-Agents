import { basename } from "node:path";
import { getLongTermMemoryDirectories, safeJoin } from "../persistence/paths.js";
import { movePath, readFolder, readText } from "../persistence/package-files.js";

function isCapturedTurnSource(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const note = value as Record<string, unknown>;
  return (
    (typeof note.id === "string" && note.id.startsWith("source_turn_")) ||
    (Array.isArray(note.tags) && note.tags.includes("captured_turn"))
  );
}

export async function quarantineLegacyCapturedTurnSources(root: string) {
  const sources = safeJoin(getLongTermMemoryDirectories(root).vault, "sources");
  const quarantine = safeJoin(root, `quarantine/legacy-captured-turns-${Date.now()}-${globalThis.crypto.randomUUID()}`);
  let moved = 0;
  for (const entry of await readFolder(sources)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const path = safeJoin(sources, entry.name);
    let value: unknown;
    try {
      value = JSON.parse(await readText(path));
    } catch {
      continue;
    }
    if (!isCapturedTurnSource(value)) continue;
    await movePath(path, safeJoin(quarantine, basename(path)));
    moved += 1;
  }
  return moved;
}
