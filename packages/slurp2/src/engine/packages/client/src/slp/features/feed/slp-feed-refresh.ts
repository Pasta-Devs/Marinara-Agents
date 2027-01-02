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
 * server just re-sent. Unlike `mergeSlpFeedFirstPage`, this only ever adds to what the reader has:
 * every cached post stays in its place, pages that fell out of page one stay, the reader's cursor
 * stays, and posts the server has not sent yet go in at their own sort position. A background poll
 * or an unseen-count bump therefore never shortens the backlog the reader loaded.
 */
export function refreshSlpFeedLoadedPosts<Scope extends FeedScope>(current: Scope | undefined, fresh: Scope): Scope {
  if (!current) return fresh;
  const freshTimes = fresh.creators.flatMap((creator) => creator.posts.map((post) => time(post.createdAt)));
  // No fresh posts to compare against: nothing to merge, so keep what the reader has.
  if (freshTimes.length === 0) return current;
  const oldestFresh = Math.min(...freshTimes);
  const currentTimes = current.creators.flatMap((creator) => creator.posts.map((post) => time(post.createdAt)));
  const currentNewest = currentTimes.length ? Math.max(...currentTimes) : null;
  const freshByCreator = new Map(fresh.creators.map((creator) => [creator.profile.id, creator.posts]));
  const creators = current.creators.map((creator) => {
    const freshPosts = freshByCreator.get(creator.profile.id) ?? [];
    const known = new Set(creator.posts.map((post) => post.id));
    // A missing post fills in only inside the range the reader loaded: at or below their newest
    // post and not older than the whole fresh page. A post above their newest came from a page
    // one that slipped past them (it waits for the pill) and one below it for Load more.
    const incoming = freshPosts.filter((post) => {
      if (known.has(post.id)) return false;
      const at = time(post.createdAt);
      if (currentNewest === null) return true;
      return at <= currentNewest && at >= oldestFresh;
    });
    if (incoming.length === 0) return creator;
    const all = [...creator.posts, ...incoming].sort(
      (left, right) => time(right.createdAt) - time(left.createdAt) || right.id.localeCompare(left.id),
    );
    return { ...creator, posts: all };
  });
  // Creators the fresh shell gained (a new Creator) keep whatever posts came with them.
  const freshOnly = fresh.creators.filter(
    (creator) => !current.creators.some((known) => known.profile.id === creator.profile.id),
  );
  const nextCursor =
    current.creators.length > 0 && freshOnly.length === 0
      ? (current.nextCursor ?? null)
      : (fresh.nextCursor ?? current.nextCursor ?? null);
  return { ...fresh, creators: [...creators, ...freshOnly], nextCursor } as Scope;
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

/** Remembers the posts drawn so far for one mark, starting fresh when the mark (persona or tab) changes. */
export function seenSlpFeedState(
  state: { key: string; ids: Set<string> },
  key: string,
  shown: readonly { post: { id: string } }[],
  drawn: number,
): { key: string; ids: Set<string> } {
  const next = state.key === key ? state : { key, ids: new Set<string>() };
  for (const item of shown.slice(0, drawn)) next.ids.add(item.post.id);
  return next;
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
