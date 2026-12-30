import type { ChatMessage } from "../../../services/llm/base-provider.js";

/** A stretch of data inside a message. `keepEnd`: it runs oldest to newest, so the start gives way. */
type SlpDataPart = { start: number; text: string; keepEnd?: boolean };

/** Kept beside the messages, so nothing extra is sent, stored or logged with them. */
const dataParts = new WeakMap<ChatMessage, SlpDataPart[]>();

// The Engine's own margin and per-message costs, so a prompt fitted here is not cut again there.
const WINDOW_MARGIN_TOKENS = 500;
const WINDOW_MARGIN_RATIO = 0.02;
const MESSAGE_TOKENS = 6;
const IMAGE_TOKENS = 256;
const ESTIMATE_SLACK_TOKENS = 64;
/** A shorter text frees nothing worth a mark. */
const DATA_PART_MIN = 80;
/** No line break: the text around it can be a JSON string, which must stay valid. */
const GAP = " […] ";
/** A cut moves back to the start of a JSON escape; `\u0007` is the longest. */
const ESCAPE_LENGTH = 6;
/** Chinese, Japanese and Korean characters cost more tokens than Latin letters. */
const WIDE = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7ff\uf900-\ufaff]/gu;

const estimate = (text: string) => Math.ceil(text.length / 4 + (text.match(WIDE)?.length ?? 0) * 0.42);

/**
 * Mark texts that are data inside messages that also hold instructions, so a small window shortens only
 * them. Texts are found as written or as a JSON string; a message without them stays as it is.
 */
export function slpMarkData<M extends readonly ChatMessage[]>(
  messages: M,
  texts: readonly (string | null | undefined)[],
  keepEnd = false,
): M {
  const data = texts.map((text) => text?.trim() ?? "").filter((text) => text.length >= DATA_PART_MIN);
  for (const message of messages) {
    const parts: SlpDataPart[] = [];
    for (const text of data) {
      for (const form of new Set([text, JSON.stringify(text).slice(1, -1)])) {
        let start = message.content.indexOf(form);
        while (
          start >= 0 &&
          parts.some((part) => start < part.start + part.text.length && part.start < start + form.length)
        )
          start = message.content.indexOf(form, start + 1);
        if (start < 0) continue;
        parts.push({ start, text: form, keepEnd });
        break;
      }
    }
    if (parts.length)
      dataParts.set(
        message,
        parts.sort((a, b) => a.start - b.start),
      );
  }
  return messages;
}

/** The size the largest texts are cut to, so together they stay within `budget` and small ones stay whole. */
function commonSize(sizes: number[], budget: number): number {
  const ascending = [...sizes].sort((a, b) => a - b);
  let left = budget;
  for (const [index, size] of ascending.entries()) {
    const share = Math.floor(left / (ascending.length - index));
    if (size > share) return share;
    left -= size;
  }
  return Infinity;
}

/** The last place up to `at` that is not inside a surrogate pair or a JSON escape. */
function cutBefore(text: string, at: number): number {
  if (/[\ud800-\udbff]/.test(text.charAt(at - 1))) return at - 1;
  const slash = text.lastIndexOf("\\", at - 1);
  if (slash < 0 || !/^\\(?:u[\da-f]{0,3})?$/i.test(text.slice(slash, at))) return at;
  // `\\` is one escaped backslash, so only an odd run leaves one open.
  let run = slash;
  while (text[run - 1] === "\\") run -= 1;
  return (slash - run) % 2 ? at : slash;
}

function shorten(text: string, size: number, keepEnd?: boolean): string {
  const cost = estimate(text);
  if (cost <= size) return text;
  const keep = Math.max(0, Math.floor((text.length * size) / cost) - GAP.length - ESCAPE_LENGTH);
  const headLength = keepEnd ? 0 : Math.ceil(keep * 0.65);
  const head = text.slice(0, cutBefore(text, headLength));
  const tail = text.slice(cutBefore(text, text.length - (keep - headLength)));
  return `${head}${GAP}${tail}`;
}

/**
 * Fit a prompt to the connection's window by shortening its data, never its instructions.
 *
 * The Engine fits too, but a one-off prompt has no chat history to drop, so it cuts the largest
 * system message from its end: the output rules went first. Here the longest marked texts give way,
 * then, when that is not enough, the middle of the longest messages that are not system messages.
 */
export function slpFitPrompt(
  messages: readonly ChatMessage[],
  options: { maxTokens?: number; responseFormat?: unknown },
  maxContext: number | null | undefined,
): readonly ChatMessage[] {
  if (!maxContext) return messages;
  const usable =
    maxContext -
    Math.max(WINDOW_MARGIN_TOKENS, Math.ceil(maxContext * WINDOW_MARGIN_RATIO)) -
    (options.responseFormat ? estimate(JSON.stringify(options.responseFormat)) : 0);
  // The reply keeps up to a quarter of the window; the Engine gives the prompt the rest of a larger reply limit.
  const room = usable - Math.min(options.maxTokens ?? 0, Math.floor(usable / 4)) - ESTIMATE_SLACK_TOKENS;
  const total = messages.reduce(
    (sum, message) =>
      sum + MESSAGE_TOKENS + estimate(message.content ?? "") + (message.images?.length ?? 0) * IMAGE_TOKENS,
    0,
  );
  if (total <= room) return messages;

  const marked = messages.map((message) =>
    (dataParts.get(message) ?? []).filter((part) => message.content.startsWith(part.text, part.start)),
  );
  for (const wholeMessages of [false, true]) {
    const parts = messages.map((message, index) =>
      message.role === "system" || (!wholeMessages && marked[index]!.length)
        ? marked[index]!
        : [{ start: 0, text: message.content ?? "" } as SlpDataPart],
    );
    const sizes = parts.flat().map((part) => estimate(part.text));
    const budget = room - (total - sizes.reduce((sum, size) => sum + size, 0));
    if (budget <= 0) continue;
    const size = commonSize(sizes, budget);
    return messages.map((message, index) => {
      let content = message.content;
      // From the last part to the first, so the earlier positions stay right.
      for (const part of [...parts[index]!].reverse())
        content = `${content.slice(0, part.start)}${shorten(part.text, size, part.keepEnd)}${content.slice(part.start + part.text.length)}`;
      return { ...message, content };
    });
  }
  return messages;
}

/** The arguments of one `chatComplete`, fitted to the window of the provider that gets them. */
export function slpFitCall<A extends unknown[] | []>(provider: object, args: A): A {
  const [messages, options] = args;
  if (!Array.isArray(messages)) return args;
  const { maxContextValue } = provider as { maxContextValue?: number | null };
  return [slpFitPrompt(messages, options ?? {}, maxContextValue), ...args.slice(1)] as unknown as A;
}
