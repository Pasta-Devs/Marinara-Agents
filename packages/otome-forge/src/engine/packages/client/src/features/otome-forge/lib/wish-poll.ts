// ──────────────────────────────────────────────
// Otome Hearth: Wish reads its view again while a welcome banner is owed (#2584), the pure half
// ──────────────────────────────────────────────
// A welcome banner owed and not being written may still be written by its own background job (S/wish/banners.ts
// startWelcomeBanner), which waits for an idle narration connection and backs off up to 5 min. Nothing tells an open
// Wish screen when that job starts or lands, so screens/wish/WishScreen.tsx useWish reads the view again every
// OWED_POLL_MS while it is owed. A job that never runs (no idle connection, a failed call) leaves it owed for good, so
// the reads stop OWED_POLL_FOR_MS after this screen first saw it owed; the tab's Write the welcome banner still works.
import type { WishView } from "../shared/wish";

/** While a welcome banner is owed and not being written, Wish reads its view again this often. */
export const OWED_POLL_MS = 10_000;
/** For this long from when one Wish screen first saw it owed. */
export const OWED_POLL_FOR_MS = 10 * 60_000;

/**
 * The interval to read the view again at for a welcome banner owed (false for none), and `since`, when the screen
 * first saw it owed, to keep for the next call: null once it is not owed or is being written (painting polls then).
 */
export function owedWelcomePoll(
  wish: Pick<WishView, "welcome"> | undefined,
  since: number | null,
  now: number,
): { ms: number | false; since: number | null } {
  if (!wish?.welcome?.owed.length || wish.welcome.creating) return { ms: false, since: null };
  const from = since ?? now;
  return { ms: now - from < OWED_POLL_FOR_MS ? OWED_POLL_MS : false, since: from };
}
