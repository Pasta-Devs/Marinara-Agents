import assert from "node:assert/strict";
import {
  formatSlurpPostHistory,
  slurpPostName,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-post-history.ts";
import type { SlpCreatorManagedPost } from "../packages/slurp2/src/engine/packages/shared/src/slp/slp-social.types.ts";

// Full captions taught the model its own filler words. Only the last post is quoted; older posts
// are subjects, and other Creators' recent titles steer the whole feed away from one topic.
const post = (id: string, title: string, content: string, createdAt: string) =>
  ({ id, title, content, createdAt, imagePrompt: null }) as unknown as SlpCreatorManagedPost;
const recentPosts = [
  post("p3", "Bar closed early", "newest caption nuja LATEST_BODY", "2026-09-25T10:00:00.000Z"),
  {
    ...post("p2", "Cocoa stain map", "older caption nuja OLDER_BODY_ONE", "2026-09-24T10:00:00.000Z"),
    imagePrompt: `older scene ${"x".repeat(120)} OLDER_SCENE_TAIL`,
  } as SlpCreatorManagedPost,
  post(
    "p1",
    "",
    `untitled OLDER_BODY_TWO ${"that goes on and on ".repeat(10)}to its FIRST_SENTENCE_END. Then a second one, NOT_QUOTED`,
    "2026-09-23T10:00:00.000Z",
  ),
];
const user = formatSlurpPostHistory(recentPosts, (value) => value, ["Laundry day again"]);
assert.match(user, /LATEST_BODY/u, "the last post stays quoted for continuity");
assert.doesNotMatch(user, /OLDER_BODY_ONE/u, "an older caption must not be quoted");
assert.match(user, /Cocoa stain map/u, "an older post keeps its subject");
assert.match(user, /untitled OLDER_BODY_TWO/u, "an untitled post falls back to its opening");
assert.match(user, /FIRST_SENTENCE_END/u, "its opening sentence is whole");
assert.doesNotMatch(user, /NOT_QUOTED/u, "an untitled post is named by its first sentence, not quoted");
// An abbreviation or a one-word sentence is not a name on its own.
const opening = (content: string) => slurpPostName({ title: "", content });
assert.equal(
  opening("Dr. Reyes came by the studio with a box of old lamps. NOT_QUOTED"),
  "Dr. Reyes came by the studio with a box of old lamps.",
);
assert.equal(opening("Hey.\nNew set tonight."), "Hey. New set tonight.");
assert.equal(
  opening("Hey.  New set tonight, and it took me all week! NOT_QUOTED"),
  "Hey. New set tonight, and it took me all week!",
);
assert.equal(
  opening("今日は新しいセットを撮りました。" + "とても楽しくて時間を忘れてしまいました。".repeat(2) + "後で"),
  "今日は新しいセットを撮りました。" + "とても楽しくて時間を忘れてしまいました。".repeat(2),
);
assert.equal((user.match(/nuja/gu) ?? []).length, 1, "only one caption's wording reaches the model");
assert.match(user, /Other Creators posted about these recently[^\n]*\n- Laundry day again/u);

// An older picture is described whole.
assert.match(user, /older scene x+ OLDER_SCENE_TAIL/u);

// Beats mode quotes no caption: the last post is a continuity fact there.
const beats = formatSlurpPostHistory(recentPosts, (value) => value, [], false);
assert.doesNotMatch(beats, /LATEST_BODY|OLDER_BODY_ONE|Your last post/u);
assert.match(beats, /Bar closed early/u, "the last post still appears as a subject");

console.log("slurp2 editorial memory regression checks passed");
