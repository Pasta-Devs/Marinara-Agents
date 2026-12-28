// Otome Hearth: a request sent again when the app comes back (#3083)
// A phone freezes a minimized app within seconds. A request that was waiting then either fails or never settles, while
// the server goes on writing the scene and keeps it (S/story/beats.ts). So a request the page left is sent again on the
// page's return. Only the page's own events start that: no timer and no polling runs meanwhile (battery rest).
// The request must be safe to send twice: the server answers a second one with what the first one wrote, or with its
// failure, which it knows by the ask's id (#3093).
import { ApiError } from "../../../lib/api-client";

/** How often one wait asks again by itself. After that it fails, so a server that is really down says so, with Retry. */
const ASKS_AGAIN_MAX = 3;

/** Leaving the page and coming back to it, beside visibilitychange. */
const WINDOW_EVENTS = ["pagehide", "pageshow", "offline", "online"] as const;

// ponytail: an Engine on this same device answers without a network too, but a dropped request to it still waits for
// `online` (or Cancel). Ceiling: playing offline on localhost. Upgrade path: count a loopback host as online.
const pageIsHere = () => document.visibilityState === "visible" && navigator.onLine;

/** An ask's id: the same in each of its requests, another for the next ask. (A page over http has no randomUUID.) */
export const newAsk = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Sends `ask`, and sends it again when the page comes back after it was hidden or offline while the request waited:
 * the waiting request is dropped (its signal aborts, which stops nothing on the server) and the same one goes out. A
 * request that fails without an HTTP answer after such an absence is no failure yet, as in the Engine's chat
 * (isPassiveStreamDisconnect in its api-client, which packages are not given): it is sent again once the page is
 * visible and online. A page that stayed gets one request and its answer or error, as before.
 * Aborting `signal` drops the request and ends all of it.
 */
export function askAgainOnReturn<T>(
  ask: (signal: AbortSignal, id: string) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = newAsk();
    let request = new AbortController();
    let asksAgain = 0;
    /** The page was hidden or offline since the request was sent. */
    let away = false;
    let failure: unknown = new Error("The scene did not arrive after it was asked for again on each return");

    const finish = (settle: () => void) => {
      document.removeEventListener("visibilitychange", onPage);
      for (const type of WINDOW_EVENTS) window.removeEventListener(type, onPage);
      request.abort();
      settle();
    };
    const send = () => {
      request.abort();
      request = new AbortController();
      const { signal: sent } = request;
      away = !pageIsHere();
      ask(sent, id).then(
        (answer) => {
          if (!sent.aborted) finish(() => resolve(answer));
        },
        (error: unknown) => {
          if (sent.aborted) return;
          if (!pageIsHere()) away = true;
          // The first request after a return often fails on the connection the phone cut, so once the page has been away
          // every such failure counts as the absence's.
          if (error instanceof ApiError || !(away || asksAgain)) return finish(() => reject(error));
          away = true;
          failure = error;
          askAgain();
        },
      );
    };
    const askAgain = () => {
      if (!away || !pageIsHere()) return;
      if (asksAgain === ASKS_AGAIN_MAX) return finish(() => reject(failure));
      asksAgain += 1;
      send();
    };
    function onPage(event: Event) {
      // At pagehide the page still counts as visible.
      if (event.type === "pagehide" || !pageIsHere()) away = true;
      else askAgain();
    }

    document.addEventListener("visibilitychange", onPage);
    for (const type of WINDOW_EVENTS) window.addEventListener(type, onPage);
    signal.addEventListener("abort", () => finish(() => reject(signal.reason)), { once: true });
    send();
  });
}
