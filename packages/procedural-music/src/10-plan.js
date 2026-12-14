// ─────────────────────────────────────────────────────────────────────────────
// The plan: turning a Music DJ intent or a Game Mode scene into sound choices.
// Pure data and functions; nothing here touches Web Audio, so the regression
// test can run it in Node.
// ─────────────────────────────────────────────────────────────────────────────

PM.MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
};

// Timbre is the palette: which waveform carries the pad, how far its voices
// detune, where the lowpass sits and how much delay the mix gets.
PM.PALETTES = {
  warm: { wave: "triangle", detune: 5, cutoff: 1500, wet: 0.22 },
  dark: { wave: "sawtooth", detune: 7, cutoff: 850, wet: 0.3 },
  bright: { wave: "square", detune: 8, cutoff: 2600, wet: 0.18 },
  lofi: { wave: "triangle", detune: 12, cutoff: 1100, wet: 0.36 },
  epic: { wave: "sawtooth", detune: 9, cutoff: 1900, wet: 0.34 },
  glass: { wave: "sine", detune: 3, cutoff: 3200, wet: 0.45 },
};

PM.MOODS = {
  calm: { energy: 0.2, tension: 0.1, tempo: 72, mode: "dorian", palette: "warm" },
  happy: { energy: 0.5, tension: 0.1, tempo: 104, mode: "major", palette: "bright" },
  sad: { energy: 0.22, tension: 0.28, tempo: 62, mode: "minor", palette: "lofi" },
  romance: { energy: 0.32, tension: 0.12, tempo: 76, mode: "major", palette: "glass" },
  tense: { energy: 0.55, tension: 0.72, tempo: 96, mode: "phrygian", palette: "dark" },
  battle: { energy: 0.9, tension: 0.6, tempo: 142, mode: "phrygian", palette: "epic" },
  mystery: { energy: 0.35, tension: 0.52, tempo: 84, mode: "harmonicMinor", palette: "dark" },
  epic: { energy: 0.8, tension: 0.4, tempo: 122, mode: "minor", palette: "epic" },
};

// Where the music starts before any intent arrives: the calm mood's own values.
PM.DEFAULT_INTENT = Object.freeze({ action: "play", mood: "calm", ...PM.MOODS.calm });

const MOOD_WORDS = [
  ["battle", ["battle", "fight", "combat", "war", "boss", "clash"]],
  ["tense", ["tense", "tension", "suspense", "suspenseful", "chase", "danger", "dread", "horror"]],
  ["sad", ["sad", "sorrow", "grief", "grieving", "melancholy", "mourning", "tragic", "loss", "lonely"]],
  ["romance", ["romance", "romantic", "love", "intimate", "tender", "date", "yearning"]],
  ["happy", ["happy", "joy", "playful", "cheerful", "celebration", "festive", "upbeat"]],
  ["mystery", ["mystery", "mysterious", "secret", "eerie", "strange", "curious", "investigation"]],
  ["epic", ["epic", "heroic", "triumph", "grand", "soaring", "adventure"]],
  ["calm", ["calm", "peaceful", "gentle", "quiet", "rest", "cozy", "soft", "ambient", "home"]],
];

/** The closest known mood for free text the model wrote, or fall back to the previous mood. */
PM.moodFromText = (value, fallback = PM.DEFAULT_INTENT.mood) => {
  const text = typeof value === "string" ? value.toLowerCase() : "";
  // Whole words only, so "warm" is not "war" and "update" is not "date". Letters
  // and combining marks from any script belong to the word around them. A word
  // also counts with a plain English ending: "battles", "fighting", "battling", "loved".
  const words = new Set();
  for (const token of text.split(/[^\p{L}\p{M}]+/u).filter(Boolean)) {
    words.add(token);
    for (const ending of ["s", "es", "ing", "ed", "d"]) {
      if (token.length > ending.length + 2 && token.endsWith(ending)) words.add(token.slice(0, -ending.length));
    }
    if (token.length > 5 && token.endsWith("ing")) words.add(`${token.slice(0, -3)}e`);
  }
  for (const [mood, moodWords] of MOOD_WORDS) {
    if (moodWords.some((word) => words.has(word))) return mood;
  }
  return fallback;
};

const MODE_ALIASES = {
  major: ["major", "ionian"],
  minor: ["minor", "aeolian"],
  dorian: ["dorian"],
  phrygian: ["phrygian", "spanish"],
  lydian: ["lydian"],
  mixolydian: ["mixolydian"],
  harmonicMinor: ["harmonicminor", "harmonic minor", "harmonic"],
};

/** A named mode from model text, or null when it is not one this package plays. */
PM.modeFromText = (value) => {
  const text = typeof value === "string" ? value.toLowerCase().trim() : "";
  if (!text) return null;
  for (const [mode, aliases] of Object.entries(MODE_ALIASES)) {
    if (aliases.includes(text)) return mode;
  }
  return null;
};

PM.paletteFromText = (value) => {
  const text = typeof value === "string" ? value.toLowerCase().trim() : "";
  return Object.hasOwn(PM.PALETTES, text) ? text : null;
};

/**
 * Normalize Music DJ's JSON (or a test's object) into a complete intent.
 * When the mood is absent or resolves to the previous intent's mood, a field
 * that is missing or holds an unknown value keeps the previous intent's value,
 * so `{ energy }` alone nudges the music instead of resetting it. When the mood
 * changes, those fields take the new mood's defaults instead, so "battle" after
 * "calm" sounds like a battle.
 */
PM.normalizeIntent = (value, previous = PM.DEFAULT_INTENT) => {
  const base = previous && typeof previous === "object" ? previous : PM.DEFAULT_INTENT;
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const action = typeof source.action === "string" ? source.action.toLowerCase().trim() : base.action;
  const mood = PM.moodFromText(source.mood, base.mood);
  const fallback = mood === base.mood ? base : PM.MOODS[mood] || PM.MOODS.calm;
  const energy = PM.clamp(PM.number(source.energy, fallback.energy), 0, 1);
  const tension = PM.clamp(PM.number(source.tension, fallback.tension), 0, 1);
  const tempo = PM.clamp(PM.number(source.tempo, fallback.tempo), 40, 220);
  const mode = PM.modeFromText(source.mode) || fallback.mode;
  const palette = PM.paletteFromText(source.palette) || fallback.palette;
  return { action, mood, energy, tension, tempo, mode, palette };
};

/**
 * Game Mode's own scene, without the Music DJ: the stock states plus the
 * encounter tier while a fight is up. Combat escalates with the tier; a rest is
 * the calmest place in the game. Unknown states read as exploration.
 */
PM.intentFromScene = (scene, previous = PM.DEFAULT_INTENT) => {
  const state = scene && typeof scene.state === "string" ? scene.state.toLowerCase() : "";
  const tier = scene && typeof scene.tier === "string" ? scene.tier.toLowerCase() : "";
  if (state === "combat") {
    const weight = tier === "boss" ? 1 : tier === "miniboss" || tier === "special" ? 0.85 : 0.7;
    return PM.normalizeIntent(
      {
        action: "play",
        mood: "battle",
        energy: weight,
        tension: 0.55 + weight * 0.15,
        tempo: 118 + weight * 30,
        mode: "phrygian",
        palette: "epic",
      },
      previous,
    );
  }
  if (state === "travel_rest") {
    return PM.normalizeIntent(
      { action: "play", mood: "calm", energy: 0.18, tension: 0.08, tempo: 66, mode: "dorian", palette: "warm" },
      previous,
    );
  }
  if (state === "dialogue") {
    return PM.normalizeIntent(
      { action: "play", mood: "calm", energy: 0.24, tension: 0.12, tempo: 72, mode: "dorian", palette: "glass" },
      previous,
    );
  }
  if (state === "tense" || state === "sad") {
    return PM.normalizeIntent({ action: "play", mood: state }, previous);
  }
  return PM.normalizeIntent(
    { action: "play", mood: "calm", energy: 0.3, tension: 0.2, tempo: 84, mode: "dorian", palette: "warm" },
    previous,
  );
};

/** The seed a chat's music derives from. A chat with no id gets a stable default. */
PM.seedForChat = (chatId) => (chatId ? PM.hashStr(`procedural-music:${chatId}`) : 0x5eed1e55);

// Four-bar degree pattern per mood: tension leans on the flat second and the
// tritone, calm wanders through the relative minor.
PM.PROGRESSIONS = {
  calm: [0, 5, 3, 4],
  happy: [0, 4, 5, 3],
  sad: [0, 5, 3, 6],
  romance: [0, 3, 5, 4],
  tense: [0, 1, 0, 6],
  battle: [0, 0, 1, 6],
  mystery: [0, 6, 1, 0],
  epic: [0, 5, 6, 4],
};

/** The chord for a bar: degree from the mood's progression, thirds and a seventh, in MIDI. */
PM.chordFor = (intent, bar, root) => {
  const mode = PM.MODES[intent.mode] || PM.MODES.dorian;
  const progression = PM.PROGRESSIONS[intent.mood] || PM.PROGRESSIONS.calm;
  const degree = progression[Math.abs(bar) % progression.length] % mode.length;
  const notes = [0, 2, 4, 6].map((step) => root + mode[(degree + step) % mode.length]);
  // Tension is dissonance the player can hear without it becoming noise: a
  // semitone rub against the third, not a cluster.
  if (intent.tension > 0.6) notes.push(root + mode[degree] + 1);
  return notes;
};

/** A melody note for a step: a mode tone an octave up, or null when the step rests. */
PM.melodyNote = (intent, root, random) => {
  if (random > 0.12 + intent.energy * 0.5) return null;
  const mode = PM.MODES[intent.mode] || PM.MODES.dorian;
  return root + 24 + mode[Math.floor(random * 1000) % mode.length];
};
