import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { LtmRecallSettingKey } from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import type {
  LtmTryLeftOut,
  LtmTryMemory,
  LtmTrySettingsRequest,
  LtmTrySettingsResult,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Select } from "../../../components/ui/Select";
import { queryKeys, request, scopeTargetsQueryOptions } from "../api";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { recallStyleLabelKey } from "../recall-style";
import { IconButton, RetryButton, StatusSurface, inputClass } from "../shared-controls";
import type { LtmTryRequest } from "../types";
import { countText, strictnessText } from "./settings-entries";
import { same, trySettings, type GlobalForm } from "./settings-form";
import { DisclosureSummary } from "./settings-shared";

const settingLabelKeys: Record<LtmRecallSettingKey, string> = {
  budgetTokens: "ui.longTermMemory.memorysettings.recallBudgetTokens",
  scoreThreshold: "ui.longTermMemory.memorysettings.scoreThreshold",
  recallStyle: "ui.longTermMemory.chatsettings.recallStyle",
  contextMessages: "ui.longTermMemory.memorysettings.recentMessagesForRecall",
  includeResolved: "ui.longTermMemory.memorysettings.includeResolvedMemories",
  recallPreamble: "ui.longTermMemory.memorysettings.memoryContextInstructions",
};

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** What the page header says about the result while the panel itself is scrolled away. */
export type TrySummary = { text: string; link: string };

/** The value once it has stopped changing, so dragging a slider or typing asks the server once. */
function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), 300);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

/** Shows which memories a message brings up with the settings on the page. It saves none and records no reply. */
export function TrySettingsPanel({
  active,
  chatId: currentChatId,
  target,
  onTargetTaken,
  form,
  saved,
  onClose,
  onSummary,
}: {
  /** False while the other tab is open: nothing is searched for a panel nobody sees. */
  active: boolean;
  /** The chat that is open in the host, picked first. */
  chatId?: string | null;
  /** Open on this message instead, and take the focus. */
  target?: LtmTryRequest | null;
  /** The panel has opened on it, so opening the page again must not. */
  onTargetTaken: () => void;
  form: GlobalForm;
  saved: GlobalForm;
  onClose: () => void;
  onSummary: (summary: TrySummary | null) => void;
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const ui = (key: string, values?: Record<string, string | number>) =>
    localizeUi(`ui.longTermMemory.trysettings.${key}`, values);
  const counted = (key: string, count: number, values?: Record<string, string | number>) =>
    ui(selectLtmPluralForm(locale, count) === "one" ? `${key}One` : key, {
      count: count.toLocaleString(locale),
      ...values,
    });
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const [chatId, setChatId] = useState(target?.chatId ?? currentChatId ?? "");
  // The person asked for this chat, so losing it is said. The first pick is only a guess.
  const [chatChosen, setChatChosen] = useState(Boolean(target));
  // "" is the latest message.
  const [messageId, setMessageId] = useState(target?.messageId ?? "");
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const typed = typing && text.trim() !== "";
  // `target` is cleared once taken, so what it named is kept.
  const [openedReply, setOpenedReply] = useState(target ?? null);
  if (target && target !== openedReply) setOpenedReply(target);
  const waitsForText = typing && !typed;
  const body: LtmTrySettingsRequest = {
    ...(chatId ? { chatId } : {}),
    ...(typed ? { text } : messageId && !typing ? { messageId } : {}),
    // The reply opened from Activity, while its message is still the one picked.
    ...(!typed && !typing && openedReply?.operationId && openedReply.messageId === messageId
      ? { operationId: openedReply.operationId }
      : {}),
    settings: trySettings(form),
  };
  const wanted = JSON.stringify(body);
  const settled = useSettled(wanted);
  const query = useQuery({
    // The answer also depends on what is saved: that is what a change is compared with.
    queryKey: [...queryKeys.root, "try-settings", settled, JSON.stringify(trySettings(saved))],
    queryFn: ({ signal }) => request<LtmTrySettingsResult>("/settings/try", "POST", JSON.parse(settled), signal),
    enabled: active && !waitsForText && settled === wanted,
    placeholderData: keepPreviousData,
    // The vault and the chat move on by themselves, so an earlier answer is never reused as a current one.
    staleTime: 0,
    gcTime: 0,
  });
  const data = query.data;
  const updating = query.isFetching || settled !== wanted;
  // A failed search has no answer, so the last one keeps the choices on the page.
  const [answered, setAnswered] = useState(data);
  if (data && data !== answered) setAnswered(data);
  const choices = data ?? answered;

  useEffect(() => {
    if (!target) return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
    onTargetTaken();
  }, [onTargetTaken, target]);
  // The chat open in the host can be one recall never runs in, or already deleted: start from the newest chat instead.
  // Any other failure keeps the choice, so Retry repeats the same search.
  const chatUnknown = query.isError && (query.error as { status?: number }).status === 404 && chatId !== "";
  useEffect(() => {
    if (!chatUnknown) return;
    setChatId("");
    setMessageId("");
  }, [chatUnknown]);

  const chat = data?.chats.find((entry) => entry.id === data.chat?.id);
  const message = data?.message;
  const speakerId = message && message.role !== "user" ? message.characterId : null;
  const characters = useQuery({
    ...scopeTargetsQueryOptions(chat?.id),
    enabled: Boolean(data?.replyAs || speakerId),
  }).data?.characters;
  const characterName = (character: string | null | undefined) => {
    const found = characters?.find((entry) => entry.id === character);
    return found?.name || found?.label || "";
  };

  const list = (items: string[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  const names = (keys: LtmRecallSettingKey[]) => list(keys.map((key) => localizeUi(settingLabelKeys[key])));
  const ownValue = (key: LtmRecallSettingKey): string | null => {
    const settings = data?.chat?.settings;
    if (!settings) return null;
    if (key === "budgetTokens") return countText(localizeUi, locale, "tokenCount", settings.budgetTokens);
    if (key === "scoreThreshold") return strictnessText(localizeUi, settings.scoreThreshold);
    if (key === "recallStyle") return localizeUi(recallStyleLabelKey(settings.recallStyle));
    if (key === "contextMessages") return countText(localizeUi, locale, "messageCount", settings.contextMessages);
    if (key === "includeResolved")
      return localizeUi(`ui.longTermMemory.memorysettings.${settings.includeResolved ? "on" : "off"}`);
    return null;
  };

  const result = waitsForText ? null : (data?.result ?? null);
  const compared = result ? (data?.compared ?? null) : null;
  const added = result?.memories.filter(({ noteId }) => !compared?.memories.some((old) => old.noteId === noteId)) ?? [];
  const kept = result?.memories.filter((memory) => !added.includes(memory)) ?? [];
  const dropped = compared?.dropped ?? [];
  const now = result?.memories.length ?? 0;
  const before = compared?.memories.length ?? 0;
  const moved = added.length + dropped.length > 0;
  const memories = (count: number) => (count ? counted("memoryCount", count) : ui("noMemory"));
  const tokens = (count: number) => countText(localizeUi, locale, "tokenCount", count);
  const headline = () => {
    if (!result) return "";
    const used = tokens(result.usedTokens);
    if (!compared)
      return now
        ? ui("resultUsed", {
            memories: memories(now),
            used: result.usedTokens.toLocaleString(locale),
            max: tokens(result.maxTokens),
          })
        : ui("resultNone");
    if (compared.with === "reply") {
      if (!now && !before) return ui("replyNone");
      if (!moved) return counted("replySame", now);
      return ui("replyDiffers", { now: memories(now), before: before ? counted("memoryCount", before) : ui("none") });
    }
    if (!now) return before ? ui("savedNoneNow", { before: counted("memoryCount", before) }) : ui("savedNone");
    if (!before) return ui("savedNoneBefore", { now: memories(now), tokens: used });
    if (!moved) return counted("savedSame", now, { tokens: used });
    if (now === before) return ui("savedSameCount", { memories: memories(now), tokens: used });
    return ui("savedDiffers", {
      now: memories(now),
      before: before.toLocaleString(locale),
      tokens: used,
      beforeTokens: compared.usedTokens.toLocaleString(locale),
    });
  };

  const own = data?.chat?.own ?? [];
  // A chat from before the budget replaced the number of memories can still hold that number, which keeps a new budget
  // out. That is no budget of its own to show.
  const olderLimit = !own.includes("budgetTokens") && data?.chat?.unaffected.includes("budgetTokens") === true;
  const unaffected = (data?.chat?.unaffected ?? []).filter((key) => !olderLimit || key !== "budgetTokens");
  const values = unaffected.map(ownValue).filter((value) => value !== null);
  const edited = !same(trySettings(form), trySettings(saved));
  // The header says nothing until there is an edit to judge; while an answer is on its way the last one stays.
  const summary: TrySummary | null =
    !chat || !edited || !result
      ? null
      : compared?.with === "saved"
        ? {
            text: moved
              ? now === before
                ? ui("barOthers", { chat: chat.name, memories: memories(now) })
                : ui("barChanges", {
                    chat: chat.name,
                    now: now ? memories(now) : ui("noneInText"),
                    before: before ? before.toLocaleString(locale) : ui("none"),
                  })
              : ui("barSame", { chat: chat.name }),
            link: ui("seeWhich"),
          }
        : unaffected.length
          ? { text: ui("barUnaffected", { chat: chat.name, settings: names(unaffected) }), link: ui("seeWhy") }
          : olderLimit
            ? { text: ui("barOlderLimit", { chat: chat.name }), link: ui("seeWhy") }
            : null;
  const summaryKey = JSON.stringify(summary);
  useEffect(() => {
    onSummary(JSON.parse(summaryKey) as TrySummary | null);
    return () => onSummary(null);
  }, [onSummary, summaryKey]);

  const threshold = data?.chat?.settings.scoreThreshold ?? 0;
  const reason = (memory: LtmTryLeftOut) => {
    if (memory.reason === "threshold")
      // Rounded, a near miss can read the same as the limit it missed.
      return percent(memory.relevance) === percent(threshold)
        ? ui("reasonJustBelow", { limit: percent(threshold) })
        : ui("reasonBelow", { match: percent(memory.relevance), limit: percent(threshold) });
    return ui(`reason_${memory.reason}`);
  };
  const match = (memory: LtmTryMemory) =>
    memory.linked ? ui("matchLinked", { match: percent(memory.relevance) }) : percent(memory.relevance);
  const rows = <T extends LtmTryMemory>(items: T[], value: (memory: T) => string) => (
    <ul className="text-sm">
      {items.map((memory) => (
        <li
          key={memory.noteId}
          data-ltm-try-memory={memory.noteId}
          className="flex items-start justify-between gap-3 border-t border-[var(--border)] py-2"
        >
          <span className="min-w-0 break-words">{memory.title ?? ui("deletedMemory")}</span>
          <span className="shrink-0 text-right text-xs tabular-nums text-[var(--muted-foreground)]">
            {value(memory)}
          </span>
        </li>
      ))}
    </ul>
  );
  const group = (name: string, title: string, children: ReactNode) => (
    <div data-ltm-try-group={name} className="space-y-1">
      <h4 className="text-xs font-semibold">{title}</h4>
      {children}
    </div>
  );
  const total = (key: string, count: number) => ui(key, { count: count.toLocaleString(locale) });

  // Hours are enough for today; an older message also needs its date.
  const time = (at: string) => {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return "";
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString(locale, { timeStyle: "short" })
      : date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  };
  // Until the chosen chat has answered, the messages at hand are another chat's.
  const answeredChat = !chatId || choices?.chat?.id === chatId;
  // "Your latest message" already stands for the first one, unless it was asked for by name.
  const past = (answeredChat ? (choices?.messages ?? []) : []).filter(
    (entry, index) => index > 0 || entry.id === messageId,
  );
  const picked = typing ? "type" : messageId && past.some((entry) => entry.id === messageId) ? messageId : "latest";
  const field = (label: string, control: ReactNode) => (
    <div className="min-w-0 space-y-1">
      <span aria-hidden="true" className="block text-sm font-medium">
        {label}
      </span>
      {control}
    </div>
  );
  const searchedWith = () => {
    if (!message) return "";
    const kind = typed ? "typed" : "searches";
    return message.before > 0 ? counted(`${kind}Before`, message.before) : ui(`${kind}Alone`);
  };
  const quote = message && !typed ? message.text : "";

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      data-ltm-try-panel
      data-ltm-box
      className="min-w-0 rounded-md border border-[var(--border)]"
    >
      <div data-ltm-band className="flex items-center justify-between gap-2 pl-3.5 pr-1">
        <h3 id={`${id}-title`} className="font-semibold">
          {ui("title")}
        </h3>
        <IconButton icon={X} label={ui("close")} onClick={onClose} />
      </div>
      <div className="space-y-3 px-3.5 py-3">
        <p className="text-xs text-[var(--muted-foreground)]">{ui("intro")}</p>
        {choices?.chats.length ? (
          <div data-ltm-try-picks className="grid gap-3">
            {field(
              ui("chat"),
              <Select
                label={ui("chat")}
                className={inputClass}
                value={choices.chats.some((entry) => entry.id === chatId) ? chatId : (choices.chat?.id ?? "")}
                options={choices.chats.map((entry) => ({
                  value: entry.id,
                  label: entry.ownSettings ? ui("chatOwnSettings", { chat: entry.name }) : entry.name,
                }))}
                onChange={(next) => {
                  setChatChosen(true);
                  setChatId(next);
                  setMessageId("");
                }}
              />,
            )}
            {field(
              ui("message"),
              <Select
                label={ui("message")}
                className={inputClass}
                value={picked}
                options={[
                  { value: "latest", label: ui("latestMessage") },
                  ...past.map((entry) => ({
                    value: entry.id,
                    label: ui("pastMessage", { number: entry.number.toLocaleString(locale), time: time(entry.at) }),
                  })),
                  { value: "type", label: ui("typeMessage") },
                ]}
                onChange={(next) => {
                  // A message, picked or typed, belongs to the chat on screen, even if another gets a newer one.
                  if (!chatId && next !== "latest" && choices.chat) setChatId(choices.chat.id);
                  setTyping(next === "type");
                  if (next !== "type") setMessageId(next === "latest" ? "" : next);
                }}
              />,
            )}
          </div>
        ) : null}
        {typing ? (
          <label className="block space-y-1 text-sm font-medium">
            <span>{ui("yourMessage")}</span>
            <textarea
              data-ltm-try-text
              rows={3}
              maxLength={20_000}
              placeholder={ui("typePlaceholder")}
              className={`${inputClass} min-h-24 py-2`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
        ) : null}
        {waitsForText ? null : query.isError && settled === wanted && !chatUnknown ? (
          <StatusSurface tone="danger">
            {ui("failed")} <RetryButton busy={query.isFetching} onClick={() => void query.refetch()} />
          </StatusSurface>
        ) : !data ? (
          <StatusSurface busy>{ui("searching")}</StatusSurface>
        ) : !data.chats.length ? (
          <p className="text-sm text-[var(--muted-foreground)]">{ui("noChats")}</p>
        ) : (
          <div aria-busy={updating} className={`space-y-3 ${updating ? "opacity-60" : ""}`} data-ltm-try-result>
            {chatChosen && !chatId ? (
              <p data-ltm-try-chat-missing className="text-xs text-[var(--muted-foreground)]">
                {ui("chatMissing")}
              </p>
            ) : null}
            {message ? (
              <div data-ltm-try-message className="space-y-1 text-xs text-[var(--muted-foreground)]">
                {data.messageMissing ? <p>{ui("messageMissing")}</p> : null}
                {quote ? (
                  <p
                    className="break-words text-sm text-[var(--foreground)]"
                    style={{
                      display: "-webkit-box",
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {message.role === "user"
                      ? ui("quoteYou", { text: quote })
                      : ui("quoteOther", { name: characterName(speakerId) || ui("someone"), text: quote })}
                  </p>
                ) : null}
                <p>
                  {searchedWith()}
                  {!typed && message.replyNumber !== null && compared?.with !== "reply" ? ` ${ui("replyLeftOut")}` : ""}
                </p>
                {data.replyAs && characterName(data.replyAs) ? (
                  <p>{ui("replyAs", { name: characterName(data.replyAs) })}</p>
                ) : null}
                {message.hiddenSince ? <p data-ltm-try-hidden-since>{ui("hiddenSince")}</p> : null}
                {compared?.with === "reply" ? (
                  <p>
                    {message.replyNumber === null
                      ? ui("replyRoomUnnumbered", { tokens: tokens(compared.maxTokens) })
                      : ui("replyRoom", {
                          number: message.replyNumber.toLocaleString(locale),
                          tokens: tokens(compared.maxTokens),
                        })}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">{ui("noMessages")}</p>
            )}
            {unaffected.length ? (
              <div
                data-ltm-try-own="unaffected"
                className="mari-editor-panel mari-editor-panel--soft flex items-start gap-2 p-3 text-sm"
                style={{ borderColor: "var(--marinara-editor-border-strong)" }}
              >
                <TriangleAlert aria-hidden="true" size="1rem" className="mt-0.5 shrink-0" />
                <p>
                  <strong className="font-semibold">
                    {counted("unaffected", unaffected.length, { settings: names(unaffected) })}
                  </strong>{" "}
                  {values.length ? ui("ownValues", { values: list(values) }) : ui("ownNoValues")}
                </p>
              </div>
            ) : own.length ? (
              <p data-ltm-try-own="same" className="text-xs text-[var(--muted-foreground)]">
                {ui("ownSettings", {
                  settings: list(
                    own.map((key) => {
                      const value = ownValue(key);
                      const setting = localizeUi(settingLabelKeys[key]);
                      return value ? ui("settingWithValue", { setting, value }) : setting;
                    }),
                  ),
                })}
              </p>
            ) : null}
            {olderLimit ? (
              <p data-ltm-try-own="older-limit" className="text-xs text-[var(--muted-foreground)]">
                {ui("olderLimit", { tokens: tokens(data.chat?.settings.budgetTokens ?? 0) })}
              </p>
            ) : null}
            <p role="status" data-ltm-try-headline className="text-sm font-semibold">
              {headline()}
            </p>
            {compared && added.length ? group("added", total("groupAdded", added.length), rows(added, match)) : null}
            {dropped.length ? group("dropped", total("groupDropped", dropped.length), rows(dropped, reason)) : null}
            {compared && kept.length ? (
              <details data-ltm-try-group="kept">
                <DisclosureSummary className="text-xs">
                  {total(compared.with === "reply" ? "groupBoth" : "groupEither", kept.length)}
                </DisclosureSummary>
                {rows(kept, match)}
              </details>
            ) : null}
            {result && !compared && now
              ? group("result", total("groupResult", now), rows(result.memories, match))
              : null}
            {result?.next.length ? group("next", ui("groupNext"), rows(result.next, reason)) : null}
            {result && form.longTermMemoryStopWordsText !== saved.longTermMemoryStopWordsText ? (
              <p className="text-xs text-[var(--muted-foreground)]">{ui("skipWordsNote")}</p>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
