import assert from "node:assert/strict";

import {
  buildScopeIndexes,
  buildScopeMemoryPresence,
  chatPlaceLabel,
  deriveScopeBranchChats,
  deriveScopeConversations,
  indexById,
  type ScopeTargetChat,
  type ScopeTargetGroup,
  siblingBranchNames,
  uniqueById,
  withPlaceGroupLabels,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/scope-targets.js";
import { sourceTextParts } from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/sources/source-shared.js";
import { getLtmChatDisplayName } from "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/identity/chat-scope.js";
import {
  chatOnlyLtmScope,
  ltmScopesOverlap,
  matchesLtmScope,
} from "../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/scope.js";

// Verify getLtmChatDisplayName helper handles metadata.branchName, stringified metadata, and empty/fallback values
assert.equal(
  getLtmChatDisplayName({ name: "Base Chat", metadata: { branchName: "Final Branch" } }),
  "Final Branch",
  "uses branchName from object metadata when present",
);
assert.equal(
  getLtmChatDisplayName({ name: "Base Chat", metadata: JSON.stringify({ branchName: "Parsed Branch" }) }),
  "Parsed Branch",
  "parses stringified metadata to extract branchName",
);
assert.equal(
  getLtmChatDisplayName({ name: "Base Chat", metadata: { branchName: "   " } }),
  "Base Chat",
  "falls back to chat.name when branchName is whitespace",
);
assert.equal(
  getLtmChatDisplayName({ name: "Base Chat", metadata: {} }),
  "Base Chat",
  "falls back to chat.name when branchName is missing",
);
assert.equal(
  getLtmChatDisplayName({ name: "", metadata: {} }),
  "",
  "returns empty string when both branchName and chat.name are empty",
);
assert.equal(getLtmChatDisplayName(null), "", "handles null chat safely");

assert.deepEqual(
  sourceTextParts("Description:\nTall.\n\nNote: keeps bees.\n\nFirst message:\nHello.\n\nCome in."),
  [
    { title: "Description", text: "Tall.\n\nNote: keeps bees." },
    { title: "First message", text: "Hello.\n\nCome in." },
  ],
  "a card's text splits at its title lines only",
);
assert.deepEqual(
  sourceTextParts("Mira: Hello.\n\nTomas: Come in."),
  [{ text: "Mira: Hello.\n\nTomas: Come in." }],
  "a chat stays one part",
);

assert.deepEqual(
  sourceTextParts("Description:\nIntro\n\nAppearance:\n\nHair:\nBlack"),
  [
    { title: "Description", text: "Intro" },
    { title: "Appearance", text: "" },
    { title: "Hair", text: "Black" },
  ],
  "a heading with nothing under it is an empty part",
);

const chatDestination = chatOnlyLtmScope("chat-x");
assert.deepEqual(chatDestination, { chatId: "chat-x", chatIds: ["chat-x"] });
assert.equal(
  matchesLtmScope(
    { id: "world_x", type: "world", scope: chatDestination },
    {
      scope: { chatId: "chat-y", personaIds: ["persona-p"], characterIds: ["character-a"], groupIds: ["group-g"] },
      includeGlobal: false,
    },
  ),
  false,
);
for (const scope of [{ personaIds: ["persona-p"] }, { characterIds: ["character-a"] }, { groupIds: ["group-g"] }]) {
  assert.equal(
    matchesLtmScope(
      { id: "world_shared", type: "world", scope },
      {
        scope: { chatId: "chat-y", personaIds: ["persona-p"], characterIds: ["character-a"], groupIds: ["group-g"] },
        includeGlobal: false,
      },
    ),
    true,
  );
}

const chats: ScopeTargetChat[] = [
  {
    id: "branch-conversation",
    label: "Conversation branch",
    mode: "conversation",
    groupId: "group-a",
    personaId: null,
    characterIds: ["character-a"],
  },
  {
    id: "branch-roleplay",
    label: "Roleplay branch",
    mode: "roleplay",
    groupId: "group-a",
    personaId: null,
    characterIds: ["character-a"],
  },
  {
    id: "standalone-chat",
    label: "Standalone chat",
    mode: "conversation",
    groupId: null,
    personaId: null,
    characterIds: ["character-a"],
  },
];
const groups: ScopeTargetGroup[] = [
  { id: "group-a", label: "Conversation A", chatIds: chats.slice(0, 2).map((chat) => chat.id) },
];

assert.deepEqual(
  deriveScopeBranchChats(chats).map((chat) => chat.id),
  ["branch-conversation", "branch-roleplay"],
  "every grouped chat is available as a branch target",
);
const conversationOnlyGroupChats = chats
  .filter((chat) => Boolean(chat.groupId))
  .map((chat) => ({ ...chat, mode: "conversation" as const }));
assert.equal(
  deriveScopeConversations(
    conversationOnlyGroupChats.filter((chat) => chat.mode === "roleplay"),
    groups,
    "character-a",
    buildScopeIndexes(conversationOnlyGroupChats),
  ).some((conversation) => conversation.id === "group:group-a"),
  false,
  "a group with no chats in the active mode is not a conversation target",
);

// The vault place pickers sort every place by memory presence on each render, so the
// index must give exactly the per-memory ltmScopesOverlap answer without rescanning.
const memoryPresence = [
  { chatId: "chat-a", chatIds: ["chat-a"] },
  { groupIds: ["group-g"] },
  { characterIds: [" character-c "] },
  { personaIds: ["persona-p"] },
  {},
  { chatIds: [], characterIds: [""] },
];
const presenceTargets = [
  [{ chatId: "chat-a", chatIds: ["chat-a"] }, true],
  [{ chatIds: ["chat-b"] }, false],
  [{ groupId: "group-g" }, true],
  [{ groupId: "group-h", chatIds: ["chat-z"] }, false],
  [{ characterIds: ["character-c"] }, true],
  [{ chatId: "chat-z", chatIds: ["chat-z"], characterIds: ["character-c"] }, true],
  [{ personaId: "persona-p" }, true],
  [{ personaId: "persona-q" }, false],
  [{ characterIds: [""] }, false],
  [{}, false],
  [undefined, false],
] as const;
const hasMemories = buildScopeMemoryPresence(memoryPresence);
for (const [scope, expected] of presenceTargets) {
  const scanned = memoryPresence.some((noteScope) => ltmScopesOverlap(noteScope, scope, { includeGlobal: false }));
  assert.equal(scanned, expected, `scan baseline for ${JSON.stringify(scope)}`);
  assert.equal(hasMemories(scope), scanned, `presence index matches the scan for ${JSON.stringify(scope)}`);
}
assert.equal(buildScopeMemoryPresence([])({ chatIds: ["chat-a"] }), false, "no memories means no presence");
assert.deepEqual(
  uniqueById([
    { id: "a", order: 1 },
    { id: "b", order: 2 },
    { id: "a", order: 3 },
  ]),
  [
    { id: "a", order: 1 },
    { id: "b", order: 2 },
  ],
  "place lists keep the first target for each id in order",
);

// A library of 21,000 characters froze the Vault: it matched each character to its target with a scan of the
// whole list on every render. `indexById` answers the same lookup from one Map and keeps the first duplicate.
const libraryCharacters = Array.from({ length: 21_000 }, (_, index) => ({
  id: `char-${index}`,
  label: `Card ${index}`,
}));
const libraryTargets = [
  { id: "all", label: "All" },
  ...libraryCharacters.map((character) => ({ id: `character:${character.id}`, label: character.label })),
  { id: "character:char-7", label: "Duplicate of char-7" },
];
const libraryStartedAt = performance.now();
const libraryTargetsById = indexById(libraryTargets);
const libraryResolved = libraryCharacters.map((character) => libraryTargetsById.get(`character:${character.id}`)!);
assert.ok(
  performance.now() - libraryStartedAt < 1_000,
  "21,000 characters resolve their targets in well under a second",
);
assert.equal(libraryResolved.length, 21_000);
for (const index of [0, 7, 10_500, 20_999]) {
  assert.deepEqual(
    libraryResolved[index],
    libraryTargets.find((candidate) => candidate.id === `character:${libraryCharacters[index]!.id}`),
    `the index returns what the scan returned for character ${index}`,
  );
}
assert.equal(
  libraryTargetsById.get("character:missing"),
  undefined,
  "an unknown id resolves to nothing, as the scan did",
);

assert.deepEqual(
  [
    {
      label: "New Branch (472)",
      chatName: "New Branch",
      groupId: "g",
      branchPlace: { chat: "Luna", label: "New Branch" },
    },
    { label: "Luna (2)", chatName: "Luna", groupId: "g", branchPlace: { chat: "Luna", label: "Luna" } },
    { label: "New Branch (472)", chatName: "New Branch", groupId: "g" },
    { label: "Luna (1)", chatName: "Luna", groupId: "g" },
    { label: "Quest", chatName: "Quest", groupId: "g" },
  ].map(chatPlaceLabel),
  ["Luna - New Branch", "Luna", "New Branch (472)", "Luna (1)", "Quest"],
  "a place names a branch's chat, and never repeats a name",
);

const branchChat = (id: string, label: string, chat?: string, title?: string) =>
  ({
    id,
    label,
    groupId: "g",
    ...(chat && title ? { branchPlace: { chat, label: title } } : {}),
  }) as ScopeTargetChat;
const siblings = [
  branchChat("one", "New Branch (3)", "Session 1", "New Branch"),
  branchChat("two", "New Branch (4)", "Session 2", "New Branch"),
  branchChat("three", "New Branch (5)", "Session 1", "New Branch 2"),
  branchChat("lost-1", "New Branch (6)"),
  branchChat("lost-2", "New Branch (7)"),
  branchChat("luna", "Luna"),
  branchChat("luna-branch", "Luna (1)", "Luna", "Luna"),
];
const siblingNames = (chats: ScopeTargetChat[], ids: string[]) => {
  const names = siblingBranchNames(
    chats,
    ids.map((chatId) => ({ chatId, name: "New Branch" })),
  );
  return ids.map((id) => names.get(id));
};
assert.deepEqual(
  siblingNames(siblings, [...siblings.map((chat) => chat.id), "missing"]),
  [
    "Session 1 - New Branch",
    "Session 2 - New Branch",
    "New Branch 2",
    "New Branch (6)",
    "New Branch (7)",
    "Luna",
    "Luna (1)",
    "New Branch",
  ],
  "no two branches of one conversation share a name",
);
assert.deepEqual(
  siblingNames([], ["missing", "missing"]),
  ["New Branch", "New Branch"],
  "a branch passed once per memory is still one branch",
);
for (const ids of [
  ["listed", "gone-a", "gone-b"],
  ["gone-b", "gone-a", "gone-b", "listed"],
])
  assert.deepEqual(
    Object.fromEntries(
      ids.map((id, index) => [
        id,
        siblingNames([branchChat("listed", "New Branch", "Luna", "New Branch")], ids)[index],
      ]),
    ),
    { listed: "New Branch", "gone-a": "New Branch (1)", "gone-b": "New Branch (2)" },
    "branches that are not listed keep their numbers in any memory order and leave a listed name alone",
  );
// A branch the user called what another one's built name would be keeps its title, wherever it is listed.
const lookalike = branchChat("four", "Session 1 - New Branch", "Session 2", "Session 1 - New Branch");
for (const chats of [
  [...siblings, lookalike],
  [lookalike, ...siblings],
])
  assert.deepEqual(
    siblingNames(chats, ["one", "two", "four"]),
    ["Session 1 - New Branch (1)", "Session 2 - New Branch", "Session 1 - New Branch"],
    "a built name never matches a title in use",
  );

assert.deepEqual(
  withPlaceGroupLabels({
    groups: [
      { id: "a", label: "New Branch", placeLabel: "Luna", chatIds: [] },
      { id: "b", label: "Kira", chatIds: [] },
    ],
  }).groups.map((group) => group.label),
  ["Kira", "Luna"],
  "the Vault reads a group by the chat its branches came from, in name order",
);

process.stdout.write("Long-Term Memory scope target regression: grouped chats and filtered branches stay aligned\n");
