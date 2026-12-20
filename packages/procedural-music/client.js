// Procedural Music 0.1.0 — Marinara Engine music source (single-file client bundle)
// Built from packages/procedural-music/src (4 modules) by scripts/build-procedural-music-package.mjs. Do not edit; edit src/ and rebuild.
(() => {
"use strict";
// ===== 00-prelude.js =====
// ─────────────────────────────────────────────────────────────────────────────
// Procedural music prelude. Everything lives inside the built IIFE; the only
// side effect the package performs outside it is registering its music source.
//
// The package synthesizes its own soundtrack with Web Audio. It ships no audio
// files: a seeded generator turns the Music DJ's intent (or Game Mode's scene)
// into chords, bass, percussion and a sparse melody, and changes reach the
// running graph through short gain ramps instead of restarts.
// ─────────────────────────────────────────────────────────────────────────────
const PM = {};

/** Deterministic 32-bit string hash (FNV-1a). */
PM.hashStr = (value) => {
  let hash = 0x811c9dc5;
  const text = String(value);
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** mulberry32: a small deterministic PRNG returning [0, 1). */
PM.rng = (seed) => {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

PM.clamp = (value, minimum, maximum) => (value < minimum ? minimum : value > maximum ? maximum : value);

/** A number from a value the model wrote, or `fallback` when it is not finite. */
PM.number = (value, fallback) => {
  const number = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(number) ? number : fallback;
};

/** MIDI note to hertz, tuned to A4 = 440. */
PM.frequency = (note) => 440 * Math.pow(2, (note - 69) / 12);

// ===== 10-plan.js =====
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

// ===== 20-synth.js =====
// ─────────────────────────────────────────────────────────────────────────────
// The synthesizer. A small Web Audio graph plays a seeded, generative
// soundtrack: a pad chord per bar, a bass pulse, soft percussion and a sparse
// melody. Intent changes reach the running graph as short ramps, so switching
// from a calm scene to combat thickens the texture instead of restarting it.
// ─────────────────────────────────────────────────────────────────────────────

PM.Synth = {
  ctx: null,
  master: null,
  compressor: null,
  delay: null,
  feedback: null,
  wet: null,
  padFilter: null,
  padBus: null,
  noise: null,
  running: false,
  timer: null,
  nextTime: 0,
  step: 0,
  bar: 0,
  chatId: null,
  seed: PM.seedForChat(""),
  random: PM.rng(PM.seedForChat("")),
  root: 45,
  chord: [],
  padVoices: [],
  intent: PM.DEFAULT_INTENT,
  volume: 0.7,
  muted: false,
  unlockBound: false,

  /** Build the graph once, on the first intent that needs sound. */
  ensureGraph() {
    if (this.ctx) return true;
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") return false;
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.3;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.31;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.26;
    const wet = ctx.createGain();
    wet.gain.value = PM.PALETTES[this.intent.palette].wet;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = PM.PALETTES[this.intent.palette].cutoff;
    padFilter.Q.value = 0.7;
    const padBus = ctx.createGain();
    padBus.gain.value = 0.16;

    master.connect(compressor);
    master.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(compressor);
    compressor.connect(ctx.destination);
    padFilter.connect(padBus);
    padBus.connect(master);

    this.ctx = ctx;
    this.master = master;
    this.compressor = compressor;
    this.delay = delay;
    this.feedback = feedback;
    this.wet = wet;
    this.padFilter = padFilter;
    this.padBus = padBus;

    // One second of white noise, reused by every percussion hit.
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const channel = noise.getChannelData(0);
    for (let index = 0; index < channel.length; index++) channel[index] = Math.random() * 2 - 1;
    this.noise = noise;

    // WebKit interrupts a running context (a call, the page sent to the background) and resumes it only on a
    // gesture, so listen for one again while the music should play.
    ctx.addEventListener?.("statechange", () => {
      if (this.running && ctx.state !== "running" && ctx.state !== "closed") this.bindUnlock();
    });
    this.bindUnlock();
    return true;
  },

  /**
   * Browsers hold the context until a user activation. A touch's pointerdown is
   * not one, so listen for the events that are and stay bound until the context
   * actually runs.
   */
  bindUnlock() {
    if (this.unlockBound || !globalThis.addEventListener) return;
    this.unlockBound = true;
    const events = ["pointerup", "touchend", "click", "keydown"];
    const options = { capture: true, passive: true };
    const unlock = () => {
      if (!this.running) return;
      this.resume().then(() => {
        if (this.ctx?.state !== "running" || !this.unlockBound) return;
        this.unlockBound = false;
        for (const type of events) globalThis.removeEventListener(type, unlock, options);
      });
    };
    for (const type of events) globalThis.addEventListener(type, unlock, options);
  },

  /** Resume a suspended or interrupted context; the promise settles once the browser answers. */
  resume() {
    if (!this.ctx || this.ctx.state === "running" || this.ctx.state === "closed") return Promise.resolve();
    return this.ctx.resume().catch(() => {});
  },

  /** Ask for sound now, and keep a gesture listener bound in case the browser waits for the next tap. */
  wake() {
    this.resume();
    if (this.ctx && this.ctx.state !== "running") this.bindUnlock();
  },

  stepSeconds() {
    return 60 / this.intent.tempo / 2;
  },

  start() {
    this.ensureGraph();
    if (!this.ctx) return;
    this.wake();
    if (this.running) return;
    this.running = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.05;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.12);
    this.timer = setInterval(() => this.pump(), 250);
    this.pump();
  },

  /** Schedule everything inside a short lookahead; Web Audio's clock keeps the beat. */
  pump() {
    if (!this.running || !this.ctx) return;
    const now = this.ctx.currentTime;
    // A throttled or frozen tab falls behind the audio clock. Skip the missed
    // steps instead of firing them all at once in the past, and come back in on
    // the next downbeat with a fresh chord.
    if (this.nextTime < now) {
      this.nextTime = now + 0.05;
      this.step += (16 - (this.step % 16)) % 16;
    }
    const horizon = now + 1.4;
    let guard = 0;
    while (this.nextTime < horizon && guard++ < 64) {
      this.playStep(this.nextTime, this.step);
      this.nextTime += this.stepSeconds();
      this.step++;
    }
  },

  playStep(time, step) {
    const intent = this.intent;
    const inBar = step % 16;
    if (inBar === 0) {
      this.chord = PM.chordFor(intent, this.bar++, this.root);
      this.padChord(time, this.chord);
      this.applyTimbre(time);
    }
    if (
      inBar === 0 ||
      (inBar === 8 && intent.energy > 0.3) ||
      (intent.energy > 0.65 && (inBar === 6 || inBar === 14))
    ) {
      this.bass(time, inBar === 0 ? 1 : 0.55);
    }
    if (intent.energy > 0.25) {
      if (inBar === 0 || inBar === 8) this.kick(time, 0.85);
      if (intent.energy > 0.6 && (inBar === 4 || inBar === 12)) this.kick(time, 0.55);
      if (intent.energy > 0.45 && (inBar === 4 || inBar === 12)) this.noiseHit(time, 0.16, 1800, 0.22);
      if (intent.energy > 0.3 && inBar % 2 === 0) this.noiseHit(time, 0.035, 7200, 0.05 + intent.energy * 0.05);
      if (intent.energy > 0.75 && inBar % 2 === 1) this.noiseHit(time, 0.028, 9600, 0.35);
    }
    if (this.random() < 0.08 + intent.energy * 0.4) {
      const note = PM.melodyNote(intent, this.root, this.random());
      if (note !== null) this.pluck(time, note);
    }
  },

  /** Replace the pad with a new chord: the old voices fade out under the new one. */
  padChord(time, notes) {
    const palette = PM.PALETTES[this.intent.palette] || PM.PALETTES.warm;
    const previous = this.padVoices;
    this.padVoices = [];
    for (const voice of previous) {
      voice.gain.gain.cancelScheduledValues(time);
      voice.gain.gain.setTargetAtTime(0, time, 0.35);
      voice.osc.stop(time + 2.4);
    }
    for (const note of notes) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = palette.wave;
      osc.frequency.value = PM.frequency(note);
      osc.detune.value = (this.random() * 2 - 1) * palette.detune;
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.055, time, 0.6);
      osc.connect(gain);
      gain.connect(this.padFilter);
      osc.start(time);
      this.padVoices.push({ osc, gain });
    }
  },

  bass(time, weight) {
    const note = (this.chord[0] ?? this.root) - 12;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = PM.frequency(note);
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.14 * weight, time, 0.015);
    gain.gain.setTargetAtTime(0.0001, time + 0.08, 0.16);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 1.2);
  },

  kick(time, weight) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);
    gain.gain.setValueAtTime(0.5 * weight, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.3);
  },

  noiseHit(time, duration, frequency, weight) {
    if (!this.noise) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(weight, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(time);
    source.stop(time + duration + 0.02);
  },

  pluck(time, note) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = PM.frequency(note);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.09, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.5);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.6);
  },

  /**
   * Move the filter, echo and pad level toward the intent from `time`. Without a time it applies a new intent now, and
   * first drops the targets the scheduler queued for coming downbeats under the old one.
   */
  applyTimbre(time) {
    if (!this.ctx) return;
    if (time === undefined) {
      time = this.ctx.currentTime;
      for (const param of [this.padFilter.frequency, this.wet.gain, this.padBus.gain])
        param.cancelScheduledValues(time);
    }
    const palette = PM.PALETTES[this.intent.palette] || PM.PALETTES.warm;
    this.padFilter.frequency.setTargetAtTime(
      Math.max(300, palette.cutoff * (1 - this.intent.tension * 0.35)),
      time,
      0.5,
    );
    this.wet.gain.setTargetAtTime(palette.wet, time, 0.6);
    this.padBus.gain.setTargetAtTime(0.12 + this.intent.energy * 0.1, time, 0.6);
  },

  // Stopped music keeps fading out to silence; start() brings back the volume and mute set meanwhile.
  setVolume(value) {
    this.volume = PM.clamp(PM.number(value, this.volume), 0, 1);
    if (this.ctx && this.running)
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.1);
  },

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.ctx && this.running)
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.1);
  },

  /** The chat seeds the music; changing chats reseeds the next phrase. */
  setActive(active, chatId) {
    if (!active) {
      this.stop();
      return;
    }
    const nextId = typeof chatId === "string" ? chatId : "";
    if (nextId !== this.chatId) {
      this.chatId = nextId;
      this.seed = PM.seedForChat(nextId);
      this.random = PM.rng(this.seed);
      this.root = 45 + (this.seed % 12);
      this.bar = 0;
      this.step = 0;
    }
    this.wake();
  },

  /** Music DJ's intent, partial or complete. "stop"/"pause"/"none" ends the music. */
  play(value) {
    const intent = PM.normalizeIntent(value, this.intent);
    if (intent.action === "stop" || intent.action === "pause" || intent.action === "none") {
      this.stop();
      return;
    }
    this.intent = intent;
    this.applyTimbre();
    this.start();
  },

  /** Game Mode's stock scene, without the Music DJ. */
  setScene(scene) {
    this.play(PM.intentFromScene(scene, this.intent));
  },

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, 0.22);
    for (const voice of this.padVoices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, 0.2);
      voice.osc.stop(now + 1.2);
    }
    this.padVoices = [];
    setTimeout(() => {
      if (!this.running && this.ctx) this.ctx.suspend?.().catch?.(() => {});
    }, 1400);
  },
};

// ===== 30-register.js =====
// ─────────────────────────────────────────────────────────────────────────────
// Register the source with the Engine. The host offers it in the music-source
// picker as `package:procedural-music`, feeds Music DJ intents to `play` and
// Game Mode scenes to `setScene`, and shows the shared volume/stop player.
//
// The source id doubles as this package's Music DJ prompt-template id; the
// Music DJ agent's "Procedural DJ" template drives these fields.
// ─────────────────────────────────────────────────────────────────────────────
const PM_SOURCE = {
  id: "procedural-music",
  label: "Procedural",
  play(value) {
    PM.Synth.play(value);
  },
  stop() {
    PM.Synth.stop();
  },
  setVolume(value) {
    PM.Synth.setVolume(value);
  },
  setMuted(value) {
    PM.Synth.setMuted(value);
  },
  setActive(active, chatId) {
    PM.Synth.setActive(active, chatId);
  },
  setScene(scene) {
    PM.Synth.setScene(scene);
  },
};

const PM_AUDIO = globalThis.__MARINARA_HOST__?.services?.audio;
if (PM_AUDIO && typeof PM_AUDIO.registerMusicSource === "function") {
  try {
    PM_AUDIO.registerMusicSource("procedural-music", PM_SOURCE);
  } catch (error) {
    // Another package owns the id, or the host refused it: leave the player on
    // whatever the user had instead of breaking the page.
    globalThis.console?.warn?.("[procedural-music] Music source registration failed", error);
  }
}

})();
