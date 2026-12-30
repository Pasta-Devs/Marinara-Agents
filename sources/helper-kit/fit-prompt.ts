// Makes room in a prompt on a small model. The Engine shortens the longest system message before the text of the last
// one, so a package shortens the text it added itself and its instructions stay whole. Imports nothing, so any bundle
// can carry it.

type Part = string | readonly unknown[];

/** The parts of an Engine language model this reads (`CapabilityResolvedLanguageModel`, structurally). */
interface FittingModel<M> {
  maxContext?: number | null;
  fitContext(messages: M[], options: { maxTokens: number }): { trimmed: boolean; maxTokens?: number };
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
      fitted[index] = keep === "start" ? whole.slice(0, length) : whole.slice(whole.length - length);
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
 * of the window, and further only when the rest of the prompt leaves no room for that.
 */
export function partsThatFit<M, P extends readonly Part[]>(
  model: FittingModel<M>,
  maxTokens: number,
  parts: P,
  write: (parts: P) => M[],
  keep: "start" | "end" = "start",
): P {
  const fitsWithReply = (least: number) => (tried: P) => {
    const { trimmed, maxTokens: reply = maxTokens } = model.fitContext(write(tried), { maxTokens });
    return !trimmed && reply >= least;
  };
  const fits = fitsWithReply(model.maxContext ? Math.min(maxTokens, Math.floor(model.maxContext / 2)) : maxTokens);
  const fitted = shortenToFit(parts, fits, keep);
  return fits(fitted) ? fitted : shortenToFit(parts, fitsWithReply(0), keep);
}
