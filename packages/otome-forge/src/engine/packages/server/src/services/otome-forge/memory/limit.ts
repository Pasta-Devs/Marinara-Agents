// Fit the actual, rendered story memory. A chapter can have a frozen timeline from a larger size,
// an unsummarized previous chapter and live memories that were each fitted independently.
import { estimateTextTokens as cost, sliceTextToTokenBudget as slice } from "@forge-kit/shared-token-estimator.mjs";
import { forgeMemoryContext, type ForgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import { MEMORY_TOKENS_DEFAULT } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import type { StoryContext } from "../story/canon.js";

type Detail = ForgeMemoryContext["details"][number];

export const renderMemory = ({ overview, details }: { overview: string; details: Detail[] }) =>
  [
    overview.trim() ? `# Canon to date\n${overview.trim()}` : "",
    ...[...details].reverse().map((item) => `# Recalled memory: ${item.title}\n${item.content.trim()}`),
  ]
    .filter(Boolean)
    .join("\n\n");

// These are live even when the chapter's shared part is frozen. Keep personal notes out of
// the saved context that another scene, with a different cast, might reuse.
export function withContinuity(context: StoryContext, details: Detail[], apart: boolean): StoryContext {
  if (!details.length) return context;
  const target = apart ? context.recalls : context;
  const updated = forgeMemoryContext(
    {
      overview: target?.overview,
      details: [...details, ...(target?.details ?? [])],
      maxContext: context.maxContext,
    },
    { prefix: target?.prefix, optional: [...(target?.optional ?? [])], fate: target?.fate, renderMemory },
  );
  return apart ? { ...context, recalls: updated } : { ...context, ...updated };
}

// Keep each scene with its own heading and audience. Slicing the whole prefix in one
// piece could attach the end of a private story to a different character's chapter.
function excerpt(text: string, room: number): string {
  if (cost(text) <= room) return text;
  const sections = text.split(
    /\n\n(?=# |\[(?:Chapter|Character Story|After chapter|Before chapter|Between chapters))/u,
  );
  const kept: string[] = [];
  for (const section of sections.reverse()) {
    if (kept.length) room -= cost("\n\n");
    if (room < 1) break;
    const size = cost(section);
    if (size <= room) {
      kept.unshift(section);
      room -= size;
      continue;
    }
    const heading = /^(?:# |\[)/u.test(section) ? section.split("\n", 1)[0]! : "";
    const headingSize = cost(heading);
    if (room < headingSize + 24) continue;
    const top = slice(section, Math.max(headingSize, Math.min(120, Math.floor(room / 3))));
    const marker = top.trimEnd() + "\n[…]\n";
    kept.unshift(marker + slice(section, room - cost(marker), true).trimStart());
    break;
  }
  return kept.join("\n\n");
}

const detailCost = (detail: Detail) => cost(renderMemory({ overview: "", details: [detail] }) + "\n\n");

// What was said before (evidence.ts) gives way line by line: a cut within an exchange could reverse a claim.
function wholeLines(detail: Detail, room: number): Detail {
  let kept = { ...detail, content: "" };
  for (const line of detail.content.split("\n")) {
    const next = { ...detail, content: kept.content ? kept.content + "\n" + line : line };
    if (detailCost(next) <= room) kept = next;
  }
  return kept;
}

function fit(source: ForgeMemoryContext, limit: number): ForgeMemoryContext {
  if (cost(source.text) <= limit) return source;
  const details: Detail[] = [];
  let left = limit - 8; // separators and the Canon to date heading
  const room = source.overview || source.prefix ? Math.floor(limit * 0.35) : left;
  let spent = 0;
  // Priority order is pins, arc recaps, then the most recent other memories. Keep whole entries.
  for (const whole of source.details) {
    const priority = whole.kind === "relationship" || whole.kind === "arcs";
    const open = (priority ? left : room) - spent;
    const detail = whole.kind === "evidence" ? wholeLines(whole, open) : whole;
    const size = detailCost(detail);
    if (!detail.content || size > open) continue;
    details.push(detail);
    spent += size;
  }
  left -= spent;
  const prefixRoom = Math.max(left - cost(source.overview), Math.min(cost(source.prefix), Math.floor(left / 5)));
  let prefix = source.prefix;
  let removed = 0;
  if (cost(prefix) > prefixRoom && source.optional.length) {
    // Drop optional blocks in the same order as the provider fitter, keeping its remaining
    // descriptors in sync so a smaller model can still shed more.
    let excess = cost(prefix) - prefixRoom;
    prefix += "\n\n";
    for (const block of source.optional) {
      if (excess <= 0 || prefix === block + "\n\n") break;
      removed++;
      const next = prefix.replace(block + "\n\n", "");
      if (prefix !== next) excess -= cost(block + "\n\n");
      prefix = next;
    }
    prefix = prefix.slice(0, -2);
  }
  const clipped = excerpt(prefix, prefixRoom);
  const optional =
    clipped === prefix ? source.optional.slice(removed) : clipped && source.optional.includes(prefix) ? [clipped] : [];
  const overview = excerpt(source.overview, left - cost(clipped));
  const fate = slice(source.fate, left - cost(clipped) - cost(overview));
  return forgeMemoryContext(
    { overview, details, maxContext: source.maxContext },
    { prefix: clipped, optional, fate, renderMemory },
  );
}

// The pool is one detail to the provider fitter. Keep that contract even if the player
// lowered the limit halfway through the chapter. Its content lists the oldest entry first.
function fitPool(pool: ForgeMemoryContext, room: number): ForgeMemoryContext | undefined {
  if (cost(pool.text) <= room) return pool;
  const group = pool.details[0];
  if (!group) return;
  const lines = group.content.split(/\n\n(?=# Recalled memory: )/u);
  const kept: string[] = [];
  let left = room - cost(group.title + "\n");
  for (const line of lines.reverse()) {
    const size = cost(line + "\n\n");
    if (size > left) continue;
    kept.push(line);
    left -= size;
  }
  if (kept.length)
    return forgeMemoryContext(
      {
        details: [{ ...group, content: kept.reverse().join("\n\n") }],
        maxContext: pool.maxContext,
      },
      { renderMemory: ({ details }) => details.map((d) => d.title + "\n" + d.content).join("\n\n") },
    );
}

export function fitStoryMemory(context: StoryContext, reserved = 0): StoryContext {
  // Budget for the surrounding prompt too. Group chat has the longest fixed wrappers
  // (WHAT EVERYONE KNOWS OF THE STORY and OLDER MEMORIES together take 68 tokens).
  const count = (part?: ForgeMemoryContext) => cost(part?.text ?? "");
  const total = (context.memoryTokens ?? MEMORY_TOKENS_DEFAULT) - reserved - 80;
  // Count each independently, including its heading, and allow for the two joins in the prompt.
  const { evidence: said } = context;
  if (count(context) + count(context.pool) + count(context.recalls) + count(said) + 2 <= total) return context;
  // What was said before is fitted first, to a quarter, so that it never takes the timeline's place.
  const evidence = said && fit(said, Math.floor(total / 4));
  const size = total - count(evidence);
  const pool = context.pool && fitPool(context.pool, Math.floor(size / 4));
  const room = size - count(pool) - 2;
  const recalls = context.recalls && fit(context.recalls, Math.max(Math.floor(size / 5), room - count(context)));
  const main = fit(context, room - count(recalls));
  return { ...context, ...main, pool, recalls, evidence };
}

// Earlier scenes in this chapter are sent as separate messages. Fit them after
// restoring any frozen context, without shortening the chapter's saved copy.
export function fitChapterMemory(context: StoryContext, scenes: readonly string[], memoryTokens: number) {
  const limit = Math.min(context.memoryTokens ?? memoryTokens, memoryTokens);
  const other =
    cost(context.text) +
    cost(context.pool?.text ?? "") +
    cost(context.recalls?.text ?? "") +
    cost(context.evidence?.text ?? "");
  // Keep up to a third for the timeline and live notes even in a very long chapter.
  // Allow for the chapter heading, scene separators and the memory wrappers.
  let room = limit - Math.min(other, Math.floor(limit / 3)) - 100;
  const kept: string[] = [];
  for (let i = scenes.length - 1; i >= 0; i--) {
    const scene = scenes[i]!.trim();
    if (!scene) continue;
    const size = cost(scene) + 1;
    if (size > room) {
      if (room > 8) kept.push("[…]\n" + slice(scene, room - 4, true));
      break;
    }
    kept.push(scene);
    room -= size;
  }
  const storySoFar = kept.reverse();
  const reserved = storySoFar.length ? cost("The chapter so far:\n" + storySoFar.join("\n\n")) : 0;
  const memory = fitStoryMemory({ ...context, memoryTokens: limit }, reserved);
  return { memory, storySoFar };
}
