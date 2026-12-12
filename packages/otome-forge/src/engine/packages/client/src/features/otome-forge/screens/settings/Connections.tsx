// ──────────────────────────────────────────────
// Otome Forge Settings → Connections: the story's text connection for each job ("Same as story" by default), how many
// love interests may write first each day, each once (#2044, S/phone/daily.ts; 0, the default, is off), how many times
// a day they may squabble in the group chat on their own (#2154, S/phone/group.ts; 0, the default, is off), how many
// times a week one may ask her on a date (#2424, S/phone/invite.ts; 0, the default, is off), all three the setup's
// fields (setup/ConnectionsStep.tsx MessageNumbers), and the story
// memory's status with its Retry (Debug's MemorySection), next to the connection that writes the summaries. Opened by
// the memory banner for a failed summary, it shows that connection (Memory, under More connections), focused.
// Memory recall embeddings (0.19.0, S/memory/recall-index.ts): the model that indexes the chapter summaries for
// long-term recall, Built-in (local) by default, or a connection with an embedding model of its own, which only an
// Engine with capability API 1.818 offers (the index's status says); the server checks it on save. The index's status
// and Retry indexing are in the memory section.
// Memory size (#2571, SH/memory.ts): how many tokens of each story prompt memory may use, stepped by minus and plus
// between its two ends and saved with the rest of the tab; the server condenses the timeline when it is lowered.
// Saved summaries (#2675, the maintainer's, 2026-12-08: "allow the user to open the saved summaries and edit them. No
// pinning"), at the end of the memory section: the condensed story so far and each chapter's summary (S/routes/memory.ts),
// read only while open, each titled as the Story screen titles its chapter (ReaderControls' chapterEyebrowKey and
// chapterTitle) with whose it is when it is a love interest's own; Edit opens one as text with Save and Cancel, as the
// Read Me notebook edits an entry (and with its styles). A save asks the recall index's status again, since the
// changed summary is indexed again; one refused while the upkeep writes the memory (409 `busy`) says so, and so does
// one that would make the story so far too long to keep (400: the form sends no empty or overlong text, so that is the
// one 400 it can get). While a save is pending its text is read only and no other Edit opens (aria-disabled), and its
// outcome closes or marks only the editor it was sent from.
// #2728: under NSFW Heat (Fade or Explicit) only, a switch hands sex scenes to another connection, picked below it while
// it is on (S/story/beats.ts). Under SFW Heat neither shows and what the story saved is kept; switched off, the picked
// connection is kept for next time.
// ──────────────────────────────────────────────
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, PencilLine, Plus, ScrollText } from "lucide-react";
import { otomeErrorCode, useOtomeApi } from "../../api";
import { RetryNotice } from "../../components/RetryNotice";
import { useConnections } from "../../hooks/use-engine-resources";
import { recallQueryKey, useRecallIndex } from "../../hooks/use-memory";
import { runPath } from "../../hooks/use-reader";
import { useSaveSettings, type SaveSettings } from "../../hooks/use-run";
import type { Connections, RunView, SavedSummaryView } from "../../shared/api-types";
import { ConnectionControls, MessageNumbers } from "../setup/ConnectionsStep";
import { messageNumbersOf, savedConnections, wholeOf, type DraftConnections, type DraftMessages } from "../setup/draft";
import { ConnectionSelect, Switch, TextField } from "../setup/parts";
import { DATE_INVITES_MAX } from "../../shared/home";
import {
  MEMORY_TOKENS_DEFAULT,
  MEMORY_TOKENS_MAX,
  MEMORY_TOKENS_MIN,
  MEMORY_TOKENS_STEP,
  SUMMARY_HEAD_KEY,
  SUMMARY_TEXT_MAX,
} from "../../shared/memory";
import { intimacyOpen } from "../../shared/content";
import { useOtomeProps } from "../../props";
import { NoStory, SaveBar, storedKey } from "./ContentSettings";
import { embeddingOptions } from "../../lib/recall-choice";
import { chapterEyebrowKey, chapterTitle } from "../reader/ReaderControls";
import { MemorySection } from "./Debug";

const toForm = (connections: Connections): DraftConnections => ({
  narration: connections.narration,
  structured: connections.structured ?? "",
  chat: connections.chat ?? "",
  compress: connections.compress ?? "",
  imagePrompts: connections.imagePrompts ?? "",
});

/** The story's three numbers, as the fields show them. */
const messagesOf = (world: RunView["world"]): DraftMessages => ({
  daily: String(world.dailyMessages ?? 0),
  squabbles: String(world.groupSquabbles ?? 0),
  invites: String(world.dateInvites ?? 0),
});

/**
 * #2571: the story's memory size. Minus and plus change it by MEMORY_TOKENS_STEP and do nothing at its ends, where
 * they say so (aria-disabled, so the focused one keeps the focus); the new size is announced as it changes.
 */
function MemorySize({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t } = useTranslation();
  const { locale } = useOtomeProps().localization;
  const id = useId();
  const number = new Intl.NumberFormat(locale);
  const step = number.format(MEMORY_TOKENS_STEP);
  const button = (by: number, label: string, Icon: typeof Minus) => {
    const next = value + by;
    const off = next < MEMORY_TOKENS_MIN || next > MEMORY_TOKENS_MAX;
    return (
      <button
        type="button"
        className="of-icon-button of-glass"
        aria-label={label}
        title={label}
        aria-disabled={off}
        onClick={() => {
          if (!off) onChange(next);
        }}
      >
        <Icon size={18} strokeWidth={2.2} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div className="of-field" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`}>
      <span id={`${id}-label`} className="of-label">
        {t("ui.otomeForge.settings.memorySize")}
      </span>
      <div className="of-memory-size">
        {button(-MEMORY_TOKENS_STEP, t("ui.otomeForge.settings.memorySizeLess", { tokens: step }), Minus)}
        <output className="of-memory-size-value" aria-live="polite">
          {t("ui.otomeForge.settings.memorySizeValue", { tokens: number.format(value) })}
        </output>
        {button(MEMORY_TOKENS_STEP, t("ui.otomeForge.settings.memorySizeMore", { tokens: step }), Plus)}
      </div>
      <p id={`${id}-hint`} className="of-hint">
        {t("ui.otomeForge.settings.memorySizeHint")}
      </p>
    </div>
  );
}

/** Settings' way to the Memory connection (ConnectionControls revealMemory), shown once. */
interface RevealMemory {
  revealMemory?: boolean;
  onMemoryRevealed?: () => void;
}

function StoryConnections({
  run,
  settings,
  revealMemory,
  onMemoryRevealed,
}: { run: RunView; settings: SaveSettings } & RevealMemory) {
  const { t } = useTranslation();
  const connections = useConnections();
  const [form, setForm] = useState(() => toForm(run.world.connections));
  const storedEmbeddings = run.world.connections.embeddings ?? "";
  const [embeddings, setEmbeddings] = useState(storedEmbeddings);
  // An Engine before capability API 1.818 has only its built-in model to offer; until the recall status says which
  // this Engine is (loading, or failed to load), only the saved choice is listed (lib/recall-choice.ts).
  const recallStatus = useRecallIndex(run.runKey).status;
  const olderEngine = recallStatus?.choosable === false;
  const stored = messageNumbersOf(messagesOf(run.world))!;
  const [messagesText, setMessagesText] = useState(() => messagesOf(run.world));
  // #2458: her friends' two weekly numbers, beside the love interests'.
  const storedFriends = { friendMessages: run.world.friendMessages ?? 0, friendInvites: run.world.friendInvites ?? 0 };
  const [friendText, setFriendText] = useState(() => ({
    friendMessages: String(storedFriends.friendMessages),
    friendInvites: String(storedFriends.friendInvites),
  }));
  const friendNumbers = (() => {
    const friendMessages = wholeOf(friendText.friendMessages, DATE_INVITES_MAX);
    const friendInvites = wholeOf(friendText.friendInvites, DATE_INVITES_MAX);
    return friendMessages === null || friendInvites === null ? null : { friendMessages, friendInvites };
  })();
  const friendsMoved =
    !!friendNumbers &&
    (friendNumbers.friendMessages !== storedFriends.friendMessages ||
      friendNumbers.friendInvites !== storedFriends.friendInvites);
  const numbers = messageNumbersOf(messagesText);
  const moved = (field: keyof typeof stored) => !!numbers && numbers[field] !== stored[field];
  // #2571: the memory size, the default until the story has one of its own.
  const storedMemory = run.world.memoryTokens ?? MEMORY_TOKENS_DEFAULT;
  const [memoryTokens, setMemoryTokens] = useState(storedMemory);
  const memoryMoved = memoryTokens !== storedMemory;
  // #2728: the sex scene hand-off and its connection.
  const storedSexScenes = run.world.sexScenes === true;
  const storedSex = run.world.connections.sex ?? "";
  const [sexScenes, setSexScenes] = useState(storedSexScenes);
  const [sex, setSex] = useState(storedSex);
  const sexChanged = sexScenes !== storedSexScenes || sex !== storedSex;
  const connectionsChanged =
    JSON.stringify(savedConnections(form, storedEmbeddings)) !==
    JSON.stringify(savedConnections(toForm(run.world.connections), storedEmbeddings));
  const embeddingsChanged = embeddings !== storedEmbeddings;
  const changed =
    connectionsChanged ||
    sexChanged ||
    embeddingsChanged ||
    !numbers ||
    moved("dailyMessages") ||
    moved("groupSquabbles") ||
    moved("dateInvites") ||
    !friendNumbers ||
    friendsMoved ||
    memoryMoved;
  if (connections.isLoading) {
    return (
      <p className="of-hint" role="status">
        {t("ui.otomeForge.setup.loadingConnections")}
      </p>
    );
  }
  // A failed list is not an empty one: the player is not told to add a connection they already have.
  if (connections.isError && connections.text.length === 0) {
    return (
      <RetryNotice
        message={t("ui.otomeForge.setup.connectionsFailed")}
        onRetry={() => void connections.refetch()}
        retrying={connections.retrying}
      />
    );
  }
  return (
    <>
      <ConnectionControls
        value={form}
        connections={connections.text}
        onChange={setForm}
        onCheckAgain={connections.refetch}
        revealMemory={revealMemory}
        onMemoryRevealed={onMemoryRevealed}
      />
      {intimacyOpen(run.world.content) ? (
        <>
          <Switch
            label={t("ui.otomeForge.setup.connectionSexHandoff")}
            hint={t("ui.otomeForge.setup.connectionSexHandoffHint")}
            checked={sexScenes}
            onChange={setSexScenes}
          />
          {sexScenes ? (
            <ConnectionSelect
              label={t("ui.otomeForge.setup.connectionSex")}
              hint={t("ui.otomeForge.setup.connectionSexHint")}
              value={sex}
              connections={connections.text}
              onChange={setSex}
            />
          ) : null}
        </>
      ) : null}
      <ConnectionSelect
        label={t("ui.otomeForge.settings.embeddingsLabel")}
        hint={t(olderEngine ? "ui.otomeForge.settings.embeddingsOlderEngine" : "ui.otomeForge.settings.embeddingsHint")}
        value={embeddings}
        connections={embeddingOptions(recallStatus, connections.embeddings, storedEmbeddings)}
        emptyLabel={t("ui.otomeForge.settings.embeddingsBuiltIn")}
        onChange={setEmbeddings}
      />
      <MemorySize value={memoryTokens} onChange={setMemoryTokens} />
      <MessageNumbers value={messagesText} onChange={setMessagesText} />
      {(["friendMessages", "friendInvites"] as const).map((field) => {
        const invalid = wholeOf(friendText[field], DATE_INVITES_MAX) === null;
        return (
          <TextField
            key={field}
            label={t(`ui.otomeForge.settings.${field}`)}
            type="number"
            min={0}
            max={DATE_INVITES_MAX}
            value={friendText[field]}
            onChange={(text) => setFriendText((current) => ({ ...current, [field]: text }))}
            invalid={invalid}
            hint={t(invalid ? "ui.otomeForge.settings.dailyMessagesInvalid" : `ui.otomeForge.settings.${field}Hint`, {
              max: DATE_INVITES_MAX,
            })}
          />
        );
      })}
      <SaveBar
        changed={changed && !!form.narration && !!numbers && !!friendNumbers}
        busy={settings.busy}
        status={settings.status}
        onSave={() => {
          if (!numbers || !friendNumbers) return;
          // The connections' note is about scenes; the embedding model, the memory size and each number get their own.
          void settings.save(
            {
              connections: { ...savedConnections(form, embeddings), ...(sex ? { sex } : {}) },
              sexScenes,
              ...numbers,
              ...friendNumbers,
              ...(memoryMoved ? { memoryTokens } : {}),
            },
            t(
              connectionsChanged || sexChanged
                ? "ui.otomeForge.settings.saved"
                : embeddingsChanged
                  ? "ui.otomeForge.settings.embeddingsSaved"
                  : memoryMoved
                    ? "ui.otomeForge.settings.memorySizeSaved"
                    : moved("dailyMessages")
                      ? "ui.otomeForge.settings.dailyMessagesSaved"
                      : moved("groupSquabbles")
                        ? "ui.otomeForge.settings.groupSquabblesSaved"
                        : moved("dateInvites")
                          ? "ui.otomeForge.settings.dateInvitesSaved"
                          : "ui.otomeForge.settings.friendNumbersSaved",
            ),
          );
        }}
      />
    </>
  );
}

type FocusTarget = { kind: "field" } | { kind: "edit"; key: string };

/** #2675: the saved summaries (see the header). */
function SavedSummaries({ run }: { run: RunView }) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  // One summary is edited at a time; `error` belongs to the one it names.
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [status, setStatus] = useState("");
  const queryKey = ["otome-forge", "memory-summaries", run.runKey];
  const path = `${runPath(run.runKey)}/memory/summaries`;
  const list = useQuery({
    queryKey,
    queryFn: async () => (await otome.get<{ summaries: SavedSummaryView[] }>(path)).summaries,
    enabled: open,
    staleTime: 0,
  });

  // Edit moves focus into the field; Save and Cancel back to that summary's Edit.
  const pendingFocus = useRef<FocusTarget | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const editRefs = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const target = pendingFocus.current;
    const element = !target ? null : target.kind === "field" ? fieldRef.current : editRefs.current.get(target.key);
    if (!element) return;
    pendingFocus.current = null;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "nearest" });
  });

  const people = [...run.lis, ...(run.friends ?? [])];
  /** Its title, and above it its chapter's kind with whose it is, as the Story screen's list says it (see the header). */
  const namesOf = (summary: SavedSummaryView): { eyebrow?: string; title: string } => {
    if (summary.key === SUMMARY_HEAD_KEY) return { title: t("ui.otomeForge.settings.summariesHead") };
    const { chapter } = summary;
    if (!chapter) return { title: t("ui.otomeForge.story.untitled") };
    const [key, values] = chapterEyebrowKey(chapter, people);
    const kind = t(key, values);
    const name = chapter.li ? people.find((person) => person.id === chapter.li)?.name : undefined;
    return {
      eyebrow: name ? t("ui.otomeForge.story.withLead", { chapter: kind, name }) : kind,
      title: chapterTitle(t, chapter, people),
    };
  };

  const edit = (summary: SavedSummaryView) => {
    if (busy) return;
    setEditing(summary.key);
    setDraft(summary.text);
    setError(null);
    setStatus("");
    pendingFocus.current = { kind: "field" };
  };

  const cancel = (key: string) => {
    if (busy) return;
    setEditing(null);
    setError(null);
    pendingFocus.current = { kind: "edit", key };
  };

  const save = async (key: string) => {
    if (busy || !draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { summaries } = await otome.post<{ summaries: SavedSummaryView[] }>(path, { key, text: draft });
      queryClient.setQueryData(queryKey, summaries);
      void queryClient.invalidateQueries({ queryKey: recallQueryKey(run.runKey) });
      setEditing((current) => (current === key ? null : current));
      setStatus(t("ui.otomeForge.settings.summarySaved"));
      pendingFocus.current = { kind: "edit", key };
    } catch (failure) {
      const code = otomeErrorCode(failure);
      setError({
        key,
        text:
          code === "busy"
            ? t("ui.otomeForge.settings.summaryBusy")
            : code === "bad-request"
              ? t("ui.otomeForge.settings.summaryTooLong")
              : otome.errorMessage(failure),
      });
    } finally {
      setBusy(false);
    }
  };

  const fieldId = `${id}-text`;
  const errorId = `${id}-error`;
  return (
    <>
      <div className="of-actions of-actions--start">
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-button--small"
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
        >
          <ScrollText size={15} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.settings.summaries")}
        </button>
      </div>
      <div className="of-live" role="status" aria-live="polite">
        {status ? <p className="of-hint">{status}</p> : null}
      </div>
      {!open ? null : list.data ? (
        list.data.length ? (
          <>
            <p className="of-hint">{t("ui.otomeForge.settings.summariesHint")}</p>
            <ol className="of-rm-entries">
              {list.data.map((summary) => {
                const { eyebrow, title } = namesOf(summary);
                const shown = editing === summary.key;
                const failed = error?.key === summary.key ? error.text : null;
                return (
                  <li key={summary.key} className="of-rm-entry">
                    {eyebrow ? <p className="of-eyebrow">{eyebrow}</p> : null}
                    {shown ? (
                      <form
                        className="of-rm-edit"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void save(summary.key);
                        }}
                      >
                        <div className="of-field">
                          <label className="of-label" htmlFor={fieldId}>
                            {title}
                          </label>
                          <textarea
                            ref={fieldRef}
                            id={fieldId}
                            className="of-input of-textarea"
                            rows={10}
                            value={draft}
                            maxLength={SUMMARY_TEXT_MAX}
                            readOnly={busy}
                            aria-invalid={failed ? true : undefined}
                            aria-describedby={failed ? `${fieldId}-hint ${errorId}` : `${fieldId}-hint`}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key !== "Escape") return;
                              event.stopPropagation();
                              cancel(summary.key);
                            }}
                          />
                          <p id={`${fieldId}-hint`} className="of-field-hint">
                            <span>{summary.condensed ? t("ui.otomeForge.settings.summaryCondensed") : null}</span>
                            <span className="of-counter">
                              {draft.length} / {SUMMARY_TEXT_MAX}
                            </span>
                          </p>
                        </div>
                        {failed ? (
                          <p id={errorId} className="of-notice of-notice--error" role="alert">
                            {failed}
                          </p>
                        ) : null}
                        <div className="of-inline-actions">
                          <button
                            type="button"
                            className="of-button of-button--quiet of-glass of-button--small"
                            onClick={() => cancel(summary.key)}
                          >
                            {t("ui.otomeForge.settings.summaryCancel")}
                          </button>
                          <button
                            type="submit"
                            className="of-button of-button--primary of-button--small"
                            aria-disabled={busy || !draft.trim()}
                          >
                            {busy ? t("ui.otomeForge.settings.saving") : t("ui.otomeForge.settings.summarySave")}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="of-rm-entry-text">{title}</p>
                        {summary.condensed ? (
                          <p className="of-hint">{t("ui.otomeForge.settings.summaryCondensed")}</p>
                        ) : null}
                        <button
                          ref={(element) => {
                            if (element) editRefs.current.set(summary.key, element);
                            else editRefs.current.delete(summary.key);
                          }}
                          type="button"
                          className="of-button of-button--quiet of-glass of-button--small"
                          aria-label={t("ui.otomeForge.settings.summaryEditLabel", { title })}
                          aria-disabled={busy}
                          onClick={() => edit(summary)}
                        >
                          <PencilLine size={14} strokeWidth={2} aria-hidden="true" />
                          {t("ui.otomeForge.settings.summaryEdit")}
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <p className="of-empty">{t("ui.otomeForge.settings.summariesEmpty")}</p>
        )
      ) : list.isError ? (
        <RetryNotice
          message={otome.errorMessage(list.error, "ui.otomeForge.settings.summariesLoadFailed")}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
      ) : (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.settings.summariesLoading")}
        </p>
      )}
    </>
  );
}

export function ConnectionsSettings({ run, ...reveal }: { run: RunView | null } & RevealMemory) {
  const { t } = useTranslation();
  const settings = useSaveSettings(run?.runKey ?? null);
  return (
    <div className="of-step-body">
      <p className="of-hint">{t("ui.otomeForge.settings.connectionsIntro")}</p>
      {run ? (
        <>
          <StoryConnections
            key={storedKey(run.runKey, run.world.connections)}
            run={run}
            settings={settings}
            {...reveal}
          />
          <MemorySection runKey={run.runKey}>
            <SavedSummaries key={run.runKey} run={run} />
          </MemorySection>
        </>
      ) : (
        <NoStory />
      )}
    </div>
  );
}
