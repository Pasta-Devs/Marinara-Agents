export type CallTurnMode = "voice" | "text" | "command";

/** What a streamed call reply sends while the model writes: each turn's start, its content in pieces, and its end. */
export type CallTurnStreamEvent =
  | { type: "turn"; index: number; speakerName: string; mode: CallTurnMode; tone: string | null }
  | { type: "text"; index: number; text: string }
  | { type: "turn_end"; index: number; tone: string | null };

type Container = { array: boolean; key: string | null; turns?: boolean; turn?: TurnState };
type TurnState = {
  index: number;
  speakerName: string | null;
  mode: CallTurnMode | null;
  tone: string | null;
  /** Its tone was read (a string or null): a voice turn waits for it, since its first sentence is spoken in it. */
  toneRead: boolean;
  /** Its content has begun: the turn starts once its speaker and mode are known too. */
  content: boolean;
  started: boolean;
  pending: string;
};

const THINK_TAGS = [
  ["<think>", "</think>"],
  ["<thinking>", "</thinking>"],
] as const;
const ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

/**
 * Reads the model's `{"turns":[...]}` reply while it streams. A turn starts when its content begins and its speakerName
 * and mode are known (the prompt asks for them, and tone, before content), a voice turn once its tone is read too (or
 * its object ends without one), then its content follows piece by piece. `<think>` blocks outside JSON strings are
 * dropped. The whole reply is still parsed when it ends (parseModelTurns), and that parse is what the call saves; this
 * only lets the voice start early.
 */
export function createCallTurnStreamParser(emit: (event: CallTurnStreamEvent) => void) {
  let buffer = "";
  let thinkEnd: string | null = null;
  const stack: Container[] = [];
  let turnCount = 0;
  let afterRoot = false;
  // The string being read: its decoded text so far, and whether it is a key or a turn's content.
  let string: { text: string; key: boolean; content: TurnState | null } | null = null;

  /** `closing`: the turn's object ended, so a voice turn without a tone starts without one. */
  const startTurn = (turn: TurnState, closing = false) => {
    if (turn.started || !turn.speakerName || !turn.mode) return;
    if (turn.mode === "voice" && !turn.toneRead && !closing) return;
    turn.started = true;
    emit({ type: "turn", index: turn.index, speakerName: turn.speakerName, mode: turn.mode, tone: turn.tone });
    if (turn.pending) emit({ type: "text", index: turn.index, text: turn.pending });
    turn.pending = "";
  };

  const finishString = (text: string, key: boolean) => {
    const top = stack.at(-1);
    if (!top) return;
    if (key) {
      top.key = text;
      return;
    }
    const turn = top.turn;
    if (!turn) return;
    if (top.key === "speakerName" && text.trim()) turn.speakerName = text.trim();
    else if (top.key === "mode" && (text === "voice" || text === "text" || text === "command")) turn.mode = text;
    else if (top.key === "tone") {
      turn.tone = text;
      turn.toneRead = true;
    }
    if (turn.content) startTurn(turn);
  };

  const contentPiece = (turn: TurnState, text: string) => {
    if (!text) return;
    if (turn.started) emit({ type: "text", index: turn.index, text });
    else turn.pending += text;
  };

  /** Reads as much of the buffer as can be read now; returns the index where it stopped. */
  const read = (): number => {
    let index = 0;
    while (index < buffer.length) {
      if (thinkEnd) {
        const end = buffer.toLowerCase().indexOf(thinkEnd, index);
        if (end < 0) return Math.max(index, buffer.length - thinkEnd.length);
        index = end + thinkEnd.length;
        thinkEnd = null;
        continue;
      }
      if (string) {
        let piece = "";
        while (index < buffer.length) {
          const char = buffer[index]!;
          if (char === '"') break;
          if (char !== "\\") {
            piece += char;
            index += 1;
            continue;
          }
          const code = buffer[index + 1];
          if (code === undefined) break;
          if (code === "u") {
            const hex = buffer.slice(index + 2, index + 6);
            if (hex.length < 4) break;
            piece += String.fromCharCode(Number.parseInt(hex, 16) || 0);
            index += 6;
          } else {
            piece += ESCAPES[code] ?? code;
            index += 2;
          }
        }
        if (string.content) contentPiece(string.content, piece);
        else string.text += piece;
        if (buffer[index] !== '"') return index;
        index += 1;
        const done = string;
        string = null;
        if (!done.content) finishString(done.text, done.key);
        continue;
      }
      const char = buffer[index]!;
      const top = stack.at(-1);
      if (char === "<") {
        const rest = buffer.slice(index, index + 12).toLowerCase();
        const tag = THINK_TAGS.find(([open]) => rest.startsWith(open));
        if (tag) {
          thinkEnd = tag[1];
          index += tag[0].length;
          continue;
        }
        if (THINK_TAGS.some(([open]) => open.startsWith(rest))) return index;
        index += 1;
        continue;
      }
      if (afterRoot || (!top && char !== "{")) {
        index += 1;
        continue;
      }
      if (char === '"') {
        const key = !!top && !top.array && top.key === null;
        const turn = top?.turn && !key && top.key === "content" ? top.turn : null;
        string = { text: "", key, content: turn };
        if (turn) {
          turn.content = true;
          startTurn(turn);
        }
      } else if (char === "{" || char === "[") {
        const array = char === "[";
        const turns = !!top && !top.array && stack.length === 1 && top.key === "turns" && array;
        const turn: TurnState | undefined =
          top?.turns && !array
            ? {
                index: turnCount++,
                speakerName: null,
                mode: null,
                tone: null,
                toneRead: false,
                content: false,
                started: false,
                pending: "",
              }
            : undefined;
        stack.push({ array, key: null, turns, turn });
      } else if (char === "}" || char === "]") {
        const closed = stack.pop();
        if (closed?.turn) startTurn(closed.turn, true);
        if (closed?.turn?.started) emit({ type: "turn_end", index: closed.turn.index, tone: closed.turn.tone });
        const parent = stack.at(-1);
        if (parent && !parent.array) parent.key = null;
        if (stack.length === 0) afterRoot = true;
      } else if (char === "," && top && !top.array) {
        // A tone that is not a string (null) ends at the comma after it.
        if (top.turn && top.key === "tone") {
          top.turn.toneRead = true;
          if (top.turn.content) startTurn(top.turn);
        }
        top.key = null;
      }
      index += 1;
    }
    return index;
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      buffer = buffer.slice(read());
    },
  };
}
