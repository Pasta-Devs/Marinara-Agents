import {
  SLP_WARDROBE_LOOK_LIMIT,
  slpWardrobeLookInputSchema,
  type SlpWardrobeLook,
  type SlpWardrobeLookInput,
} from "../../../../../shared/src/slp/slp-wardrobe.js";

export const SLP_WARDROBE_JSON_FORMAT = "slurp-wardrobe";

const SCHEMA_NOTE =
  "looks[]: name (1-80 chars), summary (1-180), description (1-800, exact clothing for the image model; {{random}} tokens are kept as written), tags (up to 12 strings, 32 chars each), suitability (public | locked | both), enabled (true | false). Up to " +
  SLP_WARDROBE_LOOK_LIMIT +
  " looks.";

export function buildSlpWardrobeJson(looks: readonly SlpWardrobeLook[]): string {
  return JSON.stringify(
    {
      format: SLP_WARDROBE_JSON_FORMAT,
      version: 1,
      schema: SCHEMA_NOTE,
      looks: looks.map(({ name, summary, description, tags, suitability, enabled }) => ({
        name,
        summary,
        description,
        tags,
        suitability,
        enabled,
      })),
    },
    null,
    2,
  );
}

export type SlpWardrobeJsonResult = { looks: SlpWardrobeLookInput[]; errors: string[] };
/** Slurp's `t`, handed in by the wardrobe so the parser stays pure. */
type Localize = (key: string, options?: Record<string, unknown>) => string;

/**
 * Reads an exported wardrobe file, a bare array of looks, or one look. Unknown fields are ignored. The errors are
 * Slurp's words; a field name is the file's own key and a problem is the schema's message, both passed as values.
 */
export function parseSlpWardrobeJson(t: Localize, raw: string): SlpWardrobeJsonResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {
      looks: [],
      errors: [t("ui.slurp.wardrobe.json.invalid", { defaultValue: "The file is not valid JSON." })],
    };
  }
  const record = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  const list = Array.isArray(data)
    ? data
    : record
      ? "looks" in record
        ? record.looks
        : "name" in record
          ? [record]
          : null
      : null;
  if (!Array.isArray(list))
    return { looks: [], errors: [t("ui.slurp.wardrobe.json.noLooks", { defaultValue: 'Expected a "looks" list.' })] };
  const looks: SlpWardrobeLookInput[] = [];
  const errors: string[] = [];
  if (list.length > SLP_WARDROBE_LOOK_LIMIT)
    errors.push(
      t("ui.slurp.wardrobe.json.limit", {
        defaultValue: "Only the first {{count}} looks are read.",
        count: SLP_WARDROBE_LOOK_LIMIT,
      }),
    );
  list.slice(0, SLP_WARDROBE_LOOK_LIMIT).forEach((item, index) => {
    const entry = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const parsed = slpWardrobeLookInputSchema.safeParse({
      name: entry.name,
      summary: entry.summary,
      description: entry.description,
      tags: entry.tags,
      suitability: entry.suitability,
      enabled: entry.enabled,
    });
    if (parsed.success) looks.push(parsed.data);
    else {
      const issue = parsed.error.issues[0];
      const field = issue?.path.join(".");
      errors.push(
        !issue
          ? t("ui.slurp.wardrobe.json.lookInvalid", {
              defaultValue: "Look {{number}}: value is invalid",
              number: index + 1,
            })
          : field
            ? t("ui.slurp.wardrobe.json.lookField", {
                defaultValue: "Look {{number}}: {{field}} {{problem}}",
                number: index + 1,
                field,
                problem: issue.message,
              })
            : t("ui.slurp.wardrobe.json.lookValue", {
                defaultValue: "Look {{number}}: value {{problem}}",
                number: index + 1,
                problem: issue.message,
              }),
      );
    }
  });
  return { looks, errors };
}

export function downloadSlpWardrobeJson(json: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
