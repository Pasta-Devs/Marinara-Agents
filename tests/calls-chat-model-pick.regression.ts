import assert from "node:assert/strict";
import {
  applyChatModelPick,
  callReplyMaxTokens,
  resolveCallConnection,
  resolveCallReasoning,
} from "../packages/conversation-calls/src/engine/packages/server/src/services/conversation/call-model-pick.ts";

// Pasta-Devs/Marinara-Engine#10793: a call must answer with the model the chat picked in the model selector, not the
// saved Model's model.
const saved = {
  id: "conn-1",
  provider: "openrouter",
  model: "openai/gpt-text",
  name: "My OpenRouter",
  maxContext: 200000,
  maxTokensOverride: 4000,
  defaultParameters: { temperature: 0.4 },
  openrouterProvider: "Azure",
};
const pick = { connectionId: "conn-1", model: "openai/gpt-audio-mini", name: "GPT Audio Mini", maxContext: 64000 };

const picked = applyChatModelPick({ connectionId: "conn-1", metadata: JSON.stringify({ modelOverride: pick }) }, saved);
assert.equal(picked.model, "openai/gpt-audio-mini");
assert.equal(picked.name, "GPT Audio Mini");
assert.equal(picked.maxContext, 64000);
assert.equal(picked.maxTokensOverride, null);
assert.equal(picked.provider, "openrouter");
assert.equal(picked.defaultParameters, null, "the saved Model's tuning does not carry over to the pick");
assert.equal(picked.openrouterProvider, null);

// Metadata handed over as an object reads the same.
assert.equal(
  applyChatModelPick({ connectionId: "conn-1", metadata: { modelOverride: pick } }, saved).model,
  pick.model,
);

// No pick, a pick without a model, or a stale pick for another Model keep the saved Model.
assert.equal(applyChatModelPick({ connectionId: "conn-1", metadata: "{}" }, saved), saved);
assert.equal(applyChatModelPick({ connectionId: "conn-1", metadata: null }, saved), saved);
assert.equal(
  applyChatModelPick({ connectionId: "conn-1", metadata: { modelOverride: { connectionId: "conn-1" } } }, saved),
  saved,
);
assert.equal(
  applyChatModelPick({ connectionId: "conn-2", metadata: { modelOverride: pick } }, { ...saved, id: "conn-2" }).model,
  "openai/gpt-text",
);

// A malformed field drops the whole pick, as the Engine's chatModelChoiceSchema does, so the call uses the saved Model.
for (const malformed of [
  { ...pick, maxContext: null },
  { ...pick, maxTokensOverride: 0 },
  { ...pick, maxContext: 1.5 },
  { ...pick, name: "" },
  { ...pick, name: null },
  { ...pick, model: "   " },
]) {
  assert.equal(
    applyChatModelPick({ connectionId: "conn-1", metadata: { modelOverride: malformed } }, saved),
    saved,
    JSON.stringify(malformed),
  );
}
// Absent optional fields keep the defaults.
const bare = applyChatModelPick(
  { connectionId: "conn-1", metadata: { modelOverride: { connectionId: "conn-1", model: "openai/gpt-audio-mini" } } },
  saved,
);
assert.equal(bare.name, "openai/gpt-audio-mini");
assert.equal(bare.maxContext, 128000);

// A connection that is not the chat's Model (a separate selfie prompt Model) is left as it is.
const other = { ...saved, id: "conn-9" };
assert.equal(applyChatModelPick({ connectionId: "conn-1", metadata: { modelOverride: pick } }, other), other);

async function main() {
  // Pasta-Devs/Marinara-Agents#2798: the Call model from the chat's Calls settings answers the call. A missing, deleted or
  // non-chat pick falls back to the chat's own Model, and only the chat's own Model takes the chat's model pick.
  const saved2 = { ...saved, id: "conn-2", provider: "openai", model: "gpt-fast" };
  const imageModel = { ...saved, id: "conn-img", provider: "image_generation", model: "flux" };
  const storage = {
    async getWithKey(id: string) {
      return [saved, saved2, imageModel].find((connection) => connection.id === id) ?? null;
    },
  };
  const chatWith = (metadata: Record<string, unknown>) => ({ connectionId: "conn-1", metadata });
  const callModel = await resolveCallConnection(
    storage,
    chatWith({ conversationCallConnectionId: "conn-2", modelOverride: pick }),
  );
  assert.equal(callModel?.connectionId, "conn-2");
  assert.equal(callModel?.connection, saved2, "a picked Call model is used as saved, without the chat's model pick");
  for (const conversationCallConnectionId of [undefined, null, "", "deleted", "conn-img", 42]) {
    const fallback = await resolveCallConnection(
      storage,
      chatWith({ conversationCallConnectionId, modelOverride: pick }),
    );
    assert.equal(fallback?.connectionId, "conn-1", String(conversationCallConnectionId));
    assert.equal(fallback?.connection?.model, "openai/gpt-audio-mini", "the chat's Model keeps the chat's model pick");
  }
  assert.deepEqual(await resolveCallConnection(storage, { connectionId: "gone", metadata: {} }), {
    connectionId: "gone",
    connection: null,
  });
  assert.equal(await resolveCallConnection(storage, { connectionId: null, metadata: {} }), null);

  // Call reasoning wins; unset, the call thinks as the chat does (the chat's, then the Model's, then maximum).
  const reasoning = (
    callEffort: unknown,
    chatParameters: unknown = {},
    connectionParameters: unknown = {},
    provider = "openai",
  ) => resolveCallReasoning({ callEffort, chatParameters, connectionParameters, provider });
  assert.deepEqual(reasoning("low", { reasoningEffort: "high" }), { reasoningEffort: "low", enableThinking: true });
  assert.deepEqual(reasoning("none", { reasoningEffort: "high" }), { reasoningEffort: "none", enableThinking: false });
  assert.deepEqual(reasoning(undefined, { reasoningEffort: "medium" }, { reasoningEffort: "low" }), {
    reasoningEffort: "medium",
    enableThinking: true,
  });
  assert.deepEqual(reasoning(undefined, { reasoningEffort: null }), { reasoningEffort: "none", enableThinking: false });
  assert.deepEqual(reasoning(undefined, {}, { reasoningEffort: "xhigh" }), {
    reasoningEffort: "xhigh",
    enableThinking: true,
  });
  assert.deepEqual(reasoning(undefined), { reasoningEffort: "max", enableThinking: true });
  assert.deepEqual(reasoning("bogus"), { reasoningEffort: "max", enableThinking: true });
  // "Same as this chat" saves null in the chat's metadata: the call then thinks as the chat does, not Off.
  const sameAsChat = JSON.parse(JSON.stringify({ conversationCallReasoningEffort: null })) as Record<string, unknown>;
  assert.deepEqual(reasoning(sameAsChat.conversationCallReasoningEffort, { reasoningEffort: "high" }), {
    reasoningEffort: "high",
    enableThinking: true,
  });
  assert.deepEqual(reasoning(sameAsChat.conversationCallReasoningEffort), {
    reasoningEffort: "max",
    enableThinking: true,
  });
  // Codex keeps its own level when nothing is saved and has no Off; a send switch turned off sends nothing.
  assert.deepEqual(reasoning(undefined, {}, {}, "openai_chatgpt"), {});
  assert.deepEqual(reasoning("none", {}, {}, "openai_chatgpt"), {});
  assert.deepEqual(reasoning("high", { enabledParameters: { reasoningEffort: false } }), {});
  assert.deepEqual(reasoning("high", {}, { enabledParameters: { reasoningEffort: false } }), {});
  // Thinking counts inside max tokens on most providers, so the reply keeps its 1,400 on top.
  assert.equal(callReplyMaxTokens("openai", {}), 1400);
  assert.equal(callReplyMaxTokens("openai", { reasoningEffort: "none" }), 1400);
  assert.equal(callReplyMaxTokens("openai", { reasoningEffort: "low" }), 1400 + 1024);
  assert.equal(callReplyMaxTokens("openrouter", { reasoningEffort: "max" }), 1400 + 2800);
  assert.equal(callReplyMaxTokens("anthropic", { reasoningEffort: "max" }), 1400);

  console.log("calls-chat-model-pick regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
