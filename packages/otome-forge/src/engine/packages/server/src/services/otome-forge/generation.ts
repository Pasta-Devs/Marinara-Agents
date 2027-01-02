// Otome Hearth: the generation core. Every model call that expects JSON goes through generateJson, and so does a call
// that asks for its own plain-text shape (`parse`, the personality quiz's lines, S/minigames/quiz.ts).
// 1. Connection: the request's own, else world.connections[job], else world.connections.narration; none is a 503.
// 2. Model: runtime.languageModels.resolveForRequest({connectionId}).
// 2b. Lore (#2637): with world.lorebookIds, a prompt with a WORLD block gets their entries as readStoryLore reads them
//    through S/prompts.ts withLore (the LORE block after the WORLD block, and in a cached prompt the keyword entries
//    after the cached part), before the fit, which never cuts them. Every entry goes when the window has room for them
//    beside the whole prompt and its reply; in a smaller one, as many as that room or LORE_SHARE holds. The memory
//    contexts are story text its keys match.
// 3. Fit, as GF's fitForgeMemoryPrompt does (the kit's own fitter): the request's maxTokens is what the reply itself
//    needs, and every call asks for GF's floor and reasoning headroom on top (outputBudget). A prompt that fits with
//    all of it is sent unchanged. Otherwise the story memory it carries (`memory`, recallText's context) gives way: its
//    recalls first, oldest first; then, only while the reply would get less than OUTPUT_FLOOR, its older uncovered
//    summaries, then the chapters it carries in full for want of a summary, each oldest first, and then the previous
//    chapter's earliest scenes. The timeline, the previous chapter's last scene and the newest summary always stay.
//    Then the texts that are neither memory nor instruction end sooner, the longest first: `trimmable`, and what the
//    love interests' cards and notebooks say (S/prompts.ts cardTexts). Nothing else is ever cut. A cached prompt's own
//    canon (S/story/canon.ts `cached`) is a context of its own, beside the recalls, and its summaries give way before the
//    cached part's, each part keeping its newest (#2091); a chapter's small memories (the context's `pool`) are
//    one more, after the recalls, whose memories give way all together or not at all. A message's `cacheBreakpoint`
//    (#2066) is sent as it is. A
//    prompt that still leaves the reply less than the floor (or the connection's own smaller cap) is a 413 `capacity`
//    before anything is sent, never a request the Engine would cut: its fitter would shrink the reply to 128 tokens,
//    then cut the rules. The margin kept is the Engine's (fitSafety) with some to spare, and model.fitContext checks the
//    result: any trim there is `capacity` too.
// 4. Log: logOtomePrompt (debugOverride in debug mode, `redact` strings replaced). In debug mode the reply's prompt
//    cache use is logged too, when the provider reports it. `redact` covers Otome's own prompt log only: with
//    DEBUG_AGENTS on, or a debug log level, the Engine's providers log the request in full, the care line included.
// 5. Call: chatComplete with the reply's output size alone: no temperature, no JSON mode, no
//    other sampling or reasoning setting, so what the connection saves (its temperature, its reasoning effort) is what
//    the Engine sends, and nothing of Otome's stands in for what it leaves unset. Whether anything is cached is the
//    connection's call too (Engine #10159): with its Enable prompt caching off nothing is cached and the marks are
//    ignored; with it on every call is cached, and the marks place the breakpoints. An older Engine caches a marked
//    prompt whatever the switch says. A prompt with cache marks asks for the five-minute cache (cacheTtl "5m",
//    capability API 1.815), and the connection's Extended token caching (1 hour) wins over it when on (an Engine before
//    #10159 lets the "5m" win, and one before 1.815 ignores it): every prompt that marks reads replays what it wrote
//    within a minute or two (a scene's lookahead, a chapter's scenes), where the five-minute write costs 1.25x the
//    input and the hour-long one 2x, so the hour buys almost no extra read and doubles every miss. A request may ask
//    for the hour-long one where it knows better. A background call holds its job's connection admission slot
//    throughout; it names that connection and never takes a second slot here. A call the provider refuses or fails
//    (#2594: an HTTP error such as a 400 for credit, a 401, a 429 or a 5xx, a stream that broke, no answer before the
//    Engine's timeout) is a 502 `provider` that names the Settings connection that failed and carries the provider's
//    own reason, its first line cut short; a Cancel stays a Cancel.
// 6. Parse: parseJsonish (or the request's own `parse` for a plain-text shape), then the schema, then `normalize`. On
//    failure one repair turn (fitted the same way) unless the job promises a single call;
//    if that fails too, two declines are a 422 `declined` and anything else a 502 `bad-format`. A decline is an empty
//    reply, a content filter, or refusal wording outside a JSON object. A marked scene can also identify the
//    writer's own refusal in its private limit field and stop immediately. A reply cut off at the token limit is
//    never parsed and never a decline.
//
// The foreground lane is serial per run: runForeground queues a task behind the run's earlier ones, and readOrGenerate
// re-reads the stored result inside the queue, so a request that lands behind the lookahead returns what it wrote
// instead of writing it twice. generateJson itself never queues: queue the task that calls it, or it would wait on
// itself. #2982: the next arc's and main chapter's plans queue in the run's plan lane (planLane), serial on its own,
// so Messages, the games and the scenes go on while one is written; #3107: so do the other stories' (sideStoryLane).
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import {
  fitForgeMemoryPrompt,
  forgeComposeMemoryPrompt,
  type ForgeMemoryContext,
} from "@forge-kit/story-memory-fit.mjs";
import type {
  CapabilityLorebookRecord,
  CapabilityResolvedLanguageModel,
  CapabilityRuntimeHost,
  SelectiveLogic,
} from "@marinara-engine/shared";
import type { ZodType } from "zod";
import { messagesThatFit, type CarriedText } from "@helper-kit/carried-texts";
import { isRecord } from "@helper-kit/readers";
import type { GenerationJob, World } from "../../../../client/src/features/otome-forge/shared/api-types.js";
import { OtomeForgeError, noJobConnection } from "./http.js";
import { playerId, worldId } from "./ids.js";
import { logOtomePrompt, type PromptMessage } from "./prompt-log.js";
import { LORE_SHARE, cardTexts, loreAt, withLore, type LoreEntry } from "./prompts.js";
import { normalizePlayer } from "./schemas/player.js";
import { normalizeWorld } from "./schemas/world.js";
import type { OtomeStore } from "./store.js";

export type OtomeMessage = PromptMessage;
export type GenerationLane = "foreground" | "background";

export interface GenerationDeps {
  runtime: Pick<CapabilityRuntimeHost, "languageModels" | "json" | "logger" | "isDebugAgentsEnabled" | "resources">;
  store: Pick<OtomeStore, "readDoc">;
}

export interface GenerateJsonRequest<T extends object> {
  /** The run R whose world names the connection; null before a world exists (premise suggestions). */
  runId: string | null;
  job: GenerationJob;
  /** Names the prompt in the logs: `[debug/otome-forge/<label>]`. */
  label: string;
  messages: OtomeMessage[];
  /**
   * The story memory the messages carry (recallText's context, its `text` inserted as it is, and when `cached` its
   * recalls' and its chapter's small memories' text too): what the fit may leave out when the prompt does not fit (see
   * the header). Without it nothing in the prompt gives way.
   */
  memory?: ForgeMemoryContext & {
    recalls?: ForgeMemoryContext;
    pool?: ForgeMemoryContext;
    evidence?: ForgeMemoryContext;
  };
  /**
   * Texts the messages carry as they are (a card's example dialogue, the scenes someone spoke in, a recalled line):
   * they end sooner, the longest first, when the window would otherwise leave the reply less than OUTPUT_FLOOR. The
   * cards' and notebooks' own (S/prompts.ts cardTexts) need no mention.
   */
  trimmable?: readonly CarriedText[];
  /**
   * How long a prompt with cache marks asks to stay cached (see the header): five minutes unless it asks for an hour.
   * The connection's Extended token caching (1 hour) wins over it when on.
   */
  cacheTtl?: "5m" | "1h";
  schema: ZodType<T>;
  /**
   * A reply in a plain-text shape of its own: turns the text into the value the schema checks, or undefined when none
   * of it is in that shape (a format failure, or a decline when it reads as a refusal). `replyShape` names the shape in
   * the repair turn ("Reply again with ONLY …"). Without it the reply is one JSON object.
   */
  parse?: (text: string) => object | undefined;
  replyShape?: string;
  /** Stop before schema validation or a paid repair if the writer declined in a dedicated field. */
  isRefusal?: (reply: Record<string, unknown>) => boolean;
  /**
   * What the schema cannot check (an adult age, no school role…): return the value, possibly fixed, or a string naming
   * the problem, or null. A string or null sends the one repair turn. `repair` is true for that turn's own reply,
   * the last one there is, whatever the first reply failed on.
   */
  normalize?: (value: T, repair: boolean) => T | string | null;
  /** A fixed-cost action such as Wish leaves a retry to the player. */
  allowRepair?: boolean;
  /** Recheck a queued job's admission after recall, provider resolution and lore loading. */
  beforeSend?: () => Promise<void>;
  /** What the reply itself needs; the call asks for outputBudget(maxTokens) so reasoning models have room to think. */
  maxTokens: number;
  debugMode: boolean;
  /**
   * foreground: the player is waiting (run the task through runForeground or readOrGenerate). background: inside a
   * background-queue job, which must pass `connectionId`, the connection its admission slot is held on.
   */
  lane: GenerationLane;
  /** Replaced by `[cycle state redacted]` in the logged prompt; the provider still receives them. */
  redact?: string[];
  /** A connection id that wins over the world's (premise suggestions and background jobs name theirs directly). */
  connectionId?: string;
  signal?: AbortSignal;
}

export interface GenerateJsonResult<T> {
  value: T;
  connectionId: string;
  model: string;
}

/**
 * The job whose Settings connection a job uses: its own, else narration's (image prompts: Messages', then
 * narration's; #3169 video prompts: Image prompts', then as they do); null when the world names none.
 */
export function connectionSlot(world: Pick<World, "connections"> | null, job: GenerationJob): GenerationJob | null {
  if (world?.connections[job]) return job;
  if (job === "videoPrompts") return connectionSlot(world, "imagePrompts");
  if (job === "imagePrompts" && world?.connections.chat) return "chat";
  return world?.connections.narration ? "narration" : null;
}

/** The connection a job uses (connectionSlot's), or null when the world names none. */
export function resolveConnectionId(world: Pick<World, "connections"> | null, job: GenerationJob): string | null {
  const slot = connectionSlot(world, job);
  return (slot && world?.connections[slot]) || null;
}

const REFUSAL =
  /\b(?:I(?:'|’)?m (?:not able|unable)|I (?:can(?:no|'|’)?t|cannot|won(?:'|’)t|am unable|am not able)|I must decline)\b[^.]{0,120}\b(?:write|continue|help|assist|comply|create|provide|produce|generate|engage)\b|\bagainst (?:my|the) (?:guidelines|content policy|usage polic(?:y|ies))\b/i;

/** Only check the writer's own words. Never scan a character's dialogue for a refusal. */
export function writerDeclined(text: string): boolean {
  return REFUSAL.test(text);
}

function declinedReply(label: string, job: GenerationJob): OtomeForgeError {
  const error = new OtomeForgeError(422, `The model declined ${label}.`, "declined");
  error.job = job;
  return error;
}

/** Finish reasons that mean the reply stopped at its token limit (the Engine maps most providers to "length"). */
const CUT_OFF = new Set(["length", "max_tokens", "max_output_tokens"]);

/** GF's text budget (server.mjs `It`): at least this many output tokens for every text generation… */
export const OUTPUT_FLOOR = 8192;
/** …plus this much headroom, because a model that reasons by default spends its thinking inside maxTokens. */
export const REASONING_HEADROOM = 16_000;

// ponytail: a fixed headroom; a connection that caps output below the floor gets its cap (and a reply cut off there
// fails as bad-format). The upgrade path is GF's per-connection `learnedHeadroom`.
/**
 * The maxTokens every call sends: the reply's own need raised to the floor, plus the reasoning headroom, within the
 * connection's own output cap. The Engine adds thinking headroom only when the connection saved a reasoning effort.
 */
export function outputBudget(maxTokens: number, connectionCap: number | null): number {
  const budget = Math.max(OUTPUT_FLOOR, maxTokens) + REASONING_HEADROOM;
  return connectionCap && connectionCap > 0 ? Math.min(budget, connectionCap) : budget;
}

/** The Engine's per-message overhead (base-provider.ts MESSAGE_OVERHEAD_TOKENS), counted with the kit's estimator. */
const MESSAGE_TOKENS = 6;

const estimateMessages = (messages: readonly OtomeMessage[]) =>
  messages.reduce((sum, message) => sum + estimateTextTokens(message.content) + MESSAGE_TOKENS, 0);

/**
 * The prompt room kept free besides the reply: the Engine's own margin (base-provider.ts: max(500, 2% of the context))
 * with some room to spare, so the Engine's fitter never trims what this one fitted.
 */
export const fitSafety = (maxContext: number) => Math.max(512, Math.ceil(maxContext * 0.02)) + 64;

/** What a context of `maxContext` leaves the reply after these messages and fitSafety. */
export const promptRoom = (maxContext: number, messages: readonly OtomeMessage[]) =>
  maxContext - fitSafety(maxContext) - estimateMessages(messages);

/** The smallest context window anyone knows for a call: the model's, and the one its story memory was read for. */
function contextWindow(
  model: CapabilityResolvedLanguageModel,
  memoryContext: number | null | undefined,
): number | null {
  const known = [model.maxContext, memoryContext].filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0,
  );
  return known.length ? Math.floor(Math.min(...known)) : null;
}

type Attempt<T> = { ok: true; value: T } | { ok: false; declined: boolean; issues: string; content: string };

/** A reply's fields that name people, alone or in a list. */
const NAME_FIELDS: ReadonlySet<string> = new Set(["name", "speaker", "cast", "cgCast", "exits", "li", "backs"]);

/** The reply with a name made of digits alone ("45") as text, where the model wrote it as a bare number. */
function namesAsText(value: unknown, names = false): unknown {
  if (names && typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map((entry) => namesAsText(entry, names));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, entry]) => [field, namesAsText(entry, NAME_FIELDS.has(field))]),
  );
}

function check<T extends object>(
  request: GenerateJsonRequest<T>,
  parseJsonish: (raw: string) => unknown,
  content: string,
  finishReason: string,
  repair: boolean,
): Attempt<T> {
  // Cut off: never parsed (the tolerant parser would close the JSON and keep half a field), never a decline, and not
  // shown back to the model in the repair turn.
  if (CUT_OFF.has(finishReason)) {
    return { ok: false, declined: false, issues: "the reply was cut off at the token limit", content: "" };
  }
  const text = content.trim();
  const filtered = finishReason === "content_filter";
  const fail = (issues: string, declined = filtered): Attempt<T> => ({ ok: false, declined, issues, content: text });
  if (!text) return fail("the reply was empty", true);
  let raw: unknown;
  try {
    raw = namesAsText((request.parse ?? parseJsonish)(text));
  } catch {
    raw = undefined;
  }
  // The generic parser must not mistake character dialogue inside JSON for a refusal. Only the
  // scene writer knows which fields are its own and whether they quote a real player decision.
  if (!isRecord(raw)) {
    const issue = request.parse ? "the reply was not in the required format" : "the reply was not one JSON object";
    return fail(issue, filtered || writerDeclined(text.slice(0, 600)));
  }
  if (request.isRefusal?.(raw)) throw declinedReply(request.label, request.job);
  const parsed = request.schema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; "),
    );
  }
  const normalized = request.normalize ? request.normalize(parsed.data, repair) : parsed.data;
  if (normalized === null) return fail("the reply did not pass the content checks");
  if (typeof normalized === "string") return fail(normalized);
  return { ok: true, value: normalized };
}

/** An Engine flag, which a record may carry as a boolean or as "true"/"false". */
const flag = (value: unknown) => value === true || value === "true";
const off = (value: unknown) => value === false || value === "false";
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const SELECTIVE_LOGICS: readonly unknown[] = ["and", "and_all", "or", "not", "not_all"] satisfies SelectiveLogic[];
/** The Engine's {{user}} macro in any letter case, as its macro-engine.ts matches it ({{userName}} is not this one). */
const USER_MACRO = /\{\{user\}\}/giu;

/**
 * #2637: the entries of the story's lorebooks (world.lorebookIds), in the order the books were picked and the Engine
 * orders their entries, with each one's own options for matching its keys (a selective entry's secondary keys and
 * their logic, "and" when it names none). A lorebook or entry switched off in the Engine is skipped, and a deleted one
 * is gone; so is an entry in a folder the record lists as switched off (`disabledFolderIds`, a parent's included),
 * which an Engine without the field never lists. {{user}} in an entry is the protagonist's name; every other macro is
 * sent as written. When the Engine cannot list them, the prompt goes without them and a warning is logged.
 */
export async function readStoryLore(
  deps: GenerationDeps,
  runId: string | null,
  world: Pick<World, "lorebookIds"> | null,
): Promise<LoreEntry[]> {
  const ids = world?.lorebookIds ?? [];
  if (!ids.length) return [];
  try {
    const books: Array<CapabilityLorebookRecord & { disabledFolderIds?: unknown }> =
      await deps.runtime.resources.listLorebooks(ids);
    const entries = books.flatMap((book) => {
      if (isRecord(book.data) && off(book.data.enabled)) return [];
      const folders = new Set(strings(book.disabledFolderIds));
      return book.entries.flatMap((entry): LoreEntry[] =>
        isRecord(entry) &&
        !off(entry.enabled) &&
        typeof entry.content === "string" &&
        !(typeof entry.folderId === "string" && folders.has(entry.folderId))
          ? [
              {
                content: entry.content,
                keys: strings(entry.keys),
                constant: flag(entry.constant),
                matchWholeWords: flag(entry.matchWholeWords),
                caseSensitive: flag(entry.caseSensitive),
                useRegex: flag(entry.useRegex),
                ...(flag(entry.selective)
                  ? {
                      secondaryKeys: strings(entry.secondaryKeys),
                      selectiveLogic: SELECTIVE_LOGICS.includes(entry.selectiveLogic)
                        ? (entry.selectiveLogic as SelectiveLogic)
                        : "and",
                    }
                  : {}),
              },
            ]
          : [],
      );
    });
    const named = entries.some((entry) => entry.content.search(USER_MACRO) >= 0);
    const name = runId && named ? (await deps.store.readDoc(playerId(runId), normalizePlayer))?.name.trim() : "";
    return name
      ? entries.map((entry) => ({ ...entry, content: entry.content.replace(USER_MACRO, () => name) }))
      : entries;
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] The story's lorebooks could not be read: %s",
      error instanceof Error ? error.message : String(error),
    );
    return [];
  }
}

async function resolveModel(deps: GenerationDeps, connectionId: string): Promise<CapabilityResolvedLanguageModel> {
  try {
    return await deps.runtime.languageModels.resolveForRequest({ connectionId });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new OtomeForgeError(503, `Otome Hearth could not use connection ${connectionId}: ${reason}`, "no-connection");
  }
}

/** #2594: the most of a provider's reason a `provider` failure carries. */
const REASON_MAX = 300;

/** #2594: the reason a provider failure gives the player: the first line of what the provider said, cut short. */
export function providerReason(said: string): string {
  const text = said.trim().split(/\r?\n/u)[0] ?? "";
  return (text.length > REASON_MAX ? `${text.slice(0, REASON_MAX - 1).trimEnd()}…` : text) || "no reason given";
}

/**
 * #2594: a call the provider refused or failed, as a 502 `provider` naming `job`'s connection. Its message is what the
 * Engine threw, whole, so a log line or the memory's error status still reads the provider's own words; for an HTTP
 * error that is the Engine's own "<Provider> API error <status>: <the provider's message>", built from the reply's body
 * (never the key or the request's headers), as the Engine's own chats show it. The reason the player reads is its
 * first line, cut short (providerReason). The Engine's error goes along as the cause.
 */
function providerFailure(error: unknown, job: GenerationJob, connectionId: string): OtomeForgeError {
  const message = (error instanceof Error ? error.message : String(error)).trim();
  const reason = providerReason(message);
  return new OtomeForgeError(502, message || reason, "provider", { job, connectionId, reason }, error);
}

/**
 * The prompt as it is sent and the reply's maxTokens (step 3 of the header): `budget`, or less when the context leaves
 * less, never below the floor. A context nobody knows sends the prompt as it is, as the Engine would.
 */
function fitPrompt(
  model: CapabilityResolvedLanguageModel,
  prompt: OtomeMessage[],
  budget: number,
  label: string,
  maxContext: number | null,
  trimmable: readonly CarriedText[],
): { messages: OtomeMessage[]; maxTokens: number } {
  const floor = Math.min(OUTPUT_FLOOR, budget);
  const capacity = (why: string) =>
    new OtomeForgeError(
      413,
      `${label} does not fit the context window of ${model.model} (${maxContext ?? "unknown"} tokens): ${why}.`,
      "capacity",
    );
  const fitMemory = (tried: OtomeMessage[]) =>
    fitForgeMemoryPrompt(tried, {
      maxContext,
      maxTokens: budget,
      estimateMessages,
      safetyTokens: fitSafety(maxContext ?? 0),
      minOutputTokens: OUTPUT_FLOOR,
    });
  // The memory gives way before the other texts do, so each try fits it again.
  const fit = fitMemory(
    messagesThatFit(prompt, maxContext === null ? [] : trimmable, (tried) => {
      const { fits, messages } = fitMemory(tried);
      return fits && promptRoom(maxContext!, messages) >= floor;
    }),
  );
  if (!fit.fits && fit.reason !== "context-unknown") throw capacity(fit.reason ?? "it does not fit");
  // Plain messages: the memory context stays here, out of the logs and the provider call. A cache mark goes along.
  const messages = fit.messages.map(({ role, content, cacheBreakpoint }) =>
    cacheBreakpoint ? { role, content, cacheBreakpoint } : { role, content },
  );
  if (maxContext === null) return { messages, maxTokens: budget };
  const maxTokens = Math.min(fit.maxTokens ?? budget, promptRoom(maxContext, messages));
  if (maxTokens < floor) throw capacity(`it leaves ${Math.max(0, maxTokens)} tokens for a reply that needs ${floor}`);
  // The Engine fits every request again; one that would trim it, or cut the reply below the floor, is never sent.
  const checked = model.fitContext(messages, { maxTokens });
  if (checked.trimmed || (checked.maxTokens ?? maxTokens) < floor) {
    throw capacity("the Engine would have to trim it");
  }
  return { messages, maxTokens: checked.maxTokens ?? maxTokens };
}

/** Debug mode only: how much of the prompt the provider read from or wrote to its cache, when it says (#2066). */
function logCacheUse(
  runtime: GenerationDeps["runtime"],
  label: string,
  debugMode: boolean,
  usage: { promptTokens?: number; cachedPromptTokens?: number; cacheWritePromptTokens?: number } | undefined,
) {
  const debug = debugMode || runtime.isDebugAgentsEnabled();
  if (!usage || (usage.cachedPromptTokens === undefined && usage.cacheWritePromptTokens === undefined)) return;
  if (!debug && runtime.logger.isLevelEnabled?.("debug") === false) return;
  runtime.logger.debugOverride(
    debug,
    "[debug/otome-forge/%s] Prompt cache: %d tokens read, %d written (the provider counts %d prompt tokens).",
    label,
    usage.cachedPromptTokens ?? 0,
    usage.cacheWritePromptTokens ?? 0,
    usage.promptTokens ?? 0,
  );
}

/** One JSON reply from the job's connection, validated; see the file header for every step. */
export async function generateJson<T extends object>(
  deps: GenerationDeps,
  request: GenerateJsonRequest<T>,
): Promise<GenerateJsonResult<T>> {
  if (request.lane === "background" && !request.connectionId) {
    throw new RangeError(`Background generation ${request.label} must name its job's connection`);
  }
  // Read for its lorebooks too (#2637), so a call that names its connection reads it as well.
  const world = request.runId ? await deps.store.readDoc(worldId(request.runId), normalizeWorld) : null;
  const connectionId = request.connectionId || resolveConnectionId(world, request.job);
  if (!connectionId) {
    throw noJobConnection(request.job);
  }
  const model = await resolveModel(deps, connectionId);
  const { runtime } = deps;

  const budget = outputBudget(request.maxTokens, model.maxOutputTokens);
  // #2637: only a prompt with a WORLD block takes lore, so no other one reads the lorebooks. The memory it carries is
  // story text its keys match, a chapter's small memories in their own system message too.
  const lore = loreAt(request.messages) < 0 ? [] : await readStoryLore(deps, request.runId, world);
  const memory = request.memory;
  const maxContext = contextWindow(model, memory?.maxContext);
  const story = memory ? [memory.text, memory.recalls?.text ?? "", memory.pool?.text ?? ""] : [];
  // Lore fills the room this prompt and its full reply leave, so the memory gives way to LORE_SHARE of it at most. In a
  // cached prompt the keyword entries are one message more (withLore).
  const loreRoom =
    maxContext === null
      ? Infinity
      : Math.max(LORE_SHARE, promptRoom(maxContext, request.messages) - MESSAGE_TOKENS - budget);
  const lored = withLore(request.messages, lore, story, loreRoom);
  // The memory context rides on the first message, so the repair turn (the same messages and two more) carries it too.
  // The recalls' context goes first: the fitter leaves out the first context's optional blocks first, so what follows
  // the cached part (a cached prompt's own canon, S/story/canon.ts) gives way before the cached part does (#2091), and
  // a chapter's small memories before the story context.
  const contexts = memory
    ? [memory.recalls, memory.pool, memory, memory.evidence].filter((context) => context !== undefined)
    : [];
  const messages = contexts.length ? forgeComposeMemoryPrompt(() => lored, contexts) : lored;
  // The fitter finds the memory by its text, so nothing inside it is cut here.
  const trimmable = [...(request.trimmable ?? []), ...cardTexts(lored)].filter(
    (carried) => !contexts.some(({ text }) => text.includes(typeof carried === "string" ? carried : carried.text)),
  );
  /**
   * #2594: what chatComplete threw, as a `provider` failure naming the Settings connection that failed: the slot the
   * world's connections took it from (Planning falls back to Story), else the job's own. A Cancel goes on as it is.
   */
  const failed = (error: unknown): never => {
    if (request.signal?.aborted || error instanceof OtomeForgeError) throw error;
    const slot = connectionSlot(world, request.job);
    throw providerFailure(error, slot && world?.connections[slot] === connectionId ? slot : request.job, connectionId);
  };
  const complete = async (prompt: OtomeMessage[], label: string, repair = false) => {
    if (request.beforeSend) await request.beforeSend();
    request.signal?.throwIfAborted();
    const fitted = fitPrompt(model, prompt, budget, label, maxContext, trimmable);
    const sent = fitted.messages;
    logOtomePrompt(runtime, label, sent, { debugMode: request.debugMode, redact: request.redact });
    // The output size alone (see the header); debugMode and signal are the Engine's own, never sent on. A prompt with
    // cache marks asks for the five-minute cache (capability API 1.815): its reads come within a minute or two, and the
    // hour-long write costs 2x the input against the five-minute one's 1.25x. Whether it is cached at all, and for an
    // hour instead, is the connection's caching settings' call on an Engine with #10159 (see the header).
    const options = {
      maxTokens: fitted.maxTokens,
      debugMode: request.debugMode,
      signal: request.signal,
      ...(sent.some((message) => message.cacheBreakpoint) ? { cacheTtl: request.cacheTtl ?? ("5m" as const) } : {}),
    };
    const reply = await model.chatComplete(sent, options).catch(failed);
    logCacheUse(runtime, label, request.debugMode, reply.usage);
    if (request.allowRepair === false && CUT_OFF.has(reply.finishReason)) {
      const error = new OtomeForgeError(413, `The reply for ${request.label} reached its output limit.`, "capacity");
      error.job = request.job;
      throw error;
    }
    return check(request, runtime.json.parseJsonish, reply.content ?? "", reply.finishReason, repair);
  };

  const first = await complete(messages, request.label);
  if (first.ok) return { value: first.value, connectionId, model: model.model };

  const shape = request.replyShape ?? "the JSON object";
  const note = `That reply did not match the required format: ${first.issues}. Reply again with ONLY ${shape}.`;
  const repair: OtomeMessage[] = first.content
    ? [...messages, { role: "assistant", content: first.content }, { role: "user", content: note }]
    : [...messages, { role: "user", content: note }];
  // A repair turn that cannot fit (the prompt plus that long, malformed reply) reports what went wrong, the reply,
  // rather than a `capacity` the first call already passed.
  const second =
    request.allowRepair === false
      ? null
      : await complete(repair, `${request.label}/repair`, true).catch((error: unknown) => {
          if (error instanceof OtomeForgeError && error.code === "capacity") return null;
          throw error;
        });
  if (second?.ok) return { value: second.value, connectionId, model: model.model };

  // #2728: the job goes along, so Switch connection changes the connection that wrote it.
  if (first.declined && (!second || second.declined)) throw declinedReply(request.label, request.job);
  const failure = new OtomeForgeError(
    502,
    `The model's reply for ${request.label} did not match: ${second?.issues ?? first.issues}`,
    "bad-format",
  );
  failure.job = request.job;
  throw failure;
}

// Foreground lane: one serial queue per run

const queues = new Map<string, Promise<unknown>>();

/** Runs `task` after every earlier foreground task of the run has settled. */
export function runForeground<T>(runId: string, task: () => Promise<T>): Promise<T> {
  const result = (queues.get(runId) ?? Promise.resolve()).then(task);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  queues.set(runId, tail);
  void tail.then(() => {
    if (queues.get(runId) === tail) queues.delete(runId);
  });
  return result;
}

/**
 * #2982: the run's plan lane, a queue of its own beside the foreground lane for the next arc's and main chapter's
 * plans (S/story/chapters.ts), each minutes long: a second plan waits behind the first, nothing else does.
 */
export const planLane = (runId: string) => `${runId}#plan`;

/** #3107: the lane of the other stories the Story screen plans in the background (S/story/side-story-plan.ts). */
export const sideStoryLane = (runId: string) => `${runId}#side-story`;

/**
 * Content settings live in the world document, while a date spends its gift and week in the state document.
 * Serialize changes to those settings with the date's final check and save, never with the model call.
 */
export function runContentWrite<T>(runId: string, write: () => Promise<T>): Promise<T> {
  return runForeground(`${runId}#content`, write);
}

// A date or hangout waits for the foreground and settings queues only when ready to save.
// Cancel can release the slot while queued. Once the write starts, wait for its real outcome (#2939).
export function saveBackgroundPlan<T>(
  runId: string,
  signal: AbortSignal | undefined,
  save: () => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stopWaiting = () => reject(signal?.reason);
    signal?.addEventListener("abort", stopWaiting, { once: true });
    const start = () => {
      signal?.removeEventListener("abort", stopWaiting);
      signal?.throwIfAborted();
      return save();
    };
    void runForeground(runId, () => runContentWrite(runId, start)).then(resolve, reject);
  });
}

/**
 * GF's readOrGenerate: the stored result when there is one, otherwise `generate` in the run's queue, which first reads
 * again so a task queued behind the one that wrote it never writes it twice. `generate` should save what it returns.
 */
export async function readOrGenerate<T>(
  runId: string,
  read: () => Promise<T | null>,
  generate: () => Promise<T>,
): Promise<T> {
  const stored = await read();
  if (stored !== null) return stored;
  return runForeground(runId, async () => (await read()) ?? (await generate()));
}
