// A call reply heard while the model writes it (Pasta-Devs/Marinara-Agents#2798)
// The server streams each turn's start, its text and its end. Voice turns are cut into sentences here, so the first
// sentence plays while the rest is still being written, and the next sentence is synthesized while one plays. Text
// and command turns wait for the saved reply and run in their place. No React or host imports, so Node tests run it.

export type CallReplyTurn = {
  id?: string;
  speakerName: string;
  characterId?: string | null;
  mode: "voice" | "text" | "command";
  content: string;
  tone?: string | null;
};

/** What a streamed call reply sends, in order: the saved user message, the turns, then what the JSON route returns. */
export type CallReplyEvent<R> =
  | { type: "user"; message: unknown }
  | { type: "turn"; index: number; speakerName: string; mode: CallReplyTurn["mode"]; tone?: string | null }
  | { type: "text"; index: number; text: string }
  | { type: "turn_end"; index: number; tone?: string | null }
  | { type: "done"; response: R }
  | { type: "error"; message: string };

/** One sentence (or clause) of a voice turn. `turnKey` is unique within the reply. */
export type CallSpeechStep<T> = { kind: "speech"; turnKey: string; turn: T; segmentIndex: number; text: string };
/** A text or command turn, with the turn after it. */
export type CallTurnStep<T> = { kind: "turn"; turn: T; next: T | undefined };
export type CallReplyStep<T> = CallSpeechStep<T> | CallTurnStep<T>;

/** A sentence shorter than this waits for the next one, so a lone "Oh." is not its own clip. */
const MIN_SEGMENT_CHARS = 20;
/** A run with no sentence end is cut at a clause (or a space) once it is this long. */
const MAX_RUN_CHARS = 180;
const SENTENCE_END = /[.!?…。！？]/;
const SENTENCE_CLOSER = /["'”’)»」』*_~]/;
const CLAUSE_END = /[,;:—–]/;
/** Chinese and Japanese marks, which no space follows. */
const WIDE_SENTENCE_END = /[。！？]/;
const WIDE_CLAUSE_END = /[，、；：]/;

/**
 * Takes the sentences that are ready to speak from a voice turn's text. A sentence ends at . ! ? … (with any closing
 * quote) followed by a space (。！？ need none), or at a line break; [cues] are never cut, and [cues] alone wait for the
 * speech after them, so a cue plays with what it cues. A long run with no sentence end is cut at its last clause mark,
 * else its last space. `rest` is kept for more text; `final` speaks everything.
 */
export function takeSpeakableSegments(text: string, final: boolean): { segments: string[]; rest: string } {
  const segments: string[] = [];
  let start = 0;
  let depth = 0;
  let lastClause = -1;
  let lastSpace = -1;
  const cut = (end: number, last = false) => {
    const segment = text.slice(start, end).trim();
    if (!last && !segment.replace(/\[[^\]]*\]/g, "").trim()) return;
    if (segment) segments.push(segment);
    start = end;
    lastClause = -1;
    lastSpace = -1;
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "[") depth += 1;
    else if (char === "]") depth = Math.max(0, depth - 1);
    if (depth > 0 || char === "]") continue;
    if (char === "\n") {
      cut(index + 1);
      continue;
    }
    if (SENTENCE_END.test(char)) {
      let end = index + 1;
      while (end < text.length && (SENTENCE_END.test(text[end]!) || SENTENCE_CLOSER.test(text[end]!))) end += 1;
      const ends = end < text.length && (/\s/.test(text[end]!) || WIDE_SENTENCE_END.test(char));
      if (ends && text.slice(start, end).trim().length >= MIN_SEGMENT_CHARS) cut(end);
      index = end - 1;
      continue;
    }
    if (/\s/.test(char)) {
      if (CLAUSE_END.test(text[index - 1] ?? "")) lastClause = index;
      lastSpace = index;
    } else if (WIDE_CLAUSE_END.test(char)) {
      lastClause = index + 1;
    }
    if (index + 1 - start > MAX_RUN_CHARS) {
      const at = lastClause - start >= MIN_SEGMENT_CHARS ? lastClause : lastSpace > start ? lastSpace : -1;
      if (at > start) cut(at);
    }
  }
  if (!final) return { segments, rest: text.slice(start) };
  cut(text.length, true);
  return { segments, rest: "" };
}

/** Reads a call reply's server-sent events from a fetch response. */
export async function* readCallReplyEvents<R>(response: Response): AsyncGenerator<CallReplyEvent<R>> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : (blocks.pop() ?? "");
      for (const block of blocks) {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data) continue;
        try {
          yield JSON.parse(data) as CallReplyEvent<R>;
        } catch {
          /* a malformed event is skipped */
        }
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * Plays a reply's steps in order as they arrive, one at a time. While a sentence plays or a text turn pauses, the next
 * sentence is prepared (one ahead, never during a command, which may end the call). A step that returns "stop" (an
 * interruption, end_call) ends the reply, and so does the signal. `waiting` runs when the next step is not written yet.
 */
export function createCallReplyPlayer<T extends CallReplyTurn>(deps: {
  signal: AbortSignal;
  speak: (step: CallSpeechStep<T>) => Promise<"stop" | void>;
  prepare: (step: CallSpeechStep<T>) => void;
  runTurn: (step: CallTurnStep<T>) => Promise<"stop" | void>;
  waiting?: () => void;
}) {
  const steps: CallReplyStep<T>[] = [];
  let closed = false;
  let playing = -1;
  let prepared = -1;
  let current: CallReplyStep<T> | null = null;
  let wake: (() => void) | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  const prepareNext = () => {
    const index = playing + 1;
    const step = steps[index];
    if (!current || (current.kind === "turn" && current.turn.mode === "command")) return;
    if (index <= prepared || step?.kind !== "speech" || deps.signal.aborted) return;
    prepared = index;
    deps.prepare(step);
  };
  deps.signal.addEventListener("abort", notify, { once: true });
  const done = (async () => {
    try {
      for (let index = 0; ; index += 1) {
        if (!steps[index] && !closed && !deps.signal.aborted) deps.waiting?.();
        while (!steps[index] && !closed && !deps.signal.aborted) await new Promise<void>((resolve) => (wake = resolve));
        const step = steps[index];
        if (!step || deps.signal.aborted) return;
        playing = index;
        current = step;
        const pending = step.kind === "speech" ? deps.speak(step) : deps.runTurn(step);
        prepareNext();
        const result = await pending;
        current = null;
        if (result === "stop" || deps.signal.aborted) return;
      }
    } finally {
      deps.signal.removeEventListener("abort", notify);
    }
  })();
  return {
    push(step: CallReplyStep<T>) {
      if (closed) return;
      steps.push(step);
      prepareNext();
      notify();
    },
    close() {
      closed = true;
      notify();
    },
    done,
  };
}

const sameSpeaker = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * Turns a reply into player steps. Streamed voice turns speak sentence by sentence while the model writes. Once a
 * streamed turn is a text or command turn, or a voice turn `canSpeak` turns down (a speaker the call cannot voice), the
 * rest waits for the saved reply, so every turn keeps its place. The saved turns then play, less the streamed turns
 * already played, each matched to its own saved turn by speaker and words, in order.
 */
export function createCallReplyFeed<T extends CallReplyTurn>(
  player: {
    push: (step: CallReplyStep<T>) => void;
    close: () => void;
  },
  canSpeak: (turn: T) => boolean = () => true,
) {
  const turns = new Map<number, { turn: T; rest: string; segmentIndex: number }>();
  let streaming = true;
  const heard: T[] = [];
  const pushSegments = (turnKey: string, turn: T, segments: string[], from: number) =>
    segments.forEach((text, offset) =>
      player.push({ kind: "speech", turnKey, turn, segmentIndex: from + offset, text }),
    );
  const take = (index: number, final: boolean) => {
    const entry = turns.get(index);
    if (!entry) return;
    const { segments, rest } = takeSpeakableSegments(entry.rest, final);
    entry.rest = rest;
    pushSegments(`s${index}`, entry.turn, segments, entry.segmentIndex);
    entry.segmentIndex += segments.length;
  };
  return {
    event(event: CallReplyEvent<unknown>) {
      if (event.type === "turn") {
        if (event.mode !== "voice") streaming = false;
        if (!streaming) return;
        const voice: CallReplyTurn = {
          speakerName: event.speakerName,
          mode: "voice",
          content: "",
          tone: event.tone ?? null,
        };
        const turn = voice as T;
        if (!canSpeak(turn)) {
          streaming = false;
          return;
        }
        turns.set(event.index, { turn, rest: "", segmentIndex: 0 });
      } else if (event.type === "text") {
        const entry = turns.get(event.index);
        if (!entry) return;
        entry.turn.content += event.text;
        entry.rest += event.text;
        take(event.index, false);
      } else if (event.type === "turn_end") {
        const entry = turns.get(event.index);
        if (!entry) return;
        take(event.index, true);
        heard.push(entry.turn);
      }
    },
    /** The saved reply's turns: plays what was not heard yet, then ends the reply. */
    finish(saved: T[]) {
      let cursor = 0;
      saved.forEach((turn, index) => {
        const content = turn.content.trim();
        const at =
          turn.mode === "command"
            ? -1
            : heard.findIndex(
                (played, position) =>
                  position >= cursor &&
                  played.content.trim() === content &&
                  sameSpeaker(played.speakerName, turn.speakerName),
              );
        if (at >= 0) {
          cursor = at + 1;
          return;
        }
        if (turn.mode === "voice") pushSegments(`f${index}`, turn, takeSpeakableSegments(content, true).segments, 0);
        else player.push({ kind: "turn", turn, next: saved[index + 1] });
      });
      player.close();
    },
  };
}

export type CallReplyFeed<T extends CallReplyTurn> = ReturnType<typeof createCallReplyFeed<T>>;

/** Your own words on the call screen (Pasta-Devs/Marinara-Agents#2941). `partial` while you are still speaking. */
export type CallCaption = { turn: number; text: string; partial: boolean };

/**
 * Keeps the caption of your newest turn. Each turn is numbered when it begins (speech recognition starts, a recorded
 * clip is queued, a line is typed), and every update carries its turn: the words so far, the line the model is sent,
 * or null when it sends none (a typed line, nothing heard). An update from an older turn never covers a newer one.
 */
export function createCallCaptions(set: (caption: CallCaption | null) => void) {
  let begun = 0;
  let shown = 0;
  return {
    begin: () => ++begun,
    show(turn: number, text: string | null, partial = false) {
      if (turn < shown) return;
      shown = turn;
      const words = text?.trim();
      set(words ? { turn, text: words, partial } : null);
    },
  };
}
