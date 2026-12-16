// Importers store references to where a suggestion came from beside the quoted text, as `<kind>:<value>` strings.
// They are for the server, not for a reader, so the Review card neither quotes nor lists them.
// ponytail: this list copies the prefixes SRC/sources/interop.ts writes (chat imports, lorebook and character
// imports, the piece-size tag); a new importer prefix has to be added here. Ceiling: the server could export
// the list from the shared package, but the shared schema has no home for importer constants today.
const INTERNAL_EVIDENCE_PREFIXES = [
  "chat:",
  "chat_name:",
  "message_entry:",
  "summary_entry:",
  "message_range:",
  "piece_size:",
  "lorebook:",
  "lorebook_entry:",
  "character:",
] as const;

export function isInternalEvidence(value: string) {
  const trimmed = value.trim();
  return INTERNAL_EVIDENCE_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/** The evidence a reader can see: prose and the humanized `source_note:` line, not importer references. */
export function visibleEvidence(evidence: readonly string[]) {
  return evidence.filter((value) => !isInternalEvidence(value));
}
