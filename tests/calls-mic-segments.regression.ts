import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CALL_MIC_CONFIRM_FRAMES,
  CALL_MIC_MAX_SEGMENT_MS,
  CALL_MIC_MIN_PEAK_RMS,
  CALL_MIC_MIN_SEGMENT_MS,
  CALL_MIC_MIN_VOICED_MS,
  CALL_MIC_RMS_CONTINUE,
  CALL_MIC_RMS_START,
  CALL_MIC_SILENCE_MS,
  CALL_MIC_VAD_INTERVAL_MS,
  createCallMicSegmenter,
} from "../packages/conversation-calls/src/engine/packages/client/src/lib/call-mic-segmenter.ts";
import { readCallUpload } from "../packages/conversation-calls/src/engine/packages/server/src/services/conversation/call-upload.ts";

const LOUD = 0.05;
const QUIET = 0.004;
/** Speech is not evenly loud: some checks land between words, below the level that keeps a clip open. */
const TALKING = [0.05, 0.031, 0.008, 0.06, 0.011, 0.04];
const checks = (ms: number) => Math.round(ms / CALL_MIC_VAD_INTERVAL_MS);
const hold = (rms: number, ms: number) => Array<number>(checks(ms)).fill(rms);
const talk = (ms: number) => Array.from({ length: checks(ms) }, (_, index) => TALKING[index % TALKING.length]!);

type Clip = { start: number; end: number | null };

/** Feeds loudness checks to the segmenter the way the call surface does and returns the clips it records. */
function record(readings: number[], everyMs = CALL_MIC_VAD_INTERVAL_MS) {
  const segmenter = createCallMicSegmenter();
  const clips: Clip[] = [];
  let open: Clip | null = null;
  let now = 1_000_000;
  let lastSpeechAt = 0;
  for (const rms of readings) {
    now += everyMs;
    const { step } = segmenter.check(rms, now, open?.start ?? null);
    if (step === "start" || step === "speech" || step === "split") lastSpeechAt = now;
    if ((step === "end" || step === "split") && open) {
      open.end = now;
      open = null;
    }
    if (step === "start" || step === "split") {
      open = { start: now, end: null };
      clips.push(open);
    }
  }
  return { clips, lastSpeechAt };
}

async function main() {
  // The values Calls shipped with (Marinara-Engine 73efb4e28); they have never changed.
  assert.deepEqual(
    {
      CALL_MIC_VAD_INTERVAL_MS,
      CALL_MIC_MIN_SEGMENT_MS,
      CALL_MIC_SILENCE_MS,
      CALL_MIC_MAX_SEGMENT_MS,
      CALL_MIC_RMS_START,
      CALL_MIC_RMS_CONTINUE,
      CALL_MIC_CONFIRM_FRAMES,
      CALL_MIC_MIN_VOICED_MS,
      CALL_MIC_MIN_PEAK_RMS,
    },
    {
      CALL_MIC_VAD_INTERVAL_MS: 120,
      CALL_MIC_MIN_SEGMENT_MS: 420,
      CALL_MIC_SILENCE_MS: 3_000,
      CALL_MIC_MAX_SEGMENT_MS: 60_000,
      CALL_MIC_RMS_START: 0.022,
      CALL_MIC_RMS_CONTINUE: 0.013,
      CALL_MIC_CONFIRM_FRAMES: 2,
      CALL_MIC_MIN_VOICED_MS: 180,
      CALL_MIC_MIN_PEAK_RMS: 0.022,
    },
  );

  // A thinking pause ends a short open-mic turn, but not a longer one or a held button.
  for (const [silence, expected] of [
    [1000, "end"],
    [6000, "wait"],
    [Infinity, "wait"],
  ] as const) {
    const mic = createCallMicSegmenter(silence);
    mic.check(LOUD, 0, null);
    let step;
    for (let now = 120; now <= 4200; now += 120) {
      step = mic.check(QUIET, now, 0).step;
      if (step === "end") break;
    }
    assert.equal(step, expected);
    assert.equal(mic.check(LOUD, CALL_MIC_MAX_SEGMENT_MS, 0).step, "split");
  }

  // Speech with 1 and 2 second pauses is one clip, which ends 3 seconds after the last speech.
  {
    const { clips, lastSpeechAt } = record([
      ...hold(QUIET, 600),
      ...talk(2_400),
      ...hold(QUIET, 1_000),
      ...talk(1_800),
      ...hold(QUIET, 2_000),
      ...talk(1_200),
      ...hold(QUIET, 5_000),
    ]);
    assert.equal(clips.length, 1, "pauses shorter than 3 seconds keep one clip");
    assert.equal(clips[0]!.end, lastSpeechAt + CALL_MIC_SILENCE_MS, "3 seconds of quiet end the clip");
  }

  // The boundary: 24 quiet checks (2.88 s) keep the clip, 25 (3 s) end it and the next speech opens another.
  assert.equal(record([LOUD, LOUD, ...hold(QUIET, 2_880), LOUD, LOUD, ...hold(QUIET, 3_000)]).clips.length, 1);
  {
    const { clips } = record([LOUD, LOUD, ...hold(QUIET, 3_000), LOUD, LOUD, ...hold(QUIET, 3_000)]);
    assert.equal(clips.length, 2);
    assert.ok(clips.every((clip) => clip.end !== null));
  }

  // Quiet speech must reach the start level to open a clip, then the lower level keeps it open.
  assert.equal(record(hold(0.015, 5_000)).clips.length, 0);
  {
    const { clips } = record([LOUD, ...hold(0.015, 10_000), ...hold(QUIET, 3_000)]);
    assert.equal(clips.length, 1);
    assert.ok(clips[0]!.end !== null && clips[0]!.end - clips[0]!.start > 12_000);
  }

  // A hidden or covered tab runs the checks about once a second. Quiet moments between words used to
  // end the clip after three quiet checks in a row; now only quiet the mic measured counts.
  {
    const sparse = Array.from({ length: 40 }, (_, index) => (index % 4 === 0 ? LOUD : QUIET));
    const { clips } = record([...sparse, LOUD], 1_000);
    assert.equal(clips.length, 1, "slow checks do not cut a sentence");
    assert.equal(clips[0]!.end, null);
    const after = record([LOUD, LOUD, ...Array<number>(20).fill(QUIET)], 1_000);
    assert.equal(after.clips.length, 1);
    assert.ok(after.clips[0]!.end !== null, "a real pause still ends the clip");
  }
  {
    // One late check (a busy tab) that happens to read quiet does not end the clip either.
    const segmenter = createCallMicSegmenter();
    assert.equal(segmenter.check(LOUD, 0, null).step, "start");
    assert.equal(segmenter.check(LOUD, 120, 0).step, "speech");
    assert.equal(segmenter.check(QUIET, 3_620, 0).step, "wait");
    assert.equal(segmenter.check(LOUD, 3_740, 0).step, "speech");
  }

  // A clip that reaches the maximum length is split during speech and ended in quiet.
  {
    const { clips } = record([...hold(LOUD, CALL_MIC_MAX_SEGMENT_MS + 1_200), ...hold(QUIET, 3_000)]);
    assert.equal(clips.length, 2);
    assert.equal(clips[0]!.end, clips[1]!.start);
    assert.notEqual(record([...hold(LOUD, CALL_MIC_MAX_SEGMENT_MS - 240), ...hold(QUIET, 600)]).clips[0]!.end, null);
  }

  // The speaking indicator shows from the second loud check.
  {
    const segmenter = createCallMicSegmenter();
    assert.equal(segmenter.check(LOUD, 0, null).speechConfirmed, false);
    assert.equal(segmenter.check(LOUD, 120, 0).speechConfirmed, true);
  }

  // Uploads: the Calls client sends its fields after the file. Reading the fields as soon as the file was read missed
  // them, and Local Whisper speech failed as provider-native audio. The route reads the whole form first.
  function upload(parts: Array<{ field: string; value: string } | { file: string }>) {
    const form = new FormData();
    for (const part of parts) {
      if ("field" in part) form.append(part.field, part.value);
      else form.append("file", new File([part.file], part.file, { type: "audio/wav" }));
    }
    return form;
  }
  const fileFirst = [
    { file: "call-audio.wav" },
    { field: "kind", value: "audio" },
    { field: "nativePreferred", value: "false" },
    { field: "transcriptionMode", value: "local_whisper" },
  ];
  for (const order of [fileFirst, [...fileFirst.slice(1), fileFirst[0]!]]) {
    const read = await readCallUpload(upload(order));
    assert.equal(read?.buffer.toString(), "call-audio.wav");
    assert.equal(read?.filename, "call-audio.wav");
    assert.equal(read?.mimetype, "audio/wav");
    assert.equal(read?.fields.transcriptionMode?.value, "local_whisper", "fields are read in any order");
    assert.equal(read?.fields.kind?.value, "audio");
    assert.equal(read?.fields.nativePreferred?.value, "false");
  }
  {
    const read = await readCallUpload(
      upload([{ file: "first" }, { file: "second" }, { field: "name", value: "Ding" }]),
    );
    assert.equal(read?.buffer.toString(), "first", "only the first file is used");
    assert.equal(read?.fields.name?.value, "Ding");
  }
  assert.equal(await readCallUpload(upload([{ field: "kind", value: "audio" }])), null);

  const client = await readFile(new URL("../packages/conversation-calls/client.js", import.meta.url), "utf8");
  assert.ok(
    /Math\.min\(Math\.max\(0,[\w$]+-[\w$]+\),240\)/u.test(client),
    "the built client.js counts only measured quiet",
  );

  process.stdout.write("Calls mic segments regression passed.\n");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
