// ──────────────────────────────────────────────
// Otome Forge: how a written name is matched to a person (S/art/cg.ts resolveCast, S/phone/replies.ts namedIn,
// S/story/side-cast.ts: side characters and their Engine cards)
// ──────────────────────────────────────────────
// Re-exported from client/shared/names.ts so client voice/speaker matching and server card matching stay in lockstep.
export {
  ARTICLE_WORDS,
  BARE_HONORIFICS,
  TITLE_WORDS,
  coreOf,
  fold,
  nameCore,
  nameKey,
  nameWords,
} from "../../../../client/src/features/otome-forge/shared/names.js";
