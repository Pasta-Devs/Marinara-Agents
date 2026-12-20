import { readFileSync } from "node:fs";
import { join } from "node:path";

const en = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../packages/slurp2/src/engine/packages/client/src/slp/locales/en.json"),
    "utf8",
  ),
) as Record<string, string>;
const plural = new Intl.PluralRules("en");

/**
 * Slurp's English catalog as a `t`, for regressions that build interface text in pure functions. A key reads
 * its English (a counted key through its `_one`/`_other` form) with its values filled in, as i18next does. A key
 * missing from the catalog throws, so a builder cannot use a key that would show raw.
 */
export function slurp2EnglishT(key: string, options: Record<string, unknown> = {}): string {
  const form = typeof options.count === "number" ? `${key}_${plural.select(options.count)}` : key;
  const text = en[form] ?? en[key];
  if (text === undefined) throw new Error(`Slurp's en.json has no ${form}`);
  return text.replace(/\{\{(\w+)\}\}/gu, (_, name: string) => String(options[name] ?? ""));
}
