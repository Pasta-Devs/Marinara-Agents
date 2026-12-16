// A poll option may start with an emoji and a space; the poll composers show it apart from the answer.

const EMOJI_GRAPHEME_PATTERN = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
const graphemeSegmenter = new Intl.Segmenter(undefined, {
  granularity: "grapheme",
});

export function splitLeadingEmoji(value: string): {
  emoji: string | null;
  answer: string;
} {
  const firstSegment = graphemeSegmenter.segment(value)[Symbol.iterator]().next().value?.segment ?? "";
  if (!firstSegment || value[firstSegment.length] !== " " || !EMOJI_GRAPHEME_PATTERN.test(firstSegment)) {
    return { emoji: null, answer: value };
  }
  return { emoji: firstSegment, answer: value.slice(firstSegment.length + 1) };
}
