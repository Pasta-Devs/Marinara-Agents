// A language model with a window of `maxContext` tokens (four characters each) that makes a prompt fit the way the
// Engine does: the reply gives way first, then the end of the longest system message. `asked` holds every prompt as the
// model reads it, and `trimmed` those that had to be cut for it, before the call or by it, which is how a prompt loses
// its instructions.
export interface FittingMessage {
  role: string;
  content: string;
}

export function fittingModel(maxContext: number, reply: (messages: FittingMessage[]) => string) {
  const asked: FittingMessage[][] = [];
  const trimmed: FittingMessage[][] = [];
  const cut = new Set<unknown>();
  const tokens = (messages: FittingMessage[]) =>
    Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 4);
  const fitContext = <M extends FittingMessage>(messages: M[], { maxTokens = 0 }: { maxTokens?: number } = {}) => {
    const used = tokens(messages);
    const room = Math.max(128, Math.min(maxTokens, maxContext - used));
    if (used + room <= maxContext) return { messages, maxTokens: room, trimmed: false };
    const longest = messages
      .filter((message) => message.role === "system")
      .sort((left, right) => right.content.length - left.content.length)[0];
    const over = (used + room - maxContext) * 4;
    const fitted = messages.map((message) =>
      message === longest ? { ...message, content: message.content.slice(0, -over) } : message,
    );
    cut.add(fitted);
    return { messages: fitted, maxTokens: room, trimmed: true };
  };
  return {
    asked,
    trimmed,
    maxContext,
    fitContext,
    async chatComplete(messages: FittingMessage[], options?: { maxTokens?: number }) {
      const { messages: read } = fitContext(messages, options);
      asked.push(read);
      if (cut.has(read)) trimmed.push(read);
      return { content: reply(read), finishReason: "stop", toolCalls: [] };
    },
  };
}
