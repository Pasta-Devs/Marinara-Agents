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
// ──────────────────────────────────────────────
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import { RetryNotice } from "../../components/RetryNotice";
import { useConnections } from "../../hooks/use-engine-resources";
import { useRecallIndex } from "../../hooks/use-memory";
import { useSaveSettings, type SaveSettings } from "../../hooks/use-run";
import type { Connections, RunView } from "../../shared/api-types";
import { ConnectionControls, MessageNumbers } from "../setup/ConnectionsStep";
import { messageNumbersOf, savedConnections, wholeOf, type DraftConnections, type DraftMessages } from "../setup/draft";
import { ConnectionSelect, TextField } from "../setup/parts";
import { DATE_INVITES_MAX } from "../../shared/home";
import { MEMORY_TOKENS_DEFAULT, MEMORY_TOKENS_MAX, MEMORY_TOKENS_MIN, MEMORY_TOKENS_STEP } from "../../shared/memory";
import { useOtomeProps } from "../../props";
import { NoStory, SaveBar, storedKey } from "./ContentSettings";
import { embeddingOptions } from "../../lib/recall-choice";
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
  const connectionsChanged =
    JSON.stringify(savedConnections(form, storedEmbeddings)) !==
    JSON.stringify(savedConnections(toForm(run.world.connections), storedEmbeddings));
  const embeddingsChanged = embeddings !== storedEmbeddings;
  const changed =
    connectionsChanged ||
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
              connections: savedConnections(form, embeddings),
              ...numbers,
              ...friendNumbers,
              ...(memoryMoved ? { memoryTokens } : {}),
            },
            t(
              connectionsChanged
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
          <MemorySection runKey={run.runKey} />
        </>
      ) : (
        <NoStory />
      )}
    </div>
  );
}
