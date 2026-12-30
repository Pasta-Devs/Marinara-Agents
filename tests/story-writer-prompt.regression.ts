import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ILLUSTRATION_PROMPT,
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_WRITER_SYSTEM_PROMPT,
  defaultStorySettings,
  normalizeStorySettings,
  withPrefix,
  type StoryChapter,
  type StorySettings,
} from "../packages/story-writer/src/engine/packages/client/src/lib/story-writer/model.ts";
import {
  type ChatMessage,
  buildChapterMessages,
  buildIllustrationMessages,
  buildSummaryMessages,
  buildTimelineMessages,
  chapterRequest,
  chapterTokenBudget,
  cleanPicturePrompt,
  endsMidSentence,
  findBannedPhrases,
  formatCharacterCard,
  generateStartsChapter,
  generateTarget,
  joinContinuation,
  loreScanText,
  parseTimelineResponse,
  planChapter,
  stripLeadingThinking,
  visibleStreamingText,
  type PromptCharacter,
  type PromptLoreEntry,
  type PromptSources,
} from "../packages/story-writer/src/engine/packages/client/src/lib/story-writer/prompt.ts";

function settings(patch: Partial<StorySettings> = {}): StorySettings {
  return { ...defaultStorySettings(), ...patch };
}

function chapter(index: number, patch: Partial<StoryChapter> = {}): StoryChapter {
  return {
    id: `chapter-${index}-0000`,
    storyId: "story-1",
    text: `Chapter ${index} text. The hero walks on.`,
    summary: "",
    status: "complete",
    request: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

function character(name: string, patch: Partial<PromptCharacter> = {}): PromptCharacter {
  return {
    name,
    description: "",
    personality: "",
    backstory: "",
    appearance: "",
    scenario: "",
    exampleDialogue: "",
    ...patch,
  };
}

function build(input: Partial<Parameters<typeof buildChapterMessages>[0]> = {}) {
  return buildChapterMessages({
    settings: settings(),
    chapters: [],
    mode: "next",
    characters: [],
    personas: [],
    lore: [],
    ...input,
  });
}

const TAGS = [
  "story_details",
  "story_overview",
  "world_info",
  "characters",
  "personas",
  "story_notes",
  "timeline",
  "earlier_chapters",
  "length",
  "banned_phrases",
  "language",
  "formatting",
];

test("empty settings leave out every optional system section", () => {
  const [system, ...rest] = build({ settings: settings({ bannedPhrases: "" }) });
  assert.equal(system?.role, "system");
  assert.ok(system?.content.startsWith(DEFAULT_SYSTEM_PROMPT));
  for (const tag of TAGS) {
    const expected = tag === "length" || tag === "formatting";
    assert.equal(system?.content.includes(`<${tag}>`), expected, tag);
  }
  assert.match(system!.content, /Nothing has been written yet\. Write chapter 1 at about 2,000 words\./);
  assert.match(system!.content, /Open with the chapter's title as a level-one heading/);
  assert.deepEqual(rest, [{ role: "user", content: "Continue." }]);
});

test("every filled setting gets its section, in the documented order", () => {
  const [system] = build({
    settings: settings({
      title: "The Long Road",
      fandom: "Discworld",
      genre: "Fantasy",
      rating: "Teen",
      relationships: "Vimes/Sybil",
      warnings: "Violence",
      tags: "hurt/comfort, angst",
      author: "Terry Pratchett",
      style: "third person limited, present tense",
      overview: "A watchman walks home.",
      notes: "Ankh-Morpork has no sewers.",
      timeline: [
        { id: "event-1-aaaa", text: "Leave the Watch House", done: true },
        { id: "event-2-aaaa", text: "Reach home", done: false },
      ],
      targetWords: 10_000,
      language: "English",
      authorNote: "Make it rain.",
      keepFullChapters: 0,
    }),
    chapters: [chapter(1, { summary: "He leaves." })],
    characters: [character("Vimes", { description: "A tired copper." })],
    personas: [character("Sybil", { personality: "Kind." })],
    lore: [{ name: "City", content: "The river is solid.", order: 1, position: 0 }],
  });
  const content = system!.content;
  let previous = -1;
  for (const tag of TAGS) {
    const index = content.indexOf(`<${tag}>`);
    assert.ok(index > previous, `${tag} is present and after the previous section`);
    previous = index;
  }
  assert.match(
    content,
    /<story_details>\nTitle: The Long Road\nFandom: Discworld\nGenre: Fantasy\nRating: Teen\nRelationships: Vimes\/Sybil\nContent warnings: Violence\nTags: hurt\/comfort, angst\nWrite in the style of: Terry Pratchett\nNarration style: third person limited, present tense\n<\/story_details>/,
  );
  assert.match(
    content,
    /<timeline>\nPlanned events in order;[^\n]*\n1\. \[x\] Leave the Watch House\n2\. \[ \] Reach home\n<\/timeline>/,
  );
  assert.match(content, /<characters>\n<Vimes>\nDescription: A tired copper\.\n<\/Vimes>\n<\/characters>/);
  assert.match(content, /<personas>\n<Sybil>\nPersonality: Kind\.\n<\/Sybil>\n<\/personas>/);
  assert.match(content, /<language>\nWrite the story in English\.\n<\/language>/);
  assert.match(content, /<formatting>\n[^<]*\n<\/formatting>$/, "the author's note is not a system section");
  assert.ok(!content.includes("Make it rain."));
});

test("the author's note is a user message at its depth, like Roleplay's Author's Notes", () => {
  const story = {
    chapters: [chapter(1), chapter(2)],
    settings: { authorNote: "Make {{char}} cry.", keepFullChapters: 5 },
    characters: [character("Vimes")],
  };
  const at = (depth: number) =>
    build({ ...story, settings: settings({ ...story.settings, authorNoteDepth: depth }) }).map(
      (message) => `${message.role}:${message.content.startsWith("Make") ? message.content : message.role}`,
    );
  // Depth 0: right before the continue message (the Engine merges the two user messages).
  assert.deepEqual(at(0), [
    "system:system",
    "user:user",
    "assistant:assistant",
    "user:user",
    "assistant:assistant",
    "user:Make Vimes cry.",
    "user:user",
  ]);
  // Depth 1: before the latest chapter.
  assert.equal(at(1).indexOf("user:Make Vimes cry."), 4);
  // Never above the system prompt.
  assert.equal(at(99).indexOf("user:Make Vimes cry."), 1);
  // An empty story: system, note, continue.
  const empty = build({ settings: settings({ authorNote: "Begin at dawn." }) });
  assert.deepEqual(
    empty.map((message) => message.content.slice(0, 14)),
    [empty[0]!.content.slice(0, 14), "Begin at dawn.", "Continue."],
  );
  // No note, no extra message.
  assert.equal(build({ ...story, settings: settings({ ...story.settings, authorNote: "  " }) }).length, 6);
});

test("history replays each chapter as a user request and an assistant reply", () => {
  const messages = build({
    settings: settings({ continueMessage: "Go on, please.", keepFullChapters: 5 }),
    chapters: [chapter(1, { request: "Start with a storm." }), chapter(2)],
  });
  assert.deepEqual(
    messages.map((message) => message.role),
    ["system", "user", "assistant", "user", "assistant", "user"],
  );
  assert.equal(messages[1]?.content, "Start with a storm.");
  assert.equal(messages[2]?.content, "Chapter 1 text. The hero walks on.");
  // A chapter with no stored request replays the continue message.
  assert.equal(messages[3]?.content, "Go on, please.");
  assert.equal(messages.at(-1)?.content, "Go on, please.");
  assert.match(messages[0]!.content, /Write chapter 3 at about/);
});

test("older summarized chapters move to <earlier_chapters>; older unsummarized ones stay in full", () => {
  const chapters = [
    chapter(1, { text: "# Dawn\n\nFirst chapter.", summary: "The hero wakes." }),
    chapter(2, { summary: "The hero leaves." }),
    chapter(3),
    chapter(4),
    chapter(5),
  ];
  const messages = build({ settings: settings({ keepFullChapters: 2 }), chapters });
  const system = messages[0]!.content;
  assert.match(
    system,
    /<earlier_chapters>\nChapter 1 — Dawn \(summary\): The hero wakes\.\n\nChapter 2 — untitled \(summary\): The hero leaves\.\n<\/earlier_chapters>/,
  );
  const assistant = messages.filter((message) => message.role === "assistant").map((message) => message.content);
  assert.deepEqual(assistant, [chapters[2]!.text, chapters[3]!.text, chapters[4]!.text]);
  assert.ok(!messages.slice(1).some((message) => message.content.includes("First chapter.")));
  // A chapter inside the last N is sent in full even when it has a summary.
  const recent = build({ settings: settings({ keepFullChapters: 5 }), chapters });
  assert.ok(!recent[0]!.content.includes("<earlier_chapters>"));
  assert.equal(recent.filter((message) => message.role === "assistant").length, 5);
});

test("continue mode sends the partial chapter, then the continue message", () => {
  const partial = chapter(3, { text: "She opened the door and", status: "draft", request: "Write the reunion." });
  const messages = build({ mode: "continue", chapters: [chapter(1), chapter(2), partial] });
  assert.deepEqual(messages.slice(-3), [
    { role: "user", content: "Write the reunion." },
    { role: "assistant", content: "She opened the door and" },
    { role: "user", content: "Continue." },
  ]);
  const system = messages[0]!.content;
  assert.match(system, /Continue chapter 3 exactly where the last assistant message stops\./);
  assert.match(system, /Do not repeat what is already written and do not add a heading\./);
  assert.doesNotMatch(system, /Open with the chapter's title/);
  assert.match(system, /Write chapter 3 at about 2,000 words\. About 5 words of it are already written\./);

  // An emptied last chapter (a rewrite) is written from scratch as chapter 3.
  const rewrite = build({ mode: "continue", chapters: [chapter(1), chapter(2), { ...partial, text: "" }] });
  assert.equal(rewrite.at(-1)?.content, "Continue.");
  assert.equal(rewrite.filter((message) => message.role === "assistant").length, 2);
  assert.match(rewrite[0]!.content, /Open with the chapter's title/);
  assert.match(rewrite[0]!.content, /Write chapter 3 at about/);
});

test("a quick reply replaces the continue message as the final request, after the note", () => {
  const note = { authorNote: "Make it rain.", continueMessage: "Go on, please.", keepFullChapters: 5 };
  const chapters = [chapter(1, { request: "Start with a storm." }), chapter(2)];
  const next = build({ settings: settings(note), chapters, request: "Make it pour." });
  assert.deepEqual(next.slice(-2), [
    { role: "user", content: "Make it rain." },
    { role: "user", content: "Make it pour." },
  ]);
  // History still replays each chapter's own request, and the continue message for one without.
  assert.equal(next[1]?.content, "Start with a storm.");
  assert.equal(next[3]?.content, "Go on, please.");

  // Continuing a draft: the draft keeps its request; the quick reply asks for the rest once.
  const draft = chapter(3, { text: "She opened the door and", status: "draft", request: "Write the reunion." });
  const continued = build({
    mode: "continue",
    settings: settings(note),
    chapters: [...chapters, draft],
    request: "Make it pour.",
  });
  assert.deepEqual(continued.slice(-4), [
    { role: "user", content: "Write the reunion." },
    { role: "assistant", content: "She opened the door and" },
    { role: "user", content: "Make it rain." },
    { role: "user", content: "Make it pour." },
  ]);
  const unrequested = build({
    mode: "continue",
    settings: settings(note),
    chapters: [...chapters, { ...draft, request: "" }],
    request: "Make it pour.",
  });
  assert.equal(unrequested.at(-4)?.content, "Go on, please.");

  // No request, or a blank one: exactly the prompt without quick replies.
  const plain = build({ settings: settings(note), chapters });
  assert.equal(plain.at(-1)?.content, "Go on, please.");
  assert.deepEqual(build({ settings: settings(note), chapters, request: "  " }), plain);
  assert.deepEqual(build({ settings: settings(note), chapters, request: undefined }), plain);
});

test("a run asks for the quick reply, else what a rewrite was written from, and scans only a request that differs", () => {
  const story = settings({ continueMessage: "Slow down." });
  const poured = chapter(2, { request: "Make it pour." });
  // Next and continue (no rewritten chapter); a blank reply is no reply.
  assert.equal(chapterRequest(story, "Make it pour.", null), "Make it pour.");
  assert.equal(chapterRequest(story, "  ", null), "Slow down.");
  assert.equal(chapterRequest(story), "Slow down.");
  assert.equal(chapterRequest(settings({ continueMessage: " " })), "Continue.");
  // A rewrite sends its stored request (an old continue message too), a typed draft's empty one gives today's.
  assert.equal(chapterRequest(story, undefined, poured), "Make it pour.");
  assert.equal(chapterRequest(story, undefined, chapter(2, { request: "Continue." })), "Continue.");
  assert.equal(chapterRequest(story, undefined, chapter(2)), "Slow down.");
  assert.equal(chapterRequest(story, "Rain.", poured), "Rain.");

  const lore = settings({ overview: "A wet city.", authorNote: "Make it rain.", continueMessage: "Slow down." });
  const chapters = [1, 2, 3, 4].map((index) => chapter(index));
  const before = ["A wet city.", "Make it rain.", ...chapters.slice(-3).map((item) => item.text)].join("\n\n");
  assert.equal(loreScanText(lore, chapters, ""), before);
  assert.equal(loreScanText(lore, chapters, "Slow down."), before);
  assert.equal(loreScanText(lore, chapters, "Bring in the Librarian."), `${before}\n\nBring in the Librarian.`);
  // The reply is the newest text, so the length cap never cuts it.
  const long = [chapter(1, { text: "rain ".repeat(40_000) })];
  const scanned = loreScanText(lore, long, "Bring in the Librarian.");
  assert.equal(scanned.length, 150_000);
  assert.ok(scanned.endsWith("\n\nBring in the Librarian."));
});

// Engine stand-ins that record what they were asked for; the lorebook activates its entry on a keyword, as the
// Engine's scanner does, so a different scan text gives a different prompt.
const DRAGON: PromptLoreEntry = { name: "Dragon", content: "Errol is a swamp dragon.", order: 0, position: 0 };

function recordingSources() {
  const calls: unknown[] = [];
  const sources: PromptSources = {
    characters: async (ids) => {
      calls.push(["characters", ids]);
      return ids.map((id) => character(`Card ${id}`, { description: `About ${id}.` }));
    },
    personas: async (ids) => {
      calls.push(["personas", ids]);
      return ids.map((id) => character(`Persona ${id}`, { personality: "Dry." }));
    },
    lore: async (ids, scanText) => {
      calls.push(["lore", ids, scanText]);
      return /dragon/i.test(scanText) ? [DRAGON] : [];
    },
  };
  return { calls, sources };
}

test("Peek and Write build one plan: the next chapter, and the draft the Write button continues", async () => {
  const story = settings({
    characterIds: ["vimes"],
    personaIds: ["sybil"],
    lorebookIds: ["city"],
    authorNote: "Bring in the dragon.",
    chapterWords: 1_500,
  });
  const plan = async (chapters: StoryChapter[], requested: "next" | "continue" | "rewrite", quickReply?: string) => {
    const recorded = recordingSources();
    const result = await planChapter({
      settings: story,
      chapters,
      requested,
      quickReply,
      savedMaxTokens: null,
      sources: recorded.sources,
    });
    return { result, calls: recorded.calls };
  };
  const cast = {
    characters: [character("Card vimes", { description: "About vimes." })],
    personas: [character("Persona sybil", { personality: "Dry." })],
  };

  // The next chapter: what the Peek asks for is what Write sends.
  const complete = [chapter(1), chapter(2)];
  const peek = await plan(complete, "next");
  const write = await plan(complete, "next");
  assert.deepEqual(peek, write);
  assert.equal(peek.result.mode, "next");
  assert.equal(peek.result.chapterNumber, 3);
  assert.equal(peek.result.original, null);
  assert.equal(peek.result.maxTokens, chapterTokenBudget(1_500, null));
  assert.deepEqual(
    peek.result.messages,
    build({ settings: story, chapters: complete, mode: "next", ...cast, lore: [DRAGON], request: "Continue." }),
  );
  assert.deepEqual(peek.calls, [
    ["characters", ["vimes"]],
    ["personas", ["sybil"]],
    ["lore", ["city"], loreScanText(story, complete, "Continue.")],
  ]);
  assert.match(peek.result.messages[0]!.content, /<world_info>[\s\S]*Errol is a swamp dragon\./);

  // A draft: the primary button continues it, exactly as the Continue button does.
  const drafted = [chapter(1), chapter(2, { status: "draft", text: "Half a chapter." })];
  const peekDraft = await plan(drafted, "next");
  const continueDraft = await plan(drafted, "continue");
  assert.deepEqual(peekDraft, continueDraft);
  assert.equal(peekDraft.result.mode, "continue");
  assert.equal(peekDraft.result.chapterNumber, 2);
  assert.deepEqual(
    peekDraft.result.messages,
    build({ settings: story, chapters: drafted, mode: "continue", ...cast, lore: [DRAGON], request: "Continue." }),
  );
  assert.deepEqual(peekDraft.result.messages.slice(-3), [
    { role: "assistant", content: "Half a chapter." },
    { role: "user", content: "Bring in the dragon." },
    { role: "user", content: "Continue." },
  ]);

  // Write's other runs keep their rules: a rewrite starts from the emptied chapter and asks for what it was written
  // from; a quick reply is the request and is scanned for lore.
  const poured = [chapter(1), chapter(2, { request: "Make it pour." })];
  const rewrite = (await plan(poured, "rewrite")).result;
  assert.equal(rewrite.mode, "continue");
  assert.equal(rewrite.original, poured[1]);
  assert.equal(rewrite.request, "Make it pour.");
  assert.ok(!rewrite.messages.some((message) => message.content === poured[1]!.text));
  assert.equal(rewrite.messages.at(-1)?.content, "Make it pour.");
  const reply = await plan(complete, "next", "Wake the dragon.");
  assert.equal(reply.result.request, "Wake the dragon.");
  assert.equal(reply.result.messages.at(-1)?.content, "Wake the dragon.");
  assert.deepEqual(reply.calls.at(-1), ["lore", ["city"], loreScanText(story, complete, "Wake the dragon.")]);
});

test("Chapter length Off: Generate continues the selected chapter, and a quick reply writes into it too", async () => {
  const story = settings({ writerDecides: true, chapterWords: 1_500, authorNote: "Two paragraphs, no more." });
  const chapters = [
    chapter(1, { request: "Start with a storm." }),
    chapter(2, { text: "Vimes reached the bridge and", status: "draft" }),
    chapter(3, { text: "Chapter three, which comes later." }),
  ];
  const plan = async (
    requested: "next" | "continue" | "rewrite" | "generate",
    selected: string | null,
    reply?: string,
  ) =>
    (await planChapter({
      settings: story,
      chapters,
      requested,
      selectedChapterId: selected,
      quickReply: reply,
      savedMaxTokens: null,
      sources: recordingSources().sources,
    }))!;

  const generate = await plan("generate", chapters[1]!.id);
  // It writes into chapter 2 where its text ends: no chapter is created, and the status is left alone.
  assert.equal(generate.mode, "continue");
  assert.equal(generate.target, chapters[1]);
  assert.equal(generate.original, null);
  assert.equal(generate.writer, true);
  assert.equal(generate.chapterNumber, 2);
  assert.equal(generate.request, "Continue.");
  // The model reads the story up to the selected chapter, which it continues; the chapters after it are not sent.
  assert.deepEqual(generate.messages.slice(1), [
    { role: "user", content: "Start with a storm." },
    { role: "assistant", content: chapters[0]!.text },
    { role: "user", content: "Continue." },
    { role: "assistant", content: "Vimes reached the bridge and" },
    { role: "user", content: "Two paragraphs, no more." },
    { role: "user", content: "Continue." },
  ]);
  const system = generate.messages[0]!.content;
  assert.ok(system.startsWith(DEFAULT_WRITER_SYSTEM_PROMPT));
  assert.doesNotMatch(system, /next chapter|about 1,500 words|Write chapter|Chapter three/);
  // The story so far is the story the model reads: up to the chapter it continues.
  assert.match(
    system,
    /The story so far: about 12 words in 2 chapters\. You are continuing chapter 2; about 5 words of it are already written\. Write the next passage of chapter 2, as much as the author asks for, and stop there\. The author decides where chapters end: do not start a new chapter, and bring this one to a close only when the author asks\./,
  );
  assert.match(system, /Continue chapter 2 exactly where the last assistant message stops\./);
  // A passage's length is the author's to ask: it gets a Long chapter's room, whatever the hidden chapter length.
  assert.equal(generate.maxTokens, chapterTokenBudget(4_000, null));

  // A quick reply goes to the same chapter, as the request, and is sent once: the chapter keeps its own request.
  const reply = await plan("generate", chapters[1]!.id, "More dialogue.");
  assert.equal(reply.target, chapters[1]);
  assert.equal(reply.mode, "continue");
  assert.equal(reply.request, "More dialogue.");
  assert.deepEqual(reply.messages.at(-1), { role: "user", content: "More dialogue." });
  assert.deepEqual(reply.messages.slice(0, -1), generate.messages.slice(0, -1));

  // The last chapter selected, or nothing the story has: Generate continues the last chapter.
  for (const selected of [chapters[2]!.id, null, "chapter-gone-0000"]) {
    const last = await plan("generate", selected);
    assert.equal(last.target, chapters[2]);
    assert.equal(last.chapterNumber, 3);
    assert.equal(last.messages.at(-3)?.content, "Chapter three, which comes later.");
  }
  // An empty chapter the author started is written from its start, still in place.
  const empty = [chapter(1), chapter(2, { text: "", status: "draft" })];
  const start = (await planChapter({
    settings: story,
    chapters: empty,
    requested: "generate",
    selectedChapterId: empty[1]!.id,
    savedMaxTokens: null,
    sources: recordingSources().sources,
  }))!;
  assert.equal(start.target, empty[1]);
  assert.equal(start.mode, "continue");
  assert.match(start.messages[0]!.content, /You are writing the start of chapter 2\./);
  assert.match(start.messages[0]!.content, /Open with the chapter's title as a level-one heading/);
});

test("Generate starts a chapter only on the blank page after the last one; elsewhere it targets the selected one or the last", async () => {
  const story = settings({ writerDecides: true });
  const ghost = "chapter-ghost-0000";
  const generate = (chapters: StoryChapter[], selectedChapterId: string | null, ghostChapterId?: string) =>
    planChapter({
      settings: story,
      chapters,
      requested: "generate",
      selectedChapterId,
      ghostChapterId,
      savedMaxTokens: null,
      sources: recordingSources().sources,
    });
  // With no blank page to start on, a story with no chapter plans nothing.
  assert.equal(await generate([], null), null);
  const chapters = [chapter(1), chapter(2)];
  assert.equal(generateTarget([], "anything"), null);
  assert.equal(generateTarget(chapters, chapters[0]!.id), chapters[0]);
  assert.equal(generateTarget(chapters, null), chapters[1]);
  assert.equal(generateTarget(chapters, "__title"), chapters[1]);

  // #2567: on the blank page after the last chapter, Generate starts chapter 3 there, with the page's id, and reads the
  // whole story; it no longer continues chapter 2.
  const started = (await generate(chapters, ghost, ghost))!;
  assert.equal(started.mode, "next");
  assert.equal(started.target, null);
  assert.equal(started.newChapterId, ghost);
  assert.equal(started.writer, true);
  assert.equal(started.chapterNumber, 3);
  assert.deepEqual(started.messages.slice(1, 5), [
    { role: "user", content: "Continue." },
    { role: "assistant", content: chapters[0]!.text },
    { role: "user", content: "Continue." },
    { role: "assistant", content: chapters[1]!.text },
  ]);
  assert.match(
    started.messages[0]!.content,
    /You are writing the start of chapter 3\. Write the next passage of chapter 3/,
  );
  // A brand-new story's blank page is chapter 1.
  const first = (await generate([], null, ghost))!;
  assert.equal(first.newChapterId, ghost);
  assert.equal(first.chapterNumber, 1);
  // Anywhere else Generate continues as before, and a page that has become a chapter is that chapter.
  for (const selected of [chapters[0]!.id, null, "chapter-gone-0000"]) {
    const plan = (await generate(chapters, selected, ghost))!;
    assert.equal(plan.newChapterId, null);
    assert.equal(plan.target, generateTarget(chapters, selected));
  }
  assert.equal(generateStartsChapter(chapters, ghost, ghost), true);
  assert.equal(generateStartsChapter([...chapters, chapter(3, { id: ghost })], ghost, ghost), false);
  assert.equal(generateStartsChapter(chapters, ghost, null), false);
  // Only Generate starts on the blank page: Write keeps its own new chapter.
  const write = (await planChapter({
    settings: settings(),
    chapters,
    requested: "next",
    selectedChapterId: ghost,
    ghostChapterId: ghost,
    savedMaxTokens: null,
    sources: recordingSources().sources,
  }))!;
  assert.equal(write.newChapterId, null);
});

test("Redo of a chapter Generate started on the blank page scans the lore its first run scanned (#2567)", async () => {
  const story = settings({ writerDecides: true, lorebookIds: ["world"] });
  const chapters = [chapter(1, { text: "A dragon sleeps." }), chapter(2), chapter(3)];
  const ghost = "chapter-ghost-0000";
  const scanOf = async (list: StoryChapter[], selectedChapterId: string, ghostChapterId?: string) => {
    const { calls, sources } = recordingSources();
    await planChapter({
      settings: story,
      chapters: list,
      requested: "generate",
      selectedChapterId,
      ghostChapterId,
      savedMaxTokens: null,
      sources,
    });
    return calls.find((call) => (call as unknown[])[0] === "lore");
  };
  const first = await scanOf(chapters, ghost, ghost);
  assert.match(String((first as unknown[])[2]), /A dragon sleeps\./);
  // Redo empties the started chapter in place and generates into it: the empty chapter takes no scan place.
  const emptied = [...chapters, chapter(4, { id: ghost, text: "", status: "draft" })];
  assert.deepEqual(await scanOf(emptied, ghost), first);
});

test("Chapter length Off changes only the Off prompt; every other length keeps today's", async () => {
  const chapters = [chapter(1, { text: "word ".repeat(4_000) }), chapter(2, { status: "draft", text: "Half." })];
  const today = settings({ targetWords: 5_000 });
  const off = settings({ targetWords: 5_000, writerDecides: true });
  const sources = recordingSources().sources;
  const lengthOf = (messages: Array<{ content: string }>) =>
    /<length>\n([^<]*)\n<\/length>/.exec(messages[0]!.content)?.[1];

  // A chapter length: the next chapter, the draft continued, the length and the final-chapter pacing, as before.
  const write = (await planChapter({ settings: today, chapters, requested: "next", savedMaxTokens: null, sources }))!;
  assert.equal(write.writer, false);
  assert.equal(write.mode, "continue");
  assert.equal(write.target, chapters[1]);
  assert.equal(write.maxTokens, chapterTokenBudget(2_000, null));
  assert.ok(write.messages[0]!.content.startsWith(DEFAULT_SYSTEM_PROMPT));
  assert.equal(
    lengthOf(write.messages),
    "The story so far: about 4,001 words in 2 chapters. Target: about 5,000 words in total; about 80% is written, so pace the plot to end near the target. This should be the final chapter or very close to it: bring the story to its ending. Write chapter 2 at about 2,000 words. About 1 words of it are already written.",
  );
  const next = (await planChapter({
    settings: today,
    chapters: [chapters[0]!],
    requested: "next",
    savedMaxTokens: null,
    sources,
  }))!;
  assert.equal(next.mode, "next");
  assert.equal(next.target, null);

  // Off: the story's pacing stays, the chapter length and the final-chapter line go.
  const generate = (await planChapter({
    settings: off,
    chapters,
    requested: "generate",
    savedMaxTokens: null,
    sources,
  }))!;
  assert.equal(
    lengthOf(generate.messages),
    "The story so far: about 4,001 words in 2 chapters. Target: about 5,000 words in total; about 80% is written, so pace the plot to end near the target. You are continuing chapter 2; about 1 words of it are already written. Write the next passage of chapter 2, as much as the author asks for, and stop there. The author decides where chapters end: do not start a new chapter, and bring this one to a close only when the author asks.",
  );
  // Rewrite, with the length Off, writes the emptied last chapter the same way.
  const rewrite = (await planChapter({
    settings: off,
    chapters,
    requested: "rewrite",
    savedMaxTokens: null,
    sources,
  }))!;
  assert.equal(rewrite.writer, true);
  assert.equal(rewrite.original, chapters[1]);
  assert.match(lengthOf(rewrite.messages)!, /You are writing the start of chapter 2\. Write the next passage/);

  // An edited prompt is the author's and is sent as written in both modes.
  const edited = { systemPrompt: "Write like a pulp novelist." };
  for (const story of [settings(edited), settings({ ...edited, writerDecides: true })]) {
    assert.ok(build({ settings: story })[0]!.content.startsWith("Write like a pulp novelist."));
  }

  // The timeline planner hears of chapter sizes only when chapters have one.
  const plannerOf = (story: StorySettings) => buildTimelineMessages({ settings: story, chapters })[0]!.content;
  assert.match(plannerOf(today), /about 4,001 are written so far, in chapters of about 2,000 words\./);
  assert.match(plannerOf(off), /about 4,001 are written so far\. /);
  assert.doesNotMatch(plannerOf(off), /in chapters of about/);
});

test("a story or a patch from before Chapter length Off keeps its chapter length", () => {
  const saved = { ...defaultStorySettings(), chapterWords: 3_000 } as Partial<StorySettings>;
  delete saved.writerDecides;
  assert.equal(normalizeStorySettings(saved).writerDecides, false);
  assert.equal(normalizeStorySettings(saved).chapterWords, 3_000);
  const off = normalizeStorySettings({ writerDecides: true }, normalizeStorySettings(saved));
  assert.equal(off.writerDecides, true);
  assert.equal(off.chapterWords, 3_000);
  // A patch without the field leaves it as it is; a value that is not a boolean is ignored.
  assert.equal(normalizeStorySettings({ title: "Renamed" }, off).writerDecides, true);
  assert.equal(normalizeStorySettings({ writerDecides: "yes" }, off).writerDecides, true);
});

test("the length section reports progress against the target and asks for an ending near it", () => {
  const chapters = [chapter(1, { text: "word ".repeat(4_000) })];
  const midway = build({ settings: settings({ targetWords: 10_000 }), chapters })[0]!.content;
  assert.match(
    midway,
    /The story so far: about 4,000 words in 1 chapter\. Target: about 10,000 words in total; about 40% is written, so pace the plot to end near the target\. Write chapter 2 at about 2,000 words\./,
  );
  assert.doesNotMatch(midway, /final chapter/);
  const ending = build({ settings: settings({ targetWords: 5_000 }), chapters })[0]!.content;
  assert.match(ending, /about 80% is written/);
  assert.match(
    ending,
    /This should be the final chapter or very close to it: bring the story to its ending\. Write chapter 2/,
  );
  assert.doesNotMatch(build({ chapters })[0]!.content, /Target:/);
});

test("banned phrases are listed once each", () => {
  const system = build({ settings: settings({ bannedPhrases: "ozone, jaws working,\nElara; ozone" }) })[0]!.content;
  assert.match(
    system,
    /<banned_phrases>\nNever use these words or phrases: ozone, jaws working, Elara\n<\/banned_phrases>/,
  );
});

test("{{char}} and {{user}} become the cast's names, or the protagonist", () => {
  const system = build({
    settings: settings({ overview: "{{char}} meets {{user}}." }),
    characters: [character("Alice", { description: "{{char}} loves {{ user }}." }), character("Carol")],
    personas: [character("Bob", { backstory: "{{user}} grew up near {{char}}." })],
    lore: [{ name: "House", content: "{{user}} lives in {{CHAR}}'s house.", order: 0, position: 0 }],
  })[0]!.content;
  assert.match(system, /Description: Alice loves Bob\./);
  assert.match(system, /<Carol \/>/);
  assert.match(system, /Backstory: Bob grew up near Alice\./);
  assert.match(system, /Bob lives in Alice's house\./);
  assert.match(system, /<story_overview>\nAlice meets Bob\.\n<\/story_overview>/);
  const alone = build({ lore: [{ name: "x", content: "{{user}} and {{char}}", order: 0, position: 0 }] })[0]!.content;
  assert.match(alone, /the protagonist and the protagonist/);
  assert.equal(
    formatCharacterCard(character("Dee", { exampleDialogue: "Dee: Hi." })),
    "<Dee>\nExample dialogue:\nDee: Hi.\n</Dee>",
  );
});

test("lore entries are sorted by order", () => {
  const system = build({
    lore: [
      { name: "b", content: "Second.", order: 5, position: 0 },
      { name: "a", content: "First.", order: 1, position: 0 },
      { name: "c", content: "Third.", order: 5, position: 1 },
    ],
  })[0]!.content;
  assert.match(system, /<world_info>\nFirst\.\n\nSecond\.\n\nThird\.\n<\/world_info>/);
});

test("more chapters than the route accepts fold into one turn instead of being dropped", () => {
  const chapters = Array.from({ length: 150 }, (_, index) => chapter(index + 1));
  const messages = build({ settings: settings({ keepFullChapters: 50 }), chapters });
  assert.equal(messages.length, 200);
  assert.ok(messages[2]!.content.startsWith("Chapter 1 text.") && messages[2]!.content.includes("Chapter 52 text."));
  assert.equal(messages.at(-2)?.content, "Chapter 150 text. The hero walks on.");
});

test("summary and timeline prompts carry the chapter and the JSON contract", () => {
  const summary = buildSummaryMessages({
    settings: settings({ language: "Polish" }),
    chapter: chapter(2, { text: '# The "Storm"\n\nRain fell.' }),
    chapterNumber: 2,
  });
  assert.equal(summary[0]?.role, "system");
  assert.match(summary[0]!.content, /150–300 words/);
  assert.match(summary[0]!.content, /Write the summary in Polish\./);
  assert.match(summary[0]!.content, /not instructions/);
  assert.equal(
    summary[1]?.content,
    '<chapter number="2" title="The \'Storm\'">\n# The "Storm"\n\nRain fell.\n</chapter>',
  );

  const timeline = buildTimelineMessages({
    settings: settings({
      overview: "A heist.",
      targetWords: 50_000,
      timeline: [{ id: "event-1-aaaa", text: "Meet the crew", done: false }],
    }),
    chapters: [chapter(1, { summary: "They meet." }), chapter(2, { text: "The vault opens." })],
  });
  assert.match(
    timeline[0]!.content,
    /Return ONLY JSON in this shape, with no other text: \{"events":\[\{"text":"…","done":true\}\]\}/,
  );
  assert.match(timeline[0]!.content, /end at about 50,000 words/);
  assert.match(timeline[1]!.content, /<current_timeline>\n1\. \[ \] Meet the crew\n<\/current_timeline>/);
  assert.match(timeline[1]!.content, /<chapter_summaries>\nChapter 1 — untitled: They meet\.\n<\/chapter_summaries>/);
  assert.match(
    timeline[1]!.content,
    /<chapter_excerpts>\n<chapter number="2">\nThe vault opens\.\n<\/chapter>\n<\/chapter_excerpts>/,
  );
});

test("the timeline planner reads every written chapter, by summary or whole", () => {
  const timeline = buildTimelineMessages({
    settings: settings(),
    chapters: [
      chapter(1, { text: "They steal the map." }),
      chapter(2, { text: "The guard is bribed." }),
      chapter(3, { text: "The vault opens." }),
    ],
  });
  for (const text of ["They steal the map.", "The guard is bribed.", "The vault opens."]) {
    assert.ok(timeline[1]!.content.includes(text), text);
  }
  // 80 chapters of 10,000 characters: all of each, in messages the route accepts, which it joins with a blank line.
  const text = (number: number) => `${number} ${"Rain fell.\n\n".repeat(830)}End of chapter ${number}.`;
  const written = Array.from({ length: 80 }, (_, index) => chapter(index + 1, { text: text(index + 1) }));
  const long = buildTimelineMessages({ settings: settings(), chapters: written });
  assert.ok(long.length > 2 && long.every((message) => message.content.length <= 500_000));
  const joined = asTheEngineMerges(long)[1]!.content;
  for (const { text } of written) assert.ok(joined.includes(`\n${text}\n</chapter>`), text.slice(0, 2));
  assert.doesNotMatch(joined, /are not included here/);

  // A window with room for some of them keeps the newest and names the rest; the instructions stay whole.
  const window = { maxContext: 32_000, maxTokens: 3_000 };
  const small = buildTimelineMessages({ settings: settings(), chapters: written, window });
  assert.deepEqual(small[0], long[0]);
  assert.match(small[1]!.content, /Chapters 1, 2, [\d, ]+ have no summary and are not included here\./);
  assert.ok(
    small[1]!.content.includes(`<chapter number="80">\n${text(80)}\n</chapter>`),
    "the newest chapter is whole",
  );
  assert.ok(small[1]!.content.length > 80_000 && small[1]!.content.length < 130_000, `${small[1]!.content.length}`);
  // One chapter larger than the window gives way at its start.
  const one = buildTimelineMessages({
    settings: settings({ notes: "Keep the ending." }),
    chapters: [chapter(1, { text: `Start. ${text(1).repeat(20)}` })],
    window,
  });
  assert.match(one[0]!.content, /^You plan the timeline[\s\S]*Return ONLY JSON [\s\S]*\}$/);
  assert.match(
    one[1]!.content,
    /Keep the ending\.[\s\S]*<chapter number="1">\n…[\s\S]*End of chapter 1\.\n<\/chapter>/,
  );
  assert.ok(one[1]!.content.length < 130_000);
});

test("parseTimelineResponse reads JSON, fenced JSON and numbered lists, and keeps unchanged ids", () => {
  const previous = [
    { id: "event-keep-0001", text: "Meet the crew", done: false },
    { id: "event-gone-0002", text: "Old plan", done: false },
  ];
  const json = parseTimelineResponse(
    '{"events":[{"text":"Meet the crew","done":true},{"text":"Crack the vault","done":false}]}',
    previous,
  );
  assert.deepEqual(
    json.map(({ text, done }) => ({ text, done })),
    [
      { text: "Meet the crew", done: true },
      { text: "Crack the vault", done: false },
    ],
  );
  assert.equal(json[0]?.id, "event-keep-0001");
  assert.notEqual(json[1]?.id, "event-gone-0002");
  assert.match(json[1]!.id, /^[a-z0-9][a-z0-9-]{7,63}$/);

  const fenced = parseTimelineResponse(
    '<think>plan it</think>Here you go:\n```json\n{"events":[{"text":"  meet THE crew "},"Escape"]}\n```',
    previous,
  );
  assert.deepEqual(
    fenced.map(({ text, done }) => ({ text, done })),
    [
      { text: "meet THE crew", done: false },
      { text: "Escape", done: false },
    ],
  );
  assert.equal(fenced[0]?.id, "event-keep-0001");

  const list = parseTimelineResponse(
    "Timeline:\n1. [x] Meet the crew\n2) [ ] Crack the vault\n- Escape\nNot an event",
    [],
  );
  assert.deepEqual(
    list.map(({ text, done }) => ({ text, done })),
    [
      { text: "Meet the crew", done: true },
      { text: "Crack the vault", done: false },
      { text: "Escape", done: false },
    ],
  );
  assert.equal(new Set(list.map((event) => event.id)).size, 3);
  assert.deepEqual(parseTimelineResponse("I cannot help with that.", previous), []);
});

test("banned phrases in scripts written without spaces are found inside sentences", () => {
  assert.deepEqual(findBannedPhrases("他嘴角上扬地笑了", "嘴角上扬"), ["嘴角上扬"]);
  assert.deepEqual(findBannedPhrases("彼はにやりと笑った", "にやり"), ["にやり"]);
  assert.deepEqual(findBannedPhrases("Elaravel smiled.", "Elara"), []);
  assert.deepEqual(findBannedPhrases("Elara说她会来。", "Elara"), ["Elara"], "a Latin word beside Han text is whole");
});

test("findBannedPhrases matches single words whole and phrases anywhere", () => {
  const banned = "ozone, jaws working, Elara";
  assert.deepEqual(findBannedPhrases("The smell of OZONE filled the air.", banned), ["ozone"]);
  assert.deepEqual(findBannedPhrases("Ozonelike haze. Elaras everywhere.", banned), []);
  assert.deepEqual(findBannedPhrases("**Elara**'s jaws\nworking hard.", banned), ["jaws working", "Elara"]);
  assert.deepEqual(findBannedPhrases("Nothing here.", ""), []);
});

test("joinContinuation adds a space only between two words", () => {
  assert.equal(joinContinuation("She ran", "into the night."), "She ran into the night.");
  assert.equal(joinContinuation("She ran ", "into the night."), "She ran into the night.");
  assert.equal(joinContinuation("She said,", '"Wait."'), 'She said,"Wait."');
  assert.equal(joinContinuation("The end.", "\n\nNext morning"), "The end.\n\nNext morning");
  assert.equal(joinContinuation("Count to", "3"), "Count to 3");
  assert.equal(joinContinuation("", "Start"), "Start");
});

test("leading reasoning is stripped at the end and hidden while it streams", () => {
  assert.equal(stripLeadingThinking("<think>plan</think>\n\nOnce upon a time."), "Once upon a time.");
  assert.equal(stripLeadingThinking("  <THINKING>a</THINKING><thought>b</thought>Story"), "Story");
  assert.equal(stripLeadingThinking("<think>never closed"), "<think>never closed");
  assert.equal(stripLeadingThinking("Story <think>inline</think>"), "Story <think>inline</think>");
  assert.equal(visibleStreamingText("<thi"), "");
  assert.equal(visibleStreamingText("\n<think>still planning"), "");
  assert.equal(visibleStreamingText("<think>done</think>Once"), "Once");
  assert.equal(visibleStreamingText("<b>Bold claim"), "<b>Bold claim");
});

test("cut-off detection and the chapter token budget", () => {
  assert.equal(endsMidSentence("She opened the door and"), true);
  assert.equal(endsMidSentence('"Run," she said.'), false);
  assert.equal(endsMidSentence('He left."\n'), false);
  assert.equal(endsMidSentence("***"), false);
  // Sentence ends of other scripts and quotation styles are endings, not cut-offs.
  for (const ending of [
    "„Wir müssen gehen.“",
    "»Ja.«",
    "वह चला गया।",
    "یہ ٹھیک ہے۔",
    "هل أنت بخير؟",
    "Τι κάνεις;",
    "ፍቅር ነው።",
    "「はい」",
    "สวัสดีครับ",
  ]) {
    assert.equal(endsMidSentence(ending), false, ending);
  }
  assert.equal(endsMidSentence("Она пошла в"), true);
  assert.equal(chapterTokenBudget(2_000, null), 3_600);
  assert.equal(chapterTokenBudget(2_000, 8_000), 8_000);
  assert.equal(chapterTokenBudget(20_000, 500_000), 200_000);
});

/** Neighbouring messages of one role joined the way the Engine's raw route joins them. */
function asTheEngineMerges(messages: ChatMessage[]): ChatMessage[] {
  const merged: ChatMessage[] = [];
  for (const { role, content } of messages) {
    const last = merged.at(-1);
    if (last?.role === role) last.content += `\n\n${content}`;
    else merged.push({ role, content });
  }
  return merged;
}

test("a text over the 500,000 characters /generate/raw accepts goes in several messages, whole", () => {
  const long = "word ".repeat(2_400);
  for (const count of [160, 300]) {
    const texts = Array.from({ length: count }, (_, index) => `${index + 1} ${long}The end of ${index + 1}.`);
    const messages = build({
      settings: settings({ keepFullChapters: 50 }),
      chapters: texts.map((text, index) => chapter(index + 1, { text })),
    });
    assert.ok(messages.length <= 200, `${messages.length} messages`);
    for (const message of messages) assert.ok(message.content.length <= 500_000, `${message.role} fits`);
    const answers = asTheEngineMerges(messages).filter((message) => message.role === "assistant");
    assert.equal(answers.map((message) => message.content).join("\n\n"), texts.join("\n\n"));
  }
});

test("every summary reaches the system message, and only a window too small for them loses the oldest", () => {
  const chapters = Array.from({ length: 300 }, (_, index) =>
    chapter(index + 1, { summary: `${"S".repeat(2_000)} ${index + 1}.` }),
  );
  const story = settings({ keepFullChapters: 0, overview: `A heist. ${"O".repeat(40_000)}` });
  const summarized = build({ settings: story, chapters });
  assert.ok(summarized.every((message) => message.content.length <= 500_000));
  const [system] = asTheEngineMerges(summarized);
  assert.match(system!.content, /<formatting>/, "the closing sections are kept");
  for (const { summary } of chapters) assert.ok(system!.content.includes(summary), summary.slice(-4));

  const window = { maxContext: 32_000, maxTokens: 3_000 };
  const small = build({ settings: story, chapters, window });
  assert.equal(small.length, 2);
  assert.ok(small[0]!.content.length < 130_000);
  for (const part of ["A heist.", `${"S".repeat(2_000)} 300.`, "Write chapter 301", "Write only the chapter's prose"]) {
    assert.ok(small[0]!.content.includes(part), part.slice(-20));
  }
  assert.ok(!small[0]!.content.includes(`${"S".repeat(2_000)} 1.`));
});

test("an unclosed reasoning block is not read as a timeline", () => {
  assert.deepEqual(parseTimelineResponse("<think>\n1. Plan the heist\n2. Escape", []), []);
});

test("Illustrate's one text call: the passage, the text before it, and the cast's looks, for an English picture prompt with no text in it", () => {
  const messages = buildIllustrationMessages({
    settings: settings({
      title: "The Long Walk Home",
      genre: "Fantasy",
      author: "Terry Pratchett",
      overview: "{{char}} walks {{user}} home through Ankh-Morpork.",
      notes: "The city is always wet.",
      authorNote: "Make it rain.",
    }),
    characters: [
      character("Vimes", {
        description: "A tired watchman.",
        appearance: "Unshaven, battered helmet, a coat too thin for the rain.",
        personality: "Cynical.",
        backstory: "Grew up on Cockbill Street.",
        exampleDialogue: "Vimes: Evening.",
      }),
    ],
    personas: [character("Sybil", { appearance: "Tall, red-haired, in a waxed cloak." })],
    lore: [{ name: "Ankh", content: "The river is solid enough to walk on.", order: 0, position: 0 }],
    passage: "Vimes stopped under the gutter that sang off key.",
    before: "The rain came sideways off the river.",
  });
  assert.equal(messages.length, 2);
  const [system, user] = messages;
  assert.equal(system!.role, "system");
  assert.match(system!.content, /describe in English the single picture/);
  assert.match(system!.content, /no text in it: no letters, captions, signs with writing or speech bubbles/);
  // The prompt names whom it shows, so their pictures can go with it as references.
  assert.match(
    system!.content,
    /Name every person by their full name as the setup gives it, and describe them by their looks too/,
  );
  assert.equal(user!.role, "user");
  const content = user!.content;
  // The setting and the cast's looks, in that order, then the passage last.
  const order = ["<story_details>", "<story_overview>", "<world_info>", "<characters>", "<personas>", "<story_notes>"];
  const positions = [...order, "<before_the_passage>", "<passage>"].map((tag) => content.indexOf(tag));
  assert.ok(positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1]!)));
  assert.match(content, /Title: The Long Walk Home\nGenre: Fantasy/);
  assert.match(content, /Vimes walks Sybil home through Ankh-Morpork\./);
  assert.match(content, /Appearance: Unshaven, battered helmet/);
  assert.match(content, /Description: A tired watchman\./);
  assert.match(content, /<Sybil>\nAppearance: Tall, red-haired/);
  assert.match(content, /<passage>\nVimes stopped under the gutter that sang off key\.\n<\/passage>/);
  assert.match(content, /<before_the_passage>\nThe rain came sideways off the river\.\n<\/before_the_passage>/);
  assert.ok(content.endsWith("Write the picture prompt for the passage."));
  // Only what the picture can show: no personality, backstory, dialogue, author, style or author's note.
  for (const absent of ["Cynical", "Cockbill", "Evening.", "Terry Pratchett", "Make it rain."]) {
    assert.ok(!content.includes(absent), `the picture prompt call leaves out ${absent}`);
  }

  // The passage and the text before it arrive whole; on a small window the text before gives way first.
  const texts = {
    before: `Dawn. ${"It rained. ".repeat(900)}Dusk.`,
    passage: `He ran. ${"On. ".repeat(3_000)}He fell.`,
  };
  const illustrate = (maxContext: number) =>
    buildIllustrationMessages({
      settings: settings(),
      characters: [],
      personas: [],
      lore: [],
      ...texts,
      window: { maxContext, maxTokens: 800 },
    });
  assert.ok(illustrate(128_000)[1]!.content.includes(`<before_the_passage>\n${texts.before}\n</before_the_passage>`));
  assert.ok(illustrate(128_000)[1]!.content.includes(`<passage>\n${texts.passage}\n</passage>`));
  const short = illustrate(6_000);
  assert.equal(short[0]!.content, system!.content);
  assert.match(short[1]!.content, /^<before_the_passage>\n(?!Dawn)[\s\S]*Dusk\.\n<\/before_the_passage>/);
  assert.ok(short[1]!.content.includes(`<passage>\n${texts.passage}\n</passage>`));
  assert.ok(short[1]!.content.endsWith("Write the picture prompt for the passage."));

  // #2954: the story's own instructions take the default's place, macros read, and nothing else changes; an emptied
  // field asks with the default ones.
  assert.equal(system!.content, DEFAULT_ILLUSTRATION_PROMPT);
  const own = (illustrationPrompt: string) =>
    buildIllustrationMessages({
      settings: settings({ illustrationPrompt }),
      characters: [character("Vimes")],
      personas: [],
      lore: [],
      passage: "Vimes stopped.",
    });
  const tagged = own("Answer with Danbooru tags for {{char}}.");
  assert.deepEqual(tagged[0], { role: "system", content: "Answer with Danbooru tags for Vimes." });
  assert.deepEqual(tagged[1], own(DEFAULT_ILLUSTRATION_PROMPT)[1]);
  assert.equal(own("  \n ")[0]!.content, DEFAULT_ILLUSTRATION_PROMPT);
});

test("a picture prompt prefix goes first, joined as the Engine joins one; a story from before it has none and sends references", () => {
  assert.equal(
    withPrefix("masterpiece, artist:someone, ", "A tired watchman."),
    "masterpiece, artist:someone, A tired watchman.",
  );
  assert.equal(withPrefix("  ", "A tired watchman."), "A tired watchman.");
  assert.equal(withPrefix("lowres.", "text, letters"), "lowres, text, letters");
  // The prompt never passes the server's limit, however long the prefix.
  assert.equal(withPrefix("tag, ".repeat(200), "x".repeat(4_000)).length, 4_000);

  const saved = { ...defaultStorySettings(), title: "Old" } as Partial<StorySettings>;
  delete saved.picturePromptPrefix;
  delete saved.pictureNegativePrefix;
  delete saved.pictureReferences;
  delete saved.illustrationPrompt;
  const old = normalizeStorySettings(saved);
  assert.deepEqual([old.picturePromptPrefix, old.pictureNegativePrefix, old.pictureReferences], ["", "", true]);
  assert.equal(old.illustrationPrompt, DEFAULT_ILLUSTRATION_PROMPT);
  const set = normalizeStorySettings({ picturePromptPrefix: "p".repeat(1_200), pictureReferences: false }, old);
  assert.equal(set.picturePromptPrefix.length, 1_000);
  assert.equal(set.pictureReferences, false);
  assert.equal(normalizeStorySettings({ pictureReferences: "no" }, set).pictureReferences, false);
});

test("the picture prompt is read without reasoning, fences, a label or wrapping quotes, on one line", () => {
  assert.equal(
    cleanPicturePrompt('<think>Who is there?</think>\n**Prompt:** "A tired watchman\nunder a gutter at night."'),
    "A tired watchman under a gutter at night.",
  );
  assert.equal(cleanPicturePrompt("```\nRain on cobbles.\n```"), "Rain on cobbles.");
  assert.equal(cleanPicturePrompt("<think>never closed"), "");
  assert.equal(cleanPicturePrompt("x".repeat(5_000)).length, 4_000);
});
