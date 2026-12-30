// The context fitter Noodle bundles. The vendored file imports undici, so the fitter is evaluated from its source.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

export interface FitMessage {
  role: string;
  content: string;
}

export interface Fit<M extends FitMessage = FitMessage> {
  messages: M[];
  maxContext?: number;
  maxTokens?: number;
  reservedTokens?: number;
  estimatedTokensBefore: number;
  trimmed: boolean;
}

const source = readFileSync(
  new URL("../../sources/engine/packages/server/src/services/llm/base-provider.ts", import.meta.url),
  "utf8",
);
const start = source.indexOf("const CHARS_PER_TOKEN");
const end = source.indexOf("export function sanitizeApiError");
assert.ok(start > 0 && end > start, "the vendored context fitter moved; update this fixture");
const scope: {
  fitMessagesToContext?: <M extends FitMessage>(
    messages: M[],
    options: { maxContext?: number; maxTokens?: number },
  ) => Fit<M>;
} = {};
runInNewContext(stripTypeScriptTypes(source.slice(start, end)).replace(/^export /gm, ""), scope);
export const fitMessagesToContext = scope.fitMessagesToContext!;
