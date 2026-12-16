import type { SlpDeepDetailsImageRun } from "../../../../../shared/src/slp/slp-deep-details.js";

type Localize = (key: string, options?: Record<string, unknown>) => string;
type Label = readonly [key: string, english: string];

const TRIGGER_LABEL: Record<SlpDeepDetailsImageRun["trigger"], Label> = {
  generation: ["ui.slurp.deepDetails.imageRun.triggerLabel.generation", "Drawn with the post"],
  review: ["ui.slurp.deepDetails.imageRun.triggerLabel.review", "Prepared for prompt review"],
  reviewed: ["ui.slurp.deepDetails.imageRun.triggerLabel.reviewed", "Drawn from the reviewed prompt"],
  retry: ["ui.slurp.deepDetails.imageRun.triggerLabel.retry", "Automatic redraw"],
  reserve: ["ui.slurp.deepDetails.imageRun.triggerLabel.reserve", "Drawn for the post reserve"],
};

const APPEARANCE_LABEL: Record<SlpDeepDetailsImageRun["appearance"]["source"], Label> = {
  stage: ["ui.slurp.deepDetails.imageRun.appearance.stage", "Creator stage appearance"],
  "source-card": ["ui.slurp.deepDetails.imageRun.appearance.sourceCard", "Linked card appearance"],
  reference: ["ui.slurp.deepDetails.imageRun.appearance.reference", "Reference appearance block"],
  none: ["ui.slurp.deepDetails.imageRun.appearance.none", "No appearance"],
};

// Runs are stored JSON read back unchecked, so a value outside these sets shows as it was recorded.
const named = (t: Localize, entry: Label | undefined, recorded: string) =>
  entry ? t(entry[0], { defaultValue: entry[1] }) : recorded;

export const slpImageRunTrigger = (t: Localize, run: SlpDeepDetailsImageRun) =>
  named(t, TRIGGER_LABEL[run.trigger], run.trigger);

export const slpImageRunAppearance = (t: Localize, run: SlpDeepDetailsImageRun) =>
  named(t, APPEARANCE_LABEL[run.appearance.source], run.appearance.source);
