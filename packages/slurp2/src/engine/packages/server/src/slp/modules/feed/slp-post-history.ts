import { slurpIsLegacyImageBrief, slurpWithoutCameraDevice } from "../../base/media/slp-image-prompt.js";
import type { SlpCreatorManagedPost } from "../../../../../shared/src/slp/slp-social.types.js";

/** Up to the first sentence or line end after 40 characters: "Dr." or "Hey." alone names nothing. */
const OPENING = /^.{40,}?(?=(?<=[.!?])\s|(?<=[。！？])|\n|$)/su;

/**
 * What a prompt calls a post: its title, or the opening of one without. A long old caption is
 * never quoted whole here, or the next post copies its habits (see `formatSlurpPostHistory`).
 */
export function slurpPostName(post: { title?: string | null; content: string }): string {
  const content = post.content.trim();
  return post.title?.trim() || (OPENING.exec(content)?.[0] ?? content).replace(/\s+/gu, " ").trim();
}

/**
 * What this page and the rest of the feed already posted about, as subjects rather than text.
 *
 * Eight full captions went into every prompt, and the model learned its own verbal habits from
 * them: on a production install one Creator used the same filler word in 18 of 24 posts, and it
 * appeared nowhere in the card, only ten times in this section. So only the last post is quoted,
 * for continuity; older posts appear as their title and what they showed, which is enough to avoid
 * a repeat and carries no voice to copy. Other Creators' recent public titles are listed so the
 * whole feed stops posting about the same thing on the same day.
 *
 * In classic mode the last caption is the only carrier of post-to-post facts ("more tomorrow"). In
 * beats mode a published post's beat becomes a continuity fact, so no caption is quoted at all.
 */
export function formatSlurpPostHistory(
  posts: SlpCreatorManagedPost[],
  protect: (value: string) => string,
  otherSubjects: readonly string[] = [],
  /** False in beats mode: the last post is a continuity fact there, not a quote. */
  quoteLast = true,
): string {
  const showed = (post: SlpCreatorManagedPost) =>
    post.imagePrompt && !slurpIsLegacyImageBrief(post.imagePrompt)
      ? // What the picture was of, not how it was taken: a history full of "phone raised for a
        // mirror selfie" taught the next post to take the same picture again.
        slurpWithoutCameraDevice(post.imagePrompt).replace(/\s+/gu, " ").trim()
      : "";
  const withShowed = (line: string, post: SlpCreatorManagedPost) =>
    showed(post) ? `${line}\n  (showed: ${protect(showed(post))})` : line;
  const [latest, ...rest] = posts;
  const older = quoteLast ? rest : posts;
  const lines = latest
    ? [
        ...(quoteLast
          ? [
              "Your last post, quoted for continuity only. Do not reuse its wording:",
              withShowed(
                `- ${latest.createdAt}: ${latest.title ? `${protect(latest.title)} — ` : ""}${protect(latest.content)}`,
                latest,
              ),
            ]
          : []),
        ...(older.length
          ? [
              "Earlier subjects on this page. Pick a different setting, framing, and look; the page's own recurring theme stays welcome:",
              ...older.map((post) => withShowed(`- ${post.createdAt}: ${protect(slurpPostName(post))}`, post)),
            ]
          : []),
      ]
    : ["No previous posts on this Slurp page."];
  if (otherSubjects.length) {
    lines.push(
      "Other Creators posted about these recently. Choose a different subject, outfit, and place, unless it is the theme of your own page:",
      ...otherSubjects.map((subject) => `- ${protect(subject)}`),
    );
  }
  return lines.join("\n");
}
