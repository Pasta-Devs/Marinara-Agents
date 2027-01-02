// The feed keeps itself fresh (the refresh action is gone). Two pure rules, so a test can
// run them without a render:
// - a background refetch of page one must not drop the older pages the reader loaded with "Load more";
// - posts that arrive while the reader is on the feed wait behind a "New posts" pill instead of
//   pushing what they are reading down the screen.

type FeedPost = { id: string; createdAt: string; story?: boolean; metadata?: Record<string, unknown> | null };
type FeedCreator = { profile: { id: string }; posts: FeedPost[] };
type FeedScope = { creators: FeedCreator[]; nextCursor?: unknown };

const time = (value: string) => new Date(value).getTime();

/**
 * Merges a fresh first page into the cached feed. Page one comes only from the server (so a post that
 * left it disappears); posts older than the whole fresh page are the reader's loaded pages and stay,
 * with the cursor that follows them.
 * ponytail: a loaded-page post deleted elsewhere stays until the feed reloads; a full re-page fixes it if that matters.
 */
export function mergeSlpFeedFirstPage<Scope extends FeedScope>(current: Scope | undefined, fresh: Scope): Scope {
  if (!current || !fresh.nextCursor) return fresh;
  const freshTimes: number[] = [];
  for (const creator of fresh.creators) for (const post of creator.posts) freshTimes.push(time(post.createdAt));
  if (freshTimes.length === 0) return fresh;
  let oldestFresh = freshTimes[0]!;
  for (const at of freshTimes) if (at < oldestFresh) oldestFresh = at;
  const loadedByCreator = new Map<string, FeedPost[]>();
  for (const creator of current.creators) {
    const older: FeedPost[] = [];
    for (const post of creator.posts) if (time(post.createdAt) < oldestFresh) older.push(post);
    if (older.length) loadedByCreator.set(creator.profile.id, older);
  }
  let kept = 0;
  const creators = fresh.creators.map((creator) => {
    const freshIds = new Set<string>();
    for (const post of creator.posts) freshIds.add(post.id);
    const older: FeedPost[] = [];
    for (const post of loadedByCreator.get(creator.profile.id) ?? []) if (!freshIds.has(post.id)) older.push(post);
    kept += older.length;
    return older.length ? { ...creator, posts: [...creator.posts, ...older] } : creator;
  });
  return kept ? ({ ...fresh, creators, nextCursor: current.nextCursor ?? null } as Scope) : fresh;
}

/** Active Stories ride along with page one outside the cursor; they are not cursor-paged posts. */
const isShelfStory = (post: { story?: boolean; metadata?: Record<string, unknown> | null }) =>
  post.story === true || post.metadata?.noodlerPostType === "story";

type WalkItem = {
  post: { id: string; createdAt: string; story?: boolean; metadata?: Record<string, unknown> | null };
};

/** Progress of one viewer feed walk: the cached timeline posts and what the walk has seen so far. */
export type SlpFeedWalk = {
  cachedIds: ReadonlySet<string>;
  newestCachedAt: number | null;
  oldestCachedAt: number | null;
  seenIds: Set<string>;
  itemCount: number;
  oldestFetchedAt: number | null;
  atEnd: boolean;
  storiesFetched: boolean;
};

/** What a walk has covered so far (read from the hook, written by `noteSlpFeedWalk`). */
export type SlpFeedWalkProgress = Pick<
  SlpFeedWalk,
  | "cachedIds"
  | "newestCachedAt"
  | "oldestCachedAt"
  | "seenIds"
  | "itemCount"
  | "oldestFetchedAt"
  | "atEnd"
  | "storiesFetched"
>;

export function startSlpFeedWalk(cached: FeedScope | undefined): SlpFeedWalk {
  const posts: FeedPost[] = [];
  for (const creator of cached?.creators ?? [])
    for (const post of creator.posts) if (!isShelfStory(post)) posts.push(post);
  const times = posts.map((post) => time(post.createdAt));
  return {
    cachedIds: new Set(posts.map((post) => post.id)),
    newestCachedAt: times.length ? Math.max(...times) : null,
    oldestCachedAt: times.length ? Math.min(...times) : null,
    seenIds: new Set<string>(),
    itemCount: 0,
    oldestFetchedAt: null,
    atEnd: false,
    storiesFetched: false,
  };
}

/** Notes a fetched page. Page one carries the complete active Story list, so it marks it as sent. */
export function noteSlpFeedWalk<Item extends WalkItem>(
  walk: SlpFeedWalk,
  items: readonly Item[],
  page: number,
  next?: unknown,
): void {
  for (const item of items) {
    if (isShelfStory(item.post)) continue;
    walk.itemCount += 1;
    walk.seenIds.add(item.post.id);
    const at = time(item.post.createdAt);
    if (walk.oldestFetchedAt === null || at < walk.oldestFetchedAt) walk.oldestFetchedAt = at;
  }
  if (page === 0) walk.storiesFetched = true;
  if (!next) walk.atEnd = true;
}

/**
 * Whether the viewer feed walk should fetch the next page. A deep reload stops once every cached
 * post is back, or once it has covered the loaded range (the end of the feed, or past the reader's
 * oldest cached post), so a post deleted elsewhere does not walk the rest of the server's history.
 * A poll stops once it has covered the loaded count, and keeps going when new posts pushed the
 * loaded ones back, until it reaches the reader's newest cached post or the end.
 */
export function slpFeedWalkWantsMore(walk: SlpFeedWalk, next: unknown, deep: boolean): boolean {
  if (!next) return false;
  if (deep) {
    if (walk.cachedIds.size === 0) return false;
    if ([...walk.cachedIds].every((id) => walk.seenIds.has(id))) return false;
    if (walk.oldestFetchedAt !== null && walk.oldestCachedAt !== null && walk.oldestFetchedAt < walk.oldestCachedAt) {
      return false;
    }
    return true;
  }
  const reachedCachedNewest =
    walk.oldestFetchedAt === null || walk.newestCachedAt === null || walk.oldestFetchedAt <= walk.newestCachedAt;
  if (reachedCachedNewest && walk.itemCount >= walk.cachedIds.size) return false;
  return true;
}

/**
 * The loaded feed (page one plus every "Load more" page) for a cached scope whose page one the
 * server just re-sent. Fresh shell metadata (profile, subscription, follow state, viewer) wins, and
 * fresh copies of loaded posts replace their cached copies. Every fresh post is admitted, newer
 * ones included; `holdNewSlpFeedPosts` then shows the reader's own posts and holds the rest behind
 * the "New posts" pill. After a walk (`walk` present) cached timeline posts the server no longer
 * returned inside the range the walk covered are dropped, or every missing cached timeline post
 * once the walk reached the end of the feed; pages the walk did not reach stay. Shelf Stories ride
 * along with page one outside the cursor, so the walk never expects them back; page one carries the
 * complete active Story list, so stale cached Stories are dropped once that list was fetched. A
 * Creator that left the shell is dropped from the feed, and a fresh page with no posts clears the
 * loaded backlog. The reader's cursor stays once any page was loaded, so the backlog never shrinks.
 */
export function refreshSlpFeedLoadedPosts<Scope extends FeedScope>(
  current: Scope | undefined,
  fresh: Scope,
  walk?: SlpFeedWalkProgress,
): Scope {
  if (!current) return fresh;
  let freshPostCount = 0;
  for (let index = 0; index < fresh.creators.length; index += 1) {
    freshPostCount += fresh.creators[index]!.posts.length;
  }
  if (freshPostCount === 0) return fresh;
  const currentByCreator = new Map<string, FeedCreator>();
  let cachedCount = 0;
  for (let index = 0; index < current.creators.length; index += 1) {
    const cachedCreator = current.creators[index]!;
    currentByCreator.set(cachedCreator.profile.id, cachedCreator);
    cachedCount += cachedCreator.posts.length;
  }
  const walked = walk !== undefined && (walk.oldestFetchedAt !== null || walk.atEnd);
  const walkedAll = walk !== undefined && walk.atEnd;
  const oldestFetchedAt = walk?.oldestFetchedAt ?? null;
  // A shelf Story is matched against page one's active Story list, never the timeline range: an
  // expired Story is gone from that list, while a poll without page-one Story data keeps cached ones.
  const storiesFetched = walk !== undefined && walk.storiesFetched;
  const covered = (post: FeedPost) => {
    if (isShelfStory(post)) return storiesFetched;
    return walked && (walkedAll || (oldestFetchedAt !== null && time(post.createdAt) >= oldestFetchedAt));
  };
  const creators: FeedCreator[] = [];
  for (let index = 0; index < fresh.creators.length; index += 1) {
    const freshCreator = fresh.creators[index]!;
    const cachedCreator = currentByCreator.get(freshCreator.profile.id);
    if (!cachedCreator) {
      creators.push(freshCreator);
      continue;
    }
    const freshById = new Map<string, FeedPost>();
    for (let postIndex = 0; postIndex < freshCreator.posts.length; postIndex += 1) {
      const post = freshCreator.posts[postIndex]!;
      freshById.set(post.id, post);
    }
    const kept: FeedPost[] = [];
    const known = new Set<string>();
    for (let postIndex = 0; postIndex < cachedCreator.posts.length; postIndex += 1) {
      const post = cachedCreator.posts[postIndex]!;
      known.add(post.id);
      if (freshById.has(post.id)) kept.push(freshById.get(post.id)!);
      else if (!covered(post)) kept.push(post);
    }
    const added: FeedPost[] = [];
    for (let postIndex = 0; postIndex < freshCreator.posts.length; postIndex += 1) {
      const post = freshCreator.posts[postIndex]!;
      if (!known.has(post.id)) added.push(post);
    }
    const all = [...kept, ...added].sort(
      (left, right) => time(right.createdAt) - time(left.createdAt) || right.id.localeCompare(left.id),
    );
    creators.push({ ...freshCreator, posts: all });
  }
  const hadLoaded = cachedCount > 0 || Boolean(current.nextCursor);
  const nextCursor = hadLoaded ? (current.nextCursor ?? null) : (fresh.nextCursor ?? null);
  return { ...fresh, creators, nextCursor } as Scope;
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
