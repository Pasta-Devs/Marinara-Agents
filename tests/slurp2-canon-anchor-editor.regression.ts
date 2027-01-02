import assert from "node:assert/strict";
import { slurp2Source } from "./slurp2-source";
import {
  slpCanonAnchorDraft,
  slpCanonAnchorsFromDraft,
  type SlpCanonAnchors,
} from "../packages/slurp2/src/engine/packages/client/src/slp/features/creators/slp-canon-anchor-text.ts";

const anchors: SlpCanonAnchors = {
  people: [
    { name: "Cloud", relation: "old friend" },
    { name: "Mary-Jane", relation: "" },
  ],
  places: ["the bar"],
  work: ["running the bar"],
  objects: [],
  habits: ["late-night cleanup"],
  runningJokes: [],
  palette: { showcase: 4 },
  heat: { min: 1, max: 2 },
  routine: [{ time: "18:00", activity: "opening the bar" }],
  essentials: ["cannot speak; signs"],
};

// Editing without changes gives back the same anchors, palette kept.
const draft = slpCanonAnchorDraft(anchors);
assert.equal(draft.people, "Cloud - old friend\nMary-Jane");
assert.deepEqual(slpCanonAnchorsFromDraft(draft, anchors.palette), anchors);

// Blank lines and routine lines without a time drop out; heat stays within 0-3 and min <= max.
const edited = slpCanonAnchorsFromDraft(
  { ...draft, places: "the bar\n\n  the rooftop  ", routine: "08:00 coffee\nlate shift", heatMin: 3, heatMax: 1 },
  {},
);
assert.deepEqual(edited.places, ["the bar", "the rooftop"]);
assert.deepEqual(edited.routine, [{ time: "08:00", activity: "coffee" }]);
assert.deepEqual(edited.heat, { min: 3, max: 3 });
// What is always true is edited as chips like the lists, one entry per line in the draft.
assert.equal(draft.essentials, "cannot speak; signs");
assert.deepEqual(slpCanonAnchorsFromDraft({ ...draft, essentials: "blind\n\n mute " }, {}).essentials, [
  "blind",
  "mute",
]);
// A missing extraction starts from an empty draft.
assert.equal(slpCanonAnchorDraft(null).people, "");

// Chips: the editor splits the draft into entries and joins them back with newlines, so a
// "Name — relation" chip (commas included) round-trips through the same parser.
const chipDraft = slpCanonAnchorDraft(anchors);
const chips = chipDraft.people.split("\n");
assert.deepEqual(chips, ["Cloud - old friend", "Mary-Jane"]);
const withChip = { ...chipDraft, people: [...chips, "Tifa — neighbour, bartender"].join("\n") };
assert.deepEqual(slpCanonAnchorsFromDraft(withChip, anchors.palette).people.at(-1), {
  name: "Tifa",
  relation: "neighbour, bartender",
});
const editor = slurp2Source(
  "packages/slurp2/src/engine/packages/client/src/slp/features/creators/SlpCanonAnchorsEditor.tsx",
);
assert.match(editor, /<ChipListInput[\s\S]*values=\{entries\(draft\[field\]\)\}[\s\S]*values\.join\("\\n"\)/u);
assert.doesNotMatch(editor, /<select/u, "heat levels are a button row");
assert.match(editor, /value=\{draft\.routine\}/u, "routine stays text");
assert.match(editor, /values=\{entries\(draft\.essentials\)\}/u, "what is always true is editable");

// Every list takes as many entries as the setting says, so a raised number counts at once; a full list
// leads to the setting, and asks before it leaves changes behind.
assert.match(editor, /const listMax = useSlurpSettings\(\)\.data\?\.lifeDetailsMax \?\? LIST_MAX_DEFAULT;/u);
assert.equal((editor.match(/<ChipListInput/gu) ?? []).length - 1, (editor.match(/max=\{listMax\}/gu) ?? []).length);
assert.match(editor, /unsaved &&\s+!\(await showConfirmDialog/u);
assert.match(editor, /section: "basic", target: "general", settingKey: "lifeDetailsMax"/u);
// A list longer than the number (it was lowered) is saved whole: the draft cuts nothing.
const crew = Array.from({ length: 12 }, (_, index) => ({ name: `Crew ${index}`, relation: "team" }));
assert.deepEqual(slpCanonAnchorsFromDraft(slpCanonAnchorDraft({ ...anchors, people: crew }), {}).people, crew);

console.log("slurp2 canon anchor editor regression checks passed");
