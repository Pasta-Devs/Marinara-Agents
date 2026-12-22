// Focused regression for the Review card's evidence filter: importer references are not shown, prose is.
import assert from "node:assert/strict";
import {
  isInternalEvidence,
  visibleEvidence,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/review/evidence-tags.ts";

for (const tag of [
  "chat:7d6c0c1e-3f6a-4d0e-9c1a-0a5d4f8f2b11",
  "chat_name:New Branch",
  "message_entry:message-12",
  "summary_entry:summary-3",
  "message_range:4-9",
  "piece_size:6000",
  "lorebook:book-1",
  "lorebook_entry:entry-2",
  "character:char-1",
  "  chat_name:Padded name  ",
]) {
  assert.equal(isInternalEvidence(tag), true, `${tag} is an internal reference`);
}

for (const text of [
  "Rika: I have kept the lighthouse key.",
  "Note: she said it twice, and the chat later confirmed it.",
  "source_note:source-a",
  "The chat: a long night at the lighthouse.",
  "",
]) {
  assert.equal(isInternalEvidence(text), false, `${JSON.stringify(text)} is not an internal reference`);
}

// A chat import keeps its source note line and drops the tags; a quote the extractor kept stays.
assert.deepEqual(
  visibleEvidence([
    "source_note:source-a",
    "chat:chat-a",
    "chat_name:New Branch",
    "message_entry:message-1",
    "message_range:1-4",
    "piece_size:6000",
    "Rika: I have kept the lighthouse key.",
  ]),
  ["source_note:source-a", "Rika: I have kept the lighthouse key."],
);
assert.deepEqual(visibleEvidence(["chat:chat-a", "chat_name:New Branch"]), []);

console.log("long-term-memory review evidence regression passed");
