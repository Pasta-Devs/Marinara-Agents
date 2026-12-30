// Makes room in a prompt on a small model. The Engine shortens the longest system message before the text of the last
// one, so a package shortens the text it added itself and its instructions stay whole. Imports nothing, so any bundle
// can carry it.

type Part = string | readonly unknown[];

/** The parts of an Engine language model this reads (`CapabilityResolvedLanguageModel`, structurally). */
interface FittingModel<M> {
  maxContext?: number | null;
  fitContext(messages: M[], options: { maxTokens: number }): { trimmed: boolean; maxTokens?: number };
}

/** `length` of a part from one side, never with half of a character that takes two places in a text (an emoji). */
export function cut(whole: Part, length: number, keep: "start" | "end") {
  const kept = keep === "start" ? whole.slice(0, length) : whole.slice(whole.length - length);
  if (typeof kept !== "string" || length >= whole.length) return kept;
  return kept.replace(keep === "start" ? /[\uD800-\uDBFF]$/ : /^[\uDC00-\uDFFF]/, "");
}

/**
 * `parts` (texts, or lists of them) as long as they can be: whole when `fits` accepts them, else shortened as little as
 * possible, the first one first and the next only once that one is gone. `keep` is the side of a part that stays.
 */
export function shortenToFit<P extends readonly Part[]>(
  parts: P,
  fits: (parts: P) => boolean,
  keep: "start" | "end" = "start",
): P {
  const fitted: Part[] = [...parts];
  for (const [index, whole] of parts.entries()) {
    const fitsAt = (length: number) => {
      fitted[index] = cut(whole, length, keep);
      return fits(fitted as unknown as P);
    };
    if (fitsAt(whole.length)) break;
    let [shorter, tooLong] = [0, whole.length];
    while (tooLong - shorter > 1) {
      const middle = Math.floor((shorter + tooLong) / 2);
      if (fitsAt(middle)) shorter = middle;
      else tooLong = middle;
    }
    if (fitsAt(shorter)) break;
  }
  return fitted as unknown as P;
}

/**
 * The `parts` with which the messages `write` makes fit `model` whole. The reply gives way before they do, down to half
 * of the window; where the rest of the prompt leaves less than that, the reply and the parts share what is left.
 */
export function partsThatFit<M, P extends readonly Part[]>(
  model: FittingModel<M>,
  maxTokens: number,
  parts: P,
  write: (parts: P) => M[],
  keep: "start" | "end" = "start",
): P {
  if (!model.maxContext) return parts;
  const replyWith = (tried: P) => {
    const { trimmed, maxTokens: reply = maxTokens } = model.fitContext(write(tried), { maxTokens });
    return trimmed ? 0 : reply;
  };
  const without = replyWith(parts.map((part) => part.slice(0, 0)) as unknown as P);
  const half = Math.min(maxTokens, Math.floor(model.maxContext / 2));
  const least = without >= half ? half : Math.max(1, Math.floor(without / 2));
  return shortenToFit(parts, (tried) => replyWith(tried) >= least, keep);
}

/**
 * The texts of `lists` with which the messages `write` makes fit `model`: whole when they can be, else the longest
 * texts of a list end sooner, all at the same length, the first list before the next. So none is left out for another.
 */
export function textsThatFit<M>(
  model: FittingModel<M>,
  maxTokens: number,
  lists: readonly string[][],
  write: (lists: string[][]) => M[],
): string[][] {
  const endAt = (lengths: readonly string[]) =>
    lists.map((texts, index) => texts.map((text) => cut(text, lengths[index]!.length, "start") as string));
  const longest = lists.map((texts) => texts.reduce((most, text) => (text.length > most.length ? text : most), ""));
  return endAt(partsThatFit(model, maxTokens, longest, (lengths) => write(endAt(lengths))));
}
