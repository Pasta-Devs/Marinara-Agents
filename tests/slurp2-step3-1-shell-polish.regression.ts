import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  holdNewSlpFeedPosts,
  mergeSlpFeedFirstPage,
  newestSlpFeedTime,
  noteSlpFeedWalk,
  refreshSlpFeedLoadedPosts,
  seenSlpFeedState,
  slpFeedWalkWantsMore,
  startSlpFeedWalk,
} from "../packages/slurp2/src/engine/packages/client/src/slp/features/feed/slp-feed-refresh";

// Shell polish after a real-phone test (see-through nav, content behind the nav, list ends clear
// it, slower bar motion, no refresh action, smooth images, no canvas motes).
const slp = join(import.meta.dirname, "..", "packages/slurp2/src/engine/packages/client/src/slp");
const src = (path: string) => readFileSync(join(slp, path), "utf8");
const shell = src("modules/chrome/SlpShell.tsx");
const chrome = src("base/chrome/SlpChrome.tsx");
const motion = src("base/chrome/slp-motion.ts");
const hub = src("app/screens/SlpScreenHub.tsx");
const host = src("app/SlpHomeHost.tsx");
const entry = src("slp-client-entry.tsx");
const viewerHooks = src("features/feed/slp-feed-viewer-hooks.ts");
const sparkle = src("modules/sparkle/SlpSparkle.tsx");
const en = JSON.parse(src("locales/en.json")) as Record<string, string>;

// Refetch merge, run for real: page one comes from the server, the pages loaded with "Load more" stay.
const at = (minutes: number) => new Date(Date.UTC(2026, 8, 26, 12, 0) - minutes * 60_000).toISOString();
const scope = (posts: Record<string, [string, number][]>, nextCursor: unknown) => ({
  creators: Object.entries(posts).map(([id, list]) => ({
    profile: { id },
    posts: list.map(([postId, minutes]) => ({ id: postId, createdAt: at(minutes) })),
  })),
  nextCursor,
});
const cached = scope(
  {
    a: [
      ["a1", 10],
      ["a2", 20],
      ["a-old", 500],
    ],
    b: [
      ["b1", 15],
      ["b-old", 600],
    ],
  },
  "cursor-3",
);
// A new post arrived (a0), a2 left page one, and page one now reaches back to minute 30.
const fresh = scope(
  {
    a: [
      ["a0", 1],
      ["a1", 10],
    ],
    b: [
      ["b1", 15],
      ["b2", 30],
    ],
  },
  "cursor-1",
);
const merged = mergeSlpFeedFirstPage(cached, fresh);
assert.deepEqual(
  merged.creators.map((creator) => creator.posts.map((post) => post.id)),
  [
    ["a0", "a1", "a-old"],
    ["b1", "b2", "b-old"],
  ],
  "loaded older pages survive a poll; a post gone from page one disappears",
);
assert.equal(merged.nextCursor, "cursor-3", "the cursor after the loaded pages is kept");
assert.equal(mergeSlpFeedFirstPage(undefined, fresh), fresh, "first load is the fresh page");
const onlyPage = scope({ a: [["a0", 1]] }, null);
assert.equal(mergeSlpFeedFirstPage(cached, onlyPage), onlyPage, "no further page: the fresh page is the whole feed");
const noLoadedPages = scope({ a: [["a1", 10]] }, "c");
const freshSame = scope(
  {
    a: [
      ["a0", 1],
      ["a1", 10],
    ],
  },
  "c2",
);
assert.equal(mergeSlpFeedFirstPage(noLoadedPages, freshSame), freshSame, "nothing loaded beyond page one");

// New posts wait behind the pill until the reader takes them.
const feed = [
  { post: { createdAt: at(1) }, id: "new" },
  { post: { createdAt: at(10) }, id: "seen1" },
  { post: { createdAt: at(20) }, id: "seen2" },
];
assert.equal(newestSlpFeedTime(feed), new Date(at(1)).getTime());
assert.equal(newestSlpFeedTime([]), null);
const split = holdNewSlpFeedPosts(feed, new Date(at(10)).getTime());
assert.deepEqual(
  split.held.map((item) => item.id),
  ["new"],
);
assert.deepEqual(
  split.shown.map((item) => item.id),
  ["seen1", "seen2"],
);
assert.equal(holdNewSlpFeedPosts(feed, null).shown.length, 3, "no mark yet: everything shows");

// A poll merge never drops a loaded page: the reader's backlog stays, fresh posts join at their
// sort position, newer posts included, and a new post pushed onto page one does not shorten what
// was loaded. The Hub's pill holds the newer ones; a deep walk drops posts the server removed.
const backlog = scope(
  {
    a: [
      ["a1", 10],
      ["a2", 20],
      ["a-old", 500],
    ],
    b: [
      ["b1", 15],
      ["b-old", 600],
    ],
  },
  "cursor-3",
);
const polled = refreshSlpFeedLoadedPosts(
  backlog,
  scope(
    {
      a: [
        ["a0", 1],
        ["a1", 10],
      ],
      b: [
        ["b1", 15],
        ["b2", 30],
      ],
    },
    "cursor-1",
  ),
);
assert.deepEqual(
  polled.creators.map((creator) => creator.posts.map((post) => post.id)),
  [
    ["a0", "a1", "a2", "a-old"],
    ["b1", "b2", "b-old"],
  ],
  "a page-one poll keeps the loaded backlog, admits newer posts and merges fresh posts in order",
);
assert.equal(polled.nextCursor, "cursor-3", "the cursor after the loaded pages is kept");
const quietCreator = scope({ c: [["c1", 400]] }, "cursor-2");
assert.deepEqual(
  refreshSlpFeedLoadedPosts(
    quietCreator,
    scope(
      {
        c: [
          ["c1", 400],
          ["c2", 800],
        ],
      },
      "cursor-4",
    ),
  ).creators[0].posts.map((post) => post.id),
  ["c1", "c2"],
  "a fresh post inside the loaded range joins at its sort position",
);
assert.deepEqual(
  refreshSlpFeedLoadedPosts(
    quietCreator,
    scope(
      {
        c: [
          ["c0", 100],
          ["c1", 400],
        ],
      },
      "cursor-2",
    ),
  ).creators[0].posts.map((post) => post.id),
  ["c0", "c1"],
  "a post newer than the reader's newest is admitted and waits behind the pill",
);

const pageItems = (entries: [string, number][]) =>
  entries.map(([id, minutes]) => ({ post: { id, createdAt: at(minutes) } }));
// A walk drops cached timeline posts the server no longer returns inside the range it covered,
// and keeps the older pages it did not reach. Shelf Stories are not part of the range.
const walkedScope = scope(
  {
    a: [
      ["gone", 1],
      ["a1", 10],
      ["kept-old", 900],
    ],
  },
  "cursor-3",
);
const walkGone = startSlpFeedWalk(walkedScope);
noteSlpFeedWalk(
  walkGone,
  pageItems([
    ["a1", 10],
    ["p15", 15],
  ]),
  0,
  "cursor-1",
);
const walkRemoved = refreshSlpFeedLoadedPosts(
  walkedScope,
  scope(
    {
      a: [
        ["a1", 10],
        ["p15", 15],
      ],
    },
    "cursor-1",
  ),
  walkGone,
);
assert.deepEqual(
  walkRemoved.creators[0]!.posts.map((post) => post.id),
  ["a1", "p15", "kept-old"],
  "a walk drops a post the server removed inside the fetched range and keeps the unfetched backlog",
);
assert.equal(walkRemoved.nextCursor, "cursor-3", "the walk keeps the reader's cursor");
const walkEnd = startSlpFeedWalk(
  scope(
    {
      a: [
        ["gone", 1],
        ["a1", 10],
      ],
    },
    null,
  ),
);
noteSlpFeedWalk(walkEnd, pageItems([["a1", 10]]), 0, null);
assert.deepEqual(
  refreshSlpFeedLoadedPosts(
    scope(
      {
        a: [
          ["gone", 1],
          ["a1", 10],
        ],
      },
      null,
    ),
    scope({ a: [["a1", 10]] }, null),
    walkEnd,
  ).creators[0]!.posts.map((post) => post.id),
  ["a1"],
  "a walk that reaches the end removes every missing cached post",
);
// A walk that reaches the end on a later page removes a deleted post older than anything returned.
const twoPageEnd = startSlpFeedWalk(
  scope(
    {
      a: [
        ["a1", 10],
        ["a-gone", 50],
        ["a-old", 90],
      ],
    },
    "cursor-3",
  ),
);
noteSlpFeedWalk(twoPageEnd, pageItems([["a1", 10]]), 0, "cursor-1");
noteSlpFeedWalk(twoPageEnd, pageItems([["a2", 20]]), 1, null);
assert.equal(twoPageEnd.atEnd, true, "the end of the feed is recorded on a later page too");
assert.equal(slpFeedWalkWantsMore(twoPageEnd, null, true), false);
assert.deepEqual(
  refreshSlpFeedLoadedPosts(
    scope(
      {
        a: [
          ["a1", 10],
          ["a2", 20],
          ["a-gone", 50],
          ["a-old", 90],
        ],
      },
      "cursor-3",
    ),
    scope(
      {
        a: [
          ["a1", 10],
          ["a2", 20],
        ],
      },
      null,
    ),
    twoPageEnd,
  ).creators[0]!.posts.map((post) => post.id),
  ["a1", "a2"],
  "a two-page walk that reaches the end removes every missing cached post",
);
const storyCached = {
  creators: [
    {
      profile: { id: "a" },
      posts: [
        { id: "s1", createdAt: at(50) },
        { id: "old", createdAt: at(900), story: true },
      ],
    },
  ],
  nextCursor: "cursor-2",
};
const storyWalk = startSlpFeedWalk(storyCached);
assert.equal(storyWalk.cachedIds.has("old"), false, "a shelf Story is not a walk target");
noteSlpFeedWalk(
  storyWalk,
  [{ post: { id: "s1", createdAt: at(50) } }, { post: { id: "active", createdAt: at(900), story: true } }],
  0,
  "cursor-5",
);
assert.equal(storyWalk.itemCount, 1, "a shelf Story on page one is not counted");
assert.equal(storyWalk.oldestFetchedAt, new Date(at(50)).getTime(), "a shelf Story does not extend the fetched range");
assert.equal(
  slpFeedWalkWantsMore(storyWalk, "cursor-5", true),
  false,
  "an expired shelf Story does not keep the walk paging",
);
const storyWalked = refreshSlpFeedLoadedPosts(storyCached, scope({ a: [["s1", 50]] }, "cursor-5"), storyWalk);
assert.deepEqual(
  storyWalked.creators[0]!.posts.map((post) => post.id),
  ["s1"],
  "a shelf Story page one no longer sends is dropped after a walk",
);
assert.deepEqual(
  refreshSlpFeedLoadedPosts(storyCached, scope({ a: [["s1", 50]] }, "cursor-5")).creators[0]!.posts.map(
    (post) => post.id,
  ),
  ["s1", "old"],
  "a poll without page-one Story data keeps a cached shelf Story",
);
const metaStory = {
  creators: [
    {
      profile: { id: "a" },
      posts: [{ id: "s2", createdAt: at(40), metadata: { noodlerPostType: "story" } }],
    },
  ],
  nextCursor: null,
};
assert.equal(startSlpFeedWalk(metaStory).cachedIds.size, 0, "story metadata marks a shelf Story too");

// Fresh shell metadata wins, fresh copies update loaded posts, and a new Creator does not rewind
// the reader's cursor.
const metaCurrent = {
  creators: [
    {
      profile: { id: "a", handle: "old" },
      subscribed: false,
      followed: true,
      posts: [{ id: "a1", createdAt: at(10) }],
    },
  ],
  viewer: { id: "v", name: "old" },
  nextCursor: "cursor-2",
};
const metaFresh = {
  creators: [
    {
      profile: { id: "a", handle: "new" },
      subscribed: true,
      followed: false,
      posts: [{ id: "a1", createdAt: at(10), likes: 3 }],
    },
    {
      profile: { id: "c", handle: "new-creator" },
      subscribed: false,
      followed: false,
      posts: [{ id: "c1", createdAt: at(5) }],
    },
  ],
  viewer: { id: "v", name: "new" },
  nextCursor: "cursor-1",
};
const metaMerged = refreshSlpFeedLoadedPosts(metaCurrent, metaFresh);
assert.equal(metaMerged.creators[0]!.profile.handle, "new", "fresh Creator metadata wins");
assert.equal(metaMerged.creators[0]!.subscribed, true);
assert.equal(metaMerged.creators[0]!.followed, false);
assert.equal(metaMerged.viewer.name, "new", "fresh viewer metadata wins");
assert.deepEqual(
  metaMerged.creators[0]!.posts,
  [{ id: "a1", createdAt: at(10), likes: 3 }],
  "fresh copies update loaded posts",
);
assert.deepEqual(
  metaMerged.creators[1]!.posts.map((post) => post.id),
  ["c1"],
  "a new Creator keeps its posts",
);
assert.equal(metaMerged.nextCursor, "cursor-2", "a new Creator does not rewind the reader's cursor");

// An empty fresh page clears stale posts and takes fresh metadata.
const stale = scope({ a: [["a1", 10]] }, "cursor-2");
const emptyFresh = { ...scope({ a: [] }, null), viewer: { id: "v", name: "fresh" } };
const cleared = refreshSlpFeedLoadedPosts(stale, emptyFresh);
assert.equal(cleared, emptyFresh, "an empty fresh page clears the loaded backlog");
assert.deepEqual(cleared.creators[0]!.posts, []);

// A Creator gone from the fresh shell is dropped from the feed.
const droppedCreator = refreshSlpFeedLoadedPosts(
  scope({ a: [["a1", 10]], b: [["b1", 20]] }, "cursor-2"),
  scope({ a: [["a1", 10]] }, "cursor-1"),
);
assert.deepEqual(
  droppedCreator.creators.map((creator) => creator.profile.id),
  ["a"],
);

// Cursor edges: no loaded pages takes the fresh cursor; a fully loaded feed stays fully loaded.
assert.equal(
  refreshSlpFeedLoadedPosts(scope({ a: [] }, null), scope({ a: [["a0", 1]] }, "cursor-1")).nextCursor,
  "cursor-1",
  "a scope with no loaded pages takes the fresh cursor",
);
assert.equal(
  refreshSlpFeedLoadedPosts(
    scope({ a: [["a1", 10]] }, null),
    scope(
      {
        a: [
          ["a0", 1],
          ["a1", 10],
        ],
      },
      "cursor-1",
    ),
  ).nextCursor,
  null,
  "a fully loaded feed stays fully loaded when a new post arrives",
);

// The deep reload stops after the pages the reader loaded instead of walking all history.
const serverPage = (page: number) =>
  pageItems(
    Array.from({ length: 3 }, (_, index) => {
      const postNumber = page * 3 + index + 1;
      return [`p${postNumber}`, postNumber * 10] as [string, number];
    }),
  );
const sixLoaded = scope(
  {
    a: [
      ["p1", 10],
      ["p2", 20],
      ["p3", 30],
      ["p4", 40],
      ["p5", 50],
      ["p6", 60],
    ],
  },
  "cursor-3",
);
const pagesWalk = startSlpFeedWalk(sixLoaded);
let fetchedPages = 1;
noteSlpFeedWalk(pagesWalk, serverPage(0), 0, "cursor-1");
let nextCursor: string | null = "cursor-1";
while (slpFeedWalkWantsMore(pagesWalk, nextCursor, true)) {
  fetchedPages += 1;
  noteSlpFeedWalk(
    pagesWalk,
    serverPage(fetchedPages - 1),
    fetchedPages - 1,
    fetchedPages < 5 ? `cursor-${fetchedPages}` : null,
  );
  nextCursor = fetchedPages < 5 ? `cursor-${fetchedPages}` : null;
}
assert.equal(fetchedPages, 2, "a deep reload fetches only the pages the reader had loaded");

// A deleted cached post does not keep the deep reload walking past the reader's oldest post.
const deleteWalk = startSlpFeedWalk(
  scope(
    {
      a: [
        ["p1", 10],
        ["p-gone", 20],
        ["p3", 30],
      ],
    },
    "cursor-2",
  ),
);
noteSlpFeedWalk(
  deleteWalk,
  pageItems([
    ["p1", 10],
    ["p2", 25],
    ["p3", 30],
  ]),
  0,
  "cursor-1",
);
assert.equal(slpFeedWalkWantsMore(deleteWalk, "cursor-1", true), true, "a deleted cached post keeps the walk going");
noteSlpFeedWalk(deleteWalk, pageItems([["p4", 40]]), 1, "cursor-2");
assert.equal(
  slpFeedWalkWantsMore(deleteWalk, "cursor-2", true),
  false,
  "the walk stops once it passes the reader's oldest cached post",
);

// A poll fetches until it covers the loaded count; when new posts pushed the loaded ones out of
// page one, it keeps paging until it reaches the reader's newest cached post.
const pollWalk = startSlpFeedWalk(
  scope(
    {
      a: [
        ["p1", 10],
        ["p2", 20],
        ["p3", 30],
        ["p4", 40],
      ],
    },
    "cursor-2",
  ),
);
noteSlpFeedWalk(
  pollWalk,
  pageItems([
    ["p0", 5],
    ["p1", 10],
    ["p2", 20],
    ["p3", 30],
  ]),
  0,
  "cursor-1",
);
assert.equal(slpFeedWalkWantsMore(pollWalk, "cursor-1", false), false, "a poll stops once it covers the loaded count");
noteSlpFeedWalk(pollWalk, pageItems([["p4", 40]]), 1, "cursor-2");
const pushedWalk = startSlpFeedWalk(
  scope(
    {
      a: [
        ["p1", 10],
        ["p2", 20],
      ],
    },
    "cursor-2",
  ),
);
noteSlpFeedWalk(
  pushedWalk,
  pageItems([
    ["p0", 5],
    ["p1", 10],
  ]),
  0,
  "cursor-1",
);
assert.equal(
  slpFeedWalkWantsMore(pushedWalk, "cursor-1", false),
  false,
  "the poll stops once page one reaches the reader's newest cached post",
);
const buriedWalk = startSlpFeedWalk(scope({ a: [["p1", 10]] }, "cursor-2"));
noteSlpFeedWalk(
  buriedWalk,
  pageItems([
    ["new1", 1],
    ["new2", 5],
  ]),
  0,
  "cursor-1",
);
assert.equal(
  slpFeedWalkWantsMore(buriedWalk, "cursor-1", false),
  true,
  "a page one of only newer posts keeps the poll paging",
);
noteSlpFeedWalk(buriedWalk, pageItems([["p1", 10]]), 1, "cursor-2");
assert.equal(
  slpFeedWalkWantsMore(buriedWalk, "cursor-2", false),
  false,
  "the poll stops once it reaches the reader's cached newest post",
);
const newestAtEnd = startSlpFeedWalk(scope({ a: [["p1", 10]] }, null));
noteSlpFeedWalk(newestAtEnd, pageItems([["p0", 5]]), 0, "cursor-1");
assert.equal(slpFeedWalkWantsMore(newestAtEnd, "cursor-1", false), true);
noteSlpFeedWalk(newestAtEnd, pageItems([["p0b", 7]]), 1, "cursor-2");
assert.equal(slpFeedWalkWantsMore(newestAtEnd, "cursor-2", false), true);
noteSlpFeedWalk(newestAtEnd, pageItems([["p1", 10]]), 2, "cursor-3");
assert.equal(slpFeedWalkWantsMore(newestAtEnd, "cursor-3", false), false);

// A post being commented on, and the posts already in front of it, stay put when new posts arrive.
const pinned = holdNewSlpFeedPosts(
  [
    { post: { id: "fresh", createdAt: at(1) } },
    { post: { id: "above", createdAt: at(5) } },
    { post: { id: "commented", createdAt: at(30) } },
    { post: { id: "below", createdAt: at(40) } },
  ],
  new Date(at(10)).getTime(),
  () => false,
  "commented",
  new Set(["above"]),
);
assert.deepEqual(
  pinned.shown.map((item) => item.post.id),
  ["above", "commented", "below"],
);
assert.deepEqual(
  pinned.held.map((item) => item.post.id),
  ["fresh"],
);
const pinnedBySeen = holdNewSlpFeedPosts(
  [{ post: { id: "fresh", createdAt: at(1) } }, { post: { id: "open-composer", createdAt: at(12) } }],
  new Date(at(10)).getTime(),
  () => false,
  null,
  new Set(["open-composer"]),
);
assert.deepEqual(
  pinnedBySeen.held.map((item) => item.post.id),
  ["fresh"],
  "posting a comment on a held post keeps the posts around it in place",
);
const emptySeen = { key: "p:all", ids: new Set<string>() };
const seenState = seenSlpFeedState(
  emptySeen,
  "p:all",
  feed.map((item) => ({ post: item })),
  2,
);
assert.deepEqual([...seenState.ids], ["new", "seen1"], "the drawn posts are remembered for their mark");
assert.deepEqual([...emptySeen.ids], [], "a discarded render does not leak ids into the seen state");
assert.equal(
  seenSlpFeedState(
    seenState,
    "p:all",
    feed.map((item) => ({ post: item })),
    2,
  ),
  seenState,
  "with nothing new drawn the state is kept",
);
const switchedSeen = seenSlpFeedState(
  seenState,
  "p:following",
  feed.map((item) => ({ post: item })),
  1,
);
assert.deepEqual([...switchedSeen.ids], ["new"], "switching persona or tab starts a fresh set");
assert.deepEqual([...seenState.ids], ["new", "seen1"], "the old mark is untouched");
const ownSeen = seenSlpFeedState(
  { key: "p:all", ids: new Set<string>() },
  "p:all",
  [
    { post: { id: "own" }, own: true },
    { post: { id: "other" }, own: false },
  ],
  2,
  ({ own }) => own,
);
assert.deepEqual([...ownSeen.ids], ["other"], "the reader's own posts are not remembered as pinned");
const ownSplit = holdNewSlpFeedPosts(
  [{ post: { id: "own", createdAt: at(1) } }, { post: { id: "fresh-by-other", createdAt: at(5) } }],
  new Date(at(10)).getTime(),
  ({ post }) => post.id === "own",
  null,
  ownSeen.ids,
);
assert.deepEqual(
  ownSplit.held.map((item) => item.post.id),
  ["fresh-by-other"],
  "an own post does not pin newer posts below it",
);

// No refresh action; new posts are checked every 30 s (not in the background) and use the pill.
// The cheap unseen count polls at 30 s and refreshes the feed on a change; the full feed polls slowly.
assert.match(viewerHooks, /refetchInterval: enabled && personaId \? 180_000 : false,/u);
assert.doesNotMatch(hub, /onRefresh|isRefreshing|headerMenuRef|RefreshCw/u);
assert.doesNotMatch(host, /onRefresh=|isRefreshing=/u);
assert.match(
  viewerHooks,
  /refetchInterval: enabled && personaId \? 30_000 : false,\s*refetchIntervalInBackground: false/u,
);
assert.match(hub, /const newestFeedAt = newestSlpFeedTime\(fullFeed\);/u);
// A page-one poll merges into the loaded feed; a deep reload walks the loaded pages and merges too.
assert.match(viewerHooks, /noteSlpFeedWalk\(walk, added, pages, more\.nextCursor\);/u);
assert.match(
  viewerHooks,
  /const latest = qc\.getQueryData<[\s\S]{0,160}?\(\s*slpKeys\.viewer\(personaId \?\? "none"\),\s*\);\s*return refreshSlpFeedLoadedPosts\(latest as typeof fresh \| undefined, fresh, walk\);/u,
);
assert.match(
  viewerHooks,
  /for \(let next = page\.nextCursor; slpFeedWalkWantsMore\(walk, next, deep\); pages \+= 1\)/u,
);
assert.match(viewerHooks, /noteSlpFeedWalk\(walk, page\.items, 0, page\.nextCursor\);/u);
assert.match(
  hub,
  /if \(searchTerm\) return;\s*setSeen\(\(current\) => seenSlpFeedState\(current, feedMarkKey, feed, visibleFeedCount, isOwnSlpPost\)\);/u,
);
assert.match(
  hub,
  /holdNewSlpFeedPosts\(\s*fullFeed,\s*!searchTerm && feedMark\?\.key === feedMarkKey \? feedMark\.at : null,/u,
);
assert.match(hub, /data-component="SlurpHome\.NewPosts"/u);
assert.match(hub, /sticky top-\[68px\] z-20 flex h-0/u, "the pill floats without moving the feed");
assert.match(hub, /aria-live="polite"/u);
assert.equal(en["ui.slurp.feed.newPosts_one"], "{{count}} new post");
assert.equal(en["ui.slurp.feed.newPosts_other"], "{{count}} new posts");

// Points 1–3: one bar glass; no reserved padding in the shell; list ends and bottom bars keep the room.
assert.match(
  chrome,
  /export const SLP_BAR_GLASS_CLASS =\s*"bg-\[color-mix\(in_srgb,var\(--noodle-accent\)_6%,var\(--slurp-glass\)\)\] backdrop-blur-xl";/u,
);
const nav = shell.slice(shell.indexOf("<nav\n          ref={setMobileNav}"));
assert.match(nav, /SLP_BAR_GLASS_CLASS/u);
assert.match(hub, /data-component="SlurpHome\.StickyHeader"/u);
assert.match(hub, /SLP_BAR_GLASS_CLASS,\s*HIDE_ON_SCROLL_CLASS/u);
assert.doesNotMatch(shell, /pb-\[calc\(66px/u, "no space reserved for the nav under every screen");
assert.match(shell, /\[--slp-nav-space:calc\(3\.5rem\+22px\+var\(--slurp-bottom-safe-inset\)\)\]/u);
assert.match(shell, /@min-\[1024px\]:\[--slp-nav-space:0px\]/u);
assert.match(
  entry,
  /\.slp-page-scroll:not\(:has\(\.slp-page-scroll\)\)::after \{[^}]*height: var\(--slp-nav-space, 0px\)/u,
);
for (const [file, count] of [
  ["app/screens/SlpScreenHub.tsx", 1],
  ["app/screens/SlpHubDiscover.tsx", 1],
  ["app/screens/SlpHomeCreatorFlow.tsx", 1],
  ["app/screens/SlpHomeHelpers.tsx", 1],
  ["app/screens/SlpHomeDestinations.tsx", 1],
  ["app/screens/SlpScreenMessages.tsx", 1],
  ["features/messages/SlpMessages.tsx", 1],
  ["app/backstage/SlpBackstageShell.tsx", 1],
  ["app/SlpHomeHost.tsx", 1],
] as const) {
  assert.equal(
    (src(file).match(/overflow-y-auto[^"]*", SLP_PAGE_SCROLL_CLASS|SLP_PAGE_SCROLL_CLASS,\s*\)/gu) ?? []).length,
    count,
    file,
  );
}
assert.match(src("features/messages/SlpThreadComposer.tsx"), /mb-\[var\(--slp-nav-live,0px\)\]/u);
assert.match(src("features/creators/SlpStageProfileForm.tsx"), /sticky bottom-\[var\(--slp-nav-live,0px\)\]/u);

// Slower, softer bars (design easing); reduced motion keeps them still. On a phone, 360 ms still felt
// abrupt, the glide is now 450–550 ms.
const bar = Number(motion.match(/bar: (\d+),/u)?.[1]);
assert.ok(bar >= 450 && bar <= 550, `bar motion ${bar} ms`);
// The bars glide on their own even ease-in-out, not the front-loaded design ease.
assert.match(chrome, /bar\.style\.transition = `transform \$\{SLP_MOTION\.bar\}ms \$\{SLP_MOTION\.barEase\}`/u);
assert.match(motion, /barEase: "cubic-bezier\(0\.37, 0, 0\.63, 1\)"/u);
assert.match(chrome, /if \(!scroller \|\| !bar \|\| reduceMotion\) return;/u);

// Pictures wait in a shimmering frame, then fade in and un-blur; the image rules stay at zero
// specificity so a picture's own opacity/blur wins.
assert.match(
  chrome,
  /export const slpImgFade = \{ "data-slp-fade": "", onLoad: markSlpImgLoaded, onError: markSlpImgLoaded \}/u,
);
assert.match(entry, /:where\(img\[data-slp-fade\]\) \{\s*opacity: 0; filter: blur\(12px\);/u);
assert.match(entry, /:where\(img\[data-slp-fade\]\[data-slp-loaded\]\) \{ opacity: 1; filter: none; \}/u);
assert.match(entry, /\.slp-img-frame:not\(:has\(> img\[data-slp-loaded\]\)\) \{/u);
assert.match(entry, /prefers-reduced-motion: reduce\) \{\s*:where\(img\[data-slp-fade\]\) \{ filter: none;/u);
for (const file of [
  // The post card's picture moved into its adaptive frame component.
  "modules/post/SlpPostMediaFrame.tsx",
  "app/screens/SlpHomeHelpers.tsx",
  "app/screens/SlpScreenMoments.tsx",
  "modules/story/SlpStoryTile.tsx",
  "app/screens/SlpScreenProfile.tsx",
  "modules/post/SlpLockedMedia.tsx",
  "base/media/SlpPostImageCropEditor.tsx",
]) {
  assert.match(src(file), /\{\.\.\.slpImgFade\}/u, file);
}
// Avatars: initials hold the frame until the picture arrives (and stay if it fails).
assert.match(
  chrome,
  /if \(account\.avatarUrl\) \{[\s\S]*?SLP_IMG_FRAME_CLASS[\s\S]*?data-slp-img-placeholder[\s\S]*?\{\.\.\.slpImgFade\}/u,
);
assert.match(
  chrome,
  /<img key=\{resolved\} src=\{resolved\} \{\.\.\.slpImgFade\} \{\.\.\.props\} \/>/u,
  "SlurpMediaImg fades by default",
);

// Sparkle stays on signature surfaces, rewards and story rings.
assert.match(sparkle, /export function SlpShimmer/u);
assert.match(sparkle, /export function SlpRingGlint/u);

console.log("slurp2 step 3.1 shell polish: ok");
