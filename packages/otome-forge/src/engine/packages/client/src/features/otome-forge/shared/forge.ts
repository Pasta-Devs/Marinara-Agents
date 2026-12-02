// ──────────────────────────────────────────────
// Otome Forge: what each forge step waits for, shared by the server's forge job and the client's polling
// ──────────────────────────────────────────────
import type { ForgeStatus } from "./api-types";

/** #2570: the step that writes the protagonist's bible. Not `bible:player`: a `bible:` id names a love interest. */
export const PLAYER_BIBLE_STEP = "player-bible";

/**
 * The step a forge step waits for, or null for none. In a world that writes the protagonist's bible (#2570: `forge`
 * has the `player-bible` step) that step comes first: the world plan and the protagonist's paint wait for it. In a
 * world from before it (or with no `forge` given) the world plan waits for nothing and the protagonist's paint for the
 * world plan, as they always did. Every love interest's bible waits for the world plan, and his paint for his bible.
 */
export function forgePrerequisite(stepId: string, forge?: Pick<ForgeStatus, "steps">): string | null {
  const playerBible = !!forge?.steps.some((step) => step.id === PLAYER_BIBLE_STEP);
  if (stepId === PLAYER_BIBLE_STEP) return null;
  if (stepId === "world-plan") return playerBible ? PLAYER_BIBLE_STEP : null;
  if (stepId === "paint:player") return playerBible ? PLAYER_BIBLE_STEP : "world-plan";
  if (stepId.startsWith("bible:")) return "world-plan";
  return stepId.startsWith("paint:") ? `bible:${stepId.slice("paint:".length)}` : null;
}

/**
 * True while some step can still move without the player, so the view keeps polling: one is running, or pending with
 * no failed step before it. A step held back by a failure waits for that step's Retry, whose answer patches the view
 * (and polling starts again).
 */
export function forgeIsWorking(forge: ForgeStatus): boolean {
  const states = new Map(forge.steps.map((step) => [step.id, step.state]));
  const blocked = (id: string) => {
    for (let before = forgePrerequisite(id, forge); before; before = forgePrerequisite(before, forge)) {
      if (states.get(before) === "failed") return true;
    }
    return false;
  };
  return forge.steps.some((step) => step.state === "running" || (step.state === "pending" && !blocked(step.id)));
}
