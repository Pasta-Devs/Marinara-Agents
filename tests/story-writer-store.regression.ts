import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  appliedProfile,
  CLIENT_ID_PATTERN,
  DEFAULT_ILLUSTRATION_PROMPT,
  DEFAULT_SYSTEM_PROMPT,
  PREFERENCES_DOCUMENT_ID,
  chapterDocumentId,
  countWords,
  defaultPreferences,
  storyDocumentId,
} from "../packages/story-writer/src/engine/packages/client/src/lib/story-writer/model.ts";
import {
  castInPrompt,
  createIllustrationImages,
  imageSize,
  namesClothes,
  PICTURE_NEGATIVE_PROMPT,
  type IllustrationImages,
  type PaintRequest,
} from "../packages/story-writer/src/engine/packages/server/src/services/story-writer/illustrations.ts";
import {
  PICTURE_SIZE,
  storyWriterRoutes,
} from "../packages/story-writer/src/engine/packages/server/src/services/story-writer/routes.ts";
import {
  createStoryStore,
  type StoryDocument,
  type StoryDocumentStore,
  type StoryPersistence,
} from "../packages/story-writer/src/engine/packages/server/src/services/story-writer/story-store.ts";

// An in-memory documents store with revisions like the Engine's. `interfere` simulates another writer: the next update
// of that document first bumps its revision (optionally changing its data), so the caller's expectedRevision is stale.
function memoryPersistence({ transactions = false } = {}) {
  let rows = new Map<string, StoryDocument>();
  const interference: Array<{ id: string; change?: (data: any) => unknown }> = [];
  const failures = new Set<string>();
  const documents: StoryDocumentStore = {
    async list(packageId, kind) {
      return [...rows.values()]
        .filter((row) => row.packageId === packageId && row.kind === kind)
        .map((row) => structuredClone(row));
    },
    async getById(packageId, id) {
      const row = rows.get(id);
      return row && row.packageId === packageId ? structuredClone(row) : null;
    },
    async create(input) {
      if (rows.has(input.id)) throw Object.assign(new Error("duplicate id"), { code: "FILE_UNIQUE_CONSTRAINT" });
      const row = { ...structuredClone(input), revision: 1 };
      rows.set(input.id, row);
      return structuredClone(row);
    },
    async update(input) {
      if (failures.delete(input.id)) throw new Error("The disk is full.");
      const index = interference.findIndex((entry) => entry.id === input.id);
      const stale = rows.get(input.id);
      if (index >= 0 && stale) {
        const [entry] = interference.splice(index, 1);
        const data = entry?.change ? entry.change(structuredClone(stale.data)) : stale.data;
        rows.set(input.id, { ...stale, data, revision: stale.revision + 1 });
      }
      const current = rows.get(input.id);
      if (!current || current.packageId !== input.packageId || current.revision !== input.expectedRevision) return null;
      const next = {
        ...current,
        name: input.name,
        description: input.description,
        data: structuredClone(input.data),
        revision: current.revision + 1,
        updatedAt: input.updatedAt,
      };
      rows.set(input.id, next);
      return structuredClone(next);
    },
    async remove(packageId, id, expectedRevision) {
      const current = rows.get(id);
      if (!current || current.packageId !== packageId || current.revision !== expectedRevision) return false;
      rows.delete(id);
      return true;
    },
  };
  const persistence: StoryPersistence = { documents };
  if (transactions) {
    persistence.transaction = async <T>(operation: (session: { documents: StoryDocumentStore }) => Promise<T>) => {
      const snapshot = new Map(rows);
      try {
        return await operation({ documents });
      } catch (error) {
        rows = snapshot;
        throw error;
      }
    };
  }
  return {
    persistence,
    row: (id: string) => rows.get(id),
    setData: (id: string, data: unknown) => rows.set(id, { ...rows.get(id)!, data }),
    interfere: (id: string, change?: (data: any) => unknown) => interference.push({ id, change }),
    failNextUpdate: (id: string) => failures.add(id),
  };
}

function setup(options?: { transactions?: boolean }) {
  const memory = memoryPersistence(options);
  let tick = 0;
  const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString();
  return { ...memory, store: createStoryStore(memory.persistence, { now }) };
}

test("preferences start at the defaults and every patch is normalized over the saved values", async () => {
  const { store } = setup();
  assert.deepEqual(await store.getPreferences(), defaultPreferences());
  const saved = await store.patchPreferences({
    theme: "ebook",
    fontSize: 99,
    fontColor: "red",
    sidebarSide: "right",
    x: 1,
  });
  assert.equal(saved.theme, "ebook");
  assert.equal(saved.fontSize, 36);
  assert.equal(saved.fontColor, "");
  assert.equal(saved.sidebarSide, "right");
  assert.equal("x" in saved, false);
  const next = await store.patchPreferences({ noteSide: "left", fontColor: "#AABBCC" });
  assert.equal(next.theme, "ebook");
  assert.equal(next.noteSide, "left");
  assert.equal(next.fontColor, "#AABBCC");
  assert.deepEqual(await store.getPreferences(), next);
  await assert.rejects(store.patchPreferences("dark"), { statusCode: 400 });
});

test("the Document theme is saved like Book and E-book, and an unknown theme keeps the saved one", async () => {
  const { store } = setup();
  assert.equal((await store.patchPreferences({ theme: "document" })).theme, "document");
  const kept = await store.patchPreferences({ theme: "scroll", fontSize: 20 });
  assert.equal(kept.theme, "document");
  assert.equal(kept.fontSize, 20);
  assert.deepEqual(await store.getPreferences(), kept);
  assert.equal((await store.patchPreferences({ theme: "book" })).theme, "book");
});

test("quick replies are kept for every story, normalized, and old preference documents get the defaults", async () => {
  const { store, row, setData } = setup();
  const fresh = await store.getPreferences();
  assert.equal(fresh.showQuickReplies, true);
  assert.deepEqual(fresh.quickReplies, []);

  // A document saved by 0.1.1 has neither key.
  await store.patchPreferences({ theme: "ebook" });
  const {
    showQuickReplies: _show,
    quickReplies: _replies,
    ...legacy
  } = row(PREFERENCES_DOCUMENT_ID)!.data as Record<string, unknown>;
  setData(PREFERENCES_DOCUMENT_ID, legacy);
  const upgraded = await store.getPreferences();
  assert.equal(upgraded.theme, "ebook");
  assert.equal(upgraded.showQuickReplies, true);
  assert.deepEqual(upgraded.quickReplies, []);

  const saved = await store.patchPreferences({
    showQuickReplies: "yes",
    quickReplies: [
      { id: "reply-blank-0001", label: "Blank", text: "   " },
      { id: "reply-pour-00001", label: "L".repeat(60), text: "  Make it pour.  " },
      { id: "Not An Id", label: "", text: "x".repeat(2_500) },
      { id: "reply-pour-00001", label: "Twin", text: "Same id." },
      "not a reply",
      ...Array.from({ length: 30 }, (_, index) => ({
        id: `reply-many-${index}-0000`,
        label: "",
        text: `Reply ${index}`,
      })),
    ],
  });
  assert.equal(saved.showQuickReplies, true, "a non-boolean keeps the saved value");
  assert.equal(saved.quickReplies.length, 24);
  assert.deepEqual(saved.quickReplies[0], { id: "reply-pour-00001", label: "L".repeat(40), text: "Make it pour." });
  assert.equal(saved.quickReplies[1]!.text.length, 2_000);
  assert.equal(saved.quickReplies[2]!.text, "Same id.");
  assert.equal(new Set(saved.quickReplies.map((reply) => reply.id)).size, 24, "ids are unique");
  for (const reply of saved.quickReplies) assert.match(reply.id, CLIENT_ID_PATTERN);
  assert.ok(!saved.quickReplies.some((reply) => reply.label === "Blank"), "a reply without text is dropped");

  const later = await store.patchPreferences({ showQuickReplies: false, fontSize: 20 });
  assert.equal(later.showQuickReplies, false);
  assert.deepEqual(later.quickReplies, saved.quickReplies, "a patch without the list keeps it");
  assert.deepEqual(await store.getPreferences(), later);
});

test("profiles keep only the Writing settings, normalized, and a new story starts from the default one (#2558)", async () => {
  const { store, row, setData } = setup();
  // A document saved by 0.7.0 has neither key.
  await store.patchPreferences({ theme: "ebook" });
  const {
    profiles: _profiles,
    defaultProfileId: _default,
    ...legacy
  } = row(PREFERENCES_DOCUMENT_ID)!.data as Record<string, unknown>;
  setData(PREFERENCES_DOCUMENT_ID, legacy);
  const upgraded = await store.getPreferences();
  assert.deepEqual(upgraded.profiles, []);
  assert.equal(upgraded.defaultProfileId, null);

  const testing = {
    connectionId: "conn-claude",
    imageConnectionId: "conn-novelai",
    // #2954: the illustration instructions too.
    illustrationPrompt: "Answer with Danbooru tags.",
    picturePromptPrefix: "artist tags, best quality",
    pictureNegativePrefix: "lowres",
    pictureReferences: false,
    chapterWords: 50,
    writerDecides: true,
    chapterTitles: false,
    continueMessage: "Go on.",
    systemPrompt: "Write the next chapter.",
    bannedPhrases: "ozone",
    // #2567: the Cast's lorebooks too.
    lorebookIds: ["lorebook-world-01", "lorebook-magic-01"],
  };
  const saved = await store.patchPreferences({
    profiles: [
      { id: "profile-testing-01", name: "T".repeat(100), settings: { ...testing, title: "Not kept" } },
      { id: "profile-testing-01", name: "Same id", settings: {} },
      { id: "Not An Id", name: "Bad id", settings: {} },
      { id: "profile-nameless-1", name: "   ", settings: {} },
      { id: "profile-defaults-1", name: "  Defaults  ", settings: "none" },
      ...Array.from({ length: 30 }, (_, index) => ({
        id: `profile-many-${index}-00`,
        name: `P${index}`,
        settings: {},
      })),
    ],
    defaultProfileId: "profile-testing-01",
  });
  assert.equal(saved.profiles.length, 24);
  assert.deepEqual(saved.profiles[0], {
    id: "profile-testing-01",
    name: "T".repeat(80),
    settings: { ...testing, chapterWords: 100 },
  });
  assert.equal(saved.profiles[1]!.name, "Defaults");
  assert.equal(saved.profiles[1]!.settings.systemPrompt, DEFAULT_SYSTEM_PROMPT);
  // A profile saved before 0.10.0 has no illustration instructions, and gets the default ones.
  assert.equal(saved.profiles[1]!.settings.illustrationPrompt, DEFAULT_ILLUSTRATION_PROMPT);
  assert.equal(saved.defaultProfileId, "profile-testing-01");
  assert.equal((await store.patchPreferences({ defaultProfileId: "profile-unknown-1" })).defaultProfileId, null);
  await store.patchPreferences({ defaultProfileId: "profile-testing-01" });
  assert.deepEqual(await store.getPreferences(), saved);

  const { story } = await store.createStory();
  assert.deepEqual(
    Object.fromEntries(Object.keys(testing).map((key) => [key, story.settings[key as keyof typeof testing]])),
    { ...testing, chapterWords: 100 },
  );
  assert.equal(story.settings.title, "");
  const titled = await store.createStory({ title: "Mine", bannedPhrases: "" });
  assert.equal(titled.story.settings.title, "Mine");
  assert.equal(titled.story.settings.bannedPhrases, "", "settings sent with a new story go over the profile");
  assert.equal(titled.story.settings.continueMessage, "Go on.");

  // Deleting the default profile leaves no default, and new stories start from Story Writer's own defaults again.
  const left = await store.patchPreferences({ profiles: saved.profiles.slice(1) });
  assert.equal(left.defaultProfileId, null);
  assert.equal((await store.createStory()).story.settings.systemPrompt, DEFAULT_SYSTEM_PROMPT);
});

test("applying a profile adds its lorebooks to the story's own, and a profile from before 0.9.0 has none (#2567)", async () => {
  const { store } = setup();
  const saved = await store.patchPreferences({
    profiles: [
      { id: "profile-lore-0001", name: "Lore", settings: { lorebookIds: ["lorebook-magic-01", "lorebook-city-01"] } },
      { id: "profile-older-001", name: "Older", settings: { chapterWords: 500 } },
    ],
  });
  const [lore, older] = saved.profiles;
  assert.deepEqual(older!.settings.lorebookIds, []);
  const story = { lorebookIds: ["lorebook-world-01", "lorebook-magic-01"] };
  const applied = appliedProfile(story, lore!.settings);
  assert.deepEqual(applied.lorebookIds, ["lorebook-world-01", "lorebook-magic-01", "lorebook-city-01"]);
  assert.equal(applied.chapterWords, lore!.settings.chapterWords, "the other settings are the profile's");
  assert.deepEqual(appliedProfile(story, older!.settings).lorebookIds, story.lorebookIds);
});

test("the author's note is shown by default, old preference documents show it, and a non-boolean keeps the saved value", async () => {
  const { store, row, setData } = setup();
  assert.equal((await store.getPreferences()).showAuthorNote, true);

  // A document saved by 0.2.0 has no showAuthorNote.
  await store.patchPreferences({ noteSide: "left" });
  const { showAuthorNote: _shown, ...legacy } = row(PREFERENCES_DOCUMENT_ID)!.data as Record<string, unknown>;
  setData(PREFERENCES_DOCUMENT_ID, legacy);
  const upgraded = await store.getPreferences();
  assert.equal(upgraded.noteSide, "left");
  assert.equal(upgraded.showAuthorNote, true);

  const hidden = await store.patchPreferences({ showAuthorNote: false });
  assert.equal(hidden.showAuthorNote, false);
  assert.equal(hidden.noteSide, "left");
  const kept = await store.patchPreferences({ showAuthorNote: "yes", fontSize: 20 });
  assert.equal(kept.showAuthorNote, false, "a non-boolean keeps the saved value");
  assert.equal(kept.fontSize, 20);
  assert.deepEqual(await store.getPreferences(), kept);
  assert.equal((await store.patchPreferences({ showAuthorNote: true })).showAuthorNote, true);
});

test("stories are created normalized, listed newest first and patched without losing settings", async () => {
  const { store } = setup();
  const first = await store.createStory({ title: "First", chapterWords: 5, unknown: true });
  assert.equal(first.story.settings.chapterWords, 100);
  assert.equal(first.story.settings.systemPrompt, DEFAULT_SYSTEM_PROMPT);
  assert.equal("unknown" in first.story.settings, false);
  assert.deepEqual(first.chapters, []);
  const second = await store.createStory();
  assert.deepEqual(
    (await store.listStories()).map((story) => story.id),
    [second.story.id, first.story.id],
  );

  const patched = await store.patchStorySettings(first.story.id, { title: "Renamed", targetWords: 50_000 });
  assert.equal(patched.settings.title, "Renamed");
  assert.equal(patched.settings.targetWords, 50_000);
  assert.equal(patched.settings.chapterWords, 100);
  const [newest] = await store.listStories();
  assert.deepEqual(newest, {
    id: first.story.id,
    title: "Renamed",
    wordCount: 0,
    chapterCount: 0,
    createdAt: first.story.createdAt,
    updatedAt: patched.updatedAt,
  });
  assert.deepEqual((await store.getStory(first.story.id)).story, patched);

  await assert.rejects(store.getStory("../../etc/passwd"), { statusCode: 400 });
  await assert.rejects(store.getStory(randomUUID()), { statusCode: 404 });
  await assert.rejects(store.patchStorySettings(first.story.id, null), { statusCode: 400 });
  await assert.rejects(store.createStory("title"), { statusCode: 400 });
});

test("chapters keep the client id, refuse a taken id and keep the story's word count current", async () => {
  const { store, row } = setup();
  const { story } = await store.createStory({ title: "Book" });
  const clientId = "draft-0001abcd";
  const created = await store.createChapter(story.id, { id: clientId, text: "One two three.", status: "maybe" });
  assert.deepEqual(
    created.chapters.map((chapter) => [chapter.id, chapter.status, chapter.storyId]),
    [[clientId, "draft", story.id]],
  );
  assert.equal(created.story.wordCount, 3);
  assert.equal(created.story.chapterCount, 1);
  await assert.rejects(store.createChapter(story.id, { id: clientId }), { statusCode: 409 });
  await assert.rejects(store.createChapter(story.id, { id: "Not An Id" }), { statusCode: 400 });

  const withSecond = await store.createChapter(story.id, { text: "Four five.", request: "Continue." });
  const secondId = withSecond.chapters[1]!.id;
  assert.deepEqual(
    withSecond.chapters.map((chapter) => chapter.id),
    [clientId, secondId],
  );
  assert.equal(withSecond.story.wordCount, 5);

  const text = "# The Title\n\nOne *two* three four.\n\n***\n\nFive.";
  const updated = await store.patchChapter(story.id, clientId, { text, status: "complete", storyId: "elsewhere" });
  assert.equal(updated.chapter.text, text);
  assert.equal(updated.chapter.status, "complete");
  assert.equal(updated.chapter.storyId, story.id);
  assert.equal(updated.story.wordCount, countWords(text) + 2);
  assert.equal(updated.story.updatedAt, updated.chapter.updatedAt);
  await assert.rejects(store.patchChapter(story.id, clientId, { storyId: "x" }), { statusCode: 400 });
  await assert.rejects(store.patchChapter(story.id, randomUUID(), { text: "x" }), { statusCode: 404 });

  // A chapter of another story is not reachable through this one.
  const other = await store.createStory({ title: "Other" });
  await assert.rejects(store.patchChapter(other.story.id, secondId, { text: "x" }), { statusCode: 404 });
  await assert.rejects(store.deleteChapter(other.story.id, secondId), { statusCode: 404 });

  const afterDelete = await store.deleteChapter(story.id, clientId);
  assert.deepEqual(
    afterDelete.chapters.map((chapter) => chapter.id),
    [secondId],
  );
  assert.equal(afterDelete.story.wordCount, 2);
  assert.equal(afterDelete.story.chapterCount, 1);
  assert.equal(row(chapterDocumentId(clientId)), undefined);
});

test("parallel chapter writes to one story are all kept", async () => {
  const { store } = setup();
  const { story } = await store.createStory();
  await Promise.all(Array.from({ length: 5 }, (_, index) => store.createChapter(story.id, { text: `word ${index}` })));
  const loaded = await store.getStory(story.id);
  assert.equal(loaded.chapters.length, 5);
  assert.equal(loaded.story.wordCount, 10);
});

test("a duplicate copies settings and chapters under new ids; deleting a story removes its chapters", async () => {
  const { store, row } = setup({ transactions: true });
  const { story } = await store.createStory({ title: "Saga", overview: "Dragons." });
  await store.createChapter(story.id, { text: "Chapter one text.", summary: "One." });
  const source = await store.createChapter(story.id, { text: "Chapter two." });

  const copy = await store.duplicateStory(story.id);
  assert.notEqual(copy.story.id, story.id);
  assert.equal(copy.story.settings.title, "Saga (copy)");
  assert.equal(copy.story.settings.overview, "Dragons.");
  assert.equal(copy.story.wordCount, source.story.wordCount);
  assert.deepEqual(
    copy.chapters.map((chapter) => [chapter.text, chapter.summary, chapter.storyId]),
    source.chapters.map((chapter) => [chapter.text, chapter.summary, copy.story.id]),
  );
  const sourceIds = new Set(source.chapters.map((chapter) => chapter.id));
  assert.equal(
    copy.chapters.some((chapter) => sourceIds.has(chapter.id)),
    false,
  );
  await store.patchChapter(copy.story.id, copy.chapters[0]!.id, { text: "Changed." });
  assert.equal((await store.getStory(story.id)).chapters[0]!.text, "Chapter one text.");

  assert.deepEqual(await store.deleteStory(story.id), { ok: true });
  assert.equal(row(storyDocumentId(story.id)), undefined);
  for (const id of sourceIds) assert.equal(row(chapterDocumentId(id)), undefined);
  await assert.rejects(store.getStory(story.id), { statusCode: 404 });
  assert.equal((await store.getStory(copy.story.id)).chapters.length, 2);
});

test("a revision conflict re-reads and re-applies the change, and gives up after three tries", async () => {
  const { store, interfere } = setup({ transactions: true });
  const { story } = await store.createStory({ title: "Draft" });
  const documentId = storyDocumentId(story.id);
  interfere(documentId, (data) => ({ ...data, settings: { ...data.settings, notes: "From another writer." } }));
  const patched = await store.patchStorySettings(story.id, { title: "Mine" });
  assert.equal(patched.settings.title, "Mine");
  assert.equal(patched.settings.notes, "From another writer.");

  for (let index = 0; index < 3; index++) interfere(documentId);
  await assert.rejects(store.patchStorySettings(story.id, { title: "Lost" }), { statusCode: 409 });

  // In a transaction the chapter written before the failed story update is rolled back with it.
  for (let index = 0; index < 3; index++) interfere(documentId);
  await assert.rejects(store.createChapter(story.id, { id: "chapter-rolled-back", text: "Gone." }), {
    statusCode: 409,
  });
  const loaded = await store.getStory(story.id);
  assert.deepEqual(loaded.chapters, []);
  await assert.doesNotReject(store.createChapter(story.id, { id: "chapter-rolled-back" }));
});

test("reading a story repairs a missing chapter and stale totals left by an interrupted write", async () => {
  const { store, row, setData } = setup();
  const { story } = await store.createStory();
  const created = await store.createChapter(story.id, { text: "Three small words." });
  const documentId = storyDocumentId(story.id);
  const stored = row(documentId)!.data as Record<string, unknown>;
  setData(documentId, { ...stored, chapterIds: [...created.story.chapterIds, "missing-chapter-id"], wordCount: 99 });
  const loaded = await store.getStory(story.id);
  assert.deepEqual(loaded.story.chapterIds, created.story.chapterIds);
  assert.equal(loaded.story.wordCount, 3);
  assert.equal(loaded.story.updatedAt, created.story.updatedAt);
  assert.equal((row(documentId)!.data as { wordCount: number }).wordCount, 3);
});

/** Story Writer's routes on a fake router; `call` runs one like Fastify would and returns its status and payload. */
async function routeHarness(store: ReturnType<typeof createStoryStore>, images: IllustrationImages = NO_IMAGES) {
  const routes = new Map<
    string,
    { options: unknown; handler: (request: unknown, reply: unknown) => Promise<unknown> }
  >();
  const register =
    (method: string) =>
    (path: string, ...rest: any[]) => {
      routes.set(`${method} ${path}`, { options: rest.length > 1 ? rest[0] : null, handler: rest.at(-1) });
    };
  const router = { get: register("GET"), post: register("POST"), patch: register("PATCH"), delete: register("DELETE") };
  const logged: unknown[] = [];
  const logger = { error: (error: unknown) => logged.push(error) };
  const call = async (key: string, request: { params?: unknown; body?: unknown }) => {
    const sent = { code: 200, payload: undefined as unknown };
    const reply = {
      status(code: number) {
        sent.code = code;
        return reply;
      },
      send(payload: unknown) {
        sent.payload = payload;
        return reply;
      },
    };
    const result = await routes.get(key)!.handler({ params: {}, body: undefined, ...request }, reply);
    return result === reply ? sent : { code: 200, payload: result };
  };
  await storyWriterRoutes(store, logger, images)(router);
  return { routes, call, logged, logger, router };
}

/** An Engine that must never be asked to paint. */
const NO_IMAGES: IllustrationImages = {
  paint: async () => {
    throw new Error("nothing may be painted here");
  },
  references: async () => {
    throw new Error("no references may be read here");
  },
  remove: async () => {
    throw new Error("nothing may be deleted here");
  },
};

test("routes answer known failures with { error } and hide unexpected ones behind a logged 500", async () => {
  const { store } = setup();
  const { routes, call, logged, logger, router } = await routeHarness(store);
  assert.deepEqual(routes.get("PATCH /stories/:storyId/chapters/:chapterId")!.options, { bodyLimit: 4 * 1024 * 1024 });
  assert.equal(routes.get("GET /stories/:storyId")!.options, null);
  const created = await call("POST /stories", { body: { settings: { title: "Via route" } } });
  const storyId = (created.payload as { story: { id: string; settings: { title: string } } }).story.id;
  assert.equal(created.code, 200);
  assert.deepEqual(await call("GET /stories/:storyId", { params: { storyId: "no" } }), {
    code: 400,
    payload: { error: "Story id is invalid." },
  });
  assert.equal((await call("GET /stories/:storyId", { params: { storyId: randomUUID() } })).code, 404);
  assert.equal((await call("PATCH /stories/:storyId", { params: { storyId }, body: { title: "x" } })).code, 400);

  const failing = memoryPersistence();
  failing.persistence.documents.list = async () => {
    throw new Error("disk failed at /private/data/path");
  };
  routes.clear();
  await storyWriterRoutes(createStoryStore(failing.persistence), logger, NO_IMAGES)(router);
  assert.deepEqual(await call("GET /stories", {}), {
    code: 500,
    payload: { error: "Story Writer could not complete the request." },
  });
  assert.equal(logged.length, 1);
  assert.match(String(logged[0]), /disk failed/);
});

test("a chapter left unlisted by a failed story update is adopted by the retry, with the latest text", async () => {
  const { store, failNextUpdate } = setup();
  const { story } = await store.createStory({ title: "Unlucky" });
  const chapterId = "chapter-retry-0001";
  failNextUpdate(storyDocumentId(story.id));
  await assert.rejects(store.createChapter(story.id, { id: chapterId, text: "First try" }));
  assert.deepEqual((await store.getStory(story.id)).chapters, [], "the half-made chapter is not listed");

  const retried = await store.createChapter(story.id, { id: chapterId, text: "Second try, longer" });
  assert.deepEqual(
    retried.chapters.map((chapter) => [chapter.id, chapter.text]),
    [[chapterId, "Second try, longer"]],
  );
  assert.equal(retried.story.wordCount, 3);
  assert.equal(retried.story.chapterCount, 1);

  await assert.rejects(store.createChapter(story.id, { id: chapterId, text: "Again" }), { statusCode: 409 });
  const other = await store.createStory({ title: "Other" });
  await assert.rejects(store.createChapter(other.story.id, { id: chapterId, text: "Theft" }), { statusCode: 409 });
  assert.equal((await store.getStory(story.id)).chapters[0]?.text, "Second try, longer");
});

// ── Illustrate ──

const u32 = (value: number) => Buffer.from([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
/** The start of the 1024×1536 PNG GPT Image paints for 896×1152: its signature and header, all imageSize reads. */
const PNG_BASE64 = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  u32(1024),
  u32(1536),
  Buffer.from("0806000000", "hex"),
]).toString("base64");

test("a picture's size is read from its own header", () => {
  assert.deepEqual(imageSize(Buffer.from(PNG_BASE64, "base64")), { width: 1024, height: 1536 });
  const gif = Buffer.from("GIF89a\x00\x04\x00\x06", "latin1");
  assert.deepEqual(imageSize(gif), { width: 1024, height: 1536 });
  const webp = Buffer.alloc(30);
  webp.write("RIFF", 0, "ascii");
  webp.write("WEBPVP8X", 8, "ascii");
  webp.writeUIntLE(1023, 24, 3);
  webp.writeUIntLE(1791, 27, 3);
  assert.deepEqual(imageSize(webp), { width: 1024, height: 1792 });
  // A JPEG's size is in its first frame header, after the segments before it (here an APP0).
  const jpeg = Buffer.from("ffd8ffe000041234ffc0001108070004000301", "hex");
  assert.deepEqual(imageSize(jpeg), { width: 1024, height: 1792 });
  assert.equal(imageSize(Buffer.from("0000001c6674797061766966", "hex")), null);
});

test("the paint request: the reviewed prompt goes to the Engine as an override, with debugMode, and the picture to the Global Gallery", async () => {
  const requests: Array<{ url: string; method: string; json?: any; form?: FormData }> = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body;
    requests.push({
      url: String(url),
      method,
      json: typeof body === "string" ? JSON.parse(body) : undefined,
      form: body instanceof FormData ? body : undefined,
    });
    if (String(url).endsWith("/api/characters/avatar-generation")) {
      // xAI's answer: a data URL inside the Engine's own, typed by its bytes rather than its label. Like GPT Image's,
      // it says no size: the Engine reports one only when it adjusted the request.
      return Response.json({
        image: `data:image/png;base64,data:image/jpeg;base64,${PNG_BASE64}`,
        provider: "image_generation",
        model: "e2e-painter",
      });
    }
    if (String(url).endsWith("/api/global-gallery/upload")) {
      return Response.json({ id: "img_42", url: "/api/global-gallery/file/img_42.png" });
    }
    if (method === "DELETE") return new Response(null, { status: String(url).endsWith("/shared") ? 409 : 200 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const images = createIllustrationImages({ baseUrl: "http://127.0.0.1:7860", fetch: fetchImpl });
  const picture = await images.paint({
    connectionId: "image-connection",
    prompt: "A tired watchman under a singing gutter at night.",
    negativePrompt: "text, letters",
    width: 896,
    height: 1152,
    debugMode: true,
  });
  // The size the picture really has, so the book's box has its shape and crops nothing.
  assert.deepEqual(picture, { id: "img_42", url: "/api/global-gallery/file/img_42.png", width: 1024, height: 1536 });
  assert.deepEqual(
    requests.map((request) => `${request.method} ${request.url}`),
    [
      "POST http://127.0.0.1:7860/api/characters/avatar-generation",
      "POST http://127.0.0.1:7860/api/global-gallery/upload",
    ],
  );
  assert.deepEqual(requests[0]!.json, {
    connectionId: "image-connection",
    name: "Story Writer illustration",
    appearance: "A tired watchman under a singing gutter at night.",
    purpose: "avatar",
    width: 896,
    height: 1152,
    debugMode: true,
    // The Engine matches avatar:<slug of name> and then paints this prompt exactly, with no portrait wording of its own.
    promptOverrides: [
      {
        id: "avatar:story-writer-illustration",
        prompt: "A tired watchman under a singing gutter at night.",
        negativePrompt: "text, letters",
      },
    ],
  });
  const form = requests[1]!.form!;
  // The Engine reads only the fields sent before the file.
  assert.deepEqual([...form.keys()], ["prompt", "provider", "model", "width", "height", "file"]);
  assert.equal(form.get("prompt"), "A tired watchman under a singing gutter at night.");
  assert.equal(form.get("model"), "e2e-painter");
  assert.deepEqual([form.get("width"), form.get("height")], ["1024", "1536"]);
  const file = form.get("file") as File;
  assert.equal(file.type, "image/png");
  assert.equal(file.name, "story-illustration.png");
  assert.equal(Buffer.from(await file.arrayBuffer()).toString("base64"), PNG_BASE64);

  assert.equal(await images.remove("img_42"), true);
  assert.equal(requests.at(-1)!.url, "http://127.0.0.1:7860/api/global-gallery/img_42");
  // The Engine keeps a picture another document still uses (409): it is not deleted.
  assert.equal(await images.remove("shared"), false);
  assert.equal(await images.remove(""), false);

  const failing = createIllustrationImages({
    baseUrl: "http://127.0.0.1:7860",
    fetch: (async () => Response.json({ error: "The provider refused the prompt." }, { status: 500 })) as typeof fetch,
  });
  await assert.rejects(
    failing.paint({ connectionId: "c", prompt: "p", negativePrompt: "", width: 1, height: 1, debugMode: false }),
    /The provider refused the prompt\./,
  );

  // The cast's pictures go with it as references; NovelAI V5 lets a prompt that dresses them do so.
  const paintWith = async (extra: Partial<PaintRequest>) => {
    requests.length = 0;
    await images.paint({
      connectionId: "c",
      prompt: "p",
      negativePrompt: "",
      width: 1,
      height: 1,
      debugMode: false,
      ...extra,
    });
    return requests[0]!.json;
  };
  const withReferences = await paintWith({
    referenceImages: ["data:image/png;base64,AAAA"],
    preferReferenceOutfit: false,
  });
  assert.deepEqual(withReferences.referenceImages, ["data:image/png;base64,AAAA"]);
  assert.equal(withReferences.preferReferenceOutfit, false);
  // Without a reference, neither is sent.
  const without = await paintWith({ referenceImages: [], preferReferenceOutfit: false });
  assert.ok(!("referenceImages" in without) && !("preferReferenceOutfit" in without));
});

/** A picture the Engine serves: a PNG or WebP header, then `mark` so each one is told apart. */
const avatarBytes = (mark: string, webp = false) =>
  webp
    ? Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1"), Buffer.from(mark)])
    : Buffer.concat([Buffer.from(PNG_BASE64, "base64"), Buffer.from(mark)]);
const dataUrl = (bytes: Buffer, mime = "image/png") => `data:${mime};base64,${bytes.toString("base64")}`;

test("references: the avatars of the cast the prompt names, by whole name and in its order, at most four", async () => {
  const characters: Record<string, unknown> = {
    // A card keeps its fields in data, a JSON string in storage (or an object).
    "c-vimes": { data: JSON.stringify({ name: "Sam Vimes" }), avatarPath: "/api/avatars/file/vimes.png" },
    "c-ann": { data: { name: "Ann" }, avatarPath: "/api/avatars/file/ann.png" },
    "c-ann-lee": { data: { name: "Ann Lee" }, avatarPath: "/api/avatars/file/ann-lee.png" },
    "c-anna": { data: { name: "Anna" }, avatarPath: "/api/avatars/file/anna.png" },
    "c-nobby": { data: { name: "Nobby" }, avatarPath: "" },
    "c-broken": { data: { name: "Colon" }, avatarPath: "/api/avatars/file/broken.png" },
    "c-detritus": { data: { name: "Detritus" }, avatarPath: "/api/avatars/file/detritus.png" },
  };
  const personas: Record<string, unknown> = {
    "p-sybil": { name: "Sybil", avatarPath: "/api/avatars/file/sybil.webp" },
    "p-carrot": { name: "Carrot", avatarPath: "/api/avatars/file/carrot.png" },
  };
  const files: Record<string, Buffer> = {
    "vimes.png": avatarBytes("vimes"),
    "ann.png": avatarBytes("ann"),
    "ann-lee.png": avatarBytes("ann-lee"),
    "anna.png": avatarBytes("anna"),
    "sybil.webp": avatarBytes("sybil", true),
    "carrot.png": avatarBytes("carrot"),
    "detritus.png": avatarBytes("detritus"),
    "broken.png": Buffer.from("not a picture"),
  };
  const fetched: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    const path = new URL(String(url)).pathname;
    fetched.push(path);
    const persona = /^\/api\/characters\/personas\/([^/]+)$/.exec(path)?.[1];
    const character = /^\/api\/characters\/([^/]+)$/.exec(path)?.[1];
    const file = /^\/api\/avatars\/file\/([^/]+)$/.exec(path)?.[1];
    if (persona && personas[persona]) return Response.json(personas[persona]);
    if (!persona && character && characters[character]) return Response.json(characters[character]);
    if (file && files[file]) return new Response(new Uint8Array(files[file]));
    return Response.json({ error: "Not found" }, { status: 404 });
  }) as typeof fetch;
  const images = createIllustrationImages({ baseUrl: "http://127.0.0.1:7860", fetch: fetchImpl });
  const cast = {
    characterIds: ["c-vimes", "c-ann", "c-ann-lee", "c-anna", "c-nobby", "c-broken", "c-gone", "c-detritus"],
    personaIds: ["p-sybil", "p-carrot"],
  };

  // Sybil first, as the prompt names her; Ann Lee is not Ann too; Nobby has no avatar and Colon's does not load; the
  // fifth picture (Detritus) is past the Engine's four.
  const prompt =
    "Sybil, tall in a waxed cloak, beside Sam Vimes in a battered helmet; Ann Lee, Nobby and Colon watch, " +
    "Carrot waves and Detritus looms.";
  const avatarsBefore = () => fetched.filter((path) => path.startsWith("/api/avatars/")).length;
  assert.deepEqual(await images.references(cast, prompt), [
    dataUrl(files["sybil.webp"]!, "image/webp"),
    dataUrl(files["vimes.png"]!),
    dataUrl(files["ann-lee.png"]!),
    dataUrl(files["carrot.png"]!),
  ]);
  assert.ok(!fetched.includes("/api/avatars/file/detritus.png"), "nothing past the fourth picture is read");
  assert.ok(!fetched.includes("/api/avatars/file/ann.png") && !fetched.includes("/api/avatars/file/anna.png"));

  // A part of a name is no one, and a picture of nobody sends none (and reads no picture).
  const read = avatarsBefore();
  assert.deepEqual(await images.references(cast, "Annabel and a Vimes lookalike stand in the rain."), []);
  assert.equal(avatarsBefore(), read);
  assert.deepEqual(await images.references(cast, "Anna laughs."), [dataUrl(files["anna.png"]!)]);
  assert.deepEqual(await images.references({ characterIds: [], personaIds: [] }, "Sybil waves."), []);

  // #2954: a prompt that names no one (tags, say) takes the cast its passage names, in the passage's order; one that
  // names someone keeps to its own.
  const tags = "1girl, 1boy, rain, waxed cloak, battered helmet";
  assert.deepEqual(await images.references(cast, tags, "Sam Vimes takes the cloak Sybil holds out."), [
    dataUrl(files["vimes.png"]!),
    dataUrl(files["sybil.webp"]!, "image/webp"),
  ]);
  assert.deepEqual(await images.references(cast, "Anna laughs.", "Sybil watches Anna."), [dataUrl(files["anna.png"]!)]);
  assert.deepEqual(await images.references(cast, tags), []);
});

test("the cast a prompt names, and whether it says what they wear", () => {
  const cast = [{ name: "Ann" }, { name: "Zoë" }, { name: " " }, { name: "Dr. Who?" }];
  assert.deepEqual(castInPrompt("Zoë and Ann, then Dr. Who? arrives", cast), [cast[1], cast[0], cast[3]]);
  assert.deepEqual(castInPrompt("Annabel, Zoëy and Dr. Whom", cast), []);
  // A name is matched as the setup capitalizes it, so a cast named for ordinary words is not found in a picture of
  // nobody.
  const words = [{ name: "Amber" }, { name: "Raven" }, { name: "Rose" }];
  const empty = "An empty harbour at dusk, warm amber light on wet stones, a raven on a post, rose bushes by the gate.";
  assert.deepEqual(castInPrompt(empty, words), []);
  assert.deepEqual(castInPrompt("Rose and Raven sit under the amber light.", words), [words[2], words[1]]);
  assert.deepEqual(castInPrompt("zoë and ANN wave", cast), []);
  // A combining mark belongs to the word it sits on: रामू is not राम.
  const devanagari = [{ name: "राम" }];
  assert.deepEqual(castInPrompt("रामू waves.", devanagari), []);
  assert.deepEqual(castInPrompt("राम waves.", devanagari), [devanagari[0]]);
  // Names are compared as they are matched (NFC): a decomposed 민수 is shorter than 민수 씨, so it never eats it.
  const korean = [{ name: "민수".normalize("NFD") }, { name: "민수 씨" }];
  assert.deepEqual(castInPrompt("민수 씨 waves.", korean), [korean[1]]);
  assert.deepEqual(castInPrompt("민수 waves.", korean), [korean[0]]);
  assert.equal(namesClothes("A tall man in a battered helmet and a thin coat."), true);
  assert.equal(namesClothes("She wears nothing but a smile."), true);
  assert.equal(namesClothes("Two figures, naked, in the moonlight."), true);
  assert.equal(namesClothes("Jean, short grey hair, laughs under the rain."), false);
});

/**
 * A fake Engine image connection: it records each paint, deletion and references read, paints gallery pictures img-1,
 * img-2, ... and answers `references` for any cast.
 */
function fakeImages(references: string[] = []) {
  const painted: PaintRequest[] = [];
  const removed: string[] = [];
  const asked: Array<{ characterIds: string[]; personaIds: string[]; prompt: string; passage?: string }> = [];
  const images: IllustrationImages = {
    async paint(request) {
      painted.push(request);
      const id = `img-${painted.length}`;
      return { id, url: `/api/global-gallery/file/${id}.png`, width: 896, height: 1152 };
    },
    async references({ characterIds, personaIds }, prompt, passage) {
      asked.push({ characterIds, personaIds, prompt, passage });
      return references;
    },
    async remove(id) {
      removed.push(id);
      return true;
    },
  };
  return { images, painted, removed, asked };
}

test("a painted picture is stored in its chapter, survives every text write, and leaves the gallery when removed", async () => {
  const { store } = setup();
  const { images, painted, removed } = fakeImages();
  const { call } = await routeHarness(store, images);
  const { story } = await store.createStory({ title: "Pictures" });
  const created = await store.createChapter(story.id, { text: "First paragraph.\n\nThe gutter sang off key." });
  const chapterId = created.chapters[0]!.id;
  const params = { storyId: story.id, chapterId };
  const path = "POST /stories/:storyId/chapters/:chapterId/illustrations";

  // Without an image connection, a bad request or a missing chapter, nothing is painted (and nothing is paid for).
  assert.equal((await call(path, { params, body: { prompt: "A gutter.", paragraph: 1, anchor: "" } })).code, 400);
  assert.equal((await call(path, { params, body: { connectionId: "img", prompt: " ", paragraph: 1 } })).code, 400);
  assert.equal((await call(path, { params, body: { connectionId: "img", prompt: "A", paragraph: -1 } })).code, 400);
  const missing = { storyId: story.id, chapterId: randomUUID() };
  assert.equal(
    (await call(path, { params: missing, body: { connectionId: "img", prompt: "A", paragraph: 0 } })).code,
    404,
  );
  assert.equal(painted.length, 0);

  const answer = await call(path, {
    params,
    body: {
      connectionId: "img",
      prompt: "  A tired watchman under a singing gutter.  ",
      paragraph: 1,
      anchor: "The gutter sang off key.",
      debugMode: true,
    },
  });
  assert.equal(answer.code, 200);
  assert.deepEqual(painted, [
    {
      connectionId: "img",
      prompt: "A tired watchman under a singing gutter.",
      negativePrompt:
        "text, letters, words, writing, captions, speech bubbles, signatures, watermarks, logos, borders, UI",
      ...PICTURE_SIZE,
      debugMode: true,
    },
  ]);
  const [picture] = (answer.payload as { chapter: { illustrations: any[] } }).chapter.illustrations;
  assert.match(picture.id, /^picture-[0-9a-f-]{36}$/);
  assert.deepEqual(
    { ...picture, id: "" },
    {
      id: "",
      // The Engine refuses to delete a gallery image while a package document holds this reference.
      image: "global-gallery:img-1",
      url: "/api/global-gallery/file/img-1.png",
      prompt: "A tired watchman under a singing gutter.",
      width: 896,
      height: 1152,
      paragraph: 1,
      anchor: "The gutter sang off key.",
    },
  );
  const stored = async () => (await store.getStory(story.id)).chapters[0]!;
  assert.deepEqual((await stored()).illustrations, [picture]);

  // Continue, an edit, Rewrite's emptied chapter and a client that sends pictures of its own: the pictures stay.
  await store.patchChapter(story.id, chapterId, { text: "First paragraph.\n\nThe gutter sang off key.\n\nMore rain." });
  await store.patchChapter(story.id, chapterId, { text: "", summary: "", status: "draft", request: "Continue." });
  await store.patchChapter(story.id, chapterId, {
    text: "A rewritten chapter.",
    illustrations: [],
  } as Record<string, unknown>);
  assert.deepEqual((await stored()).illustrations, [picture]);
  assert.equal((await stored()).text, "A rewritten chapter.");
  // A duplicate keeps the reference too, so the Engine keeps the picture while either story has it.
  const copy = await store.duplicateStory(story.id);
  assert.deepEqual(copy.chapters[0]!.illustrations, [picture]);

  // Illustrate again: a new picture in the old one's place. The old one stays in the Global Gallery.
  const again = await call(path, {
    params,
    body: {
      connectionId: "img",
      prompt: "The same, at dawn.",
      paragraph: 1,
      anchor: picture.anchor,
      replace: picture.id,
    },
  });
  assert.equal(again.code, 200);
  const [second] = (again.payload as { chapter: { illustrations: any[] } }).chapter.illustrations;
  assert.equal(second.image, "global-gallery:img-2");
  assert.deepEqual(removed, []);
  assert.deepEqual((await stored()).illustrations, [second]);

  // Removing it takes it out of the chapter first, then asks the Engine to delete the gallery image.
  const deletePath = "DELETE /stories/:storyId/chapters/:chapterId/illustrations/:illustrationId";
  const gone = await call(deletePath, { params: { ...params, illustrationId: second.id } });
  assert.equal(gone.code, 200);
  assert.deepEqual((gone.payload as { chapter: { illustrations: unknown[] } }).chapter.illustrations, []);
  assert.deepEqual((await stored()).illustrations, []);
  assert.deepEqual(removed, ["img-2"]);
  assert.equal((await call(deletePath, { params: { ...params, illustrationId: second.id } })).code, 404);
  assert.deepEqual(removed, ["img-2"]);
});

test("Illustrate paints with the story's negative prefix and the pictures of the cast it names, unless the story says no", async () => {
  const { store } = setup();
  const reference = "data:image/png;base64,VklNRVM=";
  const { images, painted, asked } = fakeImages([reference]);
  const { call } = await routeHarness(store, images);
  const { story } = await store.createStory({
    characterIds: ["c-vimes"],
    personaIds: ["p-sybil"],
    pictureNegativePrefix: "lowres, bad anatomy, ",
  });
  const created = await store.createChapter(story.id, { text: "Text." });
  const params = { storyId: story.id, chapterId: created.chapters[0]!.id };
  const path = "POST /stories/:storyId/chapters/:chapterId/illustrations";
  const paint = async (prompt: string) => {
    assert.equal((await call(path, { params, body: { connectionId: "img", prompt, paragraph: 0 } })).code, 200);
    return painted.at(-1)!;
  };

  const dressed = await paint("Sam Vimes in a battered helmet under the rain.");
  assert.equal(dressed.negativePrompt, `lowres, bad anatomy, ${PICTURE_NEGATIVE_PROMPT}`);
  assert.deepEqual(dressed.referenceImages, [reference]);
  // The prompt says what he wears, so the reference gives only his likeness.
  assert.equal(dressed.preferReferenceOutfit, false);
  assert.deepEqual(asked, [
    {
      characterIds: ["c-vimes"],
      personaIds: ["p-sybil"],
      prompt: "Sam Vimes in a battered helmet under the rain.",
      passage: "",
    },
  ]);
  const plain = await paint("Sam Vimes looks up at the rain.");
  assert.deepEqual(plain.referenceImages, [reference]);
  assert.ok(!("preferReferenceOutfit" in plain));
  // The passage goes with the prompt (#2954), up to what the prompt call reads of it.
  const passage = `Vimes looks up. ${"Rain. ".repeat(2_000)}`;
  const body = { connectionId: "img", prompt: "1boy, rain", paragraph: 0, passage };
  assert.equal((await call(path, { params, body })).code, 200);
  assert.equal(asked.at(-1)!.passage, passage.slice(0, 6_000));

  // Turned off: no references are read or sent.
  await store.patchStorySettings(story.id, { pictureReferences: false });
  const off = await paint("Sam Vimes in a battered helmet.");
  assert.equal(asked.length, 3);
  assert.ok(!("referenceImages" in off) && !("preferReferenceOutfit" in off));
});

test("a failed paint stores nothing, and a picture whose chapter went meanwhile leaves the gallery again", async () => {
  const { store } = setup();
  const { story } = await store.createStory({});
  const created = await store.createChapter(story.id, { text: "Text." });
  const params = { storyId: story.id, chapterId: created.chapters[0]!.id };
  const path = "POST /stories/:storyId/chapters/:chapterId/illustrations";
  const body = { connectionId: "img", prompt: "Rain.", paragraph: 0, anchor: "Text." };

  const refusing = await routeHarness(store, {
    paint: async () => {
      throw new Error("The provider refused the prompt.");
    },
    references: async () => [],
    remove: async () => true,
  });
  assert.deepEqual(await refusing.call(path, { params, body }), {
    code: 502,
    payload: { error: "The picture could not be painted. The provider refused the prompt." },
  });
  assert.equal(refusing.logged.length, 1);
  assert.deepEqual((await store.getStory(story.id)).chapters[0]!.illustrations, []);

  const removed: string[] = [];
  const racing = await routeHarness(store, {
    async paint() {
      // The author deletes the chapter while it is being painted.
      await store.deleteChapter(story.id, params.chapterId);
      return { id: "img-late", url: "/api/global-gallery/file/img-late.png", width: 1, height: 1 };
    },
    references: async () => [],
    async remove(id) {
      removed.push(id);
      return true;
    },
  });
  assert.equal((await racing.call(path, { params, body })).code, 404);
  assert.deepEqual(removed, ["img-late"]);
});

test("a painted picture that is not stored leaves the gallery again: a failed write, or a chapter filled meanwhile", async () => {
  const { store, failNextUpdate, setData, row } = setup();
  const { images, painted, removed } = fakeImages();
  const { call } = await routeHarness(store, images);
  const { story } = await store.createStory({});
  const created = await store.createChapter(story.id, { text: "Text." });
  const chapterId = created.chapters[0]!.id;
  const params = { storyId: story.id, chapterId };
  const path = "POST /stories/:storyId/chapters/:chapterId/illustrations";
  const body = { connectionId: "img", prompt: "Rain.", paragraph: 0, anchor: "Text." };
  const stored = async () => (await store.getStory(story.id)).chapters[0]!.illustrations;

  // The disk fails after the paint: the answer is an error, and the paid picture is not left in the gallery.
  failNextUpdate(chapterDocumentId(chapterId));
  assert.equal((await call(path, { params, body })).code, 500);
  assert.deepEqual(removed, ["img-1"]);
  assert.deepEqual(await stored(), []);

  // One picture short of the limit, two Illustrates at once: both are painted, one is stored, the other deleted.
  const documentId = chapterDocumentId(chapterId);
  const full = Array.from({ length: 99 }, (_, index) => ({
    id: `picture-${String(index).padStart(8, "0")}`,
    image: `global-gallery:old-${index}`,
    url: `/api/global-gallery/file/old-${index}.png`,
    prompt: "",
    width: 896,
    height: 1152,
    paragraph: 0,
    anchor: "",
  }));
  setData(documentId, { ...(row(documentId)!.data as object), illustrations: full });
  const answers = await Promise.all([call(path, { params, body }), call(path, { params, body })]);
  assert.deepEqual(answers.map((answer) => answer.code).sort(), [200, 400]);
  assert.deepEqual(answers.find((answer) => answer.code === 400)!.payload, {
    error: "A chapter can have at most 100 pictures.",
  });
  assert.equal(painted.length, 3);
  const kept = (await stored()).map((item) => item.image.slice("global-gallery:".length));
  assert.equal(kept.length, 100);
  assert.equal(removed.length, 2);
  assert.ok(!kept.includes(removed[1]!), "the picture that was deleted is not the one stored");
  assert.ok(["img-2", "img-3"].includes(removed[1]!));
});
