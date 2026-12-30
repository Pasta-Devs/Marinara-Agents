// Otome Hearth: music briefs (P14), generated tracks, the audio settings (S/audio/music.ts, S/routes/audio.ts), the
// stock cue each story cue falls back on, whose voice reads each line (C/lib/audio.ts lineVoice, over the kit's
// forgeSpeakerVoice), and (#2585) when a narration line's sound cue plays and which cues are the same sound. #2587:
// Goodnight's playthrough (C/lib/goodnight.ts) with a fake voice, fake sounds and a fake clock: the lines in order, each
// voice waited for and no sound, the reading pause for a line left silent, failed or unvoiced, a stopped voice
// halting it, a cancel starting no other line, a start from any line, and the toys' cue at each line it reports.
import assert from "node:assert/strict";
import test from "node:test";
import { forgeSoundtrackContextKey } from "@forge-kit/audio-settings.mjs";
import {
  musicAssetFolders,
  musicAssetsInFolder,
  normalizeOtomeAudio,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/audio.ts";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import {
  ENGINE_MUSIC_CUE,
  lineSpeaker,
  lineVoice,
  lineVoiceRequest,
  runIdOf,
  soundKey,
  soundsOn,
  speechSource,
  VoicePrep,
  wouldPlaySound,
  wouldVoice,
  type PrepLine,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/audio.ts";
import {
  isSoundLine,
  playGoodnight,
  SOUND_BEAT_MS,
  type GoodnightPlayer,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/goodnight.ts";
import {
  autoDelay,
  hapticAt,
  voiceOf,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/reader-state.ts";
import { playsHomeCue } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/screens/screens.ts";
import type {
  HapticCue,
  PlayerVoice,
  RunFriendView,
  RunLiView,
  Segment,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  MUSIC_MEDIUM,
  MUSIC_SCENES,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/cues.ts";
import { MUSIC_MOODS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/faces.ts";
import { musicBriefMessages } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { worldId } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerAudioRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/audio.ts";
import {
  normalizeWorld,
  normalizeWorldAudio,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { routesOf } from "./fixtures/otome-forge-art.ts";
import { HE, KAI, MIR, SHE, json, storyWorld } from "./fixtures/otome-forge-story.ts";

async function audioWorld(runKey: string, replies: Parameters<typeof storyWorld>[0]["replies"] = []) {
  const t = await storyWorld({ runKey, replies });
  const call = routesOf(registerAudioRoutes, t.deps, runKey);
  const world = async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  return { ...t, call, world };
}

test("each story cue has a stock stand-in, and P14 writes an English brief for every cue from the premise alone", () => {
  assert.deepEqual(ENGINE_MUSIC_CUE, {
    home: "home",
    date: "happy",
    tender: "bond",
    confession: "bond",
    tense: "tense",
    angst: "sad",
  });
  assert.deepEqual(Object.keys(MUSIC_SCENES).sort(), [...MUSIC_MOODS].sort());
  const world = { premise: "Someone is putting out the harbour's lanterns.", setting: "A harbour city." };
  for (const cue of MUSIC_MOODS) {
    const messages = musicBriefMessages(world, cue);
    assert.match(messages[0]!.content, /original instrumental romance visual novel brief in English/);
    const user = JSON.parse(messages[1]!.content);
    assert.equal(user.soundtrackContext, MUSIC_SCENES[cue]);
    assert.match(user.world, /harbour's lanterns[\s\S]*A harbour city/);
    assert.ok(!messages.some((message) => message.content.includes(forgeKnowledgeBoundary)));
    // The scenes assume nobody's gender.
    assert.doesNotMatch(MUSIC_SCENES[cue], /\b(?:he|him|his|she|her)\b/i);
  }
  assert.equal(MUSIC_MEDIUM, "romance visual novel");
});

test("the home cue plays on in the reader until its first scene's cue arrives, and only inside a run", () => {
  for (const screen of ["home", "story", "phone", "album", "reader"] as const) {
    assert.equal(playsHomeCue(screen, "picker"), true, screen);
  }
  for (const screen of ["picker", "setup", "forge", "bible"] as const)
    assert.equal(playsHomeCue(screen, "home"), false);
  assert.equal(playsHomeCue("settings", "home"), true, "Settings opened from inside a run");
  assert.equal(playsHomeCue("settings", "picker"), false);
});

test("a cue's brief is one model call, kept for the next request, and never written while music is off", async () => {
  const t = await audioWorld("r-m2baud01-aaaaaa", [json({ prompt: "Solo cello motif over harbour bells, 60s loop." })]);
  const off = await t.call("POST", "/runs/:run/audio/brief", { cue: "tender" });
  assert.deepEqual([off.status, off.body.code], [409, "conflict"]);
  assert.equal(t.calls.length, 0, "no brief is paid for while the world generates no music");

  await t.call("POST", "/runs/:run/audio/settings", { audio: { generate: true, musicVolume: 3 } });
  const [first, second] = await Promise.all([
    t.call("POST", "/runs/:run/audio/brief", { cue: "tender" }),
    t.call("POST", "/runs/:run/audio/brief", { cue: "tender" }),
  ]);
  assert.equal(first.body.prompt, "Solo cello motif over harbour bells, 60s loop.");
  assert.equal(second.body.prompt, first.body.prompt);
  assert.equal(t.calls.length, 1, "two requests for one cue share one call");
  assert.equal(t.calls[0]!.connectionId, "conn-text", "the structured job falls back to narration");
  const again = await t.call("POST", "/runs/:run/audio/brief", { cue: "tender" });
  assert.equal(again.body.prompt, first.body.prompt);
  assert.equal(t.calls.length, 1, "kept in world.audio.briefs");
  assert.ok((await t.world()).audio.briefs.tender?.fingerprint);
  assert.ok(
    t.logs.some((entry) => entry.level === "debugOverride" && entry.override === true),
    "the prompt is logged in debug mode",
  );
  assert.equal((await t.call("POST", "/runs/:run/audio/brief", { cue: "boss" })).status, 400);
});

test("a generated track is kept only when the Engine filed it for this run under otome-forge", async () => {
  const t = await audioWorld("r-m2baud02-bbbbbb");
  const key = forgeSoundtrackContextKey(runIdOf("r-m2baud02-bbbbbb"), "conn-audio", "date");
  assert.equal(runIdOf("r-m2baud02-bbbbbb"), t.runId, "the client and the server key the context alike");
  const track = {
    cue: "date",
    connectionId: "conn-audio",
    tag: `music:contexts:otome-forge:${key}:take-1`,
    path: `music/contexts/otome-forge/${key}/take-1.mp3`,
  };
  const kept = await t.call("POST", "/runs/:run/audio/track", track);
  assert.equal(kept.status, 200);
  assert.deepEqual(kept.body.tracks, [track]);
  // The same tag again replaces it.
  assert.equal((await t.call("POST", "/runs/:run/audio/track", track)).body.tracks.length, 1);

  const refused = [
    { ...track, tag: `music:contexts:gacha-forge:${key}:take-1`, path: `music/contexts/gacha-forge/${key}/take-1.mp3` },
    { ...track, cue: "tender" },
    { ...track, connectionId: "conn-other" },
    { ...track, path: `music/contexts/otome-forge/${key}/../take-1.mp3` },
    { ...track, tag: `music:contexts:otome-forge:${key}:take-2` },
  ];
  for (const body of refused) {
    const result = await t.call("POST", "/runs/:run/audio/track", body);
    assert.deepEqual([result.status, result.body.code], [400, "bad-request"], JSON.stringify(body));
  }
  const otherRun = forgeSoundtrackContextKey(runIdOf("r-m2baud99-zzzzzz"), "conn-audio", "date");
  const elsewhere = await t.call("POST", "/runs/:run/audio/track", {
    ...track,
    tag: `music:contexts:otome-forge:${otherRun}:take-1`,
    path: `music/contexts/otome-forge/${otherRun}/take-1.mp3`,
  });
  assert.equal(elsewhere.status, 400, "another run's track");
  assert.equal((await t.world()).audio.tracks.length, 1);
});

test("the audio settings are bounded, keep the briefs and tracks, and never show the briefs", async () => {
  const t = await audioWorld("r-m2baud03-cccccc", [json({ prompt: "Harp and rain." })]);
  await t.call("POST", "/runs/:run/audio/settings", { audio: { generate: true } });
  await t.call("POST", "/runs/:run/audio/brief", { cue: "home" });
  const saved = await t.call("POST", "/runs/:run/audio/settings", {
    audio: {
      tts: true,
      otherVoices: "yes",
      musicVolume: 7,
      dialogueVolume: -1,
      audioConnectionId: " conn-audio ",
      apiKey: "x",
    },
  });
  assert.equal(saved.status, 200);
  const { audio } = saved.body;
  assert.equal(audio.tts, true);
  assert.equal(audio.otherVoices, false);
  assert.equal(audio.generate, true, "settings not sent stay as they were");
  assert.deepEqual([audio.musicVolume, audio.dialogueVolume], [1, 0]);
  assert.equal(audio.audioConnectionId, "conn-audio");
  assert.equal(audio.briefs, undefined);
  assert.equal(audio.apiKey, undefined);
  assert.deepEqual(audio.tracks, []);
  assert.equal((await t.world()).audio.briefs.home?.prompt, "Harp and rain.");
  assert.equal((await t.call("POST", "/runs/:run/audio/settings", { audio: "loud" })).status, 400);
});

test("0.34.0: Emotion cues start off, are on only when saved as true, and survive unrelated audio saves", async () => {
  for (const value of [undefined, null, {}, { emotionCues: "true" }, { emotionCues: 1 }, { emotionCues: false }]) {
    assert.equal(normalizeOtomeAudio(value).emotionCues, false, JSON.stringify(value));
  }
  assert.equal(normalizeOtomeAudio({ emotionCues: true }).emotionCues, true);
  assert.equal(normalizeWorld({}).audio.emotionCues, false, "a story saved before 0.34.0 has them off");
  const t = await audioWorld("r-cues-eeeeee");
  const saved = await t.call("POST", "/runs/:run/audio/settings", { audio: { tts: true, emotionCues: true } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.audio.emotionCues, true);
  const next = await t.call("POST", "/runs/:run/audio/settings", { audio: { dialogueVolume: 0.5 } });
  assert.equal(next.body.audio.emotionCues, true);
  assert.equal((await t.world()).audio.emotionCues, true);
  assert.equal(t.calls.length, 0, "the switch alone calls no model");
});

test("#2585: Sound cues start off, are on only when saved as true, need no voices and survive unrelated audio saves", async () => {
  for (const value of [undefined, null, {}, { soundCues: "true" }, { soundCues: 1 }, { soundCues: false }]) {
    assert.equal(normalizeOtomeAudio(value).soundCues, false, JSON.stringify(value));
  }
  assert.equal(normalizeOtomeAudio({ soundCues: true }).soundCues, true);
  assert.equal(normalizeWorld({}).audio.soundCues, false, "a story saved before #2585 has them off");
  const t = await audioWorld("r-sounds-eeeeee");
  const saved = await t.call("POST", "/runs/:run/audio/settings", { audio: { soundCues: true, sfxVolume: 0.8 } });
  assert.equal(saved.status, 200);
  assert.deepEqual(
    [saved.body.audio.soundCues, saved.body.audio.tts, saved.body.audio.emotionCues, saved.body.audio.sfxVolume],
    [true, false, false, 0.8],
    "saved with voices off, at the Sound effects level chosen",
  );
  const next = await t.call("POST", "/runs/:run/audio/settings", { audio: { dialogueVolume: 0.5 } });
  assert.equal(next.body.audio.soundCues, true);
  assert.equal((await t.world()).audio.soundCues, true);
  assert.equal(t.calls.length, 0, "the switch alone calls no model");
});

test("#2585: a narration line's sound plays only with Sound cues on, unmuted and audible, and the same words are one sound", () => {
  const on = normalizeOtomeAudio({ soundCues: true });
  const rain = { sound: "rain against the window" };
  assert.deepEqual([on.tts, soundsOn(on), wouldPlaySound(on, rain)], [false, true, true], "with voices off");
  assert.equal(wouldPlaySound({ ...on, dialogueVolume: 0 }, rain), true, "the Voices level is not theirs");
  for (const [change, why] of [
    [{ soundCues: false }, "Sound cues off"],
    [{ muted: true }, "muted"],
    [{ sfxVolume: 0 }, "the Sound effects level at 0"],
  ] as const) {
    assert.deepEqual([soundsOn({ ...on, ...change }), wouldPlaySound({ ...on, ...change }, rain)], [false, false], why);
  }
  assert.equal(wouldPlaySound({ ...on, tts: true, emotionCues: true }, rain), true, "beside Emotion cues");
  assert.equal(wouldPlaySound(on, {}), false, "a line with no cue");
  assert.equal(wouldPlaySound(on, { sound: "  " }), false, "an empty cue");

  // As the Engine files a generated clip: trimmed, whitespace runs as one space, lower-cased.
  assert.equal(soundKey("  Rain against\n the  Window "), "rain against the window");
  assert.equal(soundKey("Rain against the window"), soundKey(rain.sound));
  assert.notEqual(soundKey("rain"), soundKey("heavy rain"));
});

test("0.44.0: Home plays the Soundtrack row chosen for it, a mood or a chapter's own theme, and keeps it", async () => {
  const theme = { cue: "chapter-main-2", connectionId: "c1", tag: "music:contexts:otome-forge:theme", path: "m/t.mp3" };
  assert.deepEqual(
    [normalizeOtomeAudio(undefined).homeCue, normalizeOtomeAudio(undefined).homeTrack],
    ["", null],
    "a story saved before 0.44.0 plays Home's own music",
  );
  assert.equal(normalizeOtomeAudio({ homeCue: "tender", homeTrack: theme }).homeTrack, null, "a mood needs no track");
  for (const [homeCue, homeTrack] of [
    ["chapter-main-2", null],
    ["chapter-main-2", { ...theme, cue: "chapter-main-3" }],
    ["chapter-main-2", { ...theme, tag: "sfx:ui:click" }],
    ["chapter-main-2", { ...theme, path: "m/line\nfeed.mp3" }],
    ["sad", null],
    [7, null],
  ]) {
    assert.deepEqual(
      normalizeOtomeAudio({ homeCue, homeTrack }),
      { ...normalizeOtomeAudio({}), homeCue: "", homeTrack: null },
      JSON.stringify(homeCue),
    );
  }
  const t = await audioWorld("r-homemusic-ffffff");
  const saved = await t.call("POST", "/runs/:run/audio/settings", {
    audio: { homeCue: theme.cue, homeTrack: { ...theme, extra: "dropped" } },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.audio.homeCue, saved.body.audio.homeTrack], [theme.cue, theme]);
  const next = await t.call("POST", "/runs/:run/audio/settings", { audio: { muted: true } });
  assert.deepEqual([next.body.audio.homeCue, next.body.audio.homeTrack], [theme.cue, theme], "other saves keep it");
  const back = await t.call("POST", "/runs/:run/audio/settings", { audio: { homeCue: "", homeTrack: null } });
  assert.deepEqual([back.body.audio.homeCue, (await t.world()).audio.homeTrack], ["", null]);
  assert.equal(t.calls.length, 0, "choosing Home's music calls no model");
});

test("an uploaded music folder is saved without generation and survives unrelated audio saves", async () => {
  assert.equal(normalizeOtomeAudio(undefined).musicFolder, "");
  const t = await audioWorld("r-foldermusic1-dddddd");
  const saved = await t.call("POST", "/runs/:run/audio/settings", {
    audio: { generate: false, musicFolder: "music/My uploaded songs/Romance" },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.audio.musicFolder, "music/My uploaded songs/Romance");
  assert.equal((await t.world()).audio.musicFolder, "music/My uploaded songs/Romance");
  const next = await t.call("POST", "/runs/:run/audio/settings", { audio: { muted: true } });
  assert.equal(next.body.audio.musicFolder, "music/My uploaded songs/Romance");
  assert.equal(t.calls.length, 0, "saving uploaded music never asks a model for a brief or track");
  for (const invalid of [
    null,
    true,
    "/music/songs",
    "music/../private",
    "music//songs",
    "music/songs\\other",
    "sfx/ui",
    "music/line\nfeed",
  ]) {
    assert.equal(normalizeOtomeAudio({ musicFolder: invalid }).musicFolder, "");
  }
});

test("music folder identifiers are bounded through saved worlds, settings and manifest selection", async () => {
  const oversized = `music/${"a".repeat(2000)}`;
  assert.equal(normalizeOtomeAudio({ musicFolder: oversized }).musicFolder, "");
  const limit = `music/${"a".repeat(994)}`;
  const overflow = `${limit}a`;
  const nested = "music/My uploaded songs/Romance";
  assert.equal(limit.length, 1000);
  assert.equal(overflow.length, 1001);
  const t = await audioWorld("r-folderbound-eeeeee");
  for (const [musicFolder, expected] of [
    [limit, limit],
    [overflow, ""],
    [oversized, ""],
    [nested, nested],
  ]) {
    assert.equal(normalizeOtomeAudio({ musicFolder }).musicFolder, expected);
    assert.equal(normalizeWorldAudio({ musicFolder }).musicFolder, expected);
    assert.equal(normalizeWorld({ audio: { musicFolder } }).audio.musicFolder, expected);
    const saved = await t.call("POST", "/runs/:run/audio/settings", { audio: { musicFolder } });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.audio.musicFolder, expected);
    assert.equal((await t.world()).audio.musicFolder, expected);
  }
  assert.equal(t.calls.length, 0, "normalizing a folder never generates a brief or track");
  const entry = (path: string) => [path.replace(/\.[^.]+$/u, "").replaceAll("/", ":"), { path }];
  const valid = entry(`${nested}/song.mp3`);
  const assets = Object.fromEntries([valid, entry(`${overflow}/song.mp3`), entry(`${oversized}/song.mp3`)]);
  assert.deepEqual(musicAssetsInFolder(assets, "music"), Object.fromEntries([valid]));
  assert.deepEqual(musicAssetsInFolder(assets, overflow), {});
  assert.deepEqual(musicAssetFolders(assets), ["music", "music/My uploaded songs", nested]);
});

test("music folders contain only manifest-listed audio under that exact folder or its descendants", () => {
  const entry = (path: string) => [path.replace(/\.[^.]+$/u, "").replaceAll("/", ":"), { path }];
  const assets = Object.fromEntries([
    entry("music/My songs/Polskie/miłość.MP3"),
    entry("music/My songs/piano.ogg"),
    entry("music/My songs elsewhere/other.wav"),
    entry("sfx/ui/tap.wav"),
    entry("music/My songs/cover.png"),
    entry("music/My songs/../private.mp3"),
    entry("music/My songs/line\nfeed.mp3"),
    ["music:malformed", { path: "music/My songs/spoof.mp3" }],
    ["music:bad-entry", null],
  ]);
  assert.deepEqual(
    musicAssetFolders(assets),
    ["music", "music/My songs", "music/My songs elsewhere", "music/My songs/Polskie"].sort((a, b) =>
      a.localeCompare(b),
    ),
  );
  const picked = musicAssetsInFolder(assets, "music/My songs");
  assert.deepEqual(
    Object.values(picked)
      .map((value) => value.path)
      .sort(),
    ["music/My songs/Polskie/miłość.MP3", "music/My songs/piano.ogg"].sort(),
  );
  assert.deepEqual(musicAssetsInFolder(assets, "music/My songs/Polskie"), {
    "music:My songs:Polskie:miłość": { path: "music/My songs/Polskie/miłość.MP3" },
  });
  assert.deepEqual(musicAssetsInFolder(assets, "music/deleted"), {});
  assert.deepEqual(musicAssetFolders(null), []);
  assert.deepEqual(musicAssetsInFolder(assets, "music/.."), {});
});

test("voices: a card's own Engine voice, the pool for an archetype love interest, the persona's voice, NPCs only on request", async () => {
  const config = {
    connectionId: "tts-1",
    connectionProfiles: {
      "tts-1": {
        voiceAssignments: [
          { characterId: "card-kai", voice: "kai-voice" },
          { characterId: "card-mireille", voice: "mireille-card-voice" },
          { characterId: "persona-ines", voice: "ines-voice" },
          // Engine cards met only as NPCs in the story: their rows carry the card's name.
          { characterId: "card-pulcinella", characterName: "Pulcinella", voice: "pulcinella-voice" },
          { characterId: "card-arlecchino", characterName: "Arlecchino (The Knave)", voice: "knave-voice" },
          { characterId: "card-twin-a", characterName: "The Twin (Elder)", voice: "twin-a-voice" },
          { characterId: "card-twin-b", characterName: "The Twin (Younger)", voice: "twin-b-voice" },
          { characterId: "card-kai-copy", characterName: "Kai", voice: "kai-copy-voice" },
        ],
        npcDefaultMaleVoices: ["m1", "m2", "m3"],
        npcDefaultFemaleVoices: ["f1", "f2"],
      },
    },
  };
  const lis: RunLiView[] = [
    {
      id: KAI,
      name: "Kai",
      pronouns: HE,
      source: "card",
      cardId: "card-kai",
      voiceGender: "",
      accent: "#E7A6B8",
      level: 1,
      stage: 1,
    },
    {
      id: MIR,
      name: "Mireille",
      pronouns: SHE,
      source: "archetype",
      voiceGender: "",
      accent: "#E7A6B8",
      level: 1,
      stage: 1,
    },
  ];
  const player = { name: "Ines", personaId: "persona-ines" };
  const listVoices = async () => ["any-1"];
  const settings = { tts: true, otherVoices: false, muted: false, dialogueVolume: 1 } as Parameters<
    typeof wouldVoice
  >[0];
  const voice = async (speaker: string, text = "A line.", extra: Record<string, unknown> = {}) => {
    const who = lineSpeaker({ speaker, text, ...extra }, lis, player);
    if (!wouldVoice(settings, who)) return null;
    return lineVoice(config, who, who.cast || settings.otherVoices, listVoices);
  };

  assert.equal(await voice("Kai"), "kai-voice", "his card's Engine voice");
  const mireille = await voice("Mireille");
  assert.ok(["f1", "f2"].includes(mireille!), "an archetype love interest gets the pool for her voice");
  assert.equal(await voice("Mireille"), mireille, "and always the same one");
  lis[1]!.cardId = "card-mireille";
  assert.equal(
    await voice("Mireille"),
    "mireille-card-voice",
    "a linked generated love interest uses the selected card",
  );
  assert.equal(lis[1]!.source, "archetype", "linking retains the love interest's creation source");
  delete lis[1]!.cardId;
  assert.equal(await voice("Mireille"), mireille, "unlinking restores the same generated voice fallback");
  assert.equal(await voice("Ines"), "ines-voice", "the protagonist uses her persona's voice");
  assert.equal(await voice("you"), "ines-voice");
  assert.equal(
    await voice("The Harbour Master", "Move along.", { gender: "male" }),
    null,
    "NPCs wait for 'voice others'",
  );
  settings.otherVoices = true;
  assert.ok(["m1", "m2", "m3"].includes((await voice("The Harbour Master", "Move along.", { gender: "male" }))!));
  // An NPC with an Engine card takes the voice assigned to that card's name, as the Engine's own chats do.
  assert.equal(await voice("Pulcinella", "Child.", { gender: "male" }), "pulcinella-voice", "his assigned voice");
  assert.equal(await voice("pulcinella"), "pulcinella-voice", "whatever the case");
  assert.equal(await voice("Arlecchino", "Sit.", { gender: "female" }), "knave-voice", "by the card's base name");
  assert.equal(await voice("Arlecchino (Father)"), "knave-voice", "or the line's");
  assert.ok(
    ["m1", "m2", "m3"].includes((await voice("The Twin", "Hm.", { gender: "male" }))!),
    "two cards that share a base name with different voices give none: the pool",
  );
  assert.equal(await voice("Kai"), "kai-voice", "a love interest keeps his own card's voice over a namesake's");
  assert.equal(await voice("Ines"), "ines-voice", "and the protagonist her persona's");
  assert.equal(await voice(""), null, "narration is never voiced");
  assert.equal(await voice("Kai", "...don't leave again.", { thought: true }), null, "nor a thought");
  settings.tts = false;
  assert.equal(await voice("Kai"), null, "voices off: nothing is spoken");
});

test("#2458: friends are voiced as love interests are, whenever voices are on, keeping a voice assigned to their name", async () => {
  const config = {
    connectionId: "tts-1",
    connectionProfiles: {
      "tts-1": {
        voiceAssignments: [
          { characterId: "card-nahida", voice: "nahida-voice" },
          { characterId: "card-kaveh-npc", characterName: "Kaveh", voice: "kaveh-voice" },
        ],
        npcDefaultMaleVoices: ["m1", "m2", "m3"],
        npcDefaultFemaleVoices: ["f1", "f2"],
      },
    },
  };
  const friend = (name: string, changes: Partial<RunFriendView> = {}): RunFriendView => ({
    id: `li-${name.toLowerCase()}-ab12`,
    name,
    pronouns: HE,
    source: "archetype",
    voiceGender: "",
    accent: "#E7A6B8",
    level: 1,
    affectionProgress: { current: 0, required: 200 },
    arc: 0,
    ...changes,
  });
  const friends = [
    friend("Kaveh"),
    friend("Nahida", { pronouns: SHE, source: "card", cardId: "card-nahida" }),
    friend("Tighnari"),
  ];
  const player = { name: "Ines", personaId: "persona-ines" };
  const settings = { tts: true, otherVoices: false, muted: false, dialogueVolume: 1 } as Parameters<
    typeof wouldVoice
  >[0];
  const voice = async (speaker: string, list = friends) => {
    const who = lineSpeaker({ speaker, text: "A line." }, [], player, list);
    if (!wouldVoice(settings, who)) return null;
    return lineVoice(config, who, who.cast || settings.otherVoices, async () => ["any-1"]);
  };
  assert.equal(await voice("Nahida"), "nahida-voice", "a card friend's own Engine voice, with Voice everyone else off");
  assert.equal(await voice("Kaveh"), "kaveh-voice", "a friend without a card keeps the voice assigned to their name");
  const tighnari = await voice("Tighnari");
  assert.ok(["m1", "m2", "m3"].includes(tighnari!), "and anyone else of them the pool for their pronouns");
  assert.equal(await voice("Tighnari"), tighnari, "always the same one");
  assert.equal(await voice("Tighnari", []), null, "the same name as a side character waits for Voice everyone else");
});

test("#3135: the protagonist takes the voice assigned to their name when their persona has none, and never the pool", async () => {
  const ownRow = { characterId: "persona-ines", characterName: "Ines", voice: "ines-persona-voice" };
  const cardRow = { characterId: "card-ines", characterName: "Ines (Student)", voice: "ines-card-voice" };
  const voice = async (personaId: string, voiceAssignments: unknown[], speaker = "Ines") => {
    const config = {
      connectionId: "tts-1",
      connectionProfiles: { "tts-1": { voiceAssignments, npcDefaultFemaleVoices: ["f1", "f2"] } },
    };
    const who = lineSpeaker({ speaker, text: "A line.", gender: "female" }, [], { name: "Ines", personaId });
    return lineVoice(config, who!, true, async () => ["any-1"]);
  };
  // Made new in setup or read from a bibles file: no persona is linked.
  assert.equal(await voice("", [cardRow]), "ines-card-voice", "a character card's voice");
  assert.equal(await voice("", [ownRow]), "ines-persona-voice", "or a persona's");
  assert.equal(await voice("", [cardRow], "you"), "ines-card-voice", "however the line names them");
  assert.equal(await voice("persona-ines", [cardRow]), "ines-card-voice", "a linked persona with no voice of its own");
  const namesake = { ...cardRow, characterName: "Ines" };
  assert.equal(await voice("persona-ines", [namesake, ownRow]), "ines-persona-voice", "the persona's own voice wins");
  assert.equal(await voice("", [{ ...cardRow, characterName: "Kai" }]), null, "no voice under that name: silence");
});

test("#3137: the voice the player picked for the protagonist comes first, on its own voice service, and Silent is silence", async () => {
  const profiles = {
    "tts-1": {
      voiceAssignments: [{ characterId: "persona-ines", characterName: "Ines", voice: "ines-persona-voice" }],
    },
  };
  const config: Record<string, unknown> = { connectionId: "tts-1", connectionProfiles: profiles };
  const settings = { tts: true, otherVoices: true, muted: false, dialogueVolume: 1 } as Parameters<
    typeof wouldVoice
  >[0];
  const voice = async (ttsVoice: PlayerVoice | undefined, from = config, speaker = "Ines", personaId = "") => {
    const who = lineSpeaker({ speaker, text: "A line." }, [], { name: "Ines", personaId, ttsVoice });
    if (!wouldVoice(settings, who)) return "silent";
    return lineVoice(from, who, true, async () => ["any-1"]);
  };
  const picked = { id: "picked-voice", source: "tts-1" };
  assert.equal(await voice(picked), "picked-voice", "no character or persona is needed");
  assert.equal(await voice(picked, config, "you"), "picked-voice", "however the line names them");
  assert.equal(await voice(picked, config, "Ines", "persona-ines"), "picked-voice", "before their persona's voice");
  assert.equal(await voice(picked, config, "The Harbour Master"), "any-1", "and nobody else takes it");
  assert.equal(await voice(undefined), "ines-persona-voice", "Automatic is as before");
  assert.equal(await voice({ silent: true }), "silent", "Silent wins over a voice assigned to their name");
  assert.equal(await voice({ silent: true }, config, "you"), "silent");
  // Another voice service: Automatic, until the Engine is back on the one it was picked on.
  assert.equal(await voice({ ...picked, source: "tts-2" }), "ines-persona-voice");
  // The Engine's own source settings, with no Audio connection, are a service too; with speech off nothing is voiced.
  const own = { enabled: true, connectionId: "", source: "openai" };
  assert.equal(speechSource(config), "tts-1");
  assert.equal(speechSource(own), "tts-source:openai");
  assert.equal(speechSource({ ...own, enabled: false }), "");
  assert.equal(await voice({ id: "alloy", source: "tts-source:openai" }, own), "alloy");
  assert.equal(await voice({ id: "alloy", source: "tts-source:openai" }, { ...own, enabled: false }), null);
});

test("#2658: assigned card voices and cast speakers match across titles and leading articles", async () => {
  const config = {
    connectionId: "tts-1",
    connectionProfiles: {
      "tts-1": {
        voiceAssignments: [
          { characterId: "card-faruzan", characterName: "Faruzan", voice: "faruzan-voice" },
          { characterId: "card-doctor", characterName: "Doctor", voice: "dottore-voice" },
          { characterId: "card-strange", characterName: "Doctor Strange", voice: "strange-voice" },
          { characterId: "card-arle", characterName: "Arlecchino (Father)", voice: "knave-voice" },
          { characterId: "card-morgan-a", characterName: "Lady Morgan", voice: "morgan-f" },
          { characterId: "card-morgan-b", characterName: "Sir Morgan", voice: "morgan-m" },
          { characterId: "card-don", characterName: "Don Johnson", voice: "don-voice" },
          { characterId: "card-sage", characterName: "Sage Thorne", voice: "sage-voice" },
        ],
        npcDefaultMaleVoices: ["m1", "m2"],
        npcDefaultFemaleVoices: ["f1", "f2"],
      },
    },
  };
  const player = { name: "Ines", personaId: "persona-ines" };
  const settings = { tts: true, otherVoices: true, muted: false, dialogueVolume: 1 } as Parameters<
    typeof wouldVoice
  >[0];
  const voice = async (
    speaker: string,
    lis: RunLiView[] = [],
    friends: RunFriendView[] = [],
    gender?: "male" | "female",
  ) => {
    const who = lineSpeaker({ speaker, text: "A line.", ...(gender ? { gender } : {}) }, lis, player, friends);
    if (!wouldVoice(settings, who)) return null;
    return lineVoice(config, who, who.cast || settings.otherVoices, async () => ["any-1"]);
  };

  // Side-character name matching: titles ("Madam") and leading articles before title-only names ("The Doctor").
  assert.equal(await voice("Madam Faruzan", [], [], "female"), "faruzan-voice");
  assert.equal(await voice("The Doctor", [], [], "male"), "dottore-voice");
  assert.equal(await voice("Lady Arlecchino", [], [], "female"), "knave-voice");
  assert.equal(await voice("Strange", [], [], "male"), "strange-voice");
  assert.notEqual(
    await voice("The Doctor", [], [], "male"),
    "strange-voice",
    "The Doctor matches Doctor, never Doctor Strange",
  );
  assert.ok(
    ["f1", "f2"].includes((await voice("Morgan", [], [], "female"))!),
    "conflicting core-name voices fall back to the pool rather than guessing",
  );

  // Reverse direction: card has the title/article, speaker drops it.
  const titledCardConfig = {
    connectionId: "tts-1",
    connectionProfiles: {
      "tts-1": {
        voiceAssignments: [
          { characterId: "card-faruzan", characterName: "Madam Faruzan", voice: "faruzan-voice" },
          { characterId: "card-doctor", characterName: "The Doctor", voice: "dottore-voice" },
        ],
        npcDefaultMaleVoices: ["m1"],
        npcDefaultFemaleVoices: ["f1"],
      },
    },
  };
  assert.equal(
    await lineVoice(titledCardConfig, { name: "Faruzan", gender: "female", cast: false }, true, async () => ["any-1"]),
    "faruzan-voice",
  );
  assert.equal(
    await lineVoice(titledCardConfig, { name: "Doctor", gender: "male", cast: false }, true, async () => ["any-1"]),
    "dottore-voice",
  );

  // Love interest and friend speaker matching across titles/articles.
  const doctorLi: RunLiView = {
    id: KAI,
    name: "Doctor",
    pronouns: HE,
    source: "card",
    cardId: "card-doctor",
    voiceGender: "",
    accent: "#E7A6B8",
    level: 1,
    stage: 1,
  };
  const faruzanFriend: RunFriendView = {
    id: MIR,
    name: "Madam Faruzan",
    pronouns: SHE,
    source: "archetype",
    voiceGender: "",
    accent: "#E7A6B8",
    level: 1,
    affectionProgress: { current: 0, required: 200 },
    arc: 0,
  };
  settings.otherVoices = false;
  assert.equal(await voice("The Doctor", [doctorLi], [faruzanFriend]), "dottore-voice");
  assert.equal(await voice("Faruzan", [doctorLi], [faruzanFriend]), "faruzan-voice");
  assert.equal(
    await voice("Madam", [doctorLi], [faruzanFriend]),
    null,
    "a bare title never matches a cast member whose name starts with that title",
  );
  assert.equal(
    await voice("The", [{ ...doctorLi, name: "The Doctor" }], [faruzanFriend]),
    null,
    "a bare article never matches a cast member whose name starts with that article",
  );
  assert.equal(
    await voice("Mr.", [{ ...doctorLi, name: "Mr. Darcy" }], [faruzanFriend]),
    null,
    "a punctuated bare honorific never matches a cast member whose name starts with it",
  );

  // Given names that double as titles elsewhere (Don, Sage) still match by first word in voices and reader state.
  const donLi: RunLiView = { ...doctorLi, name: "Don Johnson", cardId: "card-don" };
  const sageFriend: RunFriendView = { ...faruzanFriend, name: "Sage Thorne", cardId: "card-sage" };
  assert.equal(await voice("Don", [donLi], [sageFriend]), "don-voice");
  assert.equal(await voice("Sage", [donLi], [sageFriend]), "sage-voice");
  assert.equal(voiceOf({ speaker: "Don", text: "Here." }, [donLi], "Ines").kind, "li");
  assert.equal(voiceOf({ speaker: "Sage", text: "Here." }, [donLi], "Sage Thorne").kind, "protagonist");
  assert.equal(
    voiceOf({ speaker: "Madam", text: "Here." }, [{ ...donLi, name: "Madam Faruzan" }], "Ines").kind,
    "other",
  );
});

test("a line made ahead is sent as it is played: same text, voice, speaker and cache key", () => {
  const segment = { speaker: "Kai", text: "Stay.", voiced: "[softly] Stay." };
  const kai = { name: "Kai", characterId: "card-kai", cast: true };
  assert.deepEqual(lineVoiceRequest("run-1", "ch1/0r0/2", segment, kai, "kai-voice", { emotionCues: false }), {
    text: "Stay.",
    speaker: "Kai",
    voice: "kai-voice",
    characterId: "card-kai",
    cacheKey: "otome-forge:run-1:ch1/0r0/2",
  });
  assert.deepEqual(
    lineVoiceRequest("run-1", "ch1/0r0/2", segment, kai, "kai-voice", { emotionCues: true }),
    {
      text: "[softly] Stay.",
      speaker: "Kai",
      voice: "kai-voice",
      characterId: "card-kai",
      cacheKey: "otome-forge:run-1:ch1/0r0/2~cues",
    },
    "with Emotion cues, the line as written under a key of its own",
  );
  assert.equal(
    lineVoiceRequest("run-1", "ch1/0r0/2", segment, kai, "kai-voice", { emotionCues: false }, false).cacheKey,
    undefined,
    "a comfort line has no cache key",
  );
  // #2924: each saved edit of a line gives its voice a key of its own, so a replay never says the old words.
  assert.equal(
    lineVoiceRequest("run-1", "ch1/0r0/2", { ...segment, edited: 2 }, kai, "kai-voice", { emotionCues: true }).cacheKey,
    "otome-forge:run-1:ch1/0r0/2~edit2~cues",
  );
  assert.equal(
    lineVoiceRequest("run-1", "ch1/0r0/2", { speaker: "Kai", text: "Go.", edited: 1 }, kai, "kai-voice", {
      emotionCues: false,
    }).cacheKey,
    "otome-forge:run-1:ch1/0r0/2~edit1",
  );
});

test("#2448: hesitation and rhythm cues never reach the voice, which would say the words twice", () => {
  const kai = { name: "Kai", characterId: "card-kai", cast: true };
  const said = (voiced: string) =>
    lineVoiceRequest("run-1", "ch1/0r0/3", { speaker: "Kai", text: "I— I can't.", voiced }, kai, "kai-voice", {
      emotionCues: true,
    });
  assert.deepEqual(
    said("[nervous, stammering] I— I can't. [stutters] [sighs]"),
    { ...said("[nervous] I— I can't. [sighs]"), cacheKey: "otome-forge:run-1:ch1/0r0/3~cues2" },
    "the rest of a cue stays, a cue of nothing else goes, and the line gets a key of its own",
  );
  assert.equal(said("[nervous] I— I can't. [sighs]").cacheKey, "otome-forge:run-1:ch1/0r0/3~cues", "others as before");
  assert.equal(said("[hesitantly and softly] I— I can't.").text, "[softly] I— I can't.");
  assert.equal(said("[Repeating himself] I— [stammers] I can't.").text, "I— I can't.");
  assert.equal(said("[stammering]").text, "I— I can't.", "nothing left: the line as shown");
  assert.equal(said("[repetition, low] I— I can't. [repetitive]").text, "[low] I— I can't.");
});

test("a scene's voices are made ahead one at a time, in order; a newer list replaces the rest, and a failure drops only the rest", async () => {
  const line = (ref: string): PrepLine => ({ segment: { speaker: "Kai", text: ref }, ref });
  // Each line's request waits until the test settles it, so the order and "one at a time" are checked at every step.
  const calls: Array<{ ref: string; resolve: () => void; reject: (error: Error) => void }> = [];
  let pending = 0;
  let most = 0;
  const prep = new VoicePrep(
    ({ ref }) =>
      new Promise<void>((resolve, reject) => {
        pending += 1;
        most = Math.max(most, pending);
        const done = (settle: () => void) => () => {
          pending -= 1;
          settle();
        };
        calls.push({ ref, resolve: done(resolve), reject: (error) => done(() => reject(error))() });
      }),
    ({ ref }) => ref,
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const asked = () => calls.map((call) => call.ref);
  const finish = async (error?: Error) => {
    const call = calls.find((item, index) => index === calls.length - 1)!;
    if (error) call.reject(error);
    else call.resolve();
    await flush();
  };

  prep.set(["a", "b", "c"].map(line));
  await flush();
  assert.deepEqual(asked(), ["a"], "one at a time");
  await finish();
  await finish();
  await finish();
  assert.deepEqual(asked(), ["a", "b", "c"], "in order");

  prep.set(["b", "c", "d"].map(line));
  await flush();
  assert.deepEqual(asked().slice(3), ["d"], "a line is asked for once");
  // A newer list while d is being made: nothing else starts, and the lines still waiting are replaced.
  prep.set(["e", "f"].map(line));
  prep.set(["f", "g"].map(line));
  await flush();
  assert.deepEqual(asked().slice(3), ["d"], "a list set while a line is made starts no second request");
  await finish();
  await finish();
  await finish();
  assert.deepEqual(asked().slice(3), ["d", "f", "g"], "the newest list replaces the lines still waiting");

  prep.set(["i", "j"].map(line));
  await flush();
  await finish(new DOMException("stopped", "AbortError"));
  assert.equal(asked().at(-1), "j", "a stopped wait is no failure");
  await finish();

  const warn = console.warn;
  console.warn = () => undefined;
  try {
    // A line asked for before the voice settings changed cannot stop the lines asked for after.
    prep.set(["k", "l"].map(line));
    await flush();
    prep.reset();
    prep.set(["l", "m"].map(line));
    await finish(new Error("rate limited"));
    assert.equal(asked().at(-1), "l", "a failure from before the settings changed is no failure");
    await finish();
    await finish();
    assert.equal(asked().at(-1), "m");

    // #2561: a failure drops only the lines still waiting. It used to stop every later scene and chapter for
    // the rest of the visit, until the voice settings changed.
    prep.set(["n", "o"].map(line));
    await flush();
    await finish(new Error("rate limited"));
    assert.equal(asked().at(-1), "n", "the lines still waiting after a failure are dropped");
    prep.set(["o", "p"].map(line));
    await flush();
    assert.equal(asked().at(-1), "o", "the next list (the reader's next line, another chapter) is made ahead again");
    await finish();
    await finish();
    assert.equal(asked().at(-1), "p");

    // A list handed over while the failing line was being made (the player tapped on during a timeout) is kept.
    prep.set(["q", "r"].map(line));
    await flush();
    prep.set(["r", "s"].map(line));
    await finish(new Error("timed out"));
    assert.equal(asked().at(-1), "r", "a list handed over during the failing request is made ahead");
    await finish();
    await finish();
    assert.equal(asked().at(-1), "s");
  } finally {
    console.warn = warn;
  }

  prep.reset();
  prep.set(["a", "p"].map(line));
  await flush();
  await finish();
  assert.deepEqual(asked().slice(-2), ["a", "p"], "a change of the voice settings forgets the lines asked for");
  await finish();
  assert.equal(most, 1, "never two requests at once");
  assert.equal(pending, 0);
});

test("#2585: a scene's sound cues are made ahead by the same queue: each sound once, in order, one at a time", async () => {
  const lines: PrepLine[] = [
    "Rain against the window",
    "a door slams",
    "rain  against the window ",
    "thunder, far off",
    "A door slams",
  ].map((sound, index) => ({ segment: { speaker: "", text: "…", sound }, ref: `main-1/0r0/${index}` }));
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const asked: string[] = [];
  let pending = 0;
  let most = 0;
  const prep = new VoicePrep(
    async ({ segment }) => {
      asked.push(segment.sound!);
      pending += 1;
      most = Math.max(most, pending);
      await flush();
      pending -= 1;
    },
    ({ segment }) => soundKey(segment.sound ?? ""),
    "make a sound",
  );
  const settle = async () => {
    for (let turn = 0; turn < lines.length + 2; turn += 1) await flush();
  };
  prep.set(lines);
  await settle();
  assert.deepEqual(
    asked,
    ["Rain against the window", "a door slams", "thunder, far off"],
    "the cue's words, as written",
  );
  assert.equal(most, 1, "never two requests at once");
  // The reader hands the rest of the scene over again at every line: nothing is asked for twice.
  prep.set(lines.slice(1));
  await settle();
  assert.equal(asked.length, 3);
  // The sound settings changed (reset): the sounds still to come are asked for again.
  prep.reset();
  prep.set(lines.slice(3));
  await settle();
  assert.deepEqual(asked.slice(3), ["thunder, far off", "A door slams"]);

  // The console names what could not be made ahead: a sound for this queue, a voiced line for the voices'.
  const said: string[] = [];
  const warn = console.warn;
  console.warn = (message: unknown) => void said.push(String(message));
  try {
    const refuse = () => Promise.reject(new Error("refused"));
    new VoicePrep(refuse, ({ ref }) => ref, "make a sound").set(lines.slice(0, 1));
    await flush();
    new VoicePrep(refuse, ({ ref }) => ref).set(lines.slice(0, 1));
    await flush();
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(said, ["Otome Hearth could not make a sound ahead", "Otome Hearth could not voice a line ahead"]);
});

// ── Goodnight's playthrough (#2587, C/lib/goodnight.ts) ──

type Spoken = Awaited<ReturnType<GoodnightPlayer["speak"]>>;
const nightLine = (text: string, more: Partial<Segment> = {}): Segment => ({ speaker: "Kai", text, ...more });
const nightSound = (sound: string, more: Partial<Segment> = {}): Segment => ({
  speaker: "",
  text: "…",
  sound,
  ...more,
});
const nightFlush = () => new Promise((resolve) => setImmediate(resolve));

/**
 * A night's player that plays nothing: `log` is every call in order, a voice ends when the test says how (`end`), and a
 * wait ends when the test turns the clock (`tick`).
 */
function nightPlayer(voiced: (line: Segment) => boolean = () => true) {
  const log: string[] = [];
  const voices: Array<(outcome: Spoken) => void> = [];
  const waits: Array<() => void> = [];
  const player: GoodnightPlayer = {
    wouldSpeak: voiced,
    speak: (_line, index) => {
      log.push(`speak ${index}`);
      return new Promise((resolve) => voices.push(resolve));
    },
    playSound: (line) => void log.push(`sound ${line.sound}`),
    sleep: (ms) => {
      log.push(`wait ${ms}`);
      return new Promise((resolve) => waits.push(resolve));
    },
    onLine: (index) => void log.push(`line ${index}`),
  };
  /** The voice now speaking ends. */
  const end = async (outcome: Spoken) => {
    voices.shift()!(outcome);
    await nightFlush();
  };
  /** The wait now held (a sound's beat, a reading pause) is over. */
  const tick = async () => {
    waits.shift()!();
    await nightFlush();
  };
  return { log, player, end, tick };
}

test("#2587: a goodnight plays its lines in order, waiting for each voice and for no sound", async () => {
  const lines = [nightLine("Come here."), nightSound("rain against the window"), nightLine("Close your eyes.")];
  assert.deepEqual(lines.map(isSoundLine), [false, true, false]);
  const { log, player, end, tick } = nightPlayer();
  const run = playGoodnight(lines, 0, player);
  assert.deepEqual(log, ["line 0", "speak 0"], "the first line starts before the call returns");
  await nightFlush();
  assert.deepEqual(log, ["line 0", "speak 0"], "the next line waits for his voice");
  await end("spoken");
  // Spoken: on to the next line with no pause. A sound is started, never waited for: only its beat holds the night.
  assert.deepEqual(log.slice(2), ["line 1", "sound rain against the window", `wait ${SOUND_BEAT_MS}`]);
  await tick();
  assert.deepEqual(log.slice(5), ["line 2", "speak 2"]);
  await end("spoken");
  assert.equal(await run.done, lines.length, "it ends past the last line");
  assert.equal(log.length, 7, "nothing after the end");
});

test("#2587: a line left silent, failed or unvoiced is held for a reading pause sized to it", async () => {
  const long = "Slow now. In, and out, and in again, and let the day go where the tide takes it.";
  const lines = [nightLine("Short."), nightLine(long), nightLine("Nobody voices this one."), nightLine("Last.")];
  const { log, player, end, tick } = nightPlayer((line) => line.text !== "Nobody voices this one.");
  const run = playGoodnight(lines, 0, player);
  // No voice for him after all: the line is held as long as it takes to read.
  await end("silent");
  assert.deepEqual(log, ["line 0", "speak 0", `wait ${autoDelay("Short.")}`]);
  await tick();
  // The voice failed: the night goes on after the same pause, never stopping on it.
  await end("failed");
  assert.deepEqual(log.slice(3), ["line 1", "speak 1", `wait ${autoDelay(long)}`]);
  assert.ok(autoDelay(long) > autoDelay("Short."), "a longer line is held longer");
  await tick();
  // A night read with the toys on: nobody is asked to speak, and the line is held the same way.
  assert.deepEqual(log.slice(6), ["line 2", `wait ${autoDelay("Nobody voices this one.")}`]);
  await tick();
  await end("spoken");
  assert.equal(await run.done, lines.length);
  assert.deepEqual(log.slice(8), ["line 3", "speak 3"], "a spoken line is followed by no pause");
});

test("#2587: a goodnight halts where its voice was stopped, and a cancelled one starts no other line", async () => {
  const lines = [nightLine("One."), nightSound("a page turns"), nightLine("Two."), nightLine("Three.")];

  // His voice is stopped from elsewhere (a mute): the night halts on that line, to go on from it.
  const stopped = nightPlayer();
  const halted = playGoodnight(lines, 0, stopped.player);
  await stopped.end("stopped");
  assert.equal(await halted.done, 0);
  assert.deepEqual(stopped.log, ["line 0", "speak 0"]);

  // Pause while he speaks: it stops at once, on that line, and his voice ending later starts nothing.
  const speaking = nightPlayer();
  const paused = playGoodnight(lines, 0, speaking.player);
  paused.cancel();
  assert.equal(await paused.done, 0, "without waiting for the voice it let go");
  await speaking.end("spoken");
  assert.deepEqual(speaking.log, ["line 0", "speak 0"], "a cancelled run never starts another line");

  // Pause during a sound's beat, and during a reading pause: the same.
  const beat = nightPlayer();
  const inBeat = playGoodnight(lines, 1, beat.player);
  inBeat.cancel();
  assert.equal(await inBeat.done, 1);
  await beat.tick();
  assert.deepEqual(beat.log, ["line 1", "sound a page turns", `wait ${SOUND_BEAT_MS}`]);
  const reading = nightPlayer(() => false);
  const inPause = playGoodnight(lines, 2, reading.player);
  inPause.cancel();
  assert.equal(await inPause.done, 2);
  await reading.tick();
  assert.deepEqual(reading.log, ["line 2", `wait ${autoDelay("Two.")}`]);
});

test("#2587: a goodnight goes on from any line, and the toys play the newest cue up to the line it is on", async () => {
  const pulse: HapticCue[] = [{ action: "vibrate", pattern: "pulse", intensity: 0.4 }];
  const wave: HapticCue[] = [{ action: "vibrate", pattern: "wave", intensity: 0.7 }];
  const lines = [
    nightLine("Lie back."),
    nightLine("There.", { haptic: pulse }),
    nightSound("sheets rustle"),
    nightSound("a low hum", { haptic: wave }),
    nightLine("Enough for tonight.", { haptic: [{ action: "stop" }] }),
    nightLine("Sleep."),
  ];
  const cued = { lines: lines.map((segment) => ({ segment })) };
  // Every line as the window hears of it, with what the toys play from then (the reader's rule, hapticAt).
  const playFrom = async (from: number) => {
    const { log, player, end, tick } = nightPlayer();
    const run = playGoodnight(lines, from, player);
    for (let index = Math.max(0, from); index < lines.length; index += 1) {
      if (isSoundLine(lines[index]!)) await tick();
      else await end("spoken");
    }
    assert.equal(await run.done, lines.length);
    return log
      .filter((entry) => entry.startsWith("line "))
      .map((entry) => Number(entry.slice(5)))
      .map((index) => [index, hapticAt(cued, index)?.cues ?? null] as const);
  };
  assert.deepEqual(await playFrom(0), [
    [0, null],
    [1, pulse],
    [2, pulse],
    [3, wave],
    [4, null],
    [5, null],
  ]);
  // From where a pause left it: the lines before are not played again, and the cue standing there plays on.
  assert.deepEqual(await playFrom(2), [
    [2, pulse],
    [3, wave],
    [4, null],
    [5, null],
  ]);
  // Past the end there is nothing to play.
  const { log, player } = nightPlayer();
  assert.equal(await playGoodnight(lines, lines.length, player).done, lines.length);
  assert.deepEqual(log, []);
});
