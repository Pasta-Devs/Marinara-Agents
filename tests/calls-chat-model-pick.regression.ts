import assert from "node:assert/strict";
import { applyChatModelPick } from "../packages/conversation-calls/src/engine/packages/server/src/services/conversation/call-model-pick.ts";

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

console.log("calls-chat-model-pick regression passed");
