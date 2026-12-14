// The procedural plan is pure data and functions, so it runs in Node without
// Web Audio. These checks pin what the Music DJ's JSON (or Game Mode's scene)
// turns into before any sound is scheduled. The synth checks at the end drive
// the scheduler and the audio unlock against a fake AudioContext and page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../packages/procedural-music");
const sources = await Promise.all(
  ["00-prelude.js", "10-plan.js", "20-synth.js"].map((name) => readFile(join(packageRoot, "src", name), "utf8")),
);
// A fresh copy of the package's modules, with `globals` as the page they run in.
const load = (globals = {}) =>
  vm.runInNewContext(`(() => {\n${sources.join("\n")}\nreturn { PM, MODE_ALIASES };\n})();`, globals);
const { PM, MODE_ALIASES } = load();

// ── Intent normalization ─────────────────────────────────────────────────────
const defaults = PM.normalizeIntent(undefined);
assert.equal(defaults.action, "play");
assert.equal(defaults.mood, "calm");
assert.equal(defaults.mode, "dorian");
assert.equal(defaults.palette, "warm");
assert.equal(defaults.tempo, 72);

const battle = PM.normalizeIntent({ mood: "a desperate battle in the rain" });
assert.equal(battle.mood, "battle");
assert.equal(battle.mode, "phrygian");
assert.equal(battle.palette, "epic");
assert.ok(battle.energy >= 0.8, "a battle intent is energetic");

const sad = PM.normalizeIntent({ mood: "grieving at a grave" });
assert.equal(sad.mood, "sad");
assert.equal(sad.mode, "minor");
assert.ok(sad.tempo < 70, "a sad intent is slow");

const romance = PM.normalizeIntent({ mood: "a tender, intimate evening" });
assert.equal(romance.mood, "romance");
assert.equal(romance.mode, "major");
assert.equal(romance.palette, "glass");

// Model-written numbers are clamped, and unknown names fall back to the mood.
const clamped = PM.normalizeIntent({
  mood: "battle",
  energy: 4,
  tension: -2,
  tempo: 999,
  mode: "nope",
  palette: "chrome",
});
assert.equal(clamped.energy, 1);
assert.equal(clamped.tension, 0);
assert.equal(clamped.tempo, 220);
assert.equal(clamped.mode, "phrygian");
assert.equal(clamped.palette, "epic");

// A partial intent keeps the previous choice instead of resetting it.
const partial = PM.normalizeIntent({ action: "play" }, battle);
assert.equal(partial.mood, "battle");
assert.equal(partial.energy, battle.energy);
assert.equal(partial.tempo, battle.tempo);

// "stop" is carried through so the source can end the music.
assert.equal(PM.normalizeIntent({ action: "Stop" }).action, "stop");

// ── Game Mode scenes ─────────────────────────────────────────────────────────
const exploration = PM.intentFromScene({ state: "exploration", tier: null });
assert.equal(exploration.mood, "calm");
const rest = PM.intentFromScene({ state: "travel_rest", tier: null });
assert.ok(rest.energy < exploration.energy, "a rest is calmer than exploring");
const dialogue = PM.intentFromScene({ state: "dialogue", tier: null });
assert.equal(dialogue.palette, "glass");

const common = PM.intentFromScene({ state: "combat", tier: "common" });
const boss = PM.intentFromScene({ state: "combat", tier: "boss" });
assert.equal(common.mood, "battle");
assert.ok(boss.energy > common.energy, "a boss fight is heavier than common enemies");
assert.ok(boss.tempo > common.tempo, "a boss fight is faster than common enemies");
assert.equal(PM.intentFromScene({ state: "tense" }).mood, "tense");
assert.equal(PM.intentFromScene({ state: "sad" }).mood, "sad");
assert.equal(PM.intentFromScene({ state: "something-new" }).mood, "calm");

// ── Seeds and harmony ────────────────────────────────────────────────────────
assert.equal(PM.seedForChat("chat-a"), PM.seedForChat("chat-a"), "the same chat keeps its seed");
assert.notEqual(PM.seedForChat("chat-a"), PM.seedForChat("chat-b"), "different chats get different seeds");
assert.equal(PM.seedForChat(""), PM.seedForChat(""), "a missing chat id still has a stable seed");

const chord = PM.chordFor(exploration, 0, 48);
assert.equal(chord.length, 4, "a calm chord is a seventh chord");
assert.equal(chord[0], 48, "the first chord is the root");
const tenseChord = PM.chordFor(PM.normalizeIntent({ mood: "tense" }), 0, 48);
assert.equal(tenseChord.length, 5, "tension adds a rubbing note");
assert.ok(PM.melodyNote(exploration, 48, 0.001) >= 72, "a melody note sits above the chord");
assert.equal(PM.melodyNote(exploration, 48, 1), null, "a high roll rests");

// ── Review fixes ─────────────────────────────────────────────────────────────
test("every mode alias names a mode the player has", () => {
  for (const mode of Object.keys(MODE_ALIASES)) assert.ok(Object.hasOwn(PM.MODES, mode), `${mode} is in PM.MODES`);
  assert.equal(PM.modeFromText("harmonic minor"), "harmonicMinor");
  assert.equal(PM.modeFromText("harmonicMinor"), "harmonicMinor");
  assert.equal(PM.normalizeIntent({ mood: "mystery", mode: "Harmonic Minor" }).mode, "harmonicMinor");
});

test("mood words match whole words only", () => {
  assert.equal(PM.moodFromText("warm", "mystery"), "mystery", "warm is not war");
  assert.equal(PM.moodFromText("an update", "mystery"), "mystery", "update is not date");
  assert.equal(PM.moodFromText("a warm evening at home"), "calm");
  // Non-ASCII letters belong to the word: "sadık" and "restés" are not "sad" and "rest".
  assert.equal(PM.moodFromText("sadık bir dost", "mystery"), "mystery");
  assert.equal(PM.moodFromText("ils sont restés", "mystery"), "mystery");
  assert.equal(PM.moodFromText("battle"), "battle");
  assert.equal(PM.moodFromText("Battle!"), "battle");
  assert.equal(PM.moodFromText("calm"), "calm");
  assert.equal(PM.moodFromText("a tense chase"), "tense");
  // A plain English ending still reads as its word.
  assert.equal(PM.moodFromText("epic battles"), "battle");
  assert.equal(PM.moodFromText("fighting"), "battle");
  assert.equal(PM.moodFromText("battling the wars"), "battle");
  assert.equal(PM.moodFromText("loved", "mystery"), "romance");
  assert.equal(PM.moodFromText("updated", "mystery"), "mystery", "updated is not date");
  assert.equal(PM.moodFromText("warming", "mystery"), "mystery", "warming is not war");
  assert.equal(PM.moodFromText("", "mystery"), "mystery");
});

test("a partial intent with the same mood keeps the previous values", () => {
  const previous = PM.normalizeIntent({
    mood: "battle",
    energy: 0.6,
    tension: 0.3,
    tempo: 160,
    mode: "minor",
    palette: "dark",
  });
  const partials = [
    { action: "play" },
    { mood: "a fierce battle" },
    { mood: "battle", energy: "loud", mode: "nope", palette: "chrome" },
  ];
  for (const partial of partials) {
    const next = PM.normalizeIntent(partial, previous);
    const label = JSON.stringify(partial);
    assert.equal(next.mood, "battle", label);
    assert.equal(next.energy, 0.6, label);
    assert.equal(next.tension, 0.3, label);
    assert.equal(next.tempo, 160, label);
    assert.equal(next.mode, "minor", label);
    assert.equal(next.palette, "dark", label);
  }
});

test("a changed mood takes the new mood's values for absent fields", () => {
  const previous = PM.normalizeIntent({
    mood: "calm",
    energy: 0.05,
    tension: 0.02,
    tempo: 48,
    mode: "lydian",
    palette: "glass",
  });
  const next = PM.normalizeIntent({ mood: "battle" }, previous);
  for (const field of ["energy", "tension", "tempo", "mode", "palette"]) {
    assert.equal(next[field], PM.MOODS.battle[field], field);
  }
  assert.equal(PM.normalizeIntent({ mood: "battle", tempo: 170 }, previous).tempo, 170, "a given field still wins");
});

// A fake page and AudioContext: the context resumes only during a user
// activation, and every source start time is recorded.
const fakePage = () => {
  let activation = false;
  const param = () => ({
    value: 0,
    setTargetAtTime() {},
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  class FakeAudioContext {
    state = "suspended";
    currentTime = 0;
    sampleRate = 100;
    destination = {};
    starts = [];
    node(fields) {
      return { connect() {}, ...fields };
    }
    source(fields) {
      return this.node({ ...fields, start: (time) => this.starts.push(time), stop() {} });
    }
    createGain() {
      return this.node({ gain: param() });
    }
    createDynamicsCompressor() {
      return this.node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
    }
    createDelay() {
      return this.node({ delayTime: param() });
    }
    createBiquadFilter() {
      return this.node({ frequency: param(), Q: param() });
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createOscillator() {
      return this.source({ frequency: param(), detune: param() });
    }
    createBufferSource() {
      return this.source({});
    }
    resume() {
      if (activation) this.state = "running";
      return Promise.resolve();
    }
    suspend() {
      this.state = "suspended";
      return Promise.resolve();
    }
    stateListeners = [];
    addEventListener(type, listener) {
      if (type === "statechange") this.stateListeners.push(listener);
    }
    /** The browser moves the context to `state` on its own, as WebKit does for a call or a backgrounded page. */
    enter(state) {
      this.state = state;
      for (const listener of this.stateListeners) listener();
    }
  }
  const listeners = [];
  return {
    globals: {
      AudioContext: FakeAudioContext,
      setInterval: () => 1,
      clearInterval() {},
      setTimeout: () => 1,
      addEventListener(type, listener, options) {
        listeners.push({ type, listener, once: Boolean(options?.once) });
      },
      removeEventListener(type, listener) {
        const index = listeners.findIndex((entry) => entry.type === type && entry.listener === listener);
        if (index >= 0) listeners.splice(index, 1);
      },
    },
    listenerCount: () => listeners.length,
    /** Dispatch an event; `isActivation` says whether the browser counts it as a user activation. */
    dispatch(type, isActivation) {
      activation = isActivation;
      for (const entry of listeners.filter((candidate) => candidate.type === type)) {
        if (entry.once) listeners.splice(listeners.indexOf(entry), 1);
        entry.listener({ type });
      }
      activation = false;
    },
  };
};
const settle = () => new Promise((done) => setImmediate(done));

test("a touch's pointerdown does not spend the audio unlock", async () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "calm" });
  const ctx = pm.Synth.ctx;
  await settle();
  assert.equal(ctx.state, "suspended", "audio waits for a gesture");

  page.dispatch("pointerdown", false);
  await settle();
  assert.equal(ctx.state, "suspended");
  assert.ok(page.listenerCount() > 0, "a pointerdown leaves the unlock bound");

  page.dispatch("click", false);
  await settle();
  assert.equal(ctx.state, "suspended", "a refused resume keeps waiting");
  assert.ok(page.listenerCount() > 0, "a refused resume leaves the unlock bound");

  page.dispatch("pointerup", true);
  await settle();
  assert.equal(ctx.state, "running", "a later pointerup resumes the context");
  assert.equal(page.listenerCount(), 0, "the unlock listeners are removed once audio runs");
});

test("an interrupted context resumes on the next tap, and a closed one is left alone", async () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "calm" });
  const ctx = pm.Synth.ctx;
  page.dispatch("pointerup", true);
  await settle();
  assert.equal(page.listenerCount(), 0);

  ctx.enter("interrupted");
  assert.ok(page.listenerCount() > 0, "an interruption binds the unlock again");
  page.dispatch("click", true);
  await settle();
  assert.equal(ctx.state, "running", "a tap resumes the interrupted context");
  assert.equal(page.listenerCount(), 0, "the unlock listeners are removed once audio runs again");

  ctx.enter("closed");
  let resumed = false;
  ctx.resume = () => {
    resumed = true;
    return Promise.resolve();
  };
  await pm.Synth.resume();
  assert.equal(resumed, false, "a closed context is not resumed");
});

test("music played again after stop() waits for the next tap", async () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "calm" });
  const ctx = pm.Synth.ctx;
  page.dispatch("pointerup", true);
  await settle();
  assert.equal(page.listenerCount(), 0);

  pm.Synth.stop();
  await ctx.suspend();
  pm.Synth.play({ mood: "romance" });
  await settle();
  assert.equal(ctx.state, "suspended", "the browser refuses a resume without a gesture");
  assert.ok(page.listenerCount() > 0, "a gesture listener is bound again");
  page.dispatch("click", true);
  await settle();
  assert.equal(ctx.state, "running");
  assert.equal(page.listenerCount(), 0, "the new listeners detach like the first ones");

  pm.Synth.setActive(true, "chat-1");
  pm.Synth.setActive(true, "chat-2");
  assert.equal(page.listenerCount(), 0, "a running context binds no listeners");
});

test("volume and mute changes keep stopped music silent until it plays again", () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "battle" });
  const targets = [];
  pm.Synth.master.gain.setTargetAtTime = (value) => targets.push(value);
  pm.Synth.stop();
  targets.length = 0;
  pm.Synth.setVolume(0.9);
  pm.Synth.setMuted(false);
  assert.deepEqual(targets, [], "the fade to silence keeps going");
  pm.Synth.play({ mood: "battle" });
  assert.equal(targets.at(-1), 0.9, "playing again brings back the volume set while stopped");
});

test("a new intent drops the timbre the scheduler queued under the old one", () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "calm" });
  const synth = pm.Synth;
  const cancelled = [];
  for (const [name, param] of [
    ["cutoff", synth.padFilter.frequency],
    ["wet", synth.wet.gain],
    ["pad", synth.padBus.gain],
  ]) {
    param.cancelScheduledValues = (time) => cancelled.push(`${name}@${time}`);
  }
  synth.ctx.currentTime = 3;
  synth.pump();
  assert.deepEqual(cancelled, [], "the scheduler's own downbeats keep their queued targets");
  synth.play({ mood: "battle" });
  assert.deepEqual(cancelled, ["cutoff@3", "wet@3", "pad@3"]);
});

test("a stalled scheduler does not schedule notes in the past", () => {
  const page = fakePage();
  const { PM: pm } = load(page.globals);
  pm.Synth.play({ mood: "battle" });
  const ctx = pm.Synth.ctx;
  assert.ok(ctx.starts.length > 0, "the first pump schedules notes");

  ctx.currentTime += 60;
  ctx.starts.length = 0;
  pm.Synth.pump();
  assert.ok(ctx.starts.length > 0, "the pump after a stall schedules notes again");
  const earliest = Math.min(...ctx.starts);
  assert.ok(earliest >= ctx.currentTime, `earliest start ${earliest} is not before ${ctx.currentTime}`);
});
