import { getPackagePersistence, logger } from "../package-runtime.js";

type StoredMessage = Awaited<ReturnType<ReturnType<typeof getPackagePersistence>["listMessages"]>>[number];
type RecalledMessage = { role: string; content: string };

// The record is a diagnostic, so it may hold a reply back for this long and no longer.
const LOOKUP_LIMIT_MS = 500;

// Engine collapses blank lines while it builds the prompt, so both sides are compared that way.
const plainText = (value: unknown) =>
  typeof value === "string" ? value.replace(/\n([ \t]*\n){2,}/g, "\n\n").trim() : "";

// What Engine puts around a message's text in conversations and group chats: the day it opens or closes, its
// time and who is speaking. Anything else around the text means it may be another message.
const dayOpening = /^(?:<date="[^"\n]*">|(?:## )?Date: [^\n]*)\n/;
const dayClosing = /\n<\/date>$/;
const turnOpening = /^(?:\[(?:\d{2}\.\d{2} )?\d{2}:\d{2}\] )?(?:[^\n:]{1,200}: )?$/;
const TURN_OPENING_LENGTH = 220;

/** `prompts` are the texts one turn can stand for, `stored` a trimmed message. */
function isPromptTextOf(prompts: readonly string[], stored: string) {
  // The reply waits while a long chat is compared, so only a message with a fitting last line is read in full.
  const lastLine = stored.slice(stored.lastIndexOf("\n") + 1);
  if (!prompts.some((prompt) => prompt.endsWith(lastLine))) return false;
  const text = plainText(stored);
  return prompts.some((prompt) => {
    const opening = prompt.length - text.length;
    return (
      opening >= 0 &&
      opening <= TURN_OPENING_LENGTH &&
      prompt.endsWith(text) &&
      turnOpening.test(prompt.slice(0, opening))
    );
  });
}

function hiddenFlags(extra: unknown) {
  type Flags = { hiddenFromAI?: unknown; hiddenFromAICharacterIds?: unknown } | null;
  if (typeof extra === "string" && !extra.includes("hiddenFromAI")) return null;
  try {
    return (typeof extra === "string" ? JSON.parse(extra) : extra) as Flags;
  } catch {
    return null;
  }
}

/**
 * The stored message a recall's newest message is, or undefined when that is not certain: Engine hands recall the
 * prompt's text without ids, and macros, regex scripts or attachments can change that text. The chat's last message
 * is named by its text alone; an older one, or one of several with the same text, also has to follow the same
 * earlier messages.
 */
export function recalledMessageId(recalled: readonly RecalledMessage[], stored: readonly StoredMessage[]) {
  const turns = recalled.flatMap(({ role, content }) => {
    const text = plainText(content);
    return text ? [{ role, texts: [text, text.replace(dayOpening, "").replace(dayClosing, "")] }] : [];
  });
  const rows = stored.flatMap((message) => {
    // `agentContent` is the text agents read when it differs, for example with a private whisper in it.
    const texts = [message.agentContent, message.content].flatMap((text) => text?.trim() || []);
    const hidden = hiddenFlags(message.extra);
    if (!texts.length || hidden?.hiddenFromAI === true) return [];
    // Engine can leave such a row out of one character's prompt, so nothing is certain across it.
    const forSome = hidden?.hiddenFromAICharacterIds;
    const partly = Array.isArray(forSome) && forSome.length > 0;
    return [{ id: message.id, role: message.role === "narrator" ? "system" : message.role, texts, partly }];
  });
  const matches = (turn: (typeof turns)[number], row: (typeof rows)[number] | undefined) =>
    row !== undefined && row.role === turn.role && row.texts.some((text) => isPromptTextOf(turn.texts, text));
  const newest = turns.at(-1);
  if (!newest) return undefined;
  let candidates = rows.flatMap((row, index) => (matches(newest, row) ? [index] : []));
  if (candidates.length === 1 && candidates[0] === rows.length - 1) return rows.at(-1)!.id;
  if (rows.some((row) => row.partly)) return undefined;
  // A long chat of repeated messages makes this quadratic, and no timer can interrupt it.
  const deadline = Date.now() + LOOKUP_LIMIT_MS / 5;
  for (let back = 1; candidates.length > 0; back += 1) {
    const turn = turns.at(-1 - back);
    if (!turn || Date.now() > deadline) return undefined;
    candidates = candidates.filter((index) => matches(turn, rows[index - back]));
    if (candidates.length === 1) return rows[candidates[0]!]!.id;
  }
  return undefined;
}

/** `recalledMessageId` for a chat in storage. A failed or slow read leaves the message out and never fails the reply. */
export async function findRecalledMessageId(
  chatId: string,
  recalled: readonly RecalledMessage[],
  limitMs = LOOKUP_LIMIT_MS,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const stored = await Promise.race([
      getPackagePersistence().listMessages(chatId),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), limitMs);
      }),
    ]);
    return stored ? recalledMessageId(recalled, stored) : undefined;
  } catch (error) {
    logger.warn(error, "[ltm] Could not look up the message a recall answered in chat %s", chatId);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
