/** The Creator workshop's proposal field names. Pure: the workshop hands in Slurp's `t`. */
type Localize = (key: string, options?: Record<string, unknown>) => string;
type Label = readonly [key: string, english: string];

// The fields the server proposes (slurpImprovementDraftProposals). Each English is the humanized id, as before.
const FIELD_NAMES: Record<string, Label> = {
  bio: ["ui.slurp.creatorWorkshop.field.bio", "Bio"],
  stagePersonality: ["ui.slurp.creatorWorkshop.field.stagePersonality", "Stage Personality"],
  displayName: ["ui.slurp.creatorWorkshop.field.displayName", "Display Name"],
  handle: ["ui.slurp.creatorWorkshop.field.handle", "Handle"],
  tags: ["ui.slurp.creatorWorkshop.field.tags", "Tags"],
  autoPosting: ["ui.slurp.creatorWorkshop.field.autoPosting", "Auto Posting"],
};

/** A proposal's field name. An id outside the table (a newer server's) shows humanized, as recorded. */
export function slpProposalFieldName(t: Localize, field: string): string {
  const entry = FIELD_NAMES[field];
  if (entry) return t(entry[0], { defaultValue: entry[1] });
  return field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase());
}
