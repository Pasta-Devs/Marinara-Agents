/**
 * The words Deep details' builders share. The builders are pure: the view hands in Slurp's `t`,
 * and every label is a locale key with its English.
 */

/** Slurp's `t`, handed in by the view so the Deep details builders stay pure. */
export type SlpLocalize = (key: string, options?: Record<string, unknown>) => string;
/** A locale key and its English. */
export type SlpLabel = readonly [key: string, english: string];

/** One interface string, with the values it names. */
export const slpSay = (t: SlpLocalize, key: string, defaultValue: string, values?: Record<string, unknown>) =>
  t(key, { defaultValue, ...values });

/** A stored value's words. Records are read back unchecked, so a value outside the table shows as `fallback`. */
export const slpWord = <F>(t: SlpLocalize, entry: SlpLabel | undefined, fallback: F) =>
  entry ? slpSay(t, entry[0], entry[1]) : fallback;

export const notRecorded = (t: SlpLocalize) => slpSay(t, "ui.slurp.deepDetails.status.missing", "Not recorded");

export const clip = (text: string | null | undefined, length = 90) => {
  const value = text?.trim().replace(/\s+/gu, " ");
  if (!value) return null;
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
};

export const str = (value: unknown) => (typeof value === "string" && value ? value : null);
export const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
