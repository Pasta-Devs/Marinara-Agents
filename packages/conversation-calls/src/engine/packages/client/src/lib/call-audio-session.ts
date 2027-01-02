// The page's audio session (navigator.audioSession), which only WebKit has, so every browser on an iPhone or iPad.
// The Engine sets it to "ambient" when the page loads and at each unlock of its game sounds, and WebKit gives an
// "ambient" page no microphone.

/** Whether the call took the page out of its "ambient" session. */
let left = false;

function switchSession(from: string, to: string): boolean {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session?.type !== from) return false;
    session.type = to;
    return true;
  } catch {
    // The call goes on with the session it has.
    return false;
  }
}

/**
 * Call it right before every start of the microphone, in the same step: the Engine may have set "ambient" again since
 * the last one. "auto" lets WebKit pick a session that records while the page does.
 */
export function leaveAmbientAudioSession(): void {
  if (switchSession("ambient", "auto")) left = true;
}

/** Gives the page its "ambient" session back, if the call changed it. Call it once the call's microphone is closed. */
export function returnToAmbientAudioSession(): void {
  if (left) switchSession("auto", "ambient");
  left = false;
}
