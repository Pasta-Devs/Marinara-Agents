// Makes room in finished messages: the texts a prompt carries as they are end sooner, and its instructions stay whole.
import { cut, shortenToFit } from "./fit-prompt";

/**
 * A text some messages carry as it is: it ends sooner in a small window, or starts later where its end matters most. A
 * `json` one is a JSON string, and still one when it is shorter.
 */
export type CarriedText = string | { text: string; keep?: "end"; json?: true };

/**
 * `messages` with the `texts` they carry as long as they can be: whole when `fits` accepts them, else the longest give
 * way first, all down to the same length. A text that stands at more places than `texts` names stays whole: one of them
 * may be an instruction.
 */
export function messagesThatFit<M extends { content: string }>(
  messages: M[],
  texts: readonly CarriedText[],
  fits: (messages: M[]) => boolean,
): M[] {
  if (!texts.length || fits(messages)) return messages;
  const named: Exclude<CarriedText, string>[] = texts
    .map((text) => (typeof text === "string" ? { text } : text))
    .filter(({ text }) => text);
  const carried = named
    .filter(
      ({ text }) =>
        messages.reduce((places, { content }) => places + content.split(text).length - 1, 0) <=
        named.filter((same) => same.text === text).length,
    )
    .sort((a, b) => b.text.length - a.text.length);
  const cutTo = (length: number) =>
    messages.map((message) => ({
      ...message,
      content: carried.reduce((content, { text, keep, json }) => {
        if (text.length <= length) return content;
        const shorter = (whole: string) => cut(whole, length, keep ?? "start") as string;
        return content.split(text).join(json ? JSON.stringify(shorter(JSON.parse(text))) : shorter(text));
      }, message.content),
    }));
  const [longest] = shortenToFit([carried[0]?.text ?? ""], ([text]) => fits(cutTo(text.length)));
  return cutTo(longest.length);
}
