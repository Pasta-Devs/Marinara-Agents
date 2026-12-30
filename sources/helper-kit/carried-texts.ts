// Makes room in finished messages: the texts a prompt carries as they are end sooner, and its instructions stay whole.
import { cut, shortenToFit } from "./fit-prompt";

/** A text some messages carry as it is: it ends sooner in a small window, or starts later where its end matters most. */
export type CarriedText = string | { text: string; keep: "end" };

/**
 * `messages` with the `texts` they carry as long as they can be: whole when `fits` accepts them, else the longest give
 * way first, all down to the same length. A text that stands at more than one place stays whole: one of them may be an
 * instruction.
 */
export function messagesThatFit<M extends { content: string }>(
  messages: M[],
  texts: readonly CarriedText[],
  fits: (messages: M[]) => boolean,
): M[] {
  if (!texts.length || fits(messages)) return messages;
  const carried = texts
    .map((text) => (typeof text === "string" ? { text, keep: "start" as const } : text))
    .filter(
      ({ text }) => text && messages.reduce((times, { content }) => times + content.split(text).length - 1, 0) === 1,
    )
    .sort((a, b) => b.text.length - a.text.length);
  const cutTo = (length: number) =>
    messages.map((message) => ({
      ...message,
      content: carried.reduce(
        (content, { text, keep }) =>
          text.length > length ? content.replace(text, () => cut(text, length, keep) as string) : content,
        message.content,
      ),
    }));
  const [longest] = shortenToFit([carried[0]?.text ?? ""], ([text]) => fits(cutTo(text.length)));
  return cutTo(longest.length);
}
