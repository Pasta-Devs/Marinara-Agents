// Otome Hearth: a love interest's character bible, behind a "Show spoilers" gate, readable and editable as a form.
// A card's canon wins over the bible; an edit steers the story from then on. The editor checks the bible's rules
// (SH/bible.ts: adults only, no school roles, a secret at stage 4…) before it saves, and names the one an edit breaks;
// the server checks every save again. #2475: a friend's bible (FriendBibleView) is shown and edited the same way, with
// their own fields (their growth over five ranks, their stance on each love interest) and none of his (stages,
// secrets, bond ranks). #2570: the protagonist's own bible (PlayerBibleView) is read and edited with the same fields
// and bar, with no spoiler gate (it is the player's own character) and no card; its rules are SH/player-bible.ts.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookLock, Eye, Heart, Info, PencilLine, Plus, RotateCcw, Save, Trash } from "lucide-react";
import { otomeErrorCode, useOtomeApi } from "../api";
import { Avatar, playerPortraitUrl } from "../components/Avatar";
import { RetryNotice } from "../components/RetryNotice";
import { useCharacterOptions } from "../hooks/use-engine-resources";
import { bibleQueryKey, patchCastMember, patchRun, runQueryKey, useRun } from "../hooks/use-run";
import { wardrobeQueryKey } from "../hooks/use-items";
import { accentOf } from "../lib/accent";
import type {
  ArcStageKey,
  Bible,
  BibleSecret,
  PlayerBible,
  RevealStage,
  RunCastMember,
  RunFriendView,
  RunLiView,
  RunView,
} from "../shared/api-types";
import {
  bibleProblem,
  MIN_AGE,
  MASK_TELLS_MAX,
  MASK_TELLS_MIN,
  SECRET_TELLS_MAX,
  SECRETS_MAX,
  SECRETS_MIN,
  type BibleProblem,
} from "../shared/bible";
import { intimacyOpen } from "../shared/content";
import { LAST_STAGE } from "../shared/arcs";
import { BOND_RANKS } from "../shared/bond";
import { FRIEND_MAX_LEVEL, friendAgeFits, isChildAge, type FriendBible, type FriendStance } from "../shared/friends";
import {
  PLAYER_AGE_MAX,
  PLAYER_BIBLE_LISTS,
  cleanPlayerBible,
  playerBibleProblem,
  type PlayerBibleList,
} from "../shared/player-bible";
import { ARCANA_NAME_KEYS } from "../components/TarotCard";
import { PlayerBibleEmpty } from "./CreatePlayerBible";
import { Switch, TextField } from "./setup/parts";

type FieldKind = "text" | "long" | "lines" | "number" | "choice";

interface FieldSpec {
  path: string;
  labelKey: string;
  /** The label's values, for a key that takes them. */
  labelValues?: Record<string, unknown>;
  kind: FieldKind;
  /** For "choice": each value with its label key. */
  options?: Readonly<Record<string, string>>;
}

const PRESENTATION_KEYS = {
  man: "ui.otomeForge.setup.bibleLookMan",
  woman: "ui.otomeForge.setup.bibleLookWoman",
  person: "ui.otomeForge.setup.bibleLookPerson",
} as const;

const CHEAT_KEYS = {
  steady: "ui.otomeForge.setup.bibleCheatSteady",
  nudge: "ui.otomeForge.setup.bibleCheatNudge",
  extra: "ui.otomeForge.setup.bibleCheatExtra",
  freeze: "ui.otomeForge.setup.bibleCheatFreeze",
  calculate: "ui.otomeForge.setup.bibleCheatCalculate",
} as const;

const STAGE_KEYS: Record<ArcStageKey, string> = {
  "1": "ui.otomeForge.setup.stageMask",
  "2": "ui.otomeForge.setup.stageCrack",
  "3": "ui.otomeForge.setup.stagePull",
  "4": "ui.otomeForge.setup.stageWound",
  "5": "ui.otomeForge.setup.stageReckoning",
  "6": "ui.otomeForge.setup.stageBond",
};

const SECTIONS: readonly { titleKey: string; fields: readonly FieldSpec[] }[] = [
  {
    titleKey: "ui.otomeForge.setup.bibleBasics",
    fields: [
      { path: "age", labelKey: "ui.otomeForge.setup.bibleAge", kind: "number" },
      { path: "pronouns.subject", labelKey: "ui.otomeForge.setup.pronounSubject", kind: "text" },
      { path: "pronouns.object", labelKey: "ui.otomeForge.setup.pronounObject", kind: "text" },
      { path: "pronouns.possessive", labelKey: "ui.otomeForge.setup.pronounPossessive", kind: "text" },
      { path: "birthday", labelKey: "ui.otomeForge.setup.bibleBirthday", kind: "text" },
      { path: "role", labelKey: "ui.otomeForge.setup.bibleRole", kind: "text" },
      { path: "publicFace", labelKey: "ui.otomeForge.setup.biblePublicFace", kind: "long" },
      { path: "archetype", labelKey: "ui.otomeForge.setup.bibleArchetype", kind: "text" },
      { path: "subversion", labelKey: "ui.otomeForge.setup.bibleSubversion", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleHeart",
    fields: [
      { path: "wound", labelKey: "ui.otomeForge.setup.bibleWound", kind: "long" },
      { path: "ghost", labelKey: "ui.otomeForge.setup.bibleGhost", kind: "long" },
      { path: "lie", labelKey: "ui.otomeForge.setup.bibleLie", kind: "long" },
      { path: "want", labelKey: "ui.otomeForge.setup.bibleWant", kind: "long" },
      { path: "need", labelKey: "ui.otomeForge.setup.bibleNeed", kind: "long" },
      { path: "fear", labelKey: "ui.otomeForge.setup.bibleFear", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleMask",
    fields: [
      { path: "mask.presents", labelKey: "ui.otomeForge.setup.bibleMaskPresents", kind: "long" },
      { path: "mask.tells", labelKey: "ui.otomeForge.setup.bibleMaskTells", kind: "lines" },
      { path: "trueSelf.is", labelKey: "ui.otomeForge.setup.bibleTrueSelf", kind: "long" },
      { path: "trueSelf.showsWhen", labelKey: "ui.otomeForge.setup.bibleShowsWhen", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleCharacter",
    fields: [
      { path: "flaws", labelKey: "ui.otomeForge.setup.bibleFlaws", kind: "lines" },
      { path: "virtues", labelKey: "ui.otomeForge.setup.bibleVirtues", kind: "lines" },
      { path: "contradictions", labelKey: "ui.otomeForge.setup.bibleContradictions", kind: "lines" },
      { path: "moralCode", labelKey: "ui.otomeForge.setup.bibleMoralCode", kind: "long" },
      { path: "redLines", labelKey: "ui.otomeForge.setup.bibleRedLines", kind: "lines" },
      { path: "darkness.kinds", labelKey: "ui.otomeForge.setup.bibleDarkness", kind: "lines" },
      { path: "likes", labelKey: "ui.otomeForge.setup.bibleLikes", kind: "lines" },
      { path: "dislikes", labelKey: "ui.otomeForge.setup.bibleDislikes", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleVoice",
    fields: [
      { path: "voice.register", labelKey: "ui.otomeForge.setup.bibleRegister", kind: "long" },
      { path: "voice.tics", labelKey: "ui.otomeForge.setup.bibleTics", kind: "lines" },
      { path: "voice.never", labelKey: "ui.otomeForge.setup.bibleNever", kind: "lines" },
      { path: "voice.careLanguage", labelKey: "ui.otomeForge.setup.bibleCare", kind: "long" },
      { path: "voice.angerStyle", labelKey: "ui.otomeForge.setup.bibleAnger", kind: "long" },
      { path: "voice.jealousyStyle", labelKey: "ui.otomeForge.setup.bibleJealousy", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleLook",
    fields: [
      { path: "look.identityLine", labelKey: "ui.otomeForge.setup.bibleIdentityLine", kind: "long" },
      { path: "look.outfitLine", labelKey: "ui.otomeForge.setup.bibleOutfitLine", kind: "long" },
      {
        path: "look.presentation",
        labelKey: "ui.otomeForge.setup.biblePresentation",
        kind: "choice",
        options: PRESENTATION_KEYS,
      },
      { path: "play.style", labelKey: "ui.otomeForge.setup.biblePlayStyle", kind: "text" },
      { path: "play.cheat", labelKey: "ui.otomeForge.setup.bibleCheat", kind: "choice", options: CHEAT_KEYS },
    ],
  },
];

/** His tastes in sex and intimacy (#1936): shown and edited only in a story with NSFW Heat that has the block. */
const INTIMACY_SECTION = {
  titleKey: "ui.otomeForge.setup.bibleIntimacy",
  fields: [
    { path: "intimacy.preferences", labelKey: "ui.otomeForge.setup.bibleIntimacyPreferences", kind: "lines" },
    { path: "intimacy.attractions", labelKey: "ui.otomeForge.setup.bibleIntimacyAttractions", kind: "lines" },
  ],
} as const satisfies { titleKey: string; fields: readonly FieldSpec[] };

const STANCE_KEYS: Record<FriendStance, string> = {
  ships: "ui.otomeForge.setup.friendStanceShips",
  supports: "ui.otomeForge.setup.friendStanceSupports",
  wary: "ui.otomeForge.setup.friendStanceWary",
  against: "ui.otomeForge.setup.friendStanceAgainst",
};

/** #2475: a friend's bible (C/shared/friends.ts FriendBible); their stance on each love interest is listed after. */
const FRIEND_SECTIONS: readonly { titleKey: string; fields: readonly FieldSpec[] }[] = [
  {
    titleKey: "ui.otomeForge.setup.bibleBasics",
    fields: [
      { path: "age", labelKey: "ui.otomeForge.setup.bibleAge", kind: "number" },
      { path: "role", labelKey: "ui.otomeForge.setup.bibleRole", kind: "text" },
      { path: "howWeMet", labelKey: "ui.otomeForge.setup.friendHowWeMet", kind: "long" },
      { path: "publicFace", labelKey: "ui.otomeForge.setup.biblePublicFace", kind: "long" },
      { path: "personality", labelKey: "ui.otomeForge.setup.friendPersonality", kind: "long" },
      { path: "arcana", labelKey: "ui.otomeForge.setup.friendArcana", kind: "choice", options: ARCANA_NAME_KEYS },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleHeart",
    fields: [
      { path: "wound", labelKey: "ui.otomeForge.setup.bibleWound", kind: "long" },
      { path: "want", labelKey: "ui.otomeForge.setup.bibleWant", kind: "long" },
      { path: "need", labelKey: "ui.otomeForge.setup.bibleNeed", kind: "long" },
      { path: "fear", labelKey: "ui.otomeForge.setup.bibleFear", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleCharacter",
    fields: [
      { path: "flaws", labelKey: "ui.otomeForge.setup.bibleFlaws", kind: "lines" },
      { path: "virtues", labelKey: "ui.otomeForge.setup.bibleVirtues", kind: "lines" },
      { path: "likes", labelKey: "ui.otomeForge.setup.bibleLikes", kind: "lines" },
      { path: "dislikes", labelKey: "ui.otomeForge.setup.bibleDislikes", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleVoice",
    fields: [
      { path: "voice.register", labelKey: "ui.otomeForge.setup.bibleRegister", kind: "long" },
      { path: "voice.tics", labelKey: "ui.otomeForge.setup.bibleTics", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.friendGrowth",
    fields: (["1", "2", "3", "4", "5"] as const).map((level) => ({
      path: `growth.${level}`,
      labelKey: "ui.otomeForge.friends.rank",
      labelValues: { level, max: FRIEND_MAX_LEVEL },
      kind: "long" as const,
    })),
  },
  {
    titleKey: "ui.otomeForge.setup.bibleLook",
    fields: [
      { path: "look.identityLine", labelKey: "ui.otomeForge.setup.bibleIdentityLine", kind: "long" },
      { path: "look.outfitLine", labelKey: "ui.otomeForge.setup.bibleOutfitLine", kind: "long" },
      {
        path: "look.presentation",
        labelKey: "ui.otomeForge.setup.biblePresentation",
        kind: "choice",
        options: PRESENTATION_KEYS,
      },
    ],
  },
];

/** Why a bible cannot be saved, one message per rule (literal keys). */
const PROBLEM_KEYS: Record<BibleProblem, string> = {
  age: "ui.otomeForge.setup.bibleAdult",
  pronouns: "ui.otomeForge.setup.bibleNeedPronouns",
  birthday: "ui.otomeForge.setup.bibleNeedBirthday",
  role: "ui.otomeForge.setup.bibleNoSchoolRole",
  maskTells: "ui.otomeForge.setup.bibleNeedMaskTells",
  secrets: "ui.otomeForge.setup.bibleNeedSecrets",
  secretTells: "ui.otomeForge.setup.bibleSecretTellsMax",
  woundSecret: "ui.otomeForge.setup.bibleNeedWoundSecret",
  alternateForm: "ui.otomeForge.setup.bibleNeedAlternateForm",
};
const PROBLEM_VALUES = {
  min: MASK_TELLS_MIN,
  max: MASK_TELLS_MAX,
  secretsMin: SECRETS_MIN,
  secretsMax: SECRETS_MAX,
  tellsMax: SECRET_TELLS_MAX,
};

type Json = Record<string, unknown>;

function getAt(value: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (current, key) => (current && typeof current === "object" ? (current as Json)[key] : undefined),
      value,
    );
}

function setAt<T>(value: T, path: string, next: unknown): T {
  const [key, ...rest] = path.split(".");
  const record = (value && typeof value === "object" ? value : {}) as Json;
  return { ...record, [key!]: rest.length ? setAt(record[key!], rest.join("."), next) : next } as T;
}

const toLines = (value: unknown) => (Array.isArray(value) ? value.join("\n") : "");
const fromLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function ReadValue({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="of-bible-list">
        {value.map((item, index) => (
          <li key={index}>{String(item)}</li>
        ))}
      </ul>
    ) : (
      <span className="of-faint">—</span>
    );
  }
  const text = value === undefined || value === null ? "" : String(value);
  return text ? <span>{text}</span> : <span className="of-faint">—</span>;
}

function Field<T>({
  spec,
  bible,
  editing,
  onChange,
}: {
  spec: FieldSpec;
  bible: T;
  editing: boolean;
  onChange: (bible: T) => void;
}) {
  const { t } = useTranslation();
  const value = getAt(bible, spec.path);
  const label = t(spec.labelKey, spec.labelValues ?? {});
  if (!editing) {
    return (
      <div className="of-bible-row">
        <dt>{label}</dt>
        <dd>
          <ReadValue
            value={
              spec.kind === "choice" && spec.options && typeof value === "string"
                ? t(spec.options[value] ?? value)
                : value
            }
          />
        </dd>
      </div>
    );
  }
  if (spec.kind === "choice" && spec.options) {
    return (
      <div className="of-field">
        <label className="of-label" htmlFor={`${spec.path}-select`}>
          {label}
        </label>
        <select
          id={`${spec.path}-select`}
          className="of-input of-select"
          value={String(value ?? "")}
          onChange={(event) => onChange(setAt(bible, spec.path, event.target.value))}
        >
          {Object.entries(spec.options).map(([option, key]) => (
            <option key={option} value={option}>
              {t(key)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (spec.kind === "number") {
    return (
      <TextField
        label={label}
        type="number"
        min={18}
        value={String(value ?? "")}
        onChange={(text) => onChange(setAt(bible, spec.path, text === "" ? 0 : Number(text)))}
      />
    );
  }
  return (
    <TextField
      label={label}
      rows={spec.kind === "text" ? undefined : spec.kind === "lines" ? 4 : 3}
      hint={spec.kind === "lines" ? t("ui.otomeForge.setup.bibleOnePerLine") : undefined}
      value={spec.kind === "lines" ? toLines(value) : String(value ?? "")}
      onChange={(text) => onChange(setAt(bible, spec.path, spec.kind === "lines" ? text.split("\n") : text))}
    />
  );
}

/** Lines are kept as typed while editing (blank lines included) and trimmed when saved. */
function trimLines<T>(value: T, sections: readonly { fields: readonly FieldSpec[] }[]): T {
  let next = value;
  for (const section of sections) {
    for (const spec of section.fields) {
      if (spec.kind === "lines") next = setAt(next, spec.path, fromLines(toLines(getAt(next, spec.path))));
    }
  }
  return next;
}

function cleanLines(bible: Bible): Bible {
  const next = trimLines(bible, bible.intimacy ? [...SECTIONS, INTIMACY_SECTION] : SECTIONS);
  const alternateForm = next.alternateForm
    ? {
        name: next.alternateForm.name.trim(),
        visualDescription: next.alternateForm.visualDescription.trim(),
        keepLikeness: next.alternateForm.keepLikeness,
      }
    : undefined;
  const { alternateForm: _oldAlt, ...rest } = next;
  return {
    ...rest,
    secrets: next.secrets.map((secret) => ({ ...secret, tells: fromLines(toLines(secret.tells)) })),
    ...(alternateForm ? { alternateForm } : {}),
  };
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="of-details of-glass" open>
      <summary className="of-summary">{title}</summary>
      <div className="of-details-body">{children}</div>
    </details>
  );
}

/**
 * The spoiler gate, then the bible loading or failed to load; nothing once it has loaded. `textKey` says what the bible
 * holds (a friend's has no secrets).
 */
function SpoilerGate({
  revealed,
  query,
  onReveal,
  textKey = "ui.otomeForge.setup.bibleSpoilerText",
}: {
  revealed: boolean;
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  onReveal: () => void;
  textKey?: string;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  if (!revealed) {
    return (
      <section className="of-section of-glass of-spoiler">
        <BookLock size={26} strokeWidth={1.6} aria-hidden="true" />
        <p className="of-body">{t(textKey)}</p>
        <button type="button" className="of-button of-button--primary" onClick={onReveal}>
          <Eye size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.setup.bibleShowSpoilers")}
        </button>
      </section>
    );
  }
  if (query.isPending) {
    return (
      <div className="of-center" role="status">
        <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
        <p className="of-body">{t("ui.otomeForge.common.loading")}</p>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="of-panel of-panel--center of-card of-glass" role="alert">
        <p className="of-error">{otome.errorMessage(query.error)}</p>
        <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void query.refetch()}>
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.common.retry")}
        </button>
      </div>
    );
  }
  return null;
}

/** A card's canon wins over the bible. */
function CanonNotice() {
  const { t } = useTranslation();
  return (
    <p className="of-notice">
      <Info size={15} strokeWidth={2} aria-hidden="true" />
      <span>
        <strong>{t("ui.otomeForge.setup.bibleCanonTitle")}</strong> {t("ui.otomeForge.setup.bibleCanonText")}
      </span>
    </p>
  );
}

/**
 * Edit, or Cancel and Save while editing, with the hint and the save's status. Each replaces the other, so the focus
 * goes to the bar's new first button, not to the page.
 */
function EditBar({
  editing,
  busy,
  status,
  onEdit,
  onCancel,
  onSave,
  editHintKey = "ui.otomeForge.setup.bibleEditHint",
}: {
  editing: boolean;
  busy: boolean;
  status: { error: boolean; text: string } | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  /** What an edit must keep, said while editing; a love interest's rules unless given. */
  editHintKey?: string;
}) {
  const { t } = useTranslation();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const was = useRef(editing);
  useEffect(() => {
    if (was.current === editing) return;
    was.current = editing;
    toolbarRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [editing]);
  return (
    <>
      <div ref={toolbarRef} className="of-bible-toolbar">
        {editing ? (
          <>
            <button type="button" className="of-button of-button--quiet of-glass of-button--small" onClick={onCancel}>
              {t("ui.otomeForge.setup.bibleCancel")}
            </button>
            <button
              type="button"
              className="of-button of-button--primary of-button--small"
              aria-disabled={busy}
              onClick={onSave}
            >
              <Save size={15} strokeWidth={2} aria-hidden="true" />
              {busy ? t("ui.otomeForge.setup.bibleSaving") : t("ui.otomeForge.setup.bibleSave")}
            </button>
          </>
        ) : (
          <button type="button" className="of-button of-button--quiet of-glass of-button--small" onClick={onEdit}>
            <PencilLine size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.setup.bibleEdit")}
          </button>
        )}
      </div>
      {editing ? <p className="of-hint">{t(editHintKey)}</p> : null}
      <div className="of-live" role="status" aria-live="polite">
        {status ? <p className={status.error ? "of-notice of-notice--error" : "of-notice"}>{status.text}</p> : null}
      </div>
    </>
  );
}

interface BibleViewProps {
  runKey: string;
  li: RunLiView;
  lis: RunLiView[];
}

/** The character card a love interest or (#2475) friend is linked to; a card someone else in `cast` has is disabled. */
function CardLink({ runKey, li, cast }: { runKey: string; li: RunCastMember; cast: readonly RunCastMember[] }) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const characters = useCharacterOptions();
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const saved = li.cardId ?? "";
  const value = draft ?? saved;
  const missing = !!value && !characters.items.some((card) => card.id === value);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await characters.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  const save = async () => {
    if (busy || value === saved) return;
    setBusy(true);
    setStatus(null);
    try {
      const { cardId } = await otome.post<{ cardId: string | null }>(
        `/runs/${encodeURIComponent(runKey)}/lis/${encodeURIComponent(li.id)}/card`,
        { cardId: value || null },
      );
      patchCastMember(queryClient, runKey, li.id, () => ({ cardId: cardId ?? undefined }));
      setDraft(null);
      setStatus({ error: false, text: t("ui.otomeForge.setup.cardLinkSaved") });
    } catch (failure) {
      setStatus({ error: true, text: otome.errorMessage(failure, "ui.otomeForge.setup.cardLinkFailed") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="of-section of-glass"
      aria-label={t("ui.otomeForge.setup.cardLink")}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="of-field">
        <label className="of-label" htmlFor={id}>
          {t("ui.otomeForge.setup.cardLink")}
        </label>
        <p id={`${id}-hint`} className="of-hint">
          {t("ui.otomeForge.setup.cardLinkHint")}
        </p>
        <select
          id={id}
          className="of-input of-select"
          value={value}
          disabled={busy || characters.isLoading}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setDraft(event.target.value);
            setStatus(null);
          }}
        >
          <option value="">{t("ui.otomeForge.setup.cardLinkNone")}</option>
          {missing ? <option value={value}>{t("ui.otomeForge.setup.cardLinkMissing")}</option> : null}
          {characters.items.map((card) => (
            <option
              key={card.id}
              value={card.id}
              disabled={cast.some((other) => other.id !== li.id && other.cardId === card.id)}
            >
              {card.title ? t("ui.otomeForge.common.nameWithTitle", { name: card.name, title: card.title }) : card.name}
            </option>
          ))}
        </select>
      </div>
      {characters.isError ? (
        <RetryNotice
          message={t("ui.otomeForge.setup.cardsFailed")}
          onRetry={() => void refresh()}
          retrying={refreshing}
        />
      ) : null}
      <div className="of-actions">
        <button
          type="submit"
          className="of-button of-button--primary of-button--small"
          aria-disabled={busy || value === saved}
        >
          {t(busy ? "ui.otomeForge.settings.saving" : "ui.otomeForge.setup.cardLinkSave")}
        </button>
        <button
          type="button"
          className="of-button of-button--text"
          aria-disabled={refreshing}
          onClick={() => void refresh()}
        >
          <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
          {t("ui.otomeForge.setup.cardLinkRefresh")}
        </button>
      </div>
      {status ? (
        <p className={status.error ? "of-error" : "of-hint"} role={status.error ? "alert" : "status"}>
          {status.text}
        </p>
      ) : null}
    </form>
  );
}

export function BibleView({ runKey, li, lis }: BibleViewProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const run = useRun(runKey);
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState<Bible | null>(null);
  const [lastAltForm, setLastAltForm] = useState<Bible["alternateForm"]>(undefined);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const path = `/runs/${encodeURIComponent(runKey)}/lis/${encodeURIComponent(li.id)}/bible`;
  const queryKey = bibleQueryKey(runKey, li.id);
  const bible = useQuery({
    queryKey,
    enabled: revealed,
    queryFn: async () => (await otome.get<{ bible: Bible | null }>(path, { spoilers: 1 })).bible,
  });
  const accent = accentOf(li);
  const editing = draft !== null;
  const shown = draft ?? bible.data ?? null;
  // An SFW story never shows the block; a save there keeps one written before Heat was lowered (the server's rule).
  const sections =
    shown?.intimacy && run.data && intimacyOpen(run.data.world.content) ? [...SECTIONS, INTIMACY_SECTION] : SECTIONS;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const save = async () => {
    if (!draft || busy) return;
    const bibleToSave = cleanLines(draft);
    const problem = bibleProblem(bibleToSave);
    if (problem) {
      setStatus({ error: true, text: t(PROBLEM_KEYS[problem], PROBLEM_VALUES) });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const saved = await otome.post<{ bible: Bible }>(path, { bible: bibleToSave });
      queryClient.setQueryData(queryKey, saved.bible);
      // The cast's "Add intimacy preferences" follows whether the block is there, and the Wardrobe tracks alternate forms.
      void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
      void queryClient.invalidateQueries({ queryKey: wardrobeQueryKey(runKey) });
      setDraft(null);
      setLastAltForm(undefined);
      setStatus({ error: false, text: t("ui.otomeForge.setup.bibleSaved") });
    } catch (failure) {
      // A rule the editor does not check (a field too long, too many entries in a list) is the bible's, not a retry's.
      setStatus({
        error: true,
        text:
          otomeErrorCode(failure) === "bad-request"
            ? t("ui.otomeForge.setup.bibleInvalid")
            : otome.errorMessage(failure, "ui.otomeForge.setup.bibleSaveFailed"),
      });
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: string) => lis.find((other) => other.id === id)?.name ?? id;
  const updateSecret = (index: number, secret: BibleSecret) =>
    draft && setDraft({ ...draft, secrets: draft.secrets.map((other, at) => (at === index ? secret : other)) });

  return (
    <div className="of-page" style={{ ["--of-li-accent" as string]: accent }}>
      <div className="of-page-head">
        <Avatar name={li.name} url={li.portrait} accent={accent} size={72} className="of-avatar--hero" />
        <h1 ref={headingRef} className="of-title" tabIndex={-1}>
          {t("ui.otomeForge.setup.bibleTitle", { name: li.name })}
        </h1>
      </div>
      <CardLink key={li.id} runKey={runKey} li={li} cast={[...lis, ...(run.data?.friends ?? [])]} />
      {!revealed || bible.isPending || bible.isError ? (
        <SpoilerGate
          revealed={revealed}
          query={bible}
          onReveal={() => {
            // The button leaves with the gate; the heading (which stays) keeps the focus.
            setRevealed(true);
            headingRef.current?.focus({ preventScroll: true });
          }}
        />
      ) : !shown ? (
        <p className="of-notice">{t("ui.otomeForge.setup.bibleNotYet")}</p>
      ) : (
        <>
          {li.source === "card" ? <CanonNotice /> : null}
          <EditBar
            editing={editing}
            busy={busy}
            status={status}
            onEdit={() => {
              setDraft(shown);
              setLastAltForm(undefined);
              setStatus(null);
            }}
            onCancel={() => {
              setDraft(null);
              setLastAltForm(undefined);
              setStatus(null);
            }}
            onSave={() => void save()}
          />

          {sections.map((section) => (
            <Block key={section.titleKey} title={t(section.titleKey)}>
              {section === INTIMACY_SECTION ? (
                <p className="of-hint">{t("ui.otomeForge.setup.bibleIntimacyHint")}</p>
              ) : null}
              {editing ? (
                section.fields.map((spec) => (
                  <Field key={spec.path} spec={spec} bible={shown} editing onChange={setDraft} />
                ))
              ) : (
                <dl className="of-bible-fields">
                  {section.fields.map((spec) => (
                    <Field key={spec.path} spec={spec} bible={shown} editing={false} onChange={setDraft} />
                  ))}
                </dl>
              )}
            </Block>
          ))}

          <Block title={t("ui.otomeForge.setup.bibleAlternateForm")}>
            {editing ? (
              <>
                <Switch
                  label={t("ui.otomeForge.setup.bibleAlternateFormToggle")}
                  hint={t("ui.otomeForge.setup.bibleAlternateFormToggleHint")}
                  checked={!!shown.alternateForm}
                  onChange={(enabled) => {
                    if (!draft) return;
                    if (enabled) {
                      setDraft({
                        ...draft,
                        alternateForm: lastAltForm ?? { name: "", visualDescription: "", keepLikeness: true },
                      });
                    } else {
                      if (draft.alternateForm) setLastAltForm(draft.alternateForm);
                      const { alternateForm: _removed, ...rest } = draft;
                      setDraft(rest);
                    }
                  }}
                />
                {shown.alternateForm ? (
                  <>
                    <TextField
                      label={t("ui.otomeForge.setup.bibleAlternateFormName")}
                      value={shown.alternateForm.name}
                      onChange={(name) =>
                        draft &&
                        draft.alternateForm &&
                        setDraft({ ...draft, alternateForm: { ...draft.alternateForm, name } })
                      }
                    />
                    <TextField
                      label={t("ui.otomeForge.setup.bibleAlternateFormDescription")}
                      hint={t("ui.otomeForge.setup.bibleAlternateFormDescriptionHint")}
                      rows={3}
                      value={shown.alternateForm.visualDescription}
                      onChange={(visualDescription) =>
                        draft &&
                        draft.alternateForm &&
                        setDraft({ ...draft, alternateForm: { ...draft.alternateForm, visualDescription } })
                      }
                    />
                    <Switch
                      label={t("ui.otomeForge.setup.bibleAlternateFormKeepLikeness")}
                      hint={t("ui.otomeForge.setup.bibleAlternateFormKeepLikenessHint")}
                      checked={shown.alternateForm.keepLikeness}
                      onChange={(keepLikeness) =>
                        draft &&
                        draft.alternateForm &&
                        setDraft({ ...draft, alternateForm: { ...draft.alternateForm, keepLikeness } })
                      }
                    />
                  </>
                ) : null}
              </>
            ) : shown.alternateForm ? (
              <dl className="of-bible-fields">
                <div className="of-bible-row">
                  <dt>{t("ui.otomeForge.setup.bibleAlternateFormName")}</dt>
                  <dd>
                    <ReadValue value={shown.alternateForm.name} />
                  </dd>
                </div>
                <div className="of-bible-row">
                  <dt>{t("ui.otomeForge.setup.bibleAlternateFormDescription")}</dt>
                  <dd>
                    <ReadValue value={shown.alternateForm.visualDescription} />
                  </dd>
                </div>
                <div className="of-bible-row">
                  <dt>{t("ui.otomeForge.setup.bibleAlternateFormKeepLikeness")}</dt>
                  <dd>
                    <ReadValue
                      value={t(
                        shown.alternateForm.keepLikeness
                          ? "ui.otomeForge.setup.bibleAlternateFormKeepLikenessYes"
                          : "ui.otomeForge.setup.bibleAlternateFormKeepLikenessNo",
                      )}
                    />
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="of-hint">{t("ui.otomeForge.setup.bibleAlternateFormNone")}</p>
            )}
          </Block>

          <Block title={t("ui.otomeForge.setup.bibleSecrets")}>
            {shown.secrets.map((secret, index) =>
              editing ? (
                <div key={secret.id} className="of-bible-secret">
                  <TextField
                    label={t("ui.otomeForge.setup.bibleSecretTruth", { number: index + 1 })}
                    rows={3}
                    value={secret.truth}
                    onChange={(truth) => updateSecret(index, { ...secret, truth })}
                  />
                  <TextField
                    label={t("ui.otomeForge.setup.bibleSecretTells")}
                    hint={t("ui.otomeForge.setup.bibleOnePerLine")}
                    rows={3}
                    value={toLines(secret.tells)}
                    onChange={(text) => updateSecret(index, { ...secret, tells: text.split("\n") })}
                  />
                  <div className="of-select-row">
                    <label className="of-label" htmlFor={`${secret.id}-stage`}>
                      {t("ui.otomeForge.setup.bibleSecretStage")}
                    </label>
                    <select
                      id={`${secret.id}-stage`}
                      className="of-input of-select"
                      value={secret.revealAt.stage}
                      onChange={(event) =>
                        updateSecret(index, {
                          ...secret,
                          revealAt: { stage: Number(event.target.value) as RevealStage },
                        })
                      }
                    >
                      {([2, 3, 4, 5, 6] as const).map((stage) => (
                        <option key={stage} value={stage}>
                          {t("ui.otomeForge.setup.stageNumbered", {
                            number: stage,
                            name: t(STAGE_KEYS[String(stage) as ArcStageKey]),
                          })}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="of-icon-button of-glass"
                      aria-label={t("ui.otomeForge.setup.bibleSecretRemove", { number: index + 1 })}
                      title={t("ui.otomeForge.setup.bibleSecretRemove", { number: index + 1 })}
                      onClick={() =>
                        draft && setDraft({ ...draft, secrets: draft.secrets.filter((_, at) => at !== index) })
                      }
                    >
                      <Trash size={15} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <dl key={secret.id} className="of-bible-fields of-bible-secret">
                  <div className="of-bible-row">
                    <dt>
                      {t("ui.otomeForge.setup.stageNumbered", {
                        number: secret.revealAt.stage,
                        name: t(STAGE_KEYS[String(secret.revealAt.stage) as ArcStageKey]),
                      })}
                    </dt>
                    <dd>{secret.truth}</dd>
                  </div>
                  <div className="of-bible-row">
                    <dt>{t("ui.otomeForge.setup.bibleSecretTells")}</dt>
                    <dd>
                      <ReadValue value={secret.tells} />
                    </dd>
                  </div>
                </dl>
              ),
            )}
            {editing && shown.secrets.length < SECRETS_MAX ? (
              <button
                type="button"
                className="of-button of-button--quiet of-glass of-button--small"
                onClick={() =>
                  draft &&
                  setDraft({
                    ...draft,
                    secrets: [
                      ...draft.secrets,
                      { id: `secret-${Date.now().toString(36)}`, truth: "", tells: [], revealAt: { stage: 4 } },
                    ],
                  })
                }
              >
                <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
                {t("ui.otomeForge.setup.bibleSecretAdd")}
              </button>
            ) : null}
          </Block>

          <Block title={t("ui.otomeForge.setup.bibleArc")}>
            {(["1", "2", "3", "4", "5", "6"] as const).map((stage) => {
              const title = t("ui.otomeForge.setup.stageNumbered", { number: stage, name: t(STAGE_KEYS[stage]) });
              const step = shown.arc[stage] ?? {};
              return editing ? (
                <fieldset key={stage} className="of-fieldset of-bible-stage">
                  <legend className="of-legend of-legend--small">{title}</legend>
                  <TextField
                    label={t("ui.otomeForge.setup.bibleWantsFromHer")}
                    rows={2}
                    value={step.wantsFromHer ?? ""}
                    onChange={(wantsFromHer) => setDraft(setAt(shown, `arc.${stage}.wantsFromHer`, wantsFromHer))}
                  />
                  <TextField
                    label={t("ui.otomeForge.setup.bibleSeed")}
                    rows={2}
                    value={step.seed ?? ""}
                    onChange={(seed) => setDraft(setAt(shown, `arc.${stage}.seed`, seed))}
                  />
                </fieldset>
              ) : (
                <dl key={stage} className="of-bible-fields">
                  <div className="of-bible-row">
                    <dt>{title}</dt>
                    <dd>
                      <ReadValue value={[step.wantsFromHer, step.seed].filter(Boolean)} />
                    </dd>
                  </div>
                </dl>
              );
            })}
          </Block>

          {/* Past the finale the arc goes on in the bond ranks (C/shared/bond.ts): each rank's truth, written
              in one call when rank 11's story first opens (S/bond.ts fillBondReveals). Shown, never edited here: an
              edit carries them through as they are. */}
          {li.stage >= LAST_STAGE ? (
            <Block title={t("ui.otomeForge.setup.bibleBondRanks")}>
              {shown.bond?.length ? null : (
                <p className="of-hint">{t("ui.otomeForge.setup.bibleBondRanksLater", { name: li.name })}</p>
              )}
              <dl className="of-bible-fields">
                {BOND_RANKS.map((rank) => (
                  <div key={rank.level} className="of-bible-row">
                    <dt>{t("ui.otomeForge.setup.bibleBondRank", { level: rank.level, name: rank.name })}</dt>
                    <dd>
                      <ReadValue value={shown.bond?.find((entry) => entry.level === rank.level)?.truth} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Block>
          ) : null}

          {Object.keys(shown.web).length ? (
            <Block title={t("ui.otomeForge.setup.bibleWeb")}>
              {Object.entries(shown.web).map(([other, row]) => (
                <fieldset key={other} className="of-fieldset of-bible-stage">
                  <legend className="of-legend of-legend--small">{nameOf(other)}</legend>
                  {(["history", "stance", "debt", "secret"] as const).map((key) =>
                    editing ? (
                      <TextField
                        key={key}
                        label={t(WEB_KEYS[key])}
                        rows={key === "stance" ? undefined : 2}
                        value={row[key] ?? ""}
                        onChange={(text) => setDraft(setAt(shown, `web.${other}.${key}`, text))}
                      />
                    ) : (
                      <dl key={key} className="of-bible-fields">
                        <div className="of-bible-row">
                          <dt>{t(WEB_KEYS[key])}</dt>
                          <dd>
                            <ReadValue value={row[key]} />
                          </dd>
                        </div>
                      </dl>
                    ),
                  )}
                </fieldset>
              ))}
            </Block>
          ) : null}
        </>
      )}
    </div>
  );
}

const WEB_KEYS = {
  history: "ui.otomeForge.setup.bibleWebHistory",
  stance: "ui.otomeForge.setup.bibleWebStance",
  debt: "ui.otomeForge.setup.bibleWebDebt",
  secret: "ui.otomeForge.setup.bibleWebSecret",
} as const;

/**
 * #2475: a friend's bible, behind the same gate and edited the same way (POST /runs/:run/friends/:li/bible): who they
 * are, their growth over five ranks, their look, and their stance on each love interest they have one on. Nothing a love
 * interest alone has (stages, secrets, bond ranks) is here.
 */
export function FriendBibleView({
  runKey,
  friend,
  lis,
  friends,
}: {
  runKey: string;
  friend: RunFriendView;
  lis: readonly RunLiView[];
  friends: readonly RunFriendView[];
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState<FriendBible | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const path = `/runs/${encodeURIComponent(runKey)}/friends/${encodeURIComponent(friend.id)}/bible`;
  const queryKey = bibleQueryKey(runKey, friend.id);
  const bible = useQuery({
    queryKey,
    enabled: revealed,
    queryFn: async () => (await otome.get<{ bible: FriendBible }>(path, { spoilers: 1 })).bible,
  });
  const accent = accentOf(friend);
  const editing = draft !== null;
  const shown = draft ?? bible.data ?? null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nameOf = (id: string) => lis.find((li) => li.id === id)?.name ?? id;
  // How they feel about her love life, then about her and each love interest they have a stance on.
  const loveSection = (friendBible: FriendBible) => ({
    titleKey: "ui.otomeForge.setup.friendOnLove",
    fields: [
      { path: "onHer", labelKey: "ui.otomeForge.setup.friendOnHer", kind: "long" as const },
      ...Object.keys(friendBible.onLis).flatMap((id): FieldSpec[] => [
        {
          path: `onLis.${id}.stance`,
          labelKey: "ui.otomeForge.setup.friendStanceOn",
          labelValues: { name: nameOf(id) },
          kind: "choice",
          options: STANCE_KEYS,
        },
        {
          path: `onLis.${id}.why`,
          labelKey: "ui.otomeForge.setup.friendStanceWhy",
          labelValues: { name: nameOf(id) },
          kind: "long",
        },
      ]),
    ],
  });

  const save = async () => {
    if (!draft || busy) return;
    const bibleToSave = trimLines(draft, FRIEND_SECTIONS);
    // The server's rules: a whole number that never crosses 18 (#3150), and never the Lovers for a child friend.
    const age = bible.data?.age ?? bibleToSave.age;
    const problem = !friendAgeFits(age, bibleToSave.age)
      ? t(isChildAge(age) ? "ui.otomeForge.setup.friendChild" : "ui.otomeForge.setup.friendAdult")
      : isChildAge(age) && bibleToSave.arcana === "lovers"
        ? t("ui.otomeForge.setup.friendChildLovers")
        : "";
    if (problem) {
      setStatus({ error: true, text: problem });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const saved = await otome.post<{ bible: FriendBible }>(path, { bible: bibleToSave });
      queryClient.setQueryData(queryKey, saved.bible);
      // Their look and the line Story shows about them follow the edit.
      void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
      setDraft(null);
      setStatus({ error: false, text: t("ui.otomeForge.setup.bibleSaved") });
    } catch (failure) {
      setStatus({
        error: true,
        text:
          otomeErrorCode(failure) === "bad-request"
            ? t("ui.otomeForge.setup.bibleInvalid")
            : otome.errorMessage(failure, "ui.otomeForge.setup.bibleSaveFailed"),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="of-page" style={{ ["--of-li-accent" as string]: accent }}>
      <div className="of-page-head">
        <Avatar name={friend.name} url={friend.portrait} accent={accent} size={72} className="of-avatar--hero" />
        <h1 ref={headingRef} className="of-title" tabIndex={-1}>
          {t("ui.otomeForge.setup.bibleTitle", { name: friend.name })}
        </h1>
        <p className="of-hint">
          {t("ui.otomeForge.setup.castFriend", {
            pronouns: `${friend.pronouns.subject}/${friend.pronouns.object}`,
          })}
        </p>
      </div>
      <CardLink key={friend.id} runKey={runKey} li={friend} cast={[...lis, ...friends]} />
      {!revealed || bible.isPending || bible.isError || !shown ? (
        <SpoilerGate
          revealed={revealed}
          query={bible}
          textKey="ui.otomeForge.setup.friendSpoilerText"
          onReveal={() => {
            setRevealed(true);
            headingRef.current?.focus({ preventScroll: true });
          }}
        />
      ) : (
        <>
          {friend.source === "card" ? <CanonNotice /> : null}
          <EditBar
            editing={editing}
            busy={busy}
            status={status}
            onEdit={() => {
              setDraft(shown);
              setStatus(null);
            }}
            onCancel={() => {
              setDraft(null);
              setStatus(null);
            }}
            onSave={() => void save()}
          />
          {[...FRIEND_SECTIONS, loveSection(shown)].map((section) => (
            <Block key={section.titleKey} title={t(section.titleKey)}>
              {editing ? (
                section.fields.map((spec) => (
                  <Field key={spec.path} spec={spec} bible={shown} editing onChange={setDraft} />
                ))
              ) : (
                <dl className="of-bible-fields">
                  {section.fields.map((spec) => (
                    <Field key={spec.path} spec={spec} bible={shown} editing={false} onChange={setDraft} />
                  ))}
                </dl>
              )}
            </Block>
          ))}
        </>
      )}
    </div>
  );
}

/** #2570: the protagonist's own bible (C/shared/api-types.ts PlayerBible); its intimacy section follows under NSFW Heat. */
const PLAYER_SECTIONS: readonly { titleKey: string; fields: readonly FieldSpec[] }[] = [
  {
    titleKey: "ui.otomeForge.setup.playerBibleBasics",
    fields: [
      { path: "age", labelKey: "ui.otomeForge.setup.bibleAge", kind: "number" },
      { path: "description", labelKey: "ui.otomeForge.setup.playerBibleDescription", kind: "long" },
      { path: "appearance", labelKey: "ui.otomeForge.mcQuiz.sheetAppearance", kind: "long" },
      { path: "personality", labelKey: "ui.otomeForge.setup.friendPersonality", kind: "long" },
      { path: "temperament", labelKey: "ui.otomeForge.setup.playerBibleTemperament", kind: "lines" },
      { path: "goal", labelKey: "ui.otomeForge.setup.goalLabel", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.playerBiblePast",
    fields: [
      { path: "backstory", labelKey: "ui.otomeForge.mcQuiz.sheetBackstory", kind: "long" },
      { path: "traumas", labelKey: "ui.otomeForge.mcQuiz.sheetTraumas", kind: "lines" },
      { path: "fears", labelKey: "ui.otomeForge.mcQuiz.sheetFears", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleCharacter",
    fields: [
      { path: "strengths", labelKey: "ui.otomeForge.setup.playerBibleStrengths", kind: "lines" },
      { path: "flaws", labelKey: "ui.otomeForge.setup.bibleFlaws", kind: "lines" },
      { path: "likes", labelKey: "ui.otomeForge.setup.bibleLikes", kind: "lines" },
      { path: "dislikes", labelKey: "ui.otomeForge.setup.bibleDislikes", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.playerBibleLove",
    fields: [
      { path: "love.gives", labelKey: "ui.otomeForge.setup.playerBibleLoveGives", kind: "long" },
      { path: "love.wants", labelKey: "ui.otomeForge.setup.playerBibleLoveWants", kind: "long" },
      { path: "love.whenDrawn", labelKey: "ui.otomeForge.setup.playerBibleLoveDrawn", kind: "long" },
      { path: "love.whenHurt", labelKey: "ui.otomeForge.setup.playerBibleLoveHurt", kind: "long" },
      { path: "love.inConflict", labelKey: "ui.otomeForge.setup.playerBibleLoveConflict", kind: "long" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.bibleVoice",
    fields: [
      { path: "voice.register", labelKey: "ui.otomeForge.setup.bibleRegister", kind: "long" },
      { path: "voice.tics", labelKey: "ui.otomeForge.setup.bibleTics", kind: "lines" },
    ],
  },
  {
    titleKey: "ui.otomeForge.setup.playerBibleLook",
    fields: [
      { path: "look.identityLine", labelKey: "ui.otomeForge.setup.bibleIdentityLine", kind: "long" },
      { path: "look.outfitLine", labelKey: "ui.otomeForge.setup.bibleOutfitLine", kind: "long" },
      {
        path: "look.presentation",
        labelKey: "ui.otomeForge.setup.biblePresentation",
        kind: "choice",
        options: PRESENTATION_KEYS,
      },
    ],
  },
];

/** The name of each list the bible's rules count, for the message that says which one an edit breaks. */
const PLAYER_LIST_KEYS: Record<PlayerBibleList, string> = {
  temperament: "ui.otomeForge.setup.playerBibleTemperament",
  traumas: "ui.otomeForge.mcQuiz.sheetTraumas",
  fears: "ui.otomeForge.mcQuiz.sheetFears",
  strengths: "ui.otomeForge.setup.playerBibleStrengths",
  flaws: "ui.otomeForge.setup.bibleFlaws",
  likes: "ui.otomeForge.setup.bibleLikes",
  dislikes: "ui.otomeForge.setup.bibleDislikes",
  tics: "ui.otomeForge.setup.bibleTics",
};

/**
 * #2570: the protagonist's bible, from the run view (which carries it whole, its intimacy block only while Heat is
 * NSFW). Nothing is hidden: it is the player's own character. An edit is checked against the bible's rules here, then
 * saved (POST /runs/:run/player/bible/edit), and the story reads it from the next call on. With no bible yet (a story
 * from before 0.54.0) the empty bible is shown with Create your bible under it.
 */
export function PlayerBibleView({ runKey, view }: { runKey: string; view: RunView }) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PlayerBible | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const { player } = view;
  const stored = player.bible ?? null;
  const editing = draft !== null;
  const shown = draft ?? stored;
  // Under NSFW Heat the section is always there, so tastes can be added to a bible that has none; an SFW story never
  // shows it, and a save there keeps a block written before Heat was lowered (the server's rule).
  const open = intimacyOpen(view.world.content);
  const sections = open ? [...PLAYER_SECTIONS, INTIMACY_SECTION] : PLAYER_SECTIONS;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Create your bible leaves once the bible is written: the heading, which stays, takes the focus it held.
  const had = useRef(!!stored);
  useEffect(() => {
    if (had.current === !!stored) return;
    had.current = !!stored;
    headingRef.current?.focus({ preventScroll: true });
  }, [stored]);

  const save = async () => {
    if (!draft || busy) return;
    // Lines are kept as typed while editing: the bible's own lists are trimmed by cleanPlayerBible, the intimacy
    // block's (when the draft has one) here.
    const bible = cleanPlayerBible(draft.intimacy ? trimLines(draft, [INTIMACY_SECTION]) : draft);
    const problem = playerBibleProblem(bible);
    if (problem) {
      const [min, max] = problem === "age" || problem === "tooLong" ? [0, 0] : PLAYER_BIBLE_LISTS[problem];
      setStatus({
        error: true,
        text:
          problem === "age"
            ? t("ui.otomeForge.setup.playerBibleAdult", { min: MIN_AGE, max: PLAYER_AGE_MAX })
            : problem === "tooLong"
              ? t("ui.otomeForge.setup.playerBibleTooLong")
              : min
                ? t("ui.otomeForge.setup.playerBibleListRange", { field: t(PLAYER_LIST_KEYS[problem]), min, max })
                : t("ui.otomeForge.setup.playerBibleListMax", { field: t(PLAYER_LIST_KEYS[problem]), max }),
      });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const saved = await otome.post<{ bible: PlayerBible }>(`/runs/${encodeURIComponent(runKey)}/player/bible/edit`, {
        bible,
      });
      // Their look is the bible's, as the server keeps it.
      patchRun(queryClient, runKey, (current) => ({
        ...current,
        player: { ...current.player, bible: saved.bible, bibleEdited: true, look: { ...saved.bible.look } },
      }));
      void queryClient.invalidateQueries({ queryKey: runQueryKey(runKey) });
      // Edits typed while it was saving are kept, still open to save; the editor closes only on what was sent.
      setDraft((current) => (current === draft ? null : current));
      setStatus({ error: false, text: t("ui.otomeForge.setup.bibleSaved") });
    } catch (failure) {
      setStatus({
        error: true,
        text:
          otomeErrorCode(failure) === "bad-request"
            ? t("ui.otomeForge.setup.bibleInvalid")
            : otome.errorMessage(failure, "ui.otomeForge.setup.bibleSaveFailed"),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="of-page">
      <div className="of-page-head">
        <Avatar name={player.name} url={playerPortraitUrl(player)} size={72} className="of-avatar--hero" />
        <h1 ref={headingRef} className="of-title" tabIndex={-1}>
          {t("ui.otomeForge.setup.playerBibleTitle")}
        </h1>
        <p className="of-hint">
          {player.name} ·{" "}
          {t("ui.otomeForge.setup.castYou", { pronouns: `${player.pronouns.subject}/${player.pronouns.object}` })}
        </p>
      </div>
      {!shown ? (
        <PlayerBibleEmpty key={runKey} runKey={runKey} view={view} />
      ) : (
        <>
          <p className="of-notice">
            <Info size={15} strokeWidth={2} aria-hidden="true" />
            <span>{t("ui.otomeForge.setup.playerBibleNote")}</span>
          </p>
          <EditBar
            editing={editing}
            busy={busy}
            status={status}
            editHintKey="ui.otomeForge.setup.playerBibleEditHint"
            onEdit={() => {
              // Under NSFW Heat a bible without the block gets an empty one to type into.
              setDraft(open && !shown.intimacy ? { ...shown, intimacy: { preferences: [], attractions: [] } } : shown);
              setStatus(null);
            }}
            onCancel={() => {
              setDraft(null);
              setStatus(null);
            }}
            onSave={() => void save()}
          />
          {sections.map((section) => (
            <Block key={section.titleKey} title={t(section.titleKey)}>
              {section === INTIMACY_SECTION ? (
                <p className="of-hint">{t("ui.otomeForge.setup.bibleIntimacyHint")}</p>
              ) : null}
              {editing ? (
                section.fields.map((spec) => (
                  <Field key={spec.path} spec={spec} bible={shown} editing onChange={setDraft} />
                ))
              ) : (
                <dl className="of-bible-fields">
                  {section.fields.map((spec) => (
                    <Field key={spec.path} spec={spec} bible={shown} editing={false} onChange={setDraft} />
                  ))}
                </dl>
              )}
            </Block>
          ))}
        </>
      )}
    </div>
  );
}
