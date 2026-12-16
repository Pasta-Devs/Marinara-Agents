// Timeline prompt instructions Noodle and Slurp both send, word for word, and the age a memory needs before recall.

export const PAST_MEMORY_MIN_AGE_MS = 48 * 60 * 60 * 1000;

export const PERSONA_IDENTITY_INSTRUCTION =
  "- Every persona account is a separate user identity. Preserve the accountKey on historical posts and replies: changing the currently selected persona never changes, merges, or reattributes activity created by another persona.";
export const UNIQUE_CONTENT_INSTRUCTION =
  "- Never reuse the same message text for more than one post or reply by the same account. In particular, do not copy a new post's content into a reply or duplicate a reply as a new post.";
export const SOCIAL_LENGTH_INSTRUCTION =
  "- Keep normal posts short: usually 40-280 characters. Keep replies to one or two short sentences. Use longer text only when the account and topic clearly call for an uncommon long-form post.";
export const CONTENT_MIX_INSTRUCTION =
  "- Vary the feed across casual updates, humor, questions, useful observations, teasing, affection, projects, promotion, and occasional conflict or low mood. Drama, hostility, anxiety, and sadness are possibilities, not the default mood or a quota.";
export const HISTORY_MOOD_INSTRUCTION =
  "- Use recent activity for facts, relationships, and continuity. Do not copy its length, format, or emotional mood by default; let each account's present personality and situation set the tone.";

export const CREATIVE_FORMAT_INSTRUCTIONS = [
  "- Characters and random users may create polls in their own posts and vote in polls. Occasionally use a poll when an audience question or set of choices fits naturally with the account and current activity; polls are optional, not a quota.",
  "- Standard Unicode emojis are allowed in post and reply content. Use them naturally when they fit the account's voice or reaction; emojis are optional, and not every post or reply needs one.",
  "- Characters are allowed to be assholes to each other when it fits their personalities, history, and relationships. They may be rude, insulting, confrontational, jealous, petty, sarcastic, start arguments, revive old grievances, form rivalries, or deliberately stir up interpersonal drama. This is permission, not a quota: do not force hostility into every refresh or flatten established characterization just to create conflict.",
] as const;

const CHARACTER_ONLY_POLL_INSTRUCTION =
  "- Characters may create polls in their own posts and vote in polls. Occasionally use a poll when an audience question or set of choices fits naturally with the account and current activity; polls are optional, not a quota.";

export const CHARACTER_ONLY_CREATIVE_FORMAT_INSTRUCTIONS = [
  CHARACTER_ONLY_POLL_INSTRUCTION,
  ...CREATIVE_FORMAT_INSTRUCTIONS.slice(1),
] as const;
