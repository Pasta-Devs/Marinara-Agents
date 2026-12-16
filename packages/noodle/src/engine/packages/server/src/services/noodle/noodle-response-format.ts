import { isOpenAIGpt56Model } from "@marinara-engine/shared";
import {
  POST_HARD_MAX_LENGTH as NOODLE_POST_HARD_MAX_LENGTH,
  REPLY_HARD_MAX_LENGTH as NOODLE_REPLY_HARD_MAX_LENGTH,
  nullableInteger,
  nullableString,
  pollSchema,
  profilesSchema,
} from "@social-kit/response-format";

export { JSON_OUTPUT_HEADING as NOODLE_JSON_OUTPUT_HEADING } from "@social-kit/response-format";
export { NOODLE_POST_HARD_MAX_LENGTH, NOODLE_REPLY_HARD_MAX_LENGTH };

const timelineSchema = {
  type: "object",
  properties: {
    posts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tempId: { type: "string" },
          authorHandle: { type: "string" },
          content: { type: "string", maxLength: NOODLE_POST_HARD_MAX_LENGTH },
          imagePrompt: nullableString,
          attachGalleryImage: { type: "boolean" },
          poll: pollSchema,
        },
        required: ["tempId", "authorHandle", "content", "imagePrompt", "attachGalleryImage", "poll"],
        additionalProperties: false,
      },
    },
    interactions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          actorHandle: { type: "string" },
          targetTempId: nullableString,
          targetPostId: nullableString,
          parentInteractionId: nullableString,
          type: { type: "string", enum: ["like", "repost", "reply", "vote"] },
          content: { type: ["string", "null"], maxLength: NOODLE_REPLY_HARD_MAX_LENGTH },
          pollOptionIndex: nullableInteger,
        },
        required: [
          "actorHandle",
          "targetTempId",
          "targetPostId",
          "parentInteractionId",
          "type",
          "content",
          "pollOptionIndex",
        ],
        additionalProperties: false,
      },
    },
    follows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          actorHandle: { type: "string" },
          targetHandle: { type: "string" },
        },
        required: ["actorHandle", "targetHandle"],
        additionalProperties: false,
      },
    },
  },
  required: ["posts", "interactions", "follows"],
  additionalProperties: false,
} as const;

export function noodleResponseFormat(
  model: string,
  kind: "timeline" | "profiles",
): { type: string; [key: string]: unknown } {
  if (!isOpenAIGpt56Model(model)) return { type: "json_object" };
  const schema = kind === "timeline" ? timelineSchema : profilesSchema;
  return {
    type: "json_schema",
    name: kind === "timeline" ? "noodle_timeline" : "noodle_profiles",
    schema,
    strict: true,
  };
}
