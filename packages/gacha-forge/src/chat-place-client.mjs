// The open conversation keeps the player's place (#2704).
//
// Home redraws whole when its key changes: a Vigor point that makes a message affordable, an alert, an unlock. The
// chat wiring then scrolled the conversation to its newest message and moved focus to the text box, so a player
// reading older messages was sent to the bottom, and on a phone the keyboard opened. A redraw that draws the same
// conversation at the same revision now keeps where the player was reading, and focus stays where it was. A new
// message, another conversation or a newly opened one still goes to the newest message.
//
// The list also stays on its newest message while its size or its rows' text changes under a player who was there:
// the stage resizing, a keyboard opening, the text scale following the stage height.

const forgeChatBottomSlack = 24;

function forgeChatAtBottom(log) {
  return log.scrollHeight - log.clientHeight - log.scrollTop <= forgeChatBottomSlack;
}

/** What the drawn conversation shows: the same key means the same rows. "" when no conversation is open. */
function forgeChatPlaceKey(host) {
  const chat = host._chat;
  if (!chat?.open || !chat.unit) return "";
  const archive = host._chatArchive;
  const view = archive ? (archive.messages ? `read:${archive.entry?.at}` : "list") : "";
  return JSON.stringify([chat.unit.id, host._chatRev, view]);
}

/** Before a redraw: where the player is in the conversation, if it is about to be drawn again unchanged. */
export function captureForgeChatPlace(host) {
  const root = host._root;
  const log = root?.querySelector?.("[data-chat-log]");
  const key = forgeChatPlaceKey(host);
  if (!log || !key || key !== host._forgeChatPlaceKey) return null;
  const text = root.querySelector("[data-chat-text]");
  const focused = !!text && root.activeElement === text;
  return {
    key,
    top: log.scrollTop,
    atBottom: forgeChatAtBottom(log),
    focused,
    start: focused ? text.selectionStart : null,
    end: focused ? text.selectionEnd : null,
    direction: focused ? text.selectionDirection : null,
  };
}

/** Whether this redraw draws the conversation it captured, so the chat wiring must leave scroll and focus alone. */
export function forgeChatPlaceKept(host, place) {
  return !!place && place.key === forgeChatPlaceKey(host);
}

function pinForgeChatLog(log) {
  if (!log || log._forgeChatPinned || typeof ResizeObserver !== "function") return;
  log._forgeChatPinned = true;
  let atBottom = forgeChatAtBottom(log);
  log.addEventListener("scroll", () => (atBottom = forgeChatAtBottom(log)), { passive: true });
  const pin = new ResizeObserver(() => {
    if (atBottom && log.isConnected) log.scrollTop = log.scrollHeight;
  });
  pin.observe(log);
  for (const row of log.children) pin.observe(row);
}

/** After the chat wiring: puts the player back where they were, and keeps the list on its newest message. */
export function keepForgeChatPlace(host, place) {
  const root = host._root;
  const log = root?.querySelector?.("[data-chat-log]");
  host._forgeChatPlaceKey = log ? forgeChatPlaceKey(host) : "";
  if (!log) return;
  if (forgeChatPlaceKept(host, place)) {
    if (place.atBottom) log.scrollTop = log.scrollHeight;
    else {
      // WebKit otherwise adjusts this restored position again when the rebuilt rows finish layout.
      log.style.overflowAnchor = "none";
      log.scrollTop = place.top;
    }
    const text = root.querySelector("[data-chat-text]");
    if (place.focused && text) {
      text.focus({ preventScroll: true });
      if (place.start !== null) text.setSelectionRange(place.start, place.end, place.direction ?? undefined);
    }
  }
  pinForgeChatLog(log);
}
