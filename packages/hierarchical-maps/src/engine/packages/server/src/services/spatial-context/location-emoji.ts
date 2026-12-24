/** The first emoji in a model's answer, or nothing when it did not give one. */
export function firstLocationEmoji(value: unknown): string | undefined {
  return (typeof value === "string" ? value.trim().slice(0, 64) : "").match(
    /(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?)*)/u,
  )?.[0];
}
