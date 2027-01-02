// The relationship panel shows the complete simulation state to both sides of the conversation.
import assert from "node:assert/strict";
import {
  humanizeValue,
  moodWord,
  SLP_DETAIL_FIELDS,
  SLP_OVERVIEW_LABELS,
  slpDetailFieldName,
  slpDetailValue,
  slpEnergyLine,
  slpEscalationBlock,
  slpMessageDetailFields,
  slpOverviewText,
  slpPictureBlock,
  slpStandingLine,
  type SlpDetailField,
  type SlpDetailValueKind,
  type SlpOverviewText,
} from "../packages/slurp2/src/engine/packages/client/src/slp/features/messages/slp-message-details-text";
import {
  slpConversationDetailsSchema,
  slpCreatorDetailsSchema,
  slpMessageDetailsSchema,
} from "../packages/slurp2/src/engine/packages/shared/src/slp/slp-message-details";
import type { SlurpFanRelationship } from "../packages/slurp2/src/engine/packages/client/src/slp/features/messages/slp-messages-contract";
import { slurp2EnglishT as en } from "./slurp2-english-t";
import { slurp2Source } from "./slurp2-source";

const routes = slurp2Source("packages/slurp2/src/engine/packages/server/src/routes/slurp-messages.routes.ts");
const storage = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/services/storage/slurp-messages.storage.ts",
);
const view = slurp2Source("packages/slurp2/src/engine/packages/client/src/components/slurp/SlurpMessages.tsx");
const hook = slurp2Source("packages/slurp2/src/engine/packages/client/src/hooks/use-slurp.ts");
const locales = JSON.parse(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/localization/locales/en.json"),
) as Record<string, string>;

// Every thread response funnels through one place, and that place defaults to the fan.
assert.match(routes, /const freshView = async \(threadId: string, side: "viewer" \| "creator" = "viewer"\)/u);
assert.match(routes, /side === "creator" \? view : \{ \.\.\.view, \.\.\.messages\.forViewer\(thread\) \}/u);

// The fan's copy carries no score, no mood, no notes and no strike count.
assert.match(storage, /forViewer\(thread: SlurpThread\): SlurpThread/u);
for (const stripped of ["mood: 0", "moodUpdatedAt: null", "strikes: 0", "lastStrikeAt: null", "notes: \\[\\]"]) {
  assert.match(storage, new RegExp(`forViewer[\\s\\S]{0,600}?${stripped}`, "u"), `forViewer must strip ${stripped}`);
}
assert.match(storage, /forViewer[\s\S]{0,700}?rapport: \{ \.\.\.thread\.rapport, score: 0, contributions: \[\] \}/u);

// The creator-side routes ask for the full view explicitly, so the default stays the safe one.
// Two more creator-owner-gated routes (media request resolution, draft reply) have been added
// since this count was last checked; each call site below is ownsCreator-gated.
assert.equal((routes.match(/freshView\([^)]*"creator"\)/gu) ?? []).length, 5);

// Both sides receive the complete relationship state now.
// The inline relationship object was extracted into the shared relationshipFor helper, used by
// both routes that build a thread response.
assert.match(routes, /relationship: await relationshipFor\(thread, creator, side, presence\.creatorAvailability\)/u);
assert.match(
  routes,
  /const relationshipFor = async \([\s\S]{0,2000}?tier: thread\.rapport\.tier,\s*\n\s*score: thread\.rapport\.score,\s*\n\s*contributions: thread\.rapport\.contributions,/u,
);
assert.match(routes, /side,\s*tier: thread\.rapport\.tier,[\s\S]{0,500}?mood: thread\.mood/u);
assert.match(routes, /spentCoins: await messages\.spentWithCreator/u);
assert.match(routes, /score: thread\.rapport\.score/u);
assert.match(routes, /creatorState: await slurp\.getCreatorState\(thread\.creatorAccountId\)/u);
assert.match(routes, /threadState: thread\.threadState/u);

// --- The panel itself -------------------------------------------------------------------
assert.match(view, /function SlurpRelationshipPanel\(/u);
assert.doesNotMatch(view, /relationship\.side === "viewer" \?/u);

// Two views, not one view with extra rows appended. Both branches are located by the same
// ternary the component switches on, so the checks below cannot drift onto the wrong half.
const advancedStart = view.indexOf("{advanced ? (");
const branchSplit = view.indexOf("\n        ) : (", advancedStart);
const branchEnd = view.indexOf("\n        )}", branchSplit);
assert.ok(
  advancedStart > 0 && branchSplit > advancedStart && branchEnd > branchSplit,
  "panel must switch on `advanced`",
);
const advancedView = view.slice(advancedStart, branchSplit);
const basicView = view.slice(branchSplit, branchEnd);

// A section is found by its title's locale name; its English is checked against the catalog.
const assertSection = (source: string, name: SlpOverviewText, english: string) => {
  assert.equal(slpOverviewText(en, name), english);
  assert.match(source, new RegExp(`title=\\{text\\("${name}"\\)\\}`, "u"), `the view needs the ${english} section`);
};
// Basic answers what a player needs to play the conversation, and answers it in words.
// slurp-rapport.ts: a number in a thread turns a person into a progress bar and invites farming.
for (const [name, english] of [
  ["rightNow", "Right now"],
  ["whatCanHappen", "What can happen here"],
  ["betweenYou", "Between you"],
] as const) {
  assertSection(basicView, name, english);
}
// Exception: the player's own partner thread trades the stranger's qualitative "What can happen
// here" for "Between you two" meters (1867359ab) — it is the player's own romance, not a fan to
// farm. Strip that one partnered branch before checking every other fan-facing path stays words.
const partneredStart = basicView.indexOf("{partnered ? (");
const partneredEnd = basicView.indexOf(") : (", partneredStart);
assert.ok(
  partneredStart > 0 && partneredEnd > partneredStart,
  "the basic view must branch on the player's own partner",
);
assertSection(basicView.slice(partneredStart, partneredEnd), "betweenYouTwo", "Between you two");
const basicViewForStrangers = basicView.slice(0, partneredStart) + basicView.slice(partneredEnd);
assert.doesNotMatch(basicViewForStrangers, /<Meter/u, "a fan's basic view must not render a 0-100 meter");
assert.doesNotMatch(
  basicViewForStrangers,
  /\/100|score|emotionIntensity|resentment|familiarity/u,
  "a fan's basic view must stay qualitative",
);

// Advanced is the whole simulation, with every figure the prompt was built from.
for (const [name, english] of [
  ["creatorNow", "Creator right now"],
  ["thisConversation", "This conversation"],
  ["boundaries", "Boundaries and trust"],
  ["rapportBreakdown", "Rapport breakdown"],
  ["context", "Context"],
  ["exactValues", "Exact values"],
] as const) {
  assertSection(advancedView, name, english);
}
for (const field of [
  "creatorState.arousal",
  "creatorState.energy",
  "creatorState.exposure",
  "creatorState.emotionIntensity",
  "creatorState.intent",
  "threadState.sexualComfort",
  "threadState.respect",
  "threadState.resentment",
  "threadState.familiarity",
  "threadState.threadDesire",
  "threadState.adultLevel",
  "threadState.posture",
]) {
  assert.match(advancedView, new RegExp(field.replace(".", "\\."), "u"), `advanced view must show ${field}`);
}
// Every meter is also readable as text, which is what makes the colour encoding non-essential.
assert.match(advancedView, /title=\{text\("exactValues"\)\}/u);
assert.match(advancedView, /creatorState\.updatedAt/u);
assert.match(advancedView, /threadState\.updatedAt/u);

// Dials nothing writes must not be rendered as though the panel were reporting something.
for (const gone of [
  "creatorState.strategy",
  "creatorState.needs",
  "threadState.interest",
  "threadState.commercialTrust",
]) {
  assert.doesNotMatch(view, new RegExp(gone.replace(".", "\\."), "u"));
}

// --- The pieces it is built from --------------------------------------------------------
// Defined once at module scope. Declaring them inside the component remounts every meter and
// every open section on each render, which is what closed a details block while it was read.
// Moved to SlpDetailsParts.tsx (size cap, 1867359ab), each exported.
for (const piece of ["Meter", "DivergingBar", "Stepper", "StatusRow", "Field", "PanelSection"]) {
  assert.match(view, new RegExp(`^export function ${piece}\\(`, "mu"), `${piece} must be a module-scope component`);
}

// A meter's unfilled track is a lighter step of its own hue, so state reads across the whole bar.
assert.match(view, /track: "bg-\[color-mix\(in_srgb,var\(--noodle-accent\)_18%,transparent\)\]"/u);
assert.match(view, /track: "bg-amber-500\/18"/u);
assert.match(view, /track: "bg-red-500\/18"/u);
// The value is beside the label, never only in the bar's length.
assert.match(view, /role="meter"[\s\S]{0,200}?aria-valuenow=\{clampPercent\(value\)\}/u);
// Polarity gets a centre, not a left anchor: mood and a rapport contribution both have a sign.
assert.match(view, /function DivergingBar\([\s\S]{0,1400}?left-1\/2 w-px/u);
// The adult level is five ranked words, so it renders as an ordered scale with somewhere to go.
assert.match(view, /const ADULT_LEVELS = \["ordinary", "suggestive", "provocative", "intimate", "explicit"\]/u);
// Status is never colour alone: an icon and a sentence carry it in greyscale and forced colours.
assert.match(view, /function StatusRow\(\{\s*icon: Icon,\s*tone,\s*title,/u);
// Memory has one dedicated editor instead of a read-only copy in either Details view.
assert.doesNotMatch(advancedView, /title="Memories"/u);
assert.doesNotMatch(basicView, /title="What they remember about you"/u);
assert.match(view, /function SlurpMemoriesPanel\(/u);

// Both words are on screen with one selected, so the control cannot be read as naming the
// mode it would switch to rather than the one already showing.
// The hand-rolled toggle button pair became the shared SlpSegment radiogroup control.
assert.match(view, /<SlpSegment\s+label=\{text\("detailLevel"\)\}\s+value=\{advanced \? "advanced" : "basic"\}/u);
assert.equal(slpOverviewText(en, "detailLevel"), "Detail level");
// SlpSegment renders both option labels itself (role="radiogroup"), so there is no single
// current-mode label or hand-rolled role="group" left to pin.

// The panel's own height clamp was dropped: Details now renders inside the shared SlpThreadDrawer
// (SlpSheet), which already clamps every drawer's height.
assert.match(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/features/messages/SlpThreadDrawer.tsx"),
  /SlpSheet open=\{Boolean\(drawerMode\)\}/u,
  "Details must render inside the shared, height-clamped sheet",
);
assert.match(view, /relationship\.dayVibe/u);
assert.match(view, /relationship\.imageMode/u);
// The hand-rolled <dialog> with a visible-heading aria-labelledby became the shared SlpSheet,
// which names its role="dialog" with aria-label={title} instead.
assert.match(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/modules/chrome/SlpSheet.tsx"),
  /role=\{kind === "dialog" \? "dialog" : undefined\}[\s\S]{0,120}?aria-label=\{kind === "dialog" \? title : undefined\}/u,
  "the shared sheet must still name itself as an accessible dialog",
);
// Opening a different conversation must not inherit the last one's drawer state. The explicit
// reset was replaced by remounting the whole thread view per conversation (a `key` keyed on
// thread/compose/support), which resets every piece of state at once, not just these two.
assert.match(
  view,
  /key=\{`\$\{openThreadId \?\? ""\}:\$\{composeWith \?\? ""\}:\$\{startAsSupport \? "support" : ""\}`\}/u,
  "the thread view must remount per conversation so no drawer or search state leaks across threads",
);
assert.match(view, /<h2 className="[^"]*">\{text\("title"\)\}<\/h2>/u);
assert.equal(slpOverviewText(en, "title"), "Conversation overview");
// The named distanceFromBottom became one inline calculation; the 96px pinned-to-bottom threshold
// is unchanged.
assert.match(view, /scrollHeight - container\.scrollTop - container\.clientHeight <= 96/u);
assert.doesNotMatch(view, /creatorStatus &&/u);
assert.match(hook, /refetchInterval: threadId && personaId \? 30_000 : false/u);
assert.match(hook, /refetchInterval: creatorAccountId && personaId && !peek \? 30_000 : false/u);

// The mobile conversation must contain its header and commission controls instead of widening the viewport.
assert.match(view, /min-w-0 flex-1 items-center gap-2 overflow-hidden/u);
assert.match(view, /overflow-x-hidden overflow-y-auto/u);
assert.match(view, /min-h-0 min-w-0 max-w-full flex-1/u);
assert.match(view, /grid min-w-0 grid-cols-4/u);
// Details, Memories, Commissions and the prompt debugger now share one sheet: on a desktop width
// it centres as a modal (SlpSheet's "modal" mode) sized by its own width prop, rather than
// anchoring to the trailing edge as its own one-off drawer.
assert.match(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/features/messages/SlpThreadDrawer.tsx"),
  /<SlpSheet open=\{Boolean\(drawerMode\)\} onClose=\{closeDrawer\} title=\{title\} width="max-w-lg"/u,
  "details must size the shared sheet explicitly",
);
// The drawer's own mobile bottom-sheet clamp is superseded by SlpSheet's "sheet" mode, already
// proven above to size every drawer (including Details) consistently.
assert.match(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/modules/chrome/SlpSheet.tsx"),
  /max-h-\[88dvh\]/u,
  "details must become a mobile bottom sheet",
);

for (const key of [
  "relationshipToggle",
  "relationshipTier",
  "relationshipSpent",
  "relationshipScore",
  "relationshipMood",
  "relationshipNotes",
  "relationshipWorkingNotes",
  "relationshipLongTermNotes",
  "relationshipCooling",
]) {
  assert.ok(locales[`ui.slurp.messages.${key}`], `missing panel copy for ${key}`);
}

// --- Ids and labels ----------------------------------------------------------------------
// Each editable figure has an id, the English name it always had, and a label from Slurp's catalog. The panel and the
// editor find a field by its id, so a translated label still finds it; a save sends only the patch.
const keyOnly = (key: string) => `⟦${key}⟧`;
const relationship: SlurpFanRelationship = {
  side: "creator",
  tier: "regular",
  score: 42.5,
  contributions: [{ key: "streak", detail: "Came back three days running", weight: 1, points: 6 }],
  mood: 12,
  strikes: 1,
  notes: [],
  spentCoins: 120,
  coolUntil: null,
  dayVibe: "A slow Sunday.",
  availability: { online: false, activity: "At the gym", minutesUntilOnline: 45 },
  audienceTone: "mixed",
  imageMode: "friendly",
  creatorState: {
    emotion: "playful",
    emotionIntensity: 40,
    energy: 70,
    arousal: 20,
    exposure: 10,
    intent: "tease",
    modifiers: [{ kind: "tired", until: "2026-12-20T00:00:00.000Z", source: "Engine" }],
    updatedAt: "2026-12-15T10:00:00.000Z",
  },
  threadState: {
    posture: "friendly",
    familiarity: 30,
    sexualComfort: 50,
    emotionalTrust: 60,
    respect: 70,
    resentment: 5,
    threadDesire: 25,
    adultLevel: "suggestive",
    updatedAt: "2026-12-15T11:00:00.000Z",
  },
  scheduledFollowUps: [],
};
const realNow = Date.now;
Date.now = () => Date.parse("2026-12-16T00:00:00.000Z");
const fields = slpMessageDetailFields(relationship);
// What each field's save sends, byte for byte, as staging's editor sent it.
const payloads: [string, string | number, string][] = [
  ["Emotion", "angry", '{"creatorState":{"emotion":"angry"}}'],
  ["Intent", "withdraw", '{"creatorState":{"intent":"withdraw"}}'],
  ["Energy", 86, '{"creatorState":{"energy":86}}'],
  ["Arousal", 1, '{"creatorState":{"arousal":1}}'],
  ["Exposure", 2, '{"creatorState":{"exposure":2}}'],
  ["Emotion intensity", 3, '{"creatorState":{"emotionIntensity":3}}'],
  ["Posture", "guarded", '{"threadState":{"posture":"guarded"}}'],
  ["Adult level", "intimate", '{"threadState":{"adultLevel":"intimate"}}'],
  ["Familiarity", 4, '{"threadState":{"familiarity":4}}'],
  ["Sexual comfort", 5, '{"threadState":{"sexualComfort":5}}'],
  ["Emotional trust", 6, '{"threadState":{"emotionalTrust":6}}'],
  ["Respect", 7, '{"threadState":{"respect":7}}'],
  ["Resentment", 8, '{"threadState":{"resentment":8}}'],
  ["Conversation desire", 9, '{"threadState":{"threadDesire":9}}'],
  ["Creator updated at", "2026-12-01T00:00:00.000Z", '{"creatorState":{"updatedAt":"2026-12-01T00:00:00.000Z"}}'],
  ["Conversation updated at", "2026-12-02T00:00:00.000Z", '{"threadState":{"updatedAt":"2026-12-02T00:00:00.000Z"}}'],
  ["Cool-off until", "", '{"coolUntil":null}'],
  ["Mood", "-12", '{"mood":-12}'],
  ["Rapport", 55.5, '{"score":55.5}'],
  ["Tier", "whale", '{"tier":"whale"}'],
  ["Strikes", 2, '{"strikes":2}'],
  ["Spent", 999, '{"spentCoins":999}'],
  ["Availability", "available", '{"availability":{"online":true,"minutesUntilOnline":0}}'],
  ["Back in", 90, '{"availability":{"minutesUntilOnline":90,"online":false}}'],
  ["Activity", "", '{"availability":{"activity":null}}'],
  ["Day vibe", "A quiet afternoon.", '{"dayVibe":"A quiet afternoon."}'],
  ["Audience tone", "unfiltered", '{"audienceTone":"unfiltered"}'],
  ["Pictures", "none", '{"imageMode":"none"}'],
  [
    "True right now",
    "tired,tipsy",
    '{"creatorState":{"modifiers":[{"kind":"tired","until":"2026-12-20T00:00:00.000Z","source":"Engine"},' +
      '{"kind":"tipsy","until":"2026-12-17T00:00:00.000Z","source":"Details"}]}}',
  ],
  ["contribution:streak", 12.5, '{"contributionPoints":{"streak":12.5}}'],
];
assert.deepEqual(
  Object.keys(fields),
  payloads.map(([id]) => id),
  "the editable fields keep their ids, in order",
);
for (const [id, value, sent] of payloads) assert.equal(JSON.stringify(fields[id].patch(value)), sent, id);
Date.now = realNow;
assert.equal(fields["Day vibe"].maxLength, 2000, "the day vibe keeps its longer limit");
assert.deepEqual(
  Object.keys(SLP_DETAIL_FIELDS),
  Object.keys(fields).filter((id) => !id.startsWith("contribution:")),
  "every id the panel shows is a field the editor has",
);
for (const id of Object.keys(SLP_DETAIL_FIELDS) as SlpDetailField[]) {
  assert.equal(slpDetailFieldName(en, id), id, `${id} reads in English as before`);
  assert.match(slpDetailFieldName(keyOnly, id), /^⟦ui\.slurp\.messages\.[\w.]+⟧$/u, `${id} needs a locale key`);
}

// Every stored value the panel names has a locale key; in English it reads humanized, in sentence case. A value outside the
// schema (a newer server's) shows humanized, as recorded.
const options = (schema: { unwrap: () => unknown }) => (schema.unwrap() as { options: readonly string[] }).options;
const valueSets: [SlpDetailValueKind, readonly string[]][] = [
  ["emotion", options(slpCreatorDetailsSchema.shape.emotion)],
  ["intent", options(slpCreatorDetailsSchema.shape.intent)],
  ["modifier", slpCreatorDetailsSchema.shape.modifiers.unwrap().element.shape.kind.options],
  ["posture", options(slpConversationDetailsSchema.shape.posture)],
  ["adultLevel", options(slpConversationDetailsSchema.shape.adultLevel)],
  ["tier", options(slpMessageDetailsSchema.shape.tier)],
  ["audienceTone", options(slpMessageDetailsSchema.shape.audienceTone)],
  ["pictures", options(slpMessageDetailsSchema.shape.imageMode).filter((mode) => mode !== "none")],
  ["mood", [...new Set(Array.from({ length: 201 }, (_, index) => moodWord(index - 100)))]],
];
for (const [kind, values] of valueSets) {
  for (const value of values) {
    const words = humanizeValue(value);
    assert.equal(slpDetailValue(en, kind, value), words[0] + words.slice(1).toLowerCase(), `${kind} ${value} in words`);
    assert.match(slpDetailValue(keyOnly, kind, value), /^⟦ui\.slurp\.[\w.]+⟧$/u, `${kind} ${value} needs a key`);
  }
}
assert.equal(slpDetailValue(keyOnly, "emotion", "bored_stiff"), "Bored Stiff");
assert.equal(slpOverviewText(en, "notNow"), "Not now", "pictures off reads Not now");

// The panel's sentences, in English as staging wrote them, and through the catalog.
for (const mood of [60, 20, 0, -40, -80])
  assert.equal(slpStandingLine(en, mood), `Where you stand with them · ${moodWord(mood)} right now`);
assert.equal(slpEnergyLine(en, "playful", 70), "Playful · high energy");
assert.equal(slpEnergyLine(keyOnly, "playful", 70), "⟦ui.slurp.messages.overview.energy.high⟧");
assert.equal(slpEscalationBlock(en, "respect"), "Not thinking well enough of this fan yet.");
assert.equal(slpEscalationBlock(en, "nonsense"), null, "an unknown verdict is no block, as before");
assert.equal(slpPictureBlock(en, "images_off"), "This creator's Images switch is off.");
assert.equal(slpPictureBlock(en, "nonsense"), undefined);
assert.equal(slpOverviewText(en, "advancedLine", { score: 42.5, mood: "+12" }), "Rapport 42.5/100 · mood +12");
assert.equal(slpOverviewText(en, "coinsSpent", { amount: 5 }), "5 <coin/> spent", "the amount and the coin glyph");
assert.equal(slpOverviewText(en, "strikes", { count: 1 }), "1 strike on this conversation");
assert.equal(slpOverviewText(en, "backInMinutes", { minutes: 45 }), "~45min");

// Every [key, English] the panel can show is in Slurp's catalog with that English (a count through its `_other` form).
const english = JSON.parse(
  slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/locales/en.json"),
) as Record<string, string>;
for (const [key, text] of SLP_OVERVIEW_LABELS) assert.equal(english[key] ?? english[`${key}_other`], text, key);

// No English is left in the panel's own markup: titles, labels, hints and text nodes all come from the catalog.
for (const file of ["SlpMessageInsights.tsx", "SlpDetailsParts.tsx", "SlpMessageDetailsEditor.tsx"]) {
  const source = slurp2Source(`packages/slurp2/src/engine/packages/client/src/slp/features/messages/${file}`);
  assert.doesNotMatch(
    source,
    /\b(?:title|label|summary|detail|hint|reading|negativeLabel|positiveLabel|aria-label)="[^"]*[A-Za-z]/u,
    `${file} passes English as a prop`,
  );
  assert.doesNotMatch(
    source,
    /(?<![=-])>\s*[A-Z][a-z]+[^<>{};=&|?]*[<{]|^\s+[A-Z][a-z]+(?: [\w'",.()-]+)*[.?!]?$/mu,
    `${file} has English text in its markup`,
  );
  assert.doesNotMatch(source, /label === "/u, `${file} must find a field by its id, never its label`);
}

console.log("slurp relationship panel regression passed");
