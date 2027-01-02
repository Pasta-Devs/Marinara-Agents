// The feed keeps itself fresh (the refresh action is gone). Two pure rules, so a test can
// run them without a render:
// - a background refetch of page one must not drop the older pages the reader loaded with "Load more";
// - posts that arrive while the reader is on the feed wait behind a "New posts" pill instead of
//   pushing what they are reading down the screen.

type FeedScope = {
  creators: { profile: { id: string }; posts: { id: string; createdAt: string }[] }[];
  nextCursor?: unknown;
};

const time = (value: string) => new Date(value).getTime();

/**
 * Merges a fresh first page into the cached feed. Page one comes only from the server (so a post that
 * left it disappears); posts older than the whole fresh page are the reader's loaded pages and stay,
 * with the cursor that follows them.
 * ponytail: a loaded-page post deleted elsewhere stays until the feed reloads; a full re-page fixes it if that matters.
 */
export function mergeSlpFeedFirstPage<Scope extends FeedScope>(current: Scope | undefined, fresh: Scope): Scope {
  if (!current || !fresh.nextCursor) return fresh;
  const freshTimes = fresh.creators.flatMap((creator) => creator.posts.map((post) => time(post.createdAt)));
  if (freshTimes.length === 0) return fresh;
  const oldestFresh = Math.min(...freshTimes);
  const loadedByCreator = new Map(
    current.creators.map((creator) => [
      creator.profile.id,
      creator.posts.filter((post) => time(post.createdAt) < oldestFresh),
    ]),
  );
  let kept = 0;
  const creators = fresh.creators.map((creator) => {
    const freshIds = new Set(creator.posts.map((post) => post.id));
    const older = (loadedByCreator.get(creator.profile.id) ?? []).filter((post) => !freshIds.has(post.id));
    kept += older.length;
    return older.length ? { ...creator, posts: [...creator.posts, ...older] } : creator;
  });
  return kept ? ({ ...fresh, creators, nextCursor: current.nextCursor ?? null } as Scope) : fresh;
}

/**
 * The loaded feed (page one plus every "Load more" page) for a cached scope whose page one the
 * server just re-sent. Fresh shell metadata (profile, subscription, follow state, viewer) wins, and
 * fresh copies of loaded posts replace their cached copies. Every cached post stays in its place,
 * pages that fell out of page one stay, the reader's cursor stays, and posts the server has not sent
 * yet go in at their own sort position. A background poll or an unseen-count bump therefore never
 * shortens the backlog the reader loaded. An empty fresh page clears the loaded backlog.
 */
export function refreshSlpFeedLoadedPosts<Scope extends FeedScope>(current: Scope | undefined, fresh: Scope): Scope {
  if (!current) return fresh;
  const freshPosts = fresh.creators.flatMap((creator) => creator.posts);
  // The server has nothing left for this scope: use its fresh shell instead of keeping stale posts.
  if (freshPosts.length === 0) return fresh;
  const oldestFresh = Math.min(...freshPosts.map((post) => time(post.createdAt)));
  const currentTimes = current.creators.flatMap((creator) => creator.posts.map((post) => time(post.createdAt)));
  const currentNewest = currentTimes.length ? Math.max(...currentTimes) : null;
  const currentByCreator = new Map(current.creators.map((creator) => [creator.profile.id, creator]));
  const creators = fresh.creators.map((creator) => {
    const cachedCreator = currentByCreator.get(creator.profile.id);
    // A Creator the reader's cache did not have keeps the posts the fresh page came with.
    if (!cachedCreator) return creator;
    const freshById = new Map(creator.posts.map((post) => [post.id, post]));
    const cachedPosts = cachedCreator.posts.map((post) => freshById.get(post.id) ?? post);
    const known = new Set(cachedCreator.posts.map((post) => post.id));
    // A missing post fills in only inside the range the reader loaded: at or below their newest
    // post and not older than the whole fresh page. A post above their newest came from a page
    // one that slipped past them (it waits for the pill) and one below it for Load more.
    const incoming = creator.posts.filter((post) => {
      if (known.has(post.id)) return false;
      const at = time(post.createdAt);
      if (currentNewest === null) return true;
      return at <= currentNewest && at >= oldestFresh;
    });
    const all = [...cachedPosts, ...incoming].sort(
      (left, right) => time(right.createdAt) - time(left.createdAt) || right.id.localeCompare(left.id),
    );
    return { ...creator, posts: all };
  });
  // Keep the reader's cursor whenever they had loaded anything, so a new Creator or a fresh page
  // cannot rewind Load more to page one. A scope with no loaded pages takes the fresh page's cursor.
  const hadLoaded = currentTimes.length > 0 || Boolean(current.nextCursor);
  const nextCursor = hadLoaded ? (current.nextCursor ?? null) : (fresh.nextCursor ?? null);
  return { ...fresh, creators, nextCursor } as Scope;
}

/** Progress of one page walk: the cached posts to recover and what the walk has seen so far. */
export type SlpFeedWalk = {
  cachedIds: ReadonlySet<string>;
  cachedCount: number;
  oldestCachedAt: number | null;
  seenIds: Set<string>;
  itemCount: number;
  oldestFetchedAt: number | null;
};

export function startSlpFeedWalk(cached: FeedScope | undefined): SlpFeedWalk {
  const posts = cached?.creators.flatMap((creator) => creator.posts) ?? [];
  const times = posts.map((post) => time(post.createdAt));
  return {
    cachedIds: new Set(posts.map((post) => post.id)),
    cachedCount: posts.length,
    oldestCachedAt: times.length ? Math.min(...times) : null,
    seenIds: new Set<string>(),
    itemCount: 0,
    oldestFetchedAt: null,
  };
}

export function noteSlpFeedWalk<Item extends { post: { id: string; createdAt: string } }>(
  walk: SlpFeedWalk,
  items: readonly Item[],
): void {
  walk.itemCount += items.length;
  for (const item of items) {
    walk.seenIds.add(item.post.id);
    const at = time(item.post.createdAt);
    if (walk.oldestFetchedAt === null || at < walk.oldestFetchedAt) walk.oldestFetchedAt = at;
  }
}

/**
 * Whether the viewer feed walk should fetch the next page. A poll walks until it has at least as
 * many items as the reader had loaded. A deep reload stops as soon as every cached post is back, or
 * once the walk has passed the reader's oldest cached post (so a post deleted elsewhere does not
 * walk to the end of the server's history).
 */
export function slpFeedWalkWantsMore(walk: SlpFeedWalk, next: unknown, deep: boolean): boolean {
  if (!next) return false;
  if (!deep) return walk.itemCount < walk.cachedCount;
  if (walk.cachedIds.size === 0) return false;
  let missing = false;
  for (const id of walk.cachedIds) {
    if (!walk.seenIds.has(id)) {
      missing = true;
      break;
    }
  }
  if (!missing) return false;
  if (walk.oldestFetchedAt !== null && walk.oldestCachedAt !== null && walk.oldestFetchedAt < walk.oldestCachedAt) {
    return false;
  }
  return true;
}

/**
 * Splits a newest-first feed at the reader's mark: posts newer than `acceptedAt` are held back for the
 * "New posts" pill, the rest are shown. No mark yet (first load) shows everything. The reader's own
 * posts (`isOwn`) are never held: they just made them and expect to see them at once. A post that
 * stays pinned holds the whole list below it: its own comment (`keptPostId`) and any post the reader
 * already has in front of it on screen (`seenIds`), so new content never moves the post being read.
 */
export function holdNewSlpFeedPosts<Item extends { post: { createdAt: string; id: string } }>(
  feed: readonly Item[],
  acceptedAt: number | null,
  isOwn: (item: Item) => boolean = () => false,
  keptPostId: string | null = null,
  seenIds?: ReadonlySet<string>,
): { shown: Item[]; held: Item[] } {
  if (acceptedAt === null) return { shown: [...feed], held: [] };
  const shown: Item[] = [];
  const held: Item[] = [];
  let pinnedBelow = false;
  for (const item of feed) {
    const pinned = item.post.id === keptPostId || seenIds?.has(item.post.id) === true;
    if (time(item.post.createdAt) > acceptedAt && !isOwn(item) && !pinned && !pinnedBelow) {
      held.push(item);
      continue;
    }
    // Everything below a pinned post stays put, whatever its time.
    shown.push(item);
    if (pinned) pinnedBelow = true;
  }
  return { shown, held };
}

/**
 * Remembers the posts drawn so far for one mark, starting fresh when the mark (persona or tab)
 * changes. Returns a new Set instead of mutating `state` so a discarded render cannot leak ids, and
 * returns the same state when nothing new was drawn. The reader's own posts are not recorded.
 */
export function seenSlpFeedState<Item extends { post: { id: string } }>(
  state: { key: string; ids: Set<string> },
  key: string,
  shown: readonly Item[],
  drawn: number,
  isOwn?: (item: Item) => boolean,
): { key: string; ids: Set<string> } {
  const base = state.key === key ? state : { key, ids: new Set<string>() };
  let ids: Set<string> | null = null;
  for (const item of shown.slice(0, drawn)) {
    if (isOwn?.(item) || base.ids.has(item.post.id) || ids?.has(item.post.id)) continue;
    ids ??= new Set(base.ids);
    ids.add(item.post.id);
  }
  return ids ? { key, ids } : base;
}

/** The mark for a feed: its newest post's time, or null while it is empty. */
export function newestSlpFeedTime(feed: readonly { post: { createdAt: string } }[]): number | null {
  let newest: number | null = null;
  for (const { post } of feed) {
    const at = time(post.createdAt);
    if (newest === null || at > newest) newest = at;
  }
  return newest;
}
