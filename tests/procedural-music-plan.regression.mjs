// The procedural plan is pure data and functions, so it runs in Node without
// Web Audio. These checks pin what the Music DJ's JSON (or Game Mode's scene)
// turns into before any sound is scheduled.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../packages/procedural-music");
const prelude = await readFile(join(packageRoot, "src/00-prelude.js"), "utf8");
const plan = await readFile(join(packageRoot, "src/10-plan.js"), "utf8");
const PM = vm.runInNewContext(`(() => {\n${prelude}\n${plan}\nreturn PM;\n})();`);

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

console.log("procedural-music plan regression passed");
