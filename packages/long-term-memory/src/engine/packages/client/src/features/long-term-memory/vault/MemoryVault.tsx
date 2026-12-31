import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  ChevronRight,
  FileText,
  History,
  GitCommitHorizontal,
  Link2,
  List,
  Network,
  PanelRight,
  Pencil,
  Plus,
  Trash2,
  X,
  Sparkles,
  Users,
} from "lucide-react";
import type {
  LtmBulkNoteResult,
  LtmLink,
  LtmMode,
  LtmNote,
  LtmNoteType,
  LtmScope,
  LtmStatus,
  LtmSubject,
  LtmRenameNoteSectionPreviewResponse,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmKeywordIntent,
  ltmKeywordKey,
  removeLtmKeyword,
  setLtmManualKeywords,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import {
  chatOnlyLtmScope,
  getLtmScopeChatIds,
  getLtmScopeGroupIds,
  getLtmScopePersonaIds,
} from "../../../../../shared/src/features/agents/long-term-memory/scope.js";
import { sortSubjects } from "../../../../../shared/src/features/agents/long-term-memory/utils.js";
import {
  branchMemoriesPath,
  type LtmBranchMemories,
  errorMessage,
  invalidateLtmQueries,
  derivedNotesQueryOptions,
  MAX_NOTE_IDS_PER_REQUEST,
  queryKeys,
  request,
  requestAllNotes,
  requestNotesByIds,
  scopeTargetsQueryOptions,
  settingsQueryOptions,
} from "../api";
import {
  Button,
  Chip,
  EmptyState,
  FiltersButton,
  IconButton,
  InfoPopover,
  JoinedSwitch,
  ModalDialog,
  ModeCheckboxes,
  RetryButton,
  UnsavedChangesDialog,
  confirm,
  inputClass,
  lockedActionProps,
  pressedButtonStyle,
  revealFocusUnderStickyBar,
  RemovableChip,
  ShowMore,
  StatusSurface,
} from "../shared-controls";
import type { LongTermMemoryDestinationProps } from "../types";
import { readSetupProgress } from "../onboarding/progress";
import { SetupSprite } from "../onboarding/Sprite";
import {
  conflictMatchesSection,
  humanizeLabel,
  labelKeys,
  localizedLabel,
  memoryLabel as formatMemoryLabel,
  noteTypeLabel as formatNoteTypeLabel,
  scopeTargetLabel as formatScopeTargetLabel,
} from "../display-labels";
import { selectLtmPluralForm, useLtmTranslation, type LtmTranslationFunction } from "../localization";
import { ActionMenu, ActionMenuGroup, ActionMenuItem } from "../ActionMenu";
import {
  LtmWorkspace,
  ltmBoundedListCss,
  ltmBoxCss,
  ltmRowRevealCss,
  ltmWideBreakpointRem,
  useWidthRem,
  type LtmWorkspacePane,
} from "../LtmWorkspace";
import { LinkedMemories } from "./LinkedMemories";
import { MemoryGraph } from "./MemoryGraph";
import { MemoryTimeline } from "./MemoryTimeline";
import {
  buildScopeIndexes,
  buildScopeMemoryPresence,
  deriveScopeBranchChats,
  deriveScopeConversations,
  indexById,
  chatPlaceLabel,
  chatPlaceParts,
  siblingBranchNames,
  uniqueById,
  withPlaceGroupLabels,
} from "../scope-targets";
import type { AvailabilityChatTarget } from "../AvailabilityTabRail";
import { SearchPicker, type PickerItem } from "../picker";
import { Checkbox } from "../../../components/ui/Checkbox";
import { SearchInput } from "../../../components/ui/SearchInput";
import { Select } from "../../../components/ui/Select";
import { SourceScopeCombobox } from "../SourceScopeCombobox";
import type { ScopeTarget } from "../sources/source-shared";
import type { ScopeTargetLocalCharacter } from "../scope-targets";
import { normalizeDetailName } from "./detail-name";
import { rebaseEdits } from "./rebase-edits";
import {
  availabilityEntries,
  hasExplicitScope,
  modes,
  sameModes,
  sameScope,
  sessionSecondaryTargets,
  sessionTargets,
  splitBulkAvailabilityTarget,
  withWholeChatBranches,
} from "./vault-shared";
import type { AvailabilityTargets, PickerTarget, RowPlace, Target } from "./vault-shared";
import { MemoryAvailabilityWorkbench } from "./MemoryAvailabilityWorkbench";
import { BulkAvailabilityWorkbench } from "./BulkAvailabilityWorkbench";
import { useVaultBackup } from "./useVaultBackup";
import { useVaultFix } from "./useVaultFix";
import { TidyDialog, type LtmAiCheckFilter, type LtmAiCheckKind } from "../onboarding/TidyWithAi";
import { InfoBox } from "./InfoBox";
import { TidySectionsDialog } from "./TidySections";
import { FindStoryDatesDialog } from "../onboarding/FindStoryDates";
import { StoryDateLine, StoryDateSummary } from "./StoryDateLine";
import { formatAge } from "../settings/debug-activity";
import { VaultRow, type VaultRowActions } from "./VaultRow";

const noteTypes: readonly LtmNoteType[] = [
  "timeline_event",
  "character",
  "relationship",
  "scene",
  "thread",
  "world",
  "tone",
];
const groupedNoteTypes: ReadonlyArray<{
  type: LtmNoteType;
  labelKey: string;
}> = [
  {
    type: "source",
    labelKey: "ui.longTermMemory.memoryvault.source",
  },
  {
    type: "timeline_event",
    labelKey: "ui.longTermMemory.memoryvault.timelineEvents",
  },
  {
    type: "character",
    labelKey: "ui.longTermMemory.memoryvault.characters",
  },
  {
    type: "relationship",
    labelKey: "ui.longTermMemory.memoryvault.relationships",
  },
  {
    type: "thread",
    labelKey: "ui.longTermMemory.memoryvault.threads",
  },
  {
    type: "scene",
    labelKey: "ui.longTermMemory.memoryvault.scenes",
  },
  {
    type: "world",
    labelKey: "ui.longTermMemory.memoryvault.world",
  },
  {
    type: "tone",
    labelKey: "ui.longTermMemory.memoryvault.tone",
  },
];

function detailScrollBehavior(): ScrollBehavior {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
const statuses: readonly LtmStatus[] = ["active", "resolved", "archived"];

const relations: LtmLink["relation"][] = [
  "occurred_in",
  "triggered_by",
  "resolved_in",
  "evidenced_by",
  "affects_relationship",
  "affects_character",
  "caused_by",
  "involves",
  "blocks",
  "planted_in",
  "paid_off_in",
  "extracted_from",
];
const recommendedRelations: Record<LtmNoteType, LtmLink["relation"][]> = {
  source: [],
  timeline_event: ["involves", "occurred_in", "triggered_by", "caused_by", "evidenced_by"],
  character: ["involves", "affects_character", "affects_relationship"],
  relationship: ["involves", "affects_character", "affects_relationship", "caused_by"],
  scene: ["involves", "occurred_in", "triggered_by"],
  thread: ["involves", "blocks", "resolved_in", "planted_in", "paid_off_in"],
  world: ["involves", "caused_by", "evidenced_by"],
  tone: ["involves", "evidenced_by"],
};
const prefixes: Record<LtmNoteType, string> = {
  source: "source",
  timeline_event: "timeline",
  character: "char",
  relationship: "rel",
  scene: "scene",
  thread: "thread",
  world: "world",
  tone: "tone",
};

function targetDisplayLabel(target: Target | null | undefined) {
  if (!target) return "";
  const comment = target.comment?.trim();
  if (comment) return `${target.label} - ${comment}`;
  return target.chatName ? `${target.chatName} - ${target.label}` : target.label;
}

/** The notes an archive changed, with the status each had, so Undo can put them back. */
type ArchivedNotes = Array<{ id: string; status: LtmStatus }>;

/** A saved change whose recall index could not be rebuilt: kept, but long enough on screen to read the reason. */
function warnRecallStale(localizeUi: LtmTranslationFunction, error: string | undefined) {
  toast.warning(
    error
      ? localizeUi("ui.longTermMemory.memoryvault.savedButRecallIsStale", { error })
      : localizeUi("ui.longTermMemory.memoryvault.savedButRecallIsStaleNoError"),
    { duration: 12_000 },
  );
}

function bulkAvailabilityScope(targets: readonly string[]): Partial<LtmScope> | undefined {
  const chatIds: string[] = [];
  const groupIds: string[] = [];
  const characterIds: string[] = [];
  const personaIds: string[] = [];
  for (const target of targets) {
    const [kind, id] = splitBulkAvailabilityTarget(target);
    if (kind === "chat") chatIds.push(id);
    if (kind === "group") groupIds.push(id);
    if (kind === "character") characterIds.push(id);
    if (kind === "persona") personaIds.push(id);
  }
  if (!chatIds.length && !groupIds.length && !characterIds.length && !personaIds.length) return undefined;
  return {
    ...(chatIds.length ? { chatIds } : {}),
    ...(groupIds.length ? { groupIds } : {}),
    ...(characterIds.length ? { characterIds } : {}),
    ...(personaIds.length ? { personaIds } : {}),
  };
}

type NoteResponse = { note: LtmNote };
type EditorMutationResponse = NoteResponse & {
  rebuild?: { status: "complete" | "deferred"; error?: string };
};
type ValidationIssue = {
  message: string;
  focus: "title" | "details" | "subjects" | "links" | "availability";
};
type NoteEvent = {
  id: string;
  ts: string;
  type: string;
  summary?: string;
};

type NavigatorState = {
  search: string;
  statusFilter: LtmStatus | "all";
  sourceFilter: boolean;
  sort: "updated" | "title" | "created";
  scrollTop: number;
  filterModes?: LtmMode[];
};
const navigatorStates = new Map<string, NavigatorState>();
// Each type group in the navigator renders at most this many rows until "Show more". Search,
// the filters and the group counts still cover every memory in the place, and "Select visible" every one not archived.
const vaultGroupRowLimit = 100;
/** The list's headings: the memory types, then the archived memories of every type in one closed group at the end. */
type NavigatorGroupKey = LtmNoteType | "archived";
const noShownRowCounts: Partial<Record<NavigatorGroupKey, number>> = {};
/** The copy a change was made from. The time is there because two copies can share a version after a restore. */
type ExpectedCopy = { expectedVersion: number; expectedUpdatedAt: string };
const expectedCopy = ({ version, updatedAt }: LtmNote): ExpectedCopy => ({
  expectedVersion: version,
  expectedUpdatedAt: updatedAt,
});
/** Memory info's boxes. History is the one that is rarely needed, so it starts closed beside the text too. */
type InfoBoxKey = "importance" | "keywords" | "origin" | "history";
const importanceOrder = ["critical", "major", "moderate", "minor"] as const;
const sectionEditedManually = (section: LtmNote["sections"][string]) =>
  Boolean(section.contributions?.some((contribution) => contribution.owner === "manual"));

/** The batch route takes a limited number of memories at a time, so a bigger change goes out in groups. */
function inRequestGroups(ids: string[]) {
  const groups: string[][] = [];
  for (let offset = 0; offset < ids.length; offset += MAX_NOTE_IDS_PER_REQUEST)
    groups.push(ids.slice(offset, offset + MAX_NOTE_IDS_PER_REQUEST));
  return groups;
}

function fingerprint(note: LtmNote | null) {
  return note ? JSON.stringify(note) : "";
}

function notesRequestPath(scope: LtmScope | null | undefined) {
  return `/notes?${new URLSearchParams({
    ...(scope?.chatIds?.length ? { scopeChatIds: scope.chatIds.join(",") } : {}),
    ...(scope?.groupId ? { scopeGroupId: scope.groupId } : {}),
    ...(scope?.characterIds?.length ? { scopeCharacterIds: scope.characterIds.join(",") } : {}),
    ...(scope?.personaId ? { scopePersonaId: scope.personaId } : {}),
    ...(scope ? { includeGlobal: "false" } : {}),
  })}`;
}

const originLabelKeys = {
  package_record: "ui.longTermMemory.memoryvault.originSlurp",
  advanced_memory: "ui.longTermMemory.memoryvault.originAdvancedMemory",
} as const;
/** Where a memory came from, when another package or Advanced Memory added it: a source record's own provenance, else its `extracted_from` source's. */
function originLabelKey(note: LtmNote, notesById: ReadonlyMap<string, LtmNote>) {
  const source =
    note.type === "source"
      ? note
      : notesById.get(note.links.find((link) => link.relation === "extracted_from")?.target ?? "");
  const kind = source?.type === "source" ? source.provenance?.kind : undefined;
  return kind === "package_record" || kind === "advanced_memory" ? originLabelKeys[kind] : undefined;
}

function subjectSearchValues(note: LtmNote, subjectLabels: (subject: LtmSubject) => string) {
  return (note.subjects ?? []).flatMap((subject) => [subject.key, subject.ref?.id, subjectLabels(subject)]);
}
function searchable(
  note: LtmNote,
  notesById: ReadonlyMap<string, LtmNote>,
  subjectLabels: (subject: LtmSubject) => string,
) {
  return [
    note.id,
    note.title,
    note.type,
    note.status,
    ...note.tags,
    ...note.keywords,
    ...subjectSearchValues(note, subjectLabels),
    ...note.links.flatMap((link) => [link.target, notesById.get(link.target)?.title]),
    ...Object.values(note.sections).map((section) => section.text),
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
}
function activeKeywordValues(note: LtmNote) {
  const intent = getLtmKeywordIntent(note);
  const suppressed = new Set(intent.suppressed.map(ltmKeywordKey));
  return [...intent.generated, ...intent.manual].filter(
    (keyword, index, values) =>
      !suppressed.has(ltmKeywordKey(keyword)) &&
      values.findIndex((value) => ltmKeywordKey(value) === ltmKeywordKey(keyword)) === index,
  );
}
/** Preview text on one line: list markers ("- ", "* ", "• ", "+ ") at the start of the text or of a line are dropped. */
function plainPreviewText(text: string) {
  return text
    .replace(/^[ \t]*[-*•+][ \t]+/gmu, "")
    .replace(/\s+/gu, " ")
    .trim();
}
function preview(
  note: LtmNote,
  search: string,
  localizeUi: LtmTranslationFunction,
  notesById: ReadonlyMap<string, LtmNote>,
  subjectLabels: (subject: LtmSubject) => string,
) {
  const sections = Object.entries(note.sections).filter(([, section]) => section.text.trim());
  const query = search.trim().toLocaleLowerCase();
  const selected = sections.find(([, candidate]) => candidate.text.toLocaleLowerCase().includes(query));
  // The label says what matched the search, so without a search the preview is just the text.
  if (!selected && query) {
    const keyword = activeKeywordValues(note).find((value) => value.toLocaleLowerCase().includes(query));
    if (keyword) return { label: localizeUi("ui.longTermMemory.memoryvault.keywordMatch"), text: keyword };
    const subject = note.subjects?.find((value) =>
      [value.key, value.ref?.id, subjectLabels(value)].some((item) => item?.toLocaleLowerCase().includes(query)),
    );
    if (subject)
      return { label: localizeUi("ui.longTermMemory.memoryvault.subjectMatch"), text: subjectLabels(subject) };
    const link = note.links.find((value) => notesById.get(value.target)?.title?.toLocaleLowerCase().includes(query));
    if (link)
      return {
        label: localizeUi("ui.longTermMemory.memoryvault.linkedToMatch"),
        text: notesById.get(link.target)?.title ?? link.target,
      };
  }
  if (!selected)
    return sections[0]
      ? { label: undefined, text: plainPreviewText(sections[0][1].text.slice(0, 400)).slice(0, 180) }
      : null;
  const [key, section] = selected;
  const text = plainPreviewText(section.text);
  const match = query ? text.toLocaleLowerCase().indexOf(query) : -1;
  const start = match > 60 ? match - 60 : 0;
  return {
    label: query ? formatNoteTypeLabel(key, localizeUi) : undefined,
    text: `${start ? "..." : ""}${text.slice(start, start + 180)}${start + 180 < text.length ? "..." : ""}`,
  };
}

function deleteConfirmationExcerpt(note: LtmNote, emptyLabel: string) {
  const text = Object.values(note.sections)
    .map((section) => section.text.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/gu, " ");
  if (!text) return emptyLabel;
  return text.length > 180 ? `${text.slice(0, 180).trimEnd()}...` : text;
}

function suggestedDetailKey(type: LtmNoteType) {
  return {
    timeline_event: "event",
    character: "facts",
    relationship: "state",
    scene: "summary",
    thread: "summary",
    world: "facts",
    tone: "observations",
    source: "content",
  }[type];
}
function newNote(scope: LtmScope, localizeUi: LtmTranslationFunction): LtmNote {
  const now = new Date().toISOString();
  return {
    id: `world_${randomId()}`,
    title: localizeUi("ui.longTermMemory.memoryvault.untitledMemory"),
    type: "world",
    status: "active",
    modes: ["roleplay"],
    scope,
    tags: [],
    keywords: [],
    createdAt: now,
    updatedAt: now,
    links: [],
    sections: {
      // Empty on purpose: the textarea shows a placeholder, so typing never replaces text the writer did not write.
      facts: { text: "", updatedAt: now },
    },
    conflicts: [],
    version: 1,
  };
}

// soup/tour: the made-up memories Mari's Graph stop draws when the Vault has none. Never saved or sent anywhere.
function exampleGraphNotes(localizeUi: LtmTranslationFunction): LtmNote[] {
  const example = (
    key: string,
    type: LtmNote["type"],
    importance: "critical" | "major" | "moderate",
    links: LtmNote["links"] = [],
  ): LtmNote => {
    const blank = newNote({}, localizeUi);
    const title = localizeUi(`ui.longTermMemory.tour.example.${key}`);
    return {
      ...blank,
      id: `example_${key}`,
      title,
      type,
      links,
      sections: { facts: { text: title, updatedAt: blank.updatedAt, importance } },
    };
  };
  return [
    example("mira", "character", "major"),
    example("tomas", "character", "major"),
    example("harbour", "world", "moderate"),
    example("friends", "relationship", "major", [
      { target: "example_mira", relation: "involves" },
      { target: "example_tomas", relation: "involves" },
    ]),
    example("fire", "timeline_event", "critical", [
      { target: "example_friends", relation: "affects_relationship" },
      { target: "example_mira", relation: "affects_character" },
      { target: "example_harbour", relation: "occurred_in" },
    ]),
    example("mystery", "thread", "moderate", [{ target: "example_fire", relation: "planted_in" }]),
  ];
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function recoveredNote(
  handoff: NonNullable<LongTermMemoryDestinationProps["recoveryHandoff"]>,
  localizeUi: LtmTranslationFunction,
): LtmNote {
  const note = newNote(handoff.scope, localizeUi);
  const recovery = handoff.candidate.recovery;
  const type = recovery?.noteType && recovery.noteType !== "source" ? recovery.noteType : note.type;
  const id = `${prefixes[type]}_${randomId()}`;
  const sectionKey = recovery?.sectionKey ?? "facts";
  const suggestedTitle = (recovery?.noteId ?? id)
    .replace(new RegExp(`^${prefixes[type]}_?`), "")
    .replaceAll("_", " ")
    .replace(/^./, (character) => character.toUpperCase());
  const now = new Date().toISOString();
  return {
    ...note,
    id,
    title: suggestedTitle || localizeUi("ui.longTermMemory.memoryvault.recoveredMemory"),
    type,
    status: recovery?.status ?? note.status,
    modes: handoff.modes,
    scope: handoff.scope,
    sections: {
      [sectionKey]: {
        text: handoff.candidate.recoveryCandidate?.text ?? handoff.candidate.snippet ?? handoff.candidate.message,
        updatedAt: now,
        ...(handoff.candidate.recoveryCandidate?.evidence
          ? { evidence: handoff.candidate.recoveryCandidate.evidence }
          : {}),
      },
    },
  };
}

/**
 * The empty Vault before setup is done: Mari offers setup instead of "New memory" ("Create manually" stays in the
 * Add menu). A started setup resumes, with its answered beats ticked.
 */
function VaultSetupInvite({
  packageVersion,
  onOpenSetup,
  sourceNotes,
}: {
  packageVersion?: string | null;
  onOpenSetup: () => void;
  sourceNotes: ReactNode;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const progress = readSetupProgress();
  const answered = typeof progress === "number" ? progress - 1 : 0;
  return (
    <div className="flex flex-col items-center gap-2" data-ltm-vault-setup>
      <SetupSprite sprite="vault-idle" packageVersion={packageVersion} />
      <p className="text-sm font-semibold text-[var(--foreground)]">
        {localizeUi("ui.longTermMemory.memoryvault.setupEmptyTitle")}
      </p>
      <p>{localizeUi("ui.longTermMemory.memoryvault.setupEmptyHint")}</p>
      {typeof progress === "number" ? (
        <span
          role="img"
          aria-label={localizeUi("ui.longTermMemory.memoryvault.setupAnswered", { value1: answered })}
          className="flex gap-1"
          data-ltm-vault-setup-ticks
        >
          {[1, 2, 3, 4].map((tick) => (
            <span
              key={tick}
              className="h-1 w-4 rounded-full"
              style={{ background: tick <= answered ? "var(--primary)" : "var(--border)" }}
            />
          ))}
        </span>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        <Button primary data-ltm-vault-setup-open onClick={onOpenSetup}>
          {localizeUi(
            typeof progress === "number"
              ? "ui.longTermMemory.memoryvault.resumeSetup"
              : "ui.longTermMemory.memoryvault.setUpMemory",
          )}
        </Button>
        {sourceNotes}
      </div>
    </div>
  );
}

export default function MemoryVault({
  props,
  onDirtyChange,
  onSaveRequest,
  openedNoteId,
  createMemoryRequest,
  onCreateMemoryRequestHandled,
  recoveryHandoff,
  onOpenSources,
  onOpenActivity,
  onOpenSetup,
  exampleGraph,
}: LongTermMemoryDestinationProps) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const untitledMemoryLabel = localizeUi("ui.longTermMemory.memoryvault.untitledMemory");
  const memoryLabel = useCallback(
    (note: Pick<LtmNote, "title"> | null | undefined) => formatMemoryLabel(note, untitledMemoryLabel),
    [untitledMemoryLabel],
  );
  const noteTypeLabel = (type: string) => formatNoteTypeLabel(type, localizeUi);
  const statusLabel = (status: string) => localizedLabel(status, localizeUi, labelKeys.status);
  const modeLabel = (mode: string) => localizedLabel(mode, localizeUi, labelKeys.mode);
  const relationLabel = (relation: string) => localizedLabel(relation, localizeUi, labelKeys.relation);
  const scopeTargetLabel = (
    kind: "chat" | "character" | "group" | "persona" | "local_character",
    id: string,
    targets: ReadonlyArray<{ id: string; label: string }>,
    fallbackLabels: Partial<Record<"chat" | "character" | "group" | "persona" | "local_character", string>> = {},
  ) =>
    formatScopeTargetLabel(kind, id, targets, {
      chat: localizeUi("ui.longTermMemory.memoryvault.chat"),
      character: localizeUi("ui.longTermMemory.memoryvault.character"),
      group: localizeUi("ui.longTermMemory.memoryvault.branchGroup"),
      persona: localizeUi("ui.longTermMemory.memoryvault.persona"),
      ...fallbackLabels,
    });
  const client = useQueryClient();
  const statusInputId = useId();
  const linkRelationId = useId();
  const vaultRef = useRef<HTMLElement>(null);
  const focusAfterRender = (selector: string) =>
    requestAnimationFrame(() => vaultRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
  const detailRef = useRef<HTMLElement>(null);
  const contextKey = props.chatId ?? "__global__";
  const initialNavigatorState = navigatorStates.get(contextKey);
  const [search, setSearch] = useState(initialNavigatorState?.search ?? "");
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Tapping a row's "From branch …" button narrows this chat's own place to that branch; the bar above the list says so.
  const [branchFilter, setBranchFilter] = useState<{ contextKey: string; chatId: string } | null>(null);
  const [target, setTarget] = useState<Target | null>(() => sessionTargets.get(contextKey) ?? null);
  const [secondaryTarget, setSecondaryTarget] = useState<Target | null>(
    () => sessionSecondaryTargets.get(contextKey) ?? null,
  );
  const targetContextKey = useRef(contextKey);
  const [statusFilter, setStatusFilter] = useState<LtmStatus | "all">(initialNavigatorState?.statusFilter ?? "all");
  const [filterModes, setFilterModes] = useState<LtmMode[]>(() => initialNavigatorState?.filterModes ?? [...modes]);
  const [sourceFilter, setSourceFilter] = useState(initialNavigatorState?.sourceFilter ?? false);
  const [sort, setSort] = useState<"updated" | "title" | "created">(initialNavigatorState?.sort ?? "updated");
  const [selectMode, setSelectMode] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [mobilePane, setMobilePane] = useState<LtmWorkspacePane>("navigator");
  const navigatorScrollRef = useRef<HTMLElement>(null);
  const selectionBarRef = useRef<HTMLElement>(null);
  // Memory info stays as the writer left it from one memory to the next.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Only the boxes the writer opened or closed; the rest follow the width (open beside the text, closed above it).
  const [infoBoxChoice, setInfoBoxChoice] = useState<Partial<Record<InfoBoxKey, boolean>>>({});
  const [view, setView] = useState<"list" | "graph" | "timeline">("list");
  const [draft, setDraft] = useState<LtmNote | null>(null);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  // The form changes the ticked memories, so it goes with the last tick.
  if (bulkEditOpen && !checked.size) setBulkEditOpen(false);
  const [refineOpen, setRefineOpen] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  function setMobilePaneAndFocus(pane: LtmWorkspacePane) {
    setMobilePane(pane);
    requestAnimationFrame(() => {
      const workspace = vaultRef.current?.querySelector<HTMLElement>("[data-ltm-workspace]");
      const target = workspace?.querySelector<HTMLElement>(
        `[data-ltm-workspace-pane-tab="${pane}"], [data-ltm-workspace-pane="${pane}"] button, [data-ltm-workspace-pane="${pane}"] [tabindex]:not([tabindex="-1"]), [data-ltm-workspace-pane="${pane}"][tabindex]`,
      );
      target?.focus({ preventScroll: true });
    });
  }
  const [saved, setSaved] = useState("");
  // The stored copy the open memory's edits started from, also for a request that ends after this render.
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [isNew, setIsNew] = useState(false);
  const [busy, setBusy] = useState("");
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [error, setError] = useState("");
  // Guidance the writer acts on in place (a recovered suggestion to review). Finished actions are toasts.
  const [notice, setNotice] = useState("");
  // The archive toast carries Undo; a new batch, another place or a context switch makes its Undo stale.
  const archiveToastRef = useRef<string | number | null>(null);
  // Counts the stale points, so an Undo still running when one passes raises no toast.
  const archiveToastScope = useRef(0);
  const dismissArchiveToast = () => {
    archiveToastScope.current += 1;
    if (archiveToastRef.current !== null) toast.dismiss(archiveToastRef.current);
    archiveToastRef.current = null;
  };
  // Batch, row and Undo actions use `aria-disabled` so the control keeps focus while it runs, and
  // `batchPendingRef` blocks a second run before React re-renders. When one finishes, the result is a toast;
  // focus only moves, to the inline error or the search field, if the control that had it is gone.
  const batchPendingRef = useRef(false);
  // Save keeps focus while it runs (`aria-disabled`). A second save, from the button, the shortcut or the unsaved-changes
  // dialog, gets this run's result instead of starting another or reading "still running" as "failed".
  const savePromiseRef = useRef<Promise<boolean> | null>(null);
  const feedbackTriggerRef = useRef<Element | null>(null);
  const [feedbackFocusRequest, setFeedbackFocusRequest] = useState(0);
  const focusFeedback = () => setFeedbackFocusRequest((count) => count + 1);
  useEffect(() => {
    if (!feedbackFocusRequest) return;
    const active = document.activeElement;
    // A toast's own button (Undo) leaves with the toast, so focus on it counts as lost.
    const lost = !active || active === document.body || Boolean(active.closest("[data-sonner-toast]"));
    if (!lost && active !== feedbackTriggerRef.current) return;
    const inlineError = vaultRef.current?.querySelector<HTMLElement>("[data-ltm-vault-feedback] [data-ltm-status]");
    if (inlineError) inlineError.focus();
    else if (lost) searchInputRef.current?.focus();
  }, [feedbackFocusRequest]);
  const [recoverySuggestionId, setRecoverySuggestionId] = useState<string | null>(null);
  const [bulkEditStatus, setBulkEditStatus] = useState<LtmStatus | "">("");
  const [bulkAvailabilityModes, setBulkAvailabilityModes] = useState<LtmMode[]>([]);
  const [bulkAvailabilityTargets, setBulkAvailabilityTargets] = useState<string[]>([]);
  const [bulkAvailabilityAction, setBulkAvailabilityAction] = useState<"add" | "remove">("add");
  const [unsavedNavigation, setUnsavedNavigation] = useState<string | null>(null);
  const unsavedResolveRef = useRef<((decision: "save" | "discard" | "stay") => void) | null>(null);
  const [linkTarget, setLinkTarget] = useState("");
  const [linkRelation, setLinkRelation] = useState<LtmLink["relation"]>("involves");
  const [keywordInput, setKeywordInput] = useState("");
  // A keyword error belongs to the text that caused it, so it hides once that text changes.
  const [keywordError, setKeywordError] = useState<{ input: string; message: string } | null>(null);
  const visibleKeywordError = keywordError?.input === keywordInput ? keywordError.message : "";
  const [sectionKey, setSectionKey] = useState("");
  const [sectionError, setSectionError] = useState("");
  const sectionInputRef = useRef<HTMLInputElement>(null);
  const [addingSection, setAddingSection] = useState(false);
  const addSectionButtonRef = useRef<HTMLButtonElement>(null);
  const [renamingSectionKey, setRenamingSectionKey] = useState<string | null>(null);
  const [renamedSectionKey, setRenamedSectionKey] = useState("");
  const [renamePreview, setRenamePreview] = useState<LtmRenameNoteSectionPreviewResponse | null>(null);
  const [renameError, setRenameError] = useState("");
  // The rename dialog unmounts on close, so focus returns to its trigger (or the button now in its
  // place, after the key changed) once the rename is no longer busy.
  const renameTriggerRef = useRef<{ element: Element | null; index: number } | null>(null);
  const [validation, setValidation] = useState<ValidationIssue[]>([]);
  const validationRef = useRef<HTMLDivElement>(null);
  const navigatorContextRef = useRef<string | null>(null);
  const editorSession = useRef(0);
  const noteLoadSession = useRef(0);
  // A permanent-delete confirmation must not act on targets the user has since
  // deselected or re-scoped while its target lookup was still resolving. The
  // revision changes on every selection or secondary-scope change; the delete
  // path captures it before awaiting and re-checks it before confirming and
  // before submitting.
  const deleteTargetRevision = useRef(0);

  useEffect(() => {
    deleteTargetRevision.current += 1;
  }, [checked, secondaryTarget]);
  useEffect(() => {
    if (navigatorContextRef.current !== contextKey) return;
    navigatorStates.set(contextKey, {
      search,
      statusFilter,
      sourceFilter,
      sort,
      filterModes,
      scrollTop: navigatorScrollRef.current?.scrollTop ?? initialNavigatorState?.scrollTop ?? 0,
    });
  }, [contextKey, filterModes, initialNavigatorState?.scrollTop, search, sort, sourceFilter, statusFilter]);
  useEffect(() => {
    navigatorContextRef.current = contextKey;
    const state = navigatorStates.get(contextKey) ?? {
      search: "",
      statusFilter: "all" as const,
      sourceFilter: false,
      sort: "updated" as const,
      filterModes: [...modes],
      scrollTop: 0,
    };
    navigatorStates.set(contextKey, state);
    setSearch(state.search);
    setStatusFilter(state.statusFilter);
    setSourceFilter(state.sourceFilter);
    setSort(state.sort);
    setFilterModes(state.filterModes ?? [...modes]);
    requestAnimationFrame(() => {
      if (navigatorScrollRef.current) navigatorScrollRef.current.scrollTop = state.scrollTop;
    });
  }, [contextKey]);
  // Below 48rem the list scrolls with the page, so going back to it brings the open memory into view.
  useEffect(() => {
    const noteId = draftRef.current?.id;
    if (mobilePane !== "navigator" || !noteId) return;
    requestAnimationFrame(() =>
      navigatorScrollRef.current
        ?.querySelector(`[data-ltm-note-id="${CSS.escape(noteId)}"]`)
        ?.scrollIntoView({ block: "nearest" }),
    );
  }, [mobilePane]);
  useEffect(() => {
    if (!validation.length) return;
    requestAnimationFrame(() => validationRef.current?.focus({ preventScroll: true }));
  }, [validation.length]);
  const openInfoBox = (key: InfoBoxKey) => {
    setDetailsOpen(true);
    setInfoBoxChoice((current) => ({ ...current, [key]: true }));
  };
  const focusValidation = (focus: ValidationIssue["focus"]) => {
    if (focus === "availability") {
      openAvailability();
      return;
    }
    if (focus === "links") openInfoBox("keywords");
    requestAnimationFrame(() => {
      const selector =
        focus === "title"
          ? "[data-ltm-field='title']"
          : focus === "subjects"
            ? "[data-ltm-field='subjects']"
            : focus === "links"
              ? "[data-ltm-linked-memories] input"
              : "[data-ltm-field='section'][aria-invalid='true'], [data-ltm-details]";
      vaultRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    onSaveRequest?.(save);
    return () => onSaveRequest?.(null);
  });

  const scopeTargets = useQuery({ ...scopeTargetsQueryOptions(props.chatId), select: withPlaceGroupLabels });
  useEffect(() => {
    if (!target && scopeTargets.isSuccess) {
      const currentChat = scopeTargets.data?.chats.find((chat) => chat.id === props.chatId);
      setTarget({
        id: currentChat ? `chat:${currentChat.id}` : "all",
        label: currentChat
          ? (props.chatName ?? localizeUi("ui.longTermMemory.memoryvault.currentChat"))
          : localizeUi("ui.longTermMemory.memoryvault.allMemories"),
        ...(currentChat && scopeTargets.data?.currentScope ? { scope: scopeTargets.data.currentScope } : {}),
      });
    }
  }, [localizeUi, props.chatId, props.chatName, scopeTargets.data, scopeTargets.isSuccess, target]);
  useEffect(() => {
    if (
      target?.id === `chat:${props.chatId}` &&
      scopeTargets.isSuccess &&
      !scopeTargets.data?.chats.some((chat) => chat.id === props.chatId)
    )
      setTarget({
        id: "all",
        label: localizeUi("ui.longTermMemory.memoryvault.allMemories"),
      });
  }, [localizeUi, props.chatId, scopeTargets.data, scopeTargets.isSuccess, target?.id]);
  useEffect(() => {
    if (target && targetContextKey.current === contextKey) sessionTargets.set(contextKey, target);
  }, [contextKey, target]);
  useEffect(() => {
    if (targetContextKey.current !== contextKey) return;
    if (secondaryTarget) sessionSecondaryTargets.set(contextKey, secondaryTarget);
    else sessionSecondaryTargets.delete(contextKey);
  }, [contextKey, secondaryTarget]);
  useEffect(() => {
    setTarget((current) =>
      current?.id === `chat:${props.chatId}`
        ? {
            ...current,
            label: props.chatName ?? localizeUi("ui.longTermMemory.memoryvault.currentChat"),
          }
        : current,
    );
  }, [localizeUi, props.chatId, props.chatName]);
  useEffect(() => {
    editorSession.current += 1;
    noteLoadSession.current += 1;
    targetContextKey.current = contextKey;
    setTarget(sessionTargets.get(contextKey) ?? null);
    setSecondaryTarget(sessionSecondaryTargets.get(contextKey) ?? null);
    setDraft(null);
    setAvailabilityOpen(false);
    setSaved("");
    setSaveState("idle");
    setIsNew(false);
    setBusy("");
    setError("");
    setNotice("");
    dismissArchiveToast();
    setDetailsOpen(false);
    setLinkTarget("");
    setLinkRelation("involves");
    setSectionKey("");
    setAddingSection(false);
    setChecked(new Set());
    setMobilePaneAndFocus("navigator");
    // Context switches are the only reset boundary. Dedicated effects above
    // update chat labels without discarding an open draft.
  }, [contextKey]);
  useEffect(() => {
    if (
      target?.id === `chat:${props.chatId}` &&
      scopeTargets.data?.chats.some((chat) => chat.id === props.chatId) &&
      scopeTargets.data?.currentScope
    ) {
      setTarget((current) => (current ? { ...current, scope: scopeTargets.data!.currentScope! } : current));
    }
  }, [props.chatId, scopeTargets.data, target?.id]);
  const currentScope = scopeTargets.data?.currentScope;
  const targetScopeResolved =
    target?.id !== `chat:${props.chatId}` ||
    Boolean(target.scope && currentScope && sameScope(target.scope, currentScope));
  const scopeTargetResolved = Boolean(
    target && targetContextKey.current === contextKey && scopeTargets.isSuccess && targetScopeResolved,
  );
  const notesScope = target?.id === `chat:${props.chatId}` ? currentScope : target?.scope;
  const secondaryNotesScope = secondaryTarget?.scope;
  const notes = useQuery({
    queryKey: [...queryKeys.notes, contextKey, target?.id, notesScope, secondaryTarget?.id, secondaryNotesScope],
    enabled: scopeTargetResolved,
    queryFn: async () => {
      let primary = await requestAllNotes<LtmNote>(notesRequestPath(notesScope));
      // A branch's own place also lists what recall uses from the conversation's other branches, each marked with
      // the branch it is saved to. The server works this out the way recall does.
      const inheritedFrom = new Map<string, { chatId: string; name: string }>();
      if (props.chatId && target?.id === `chat:${props.chatId}`) {
        const { branches } = await request<LtmBranchMemories>(branchMemoriesPath(props.chatId)).catch(() => ({
          branches: [] as LtmBranchMemories["branches"],
        }));
        for (const branch of branches)
          for (const id of branch.noteIds) inheritedFrom.set(id, { chatId: branch.chatId, name: branch.name });
        const ownIds = new Set(primary.map((note) => note.id));
        const missing = [...inheritedFrom.keys()].filter((id) => !ownIds.has(id));
        if (missing.length) primary = [...primary, ...(await requestNotesByIds<LtmNote>(missing, undefined, true))];
      }
      if (!secondaryTarget) return { displayed: primary, linkContext: primary, inheritedFrom };
      // ponytail: AND is an exact client-side intersection of the two single-place
      // result sets, so the server keeps its OR-within-one-place scope contract.
      const secondary = await requestAllNotes<LtmNote>(notesRequestPath(secondaryNotesScope));
      const secondaryIds = new Set(secondary.map((note) => note.id));
      // `displayed` drives the navigator and bulk selection; `linkContext` keeps the
      // primary place's notes so link titles, incoming links and linked-title search
      // still resolve for memories the second place excludes.
      return { displayed: primary.filter((note) => secondaryIds.has(note.id)), linkContext: primary, inheritedFrom };
    },
  });
  const inheritedFrom = notes.data?.inheritedFrom;
  // The branch filter belongs to this chat's own place: choosing another place drops it.
  useEffect(() => {
    if (target && target.id !== `chat:${props.chatId}`) setBranchFilter(null);
  }, [props.chatId, target]);
  const activeBranchFilter =
    branchFilter?.contextKey === contextKey && target?.id === `chat:${props.chatId}` ? branchFilter.chatId : null;
  // Unnamed branches share one title, so a branch is called by its numbered name.
  const branchNames = useMemo(
    () => siblingBranchNames(scopeTargets.data?.chats ?? [], [...(inheritedFrom?.values() ?? [])]),
    [inheritedFrom, scopeTargets.data],
  );
  const branchName = (branch: { chatId: string; name: string }) => branchNames.get(branch.chatId) ?? branch.name;
  const activeBranch = activeBranchFilter
    ? [...(inheritedFrom?.values() ?? [])].find((branch) => branch.chatId === activeBranchFilter)
    : undefined;
  const activeBranchName = activeBranch && branchName(activeBranch);
  const settings = useQuery(settingsQueryOptions);
  const noteEvents = useQuery({
    queryKey: [...queryKeys.activity, "note", draft?.id],
    enabled: Boolean(draft && !isNew),
    // The events route returns at most 20 per memory, which is the History list's ceiling.
    queryFn: () => request<{ events: NoteEvent[] }>(`/events?noteId=${encodeURIComponent(draft!.id)}&limit=20`),
  });
  // Lists, links and the Graph name the people a memory is about, so their names load with the first memory that has one.
  const namesLocalCharacters = useMemo(
    () =>
      (notes.data?.linkContext ?? []).some((note) =>
        note.subjects?.some((subject) => subject.ref?.kind === "local_character"),
      ),
    [notes.data],
  );
  const localCharacters = useQuery({
    queryKey: queryKeys.localCharacters(props.chatId),
    staleTime: 30_000,
    enabled:
      scopeTargetResolved && (namesLocalCharacters || draft?.type === "character" || draft?.type === "relationship"),
    queryFn: () =>
      request<ScopeTargetLocalCharacter[]>(
        `/local-characters?includeAllChats=true${props.chatId ? `&chatId=${encodeURIComponent(props.chatId)}` : ""}`,
      ),
  });
  const allNotes = notes.data?.displayed ?? [];
  const linkContextNotes = notes.data?.linkContext ?? [];
  const notesById = useMemo(
    () => new Map((notes.data?.linkContext ?? []).map((note) => [note.id, note])),
    [notes.data],
  );
  // A link can point at a memory saved to another place, which the place's own list leaves out (a memory from another
  // branch lists none of its source notes). Those targets are fetched by id for their titles only: they join neither the
  // navigator list nor bulk selection.
  const outsideLinkIds = useMemo(
    () => [...new Set((draft?.links ?? []).map((link) => link.target).filter((id) => !notesById.has(id)))].sort(),
    [draft?.links, notesById],
  );
  const outsideLinkNotes = useQuery({
    queryKey: [...queryKeys.notes, "link-titles", outsideLinkIds],
    enabled: notes.isSuccess && outsideLinkIds.length > 0,
    queryFn: () => requestNotesByIds<LtmNote>(outsideLinkIds, undefined, true),
  });
  const linkTitlesById = useMemo(() => {
    const titles = new Map(notesById);
    for (const note of outsideLinkNotes.data ?? []) titles.set(note.id, note);
    return titles;
  }, [notesById, outsideLinkNotes.data]);
  /** Link targets the host answered without: the memory was deleted. */
  const deletedLinkIds = useMemo(
    () =>
      outsideLinkNotes.data
        ? new Set(outsideLinkIds.filter((id) => !outsideLinkNotes.data.some((note) => note.id === id)))
        : undefined,
    [outsideLinkIds, outsideLinkNotes.data],
  );
  // The link picker lists every memory the host knows except this one and the ones already linked.
  const linkPickerItems = useMemo<PickerItem[]>(
    () =>
      draft
        ? linkContextNotes
            .filter((note) => note.id !== draft.id && !draft.links.some((link) => link.target === note.id))
            .map((note) => ({
              id: note.id,
              kind: "memory" as const,
              label: memoryLabel(note),
              comment: noteTypeLabel(note.type),
            }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- linkContextNotes derives from notes.data
    [draft?.id, draft?.links, notes.data?.linkContext, memoryLabel, locale],
  );
  // Id -> label lookups, so the search index below costs one `get` per subject, not a scan of the whole library.
  const subjectLabelsByKind = useMemo(
    () => ({
      character: indexById(scopeTargets.data?.characters ?? []),
      persona: indexById(scopeTargets.data?.personas ?? []),
      local_character: indexById(localCharacters.data ?? []),
    }),
    [localCharacters.data, scopeTargets.data?.characters, scopeTargets.data?.personas],
  );
  const subjectSearchLabel = useCallback(
    (subject: LtmSubject) => {
      if (!subject.ref) return localizeUi("ui.longTermMemory.memoryvault.unresolvedSubject");
      return (
        subjectLabelsByKind[subject.ref.kind as keyof typeof subjectLabelsByKind]?.get(subject.ref.id)?.label ??
        localizeUi("ui.longTermMemory.memoryvault.unresolvedSubject")
      );
    },
    [localizeUi, subjectLabelsByKind],
  );
  // The list filters with a deferred copy of the search, so the field updates at once and React
  // renders the filtered rows in the background, dropping that render when another key arrives.
  const deferredSearch = useDeferredValue(search);
  // The haystack of every note is built once per notes list, not once per keystroke.
  const searchIndex = useMemo(
    () =>
      new Map((notes.data?.displayed ?? []).map((note) => [note.id, searchable(note, notesById, subjectSearchLabel)])),
    [notes.data?.displayed, notesById, subjectSearchLabel],
  );
  const visible = useMemo(() => {
    const query = deferredSearch.trim().toLocaleLowerCase();
    return (notes.data?.displayed ?? [])
      .filter(
        (note) =>
          (statusFilter === "all" || note.status === statusFilter) &&
          (sourceFilter ? note.type === "source" : note.type !== "source") &&
          (!filterModes.length || filterModes.some((mode) => note.modes.includes(mode))) &&
          (!activeBranchFilter || inheritedFrom?.get(note.id)?.chatId === activeBranchFilter) &&
          (!query || searchIndex.get(note.id)?.includes(query)),
      )
      .sort((left, right) =>
        sort === "title"
          ? memoryLabel(left).localeCompare(memoryLabel(right))
          : sort === "created"
            ? right.createdAt.localeCompare(left.createdAt)
            : right.updatedAt.localeCompare(left.updatedAt),
      );
  }, [
    activeBranchFilter,
    deferredSearch,
    filterModes,
    inheritedFrom,
    memoryLabel,
    notes.data?.displayed,
    searchIndex,
    sort,
    sourceFilter,
    statusFilter,
  ]);
  // The Graph shows what the List would for this place, search and branch, whatever its status, kind and mode filters.
  const graphNotes = useMemo(() => {
    const query = deferredSearch.trim().toLocaleLowerCase();
    return (notes.data?.displayed ?? []).filter(
      (note) =>
        (!activeBranchFilter || inheritedFrom?.get(note.id)?.chatId === activeBranchFilter) &&
        (!query || searchIndex.get(note.id)?.includes(query)),
    );
  }, [activeBranchFilter, deferredSearch, inheritedFrom, notes.data?.displayed, searchIndex]);
  // The Timeline lays out the same notes as the Graph, but a search dims what it misses instead of removing it, so the
  // order of the rest stays readable.
  const timelineNotes = useMemo(
    () =>
      (notes.data?.displayed ?? []).filter(
        (note) => !activeBranchFilter || inheritedFrom?.get(note.id)?.chatId === activeBranchFilter,
      ),
    [activeBranchFilter, inheritedFrom, notes.data?.displayed],
  );
  const timelineMatchIds = useMemo(
    () => (deferredSearch.trim() ? new Set(graphNotes.map((note) => note.id)) : null),
    [deferredSearch, graphNotes],
  );
  // soup/tour: with nothing of the user's to draw, Mari's Graph stop draws an example instead of an empty box.
  // Sources do not count: the Graph hides them by default, so a place holding only sources draws nothing.
  const exampleNotes = useMemo(
    () =>
      exampleGraph && notes.data && !notes.data.displayed.some((note) => note.type !== "source")
        ? exampleGraphNotes(localizeUi)
        : null,
    [exampleGraph, notes.data, localizeUi],
  );
  // "Show more" counts apply to one list: a new search, filter, sort or place starts again at the limit.
  const shownRowsKey = JSON.stringify([
    contextKey,
    target?.id,
    secondaryTarget?.id,
    activeBranchFilter,
    deferredSearch,
    statusFilter,
    sourceFilter,
    filterModes,
    sort,
  ]);
  const [shownRows, setShownRows] = useState({ key: shownRowsKey, counts: noShownRowCounts });
  if (shownRows.key !== shownRowsKey && shownRows.counts !== noShownRowCounts)
    setShownRows({ key: shownRowsKey, counts: noShownRowCounts });
  const shownRowCounts = shownRows.key === shownRowsKey ? shownRows.counts : noShownRowCounts;
  // Under one status every row has it; with all of them, archived memories leave their type for one group at the end.
  const archivedApart = statusFilter === "all" && !sourceFilter;
  const navigatorGroups = useMemo(
    () =>
      [
        ...groupedNoteTypes.map(({ type, labelKey }) => ({
          type: type as NavigatorGroupKey,
          labelKey,
          group: visible.filter((note) => note.type === type && !(archivedApart && note.status === "archived")),
        })),
        {
          type: "archived" as const,
          labelKey: "ui.longTermMemory.memoryvault.archivedGroup",
          group: archivedApart ? visible.filter((note) => note.status === "archived") : [],
        },
      ].flatMap(({ type, labelKey, group }) => {
        if (!group.length) return [];
        const shown = group.slice(0, shownRowCounts[type] ?? vaultGroupRowLimit).map((note) => ({
          note,
          preview: preview(note, deferredSearch, localizeUi, notesById, subjectSearchLabel),
          originKey: originLabelKey(note, notesById),
        }));
        return [{ type, labelKey, count: group.length, shown, nextNoteId: group[shown.length]?.id }];
      }),
    [archivedApart, deferredSearch, localizeUi, notesById, shownRowCounts, subjectSearchLabel, visible],
  );
  // The first type group opens by itself, once per place: remembering its type keeps it open if a group sorted above
  // it appears later (a saved Character memory), and leaves the user's own toggles alone. Archived stays closed.
  const autoOpenGroup = useRef({ placeKey: "", type: "" });
  const firstTypeGroup = navigatorGroups.find(({ type }) => type !== "archived");
  if (firstTypeGroup && autoOpenGroup.current.placeKey !== (target?.id ?? "")) {
    autoOpenGroup.current = { placeKey: target?.id ?? "", type: firstTypeGroup.type };
  }
  // Show more moves focus to the first row it adds, so keyboard users continue where the list grew.
  const focusRowAfterShowMore = useRef<string | null>(null);
  const showMoreRows = (type: NavigatorGroupKey, shownCount: number, nextNoteId: string | undefined) => {
    focusRowAfterShowMore.current = nextNoteId ?? null;
    setShownRows({ key: shownRowsKey, counts: { ...shownRowCounts, [type]: shownCount + vaultGroupRowLimit } });
  };
  useEffect(() => {
    const noteId = focusRowAfterShowMore.current;
    if (!noteId) return;
    focusRowAfterShowMore.current = null;
    navigatorScrollRef.current
      ?.querySelector<HTMLElement>(`[data-ltm-note-id="${CSS.escape(noteId)}"] button`)
      ?.focus();
  }, [shownRows]);
  const hasFilterableNotes = allNotes.length > 0 && (sourceFilter || allNotes.some((note) => note.type !== "source"));
  const clearNavigatorFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setSourceFilter(false);
    setSort("updated");
    setFilterModes([...modes]);
    setBranchFilter(null);
  };
  const hiddenChecked = [...checked].filter((id) => !visible.some((note) => note.id === id)).length;
  const confirmationScopeTargets = {
    chats: scopeTargets.data?.chats ?? [],
    groups: scopeTargets.data?.groups ?? [],
    characters: scopeTargets.data?.characters ?? [],
    personas: scopeTargets.data?.personas ?? [],
  };
  const confirmationScopeLabel = (note: LtmNote) => {
    const targetLabel = (targets: ReadonlyArray<{ id: string; label: string }>, id: string) =>
      targets.find((target) => target.id === id)?.label ?? id;
    const labels = [
      ...getLtmScopeChatIds(note.scope).map((id) => {
        const target = confirmationScopeTargets.chats.find((candidate) => candidate.id === id);
        return target ? chatPlaceLabel(target) : id;
      }),
      ...getLtmScopeGroupIds(note.scope).map((id) => targetLabel(confirmationScopeTargets.groups, id)),
      ...(note.scope.characterIds ?? []).map((id) => targetLabel(confirmationScopeTargets.characters, id)),
      ...getLtmScopePersonaIds(note.scope).map((id) => targetLabel(confirmationScopeTargets.personas, id)),
    ];
    return labels.length ? labels.join(", ") : localizeUi("ui.longTermMemory.memoryvault.allMemories");
  };
  // "Select visible" leaves the Archived group alone, open or closed: it starts closed, and a bulk change must not
  // reach memories nobody can see. Archived memories can still be ticked by hand.
  const selectable = visible.filter((note) => note.type !== "source" && !(archivedApart && note.status === "archived"));
  const toggleVisibleSelection = (selected: boolean) =>
    setChecked((current) => {
      const visibleIds = selectable.map((note) => note.id);
      return selected
        ? new Set([...current, ...visibleIds])
        : new Set([...current].filter((id) => !visibleIds.includes(id)));
    });
  const dirty = Boolean(draft) && fingerprint(draft) !== saved;
  // "Saved" only while nothing changed since; an edit hides it even where `saveState` was not reset.
  const saveStatus =
    saveState === "saving"
      ? localizeUi("ui.longTermMemory.memoryvault.saving")
      : saveState === "saved" && !dirty
        ? localizeUi("ui.longTermMemory.memoryvault.saved")
        : "";
  const sourceDerivedQuery = useQuery({
    ...derivedNotesQueryOptions(draft?.id ?? ""),
    enabled: draft?.type === "source" && !isNew,
  });
  const sourceDerived = sourceDerivedQuery.data?.memories ?? [];
  const incomingLinks = draft
    ? linkContextNotes.filter((note) => note.links.some((link) => link.target === draft.id))
    : [];
  const outgoingLinks = draft?.links.filter((link) => link.relation !== "extracted_from") ?? [];
  // Where the memory came from, not a relation: Memory info names these under "Where it came from".
  const extractedFrom = draft?.links.filter((link) => link.relation === "extracted_from") ?? [];
  const linkedLabel = (link: LtmLink) =>
    deletedLinkIds?.has(link.target) && !linkTitlesById.has(link.target)
      ? localizeUi("ui.longTermMemory.memoryvault.deletedMemory")
      : memoryLabel(linkTitlesById.get(link.target));
  const targets = useMemo<Target[]>(
    () =>
      uniqueById([
        {
          id: "all",
          label: localizeUi("ui.longTermMemory.memoryvault.allMemories"),
        },
        ...(props.chatId
          ? [
              {
                id: `chat:${props.chatId}`,
                label: props.chatName ?? localizeUi("ui.longTermMemory.memoryvault.currentChat"),
                scope: { chatId: props.chatId, chatIds: [props.chatId] },
              },
            ]
          : []),
        ...(scopeTargets.data?.chats ?? []).map((chat) => {
          const place = chatPlaceParts(chat);
          return {
            id: `chat:${chat.id}`,
            label: place.label,
            chatName: place.chat,
            scope: { chatId: chat.id, chatIds: [chat.id] },
          };
        }),
        ...(scopeTargets.data?.groups ?? []).map((group) => ({
          id: `group:${group.id}`,
          label: localizeUi("ui.longTermMemory.memoryvault.groupBranches", {
            group: group.label,
          }),
          scope: { groupId: group.id },
        })),
        ...(scopeTargets.data?.characters ?? []).map((character) => ({
          id: `character:${character.id}`,
          label: character.label,
          scope: { characterIds: [character.id] },
        })),
        ...(scopeTargets.data?.personas ?? []).map((persona) => ({
          id: `persona:${persona.id}`,
          label: persona.label,
          comment: persona.comment,
          scope: { personaId: persona.id },
        })),
      ]),
    [localizeUi, props.chatId, props.chatName, scopeTargets.data],
  );
  const targetsById = useMemo(() => indexById(targets), [targets]);
  const scopeIndexes = useMemo(() => buildScopeIndexes(scopeTargets.data?.chats ?? []), [scopeTargets.data?.chats]);
  const currentChat = props.chatId ? scopeIndexes.chatsById.get(props.chatId) : undefined;
  const selectedChat =
    target?.id.startsWith("chat:") && target.scope?.chatIds?.length === 1
      ? scopeIndexes.chatsById.get(target.scope.chatIds[0])
      : undefined;
  const selectedCharacterId =
    target?.scope?.characterIds?.length === 1 ? target.scope.characterIds[0] : (selectedChat?.characterIds[0] ?? "");
  const scopeChats = useMemo(() => scopeTargets.data?.chats ?? [], [scopeTargets.data?.chats]);
  const scopeGroups = useMemo(() => {
    const chatIds = new Set(scopeChats.map((chat) => chat.id));
    return (scopeTargets.data?.groups ?? [])
      .map((group) => ({
        ...group,
        chatIds: group.chatIds.filter((id) => chatIds.has(id)),
      }))
      .filter((group) => group.chatIds.length);
  }, [scopeChats, scopeTargets.data?.groups]);
  const conversations = useMemo(
    () =>
      deriveScopeConversations(scopeChats, scopeGroups, "", scopeIndexes, (group) =>
        localizeUi("ui.longTermMemory.memoryvault.groupBranches", {
          group: group.label,
        }),
      ),
    [localizeUi, scopeIndexes, scopeChats, scopeGroups],
  );
  const characterScopeTargets = useMemo(
    () => (scopeTargets.data?.characters ?? []).map((character) => targetsById.get(`character:${character.id}`)!),
    [scopeTargets.data?.characters, targetsById],
  );
  const currentCharacterTarget = useMemo<Target | null>(
    () =>
      currentChat?.characterIds.length
        ? {
            id: `character:${currentChat.characterIds[0]}`,
            label:
              targetsById.get(`character:${currentChat.characterIds[0]}`)?.label ??
              localizeUi("ui.longTermMemory.memoryvault.current"),
            scope: { characterIds: [currentChat.characterIds[0]] },
          }
        : null,
    [currentChat, localizeUi, targetsById],
  );
  const pickerCharacterScopeTargets = useMemo(
    () => uniqueById([...(currentCharacterTarget ? [currentCharacterTarget] : []), ...characterScopeTargets]),
    [characterScopeTargets, currentCharacterTarget],
  );
  // The primary picker folds the selected character into a place so the place also
  // shows that character's memories. The secondary place stays literal: otherwise
  // its scope becomes "the place OR the primary character" and the AND view
  // collapses back to the primary character alone.
  const conversationScopeTargetsFor = useCallback(
    (characterId: string) =>
      conversations.map((conversation) => {
        const [kind, id] = conversation.id.split(/:(.+)/, 2);
        return {
          id: conversation.id,
          label: conversation.label,
          scope:
            kind === "group"
              ? {
                  groupId: id,
                  chatIds: conversation.chatIds,
                  ...(characterId ? { characterIds: [characterId] } : {}),
                }
              : {
                  chatId: id,
                  chatIds: [id],
                  ...(characterId ? { characterIds: [characterId] } : {}),
                },
        };
      }),
    [conversations],
  );
  const conversationScopeTargets = useMemo(
    () => conversationScopeTargetsFor(selectedCharacterId),
    [conversationScopeTargetsFor, selectedCharacterId],
  );
  const secondaryConversationScopeTargets = useMemo(
    () => conversationScopeTargetsFor(""),
    [conversationScopeTargetsFor],
  );
  const currentConversationScopeTarget = useMemo<Target | null>(
    () =>
      currentChat
        ? {
            id: `chat:${currentChat.id}`,
            label:
              conversationScopeTargets.find((candidate) => candidate.id === `chat:${currentChat.id}`)?.label ??
              props.chatName ??
              localizeUi("ui.longTermMemory.memoryvault.currentChat"),
            scope: scopeTargets.data?.currentScope ?? { chatId: currentChat.id, chatIds: [currentChat.id] },
          }
        : null,
    [conversationScopeTargets, currentChat, localizeUi, props.chatName, scopeTargets.data?.currentScope],
  );
  // The secondary place stays literal for the current chat too. Reusing currentScope
  // here would fold the primary character (and persona) into the second place, so
  // "A AND (B OR A)" collapses back to A.
  const secondaryCurrentConversationScopeTarget = useMemo<Target | null>(
    () =>
      currentChat
        ? {
            id: `chat:${currentChat.id}`,
            label:
              currentConversationScopeTarget?.label ??
              props.chatName ??
              localizeUi("ui.longTermMemory.memoryvault.currentChat"),
            scope: chatOnlyLtmScope(currentChat.id),
          }
        : null,
    [currentChat, currentConversationScopeTarget?.label, localizeUi, props.chatName],
  );
  const personaScopeTargets = useMemo(
    () => targets.filter((candidate) => candidate.id.startsWith("persona:")),
    [targets],
  );
  const characterComments = useMemo(
    () =>
      new Map(
        (scopeTargets.data?.characters ?? []).map((character) => [`character:${character.id}`, character.comment]),
      ),
    [scopeTargets.data?.characters],
  );
  // One place list for both Vault filters. A chat with branches is one entry whose scope already covers every
  // branch, so memories assigned to a single branch still show under it.
  const vaultPlaceOptions = useCallback(
    (secondary: boolean, selected: Target | null) => {
      type VaultPlaceOption = ScopeTarget & { target: Target | null };
      const place = (kind: ScopeTarget["kind"], candidate: Target, extra: Partial<VaultPlaceOption> = {}) =>
        ({
          id: candidate.id,
          label: candidate.label,
          comment: candidate.comment,
          kind,
          sourceScope: candidate.scope,
          target: candidate,
          ...extra,
        }) satisfies VaultPlaceOption;
      const current = secondary ? secondaryCurrentConversationScopeTarget : currentConversationScopeTarget;
      const kindOf = (id: string) =>
        id.startsWith("character:") ? "character" : id.startsWith("persona:") ? "persona" : "chat";
      return uniqueById<VaultPlaceOption>([
        secondary
          ? {
              id: "all",
              label: localizeUi("ui.longTermMemory.memoryvault.noSecondPlace"),
              kind: "all",
              pinned: "all",
              target: null,
            }
          : {
              ...place("all", targets[0]!),
              label: localizeUi("ui.longTermMemory.sourcesworkspace.all"),
              pinned: "all",
            },
        ...(current
          ? [
              place("chat", current, {
                label: localizeUi("ui.longTermMemory.memoryvault.current"),
                comment: current.label,
                pinned: "current",
              }),
            ]
          : []),
        ...(secondary ? secondaryConversationScopeTargets : conversationScopeTargets).map((candidate) =>
          candidate.id.startsWith("group:")
            ? place("chat", candidate, {
                comment: localizeUi("ui.longTermMemory.sourcesworkspace.allBranches"),
                searchText: candidate.scope.chatIds.map((id) => scopeIndexes.chatsById.get(id)?.label ?? id).join(" "),
              })
            : place("chat", candidate),
        ),
        ...pickerCharacterScopeTargets.map((candidate) =>
          place("character", candidate, { comment: characterComments.get(candidate.id) }),
        ),
        ...personaScopeTargets.map((candidate) => place("persona", candidate)),
        // A place that has since been deleted stays selectable under its last label.
        ...(selected && selected.id !== "all" ? [place(kindOf(selected.id), selected)] : []),
      ]);
    },
    [
      characterComments,
      conversationScopeTargets,
      currentConversationScopeTarget,
      localizeUi,
      personaScopeTargets,
      pickerCharacterScopeTargets,
      scopeIndexes.chatsById,
      secondaryConversationScopeTargets,
      secondaryCurrentConversationScopeTarget,
      targets,
    ],
  );
  // Built once per change of their inputs: each list holds an entry per character, so a keystroke must not rebuild it.
  const primaryPlaceOptions = useMemo(() => vaultPlaceOptions(false, target), [target, vaultPlaceOptions]);
  const secondaryPlaceOptions = useMemo(
    () => vaultPlaceOptions(true, secondaryTarget),
    [secondaryTarget, vaultPlaceOptions],
  );
  const memoryPresence = scopeTargets.data?.memoryPresence;
  const hasMemories = useMemo(
    () => (memoryPresence ? buildScopeMemoryPresence(memoryPresence) : null),
    [memoryPresence],
  );
  const placeMemoryGroups = hasMemories
    ? {
        has: (option: ScopeTarget) => hasMemories(option.sourceScope),
        withLabel: localizeUi("ui.longTermMemory.memoryvault.withMemories"),
        withoutLabel: localizeUi("ui.longTermMemory.memoryvault.noMemories"),
      }
    : undefined;
  const sortScopeTargets: Target[] = [
    {
      id: "title",
      label: localizeUi("ui.longTermMemory.memoryvault.sortTitle"),
    },
    {
      id: "created",
      label: localizeUi("ui.longTermMemory.memoryvault.sortCreated"),
    },
  ];
  const activeFilterLabels = [
    search.trim() ? localizeUi("ui.longTermMemory.memoryvault.filteredEmptySearch", { value1: search.trim() }) : "",
    statusFilter !== "all"
      ? localizeUi("ui.longTermMemory.memoryvault.filteredEmptyStatus", { value1: statusLabel(statusFilter) })
      : "",
    filterModes.length < modes.length
      ? `${localizeUi("ui.longTermMemory.memoryvault.availableModes")}: ${filterModes.map(modeLabel).join(", ")}`
      : "",
    sourceFilter ? localizeUi("ui.longTermMemory.memoryvault.filteredEmptySourcesOnly") : "",
    activeBranchName ? localizeUi("ui.longTermMemory.memoryvault.fromBranch", { value1: activeBranchName }) : "",
    sort !== "updated"
      ? localizeUi("ui.longTermMemory.memoryvault.filteredEmptySort", {
          value1: sortScopeTargets.find((candidate) => candidate.id === sort)?.label ?? sort,
        })
      : "",
  ].filter(Boolean);
  // Every filter that is not at its default. The Filters button counts them, open or closed, and names them on hover.
  const activeRefinements = [
    statusFilter !== "all" ? statusLabel(statusFilter) : "",
    sort !== "updated"
      ? localizeUi("ui.longTermMemory.memoryvault.refineActiveSort", {
          value1: sortScopeTargets.find((candidate) => candidate.id === sort)?.label ?? sort,
        })
      : "",
    secondaryTarget
      ? localizeUi("ui.longTermMemory.memoryvault.refineActivePlace", { value1: targetDisplayLabel(secondaryTarget) })
      : "",
    filterModes.length < modes.length
      ? `${localizeUi("ui.longTermMemory.memoryvault.availableModes")}: ${filterModes.map(modeLabel).join(", ")}`
      : "",
  ].filter(Boolean);
  const clearRefinements = () => {
    setStatusFilter("all");
    setSort("updated");
    setFilterModes([...modes]);
    if (secondaryTarget) selectSecondaryTarget(null);
  };
  const scopeEntryLabel = secondaryTarget
    ? localizeUi("ui.longTermMemory.memoryvault.combinedScope", {
        first: targetDisplayLabel(target) || localizeUi("ui.longTermMemory.memoryvault.allMemories"),
        second: targetDisplayLabel(secondaryTarget),
      })
    : targetDisplayLabel(target) || localizeUi("ui.longTermMemory.memoryvault.allMemories");
  const pickerTargets = useMemo<PickerTarget[]>(() => {
    const localSubjectFamily = draft?.subjects
      ?.find((subject) => subject.ref?.kind === "local_character")
      ?.ref?.id?.split(":")[0];
    return [
      ...(scopeTargets.data?.chats ?? []).map((chat) => ({
        kind: "chat" as const,
        id: chat.id,
        label: chatPlaceLabel(chat),
      })),
      ...(scopeTargets.data?.groups ?? []).map((group) => ({
        kind: "group" as const,
        id: group.id,
        label: group.label,
      })),
      ...(scopeTargets.data?.characters ?? []).map((character) => ({
        kind: "character" as const,
        id: character.id,
        label: character.label,
        comment: character.comment,
      })),
      ...(scopeTargets.data?.personas ?? []).map((persona) => ({
        kind: "persona" as const,
        id: persona.id,
        label: persona.label,
        comment: persona.comment,
      })),
      ...(localCharacters.data ?? [])
        .filter((character) => !localSubjectFamily || character.familyId === localSubjectFamily)
        .map((character) => ({
          kind: "local_character" as const,
          id: character.id,
          label: character.label,
          comment: character.comment,
        })),
    ];
  }, [
    scopeTargets.data?.characters,
    scopeTargets.data?.chats,
    scopeTargets.data?.groups,
    localCharacters.data,
    scopeTargets.data?.personas,
    draft?.subjects,
  ]);
  const availabilityTargets = useMemo<AvailabilityTargets>(() => {
    const chats = scopeTargets.data?.chats ?? [];
    const groups = scopeTargets.data?.groups ?? [];
    const byGroup = new Map<string, AvailabilityChatTarget[]>();
    for (const chat of chats) {
      if (!chat.groupId) continue;
      const members = byGroup.get(chat.groupId) ?? [];
      members.push({
        id: chat.id,
        label: chat.label,
        mode: chat.mode,
        groupId: chat.groupId,
        characterIds: chat.characterIds,
        personaId: chat.personaId,
      });
      byGroup.set(chat.groupId, members);
    }
    const familyTargets = groups.map((group) => {
      const members = byGroup.get(group.id) ?? [];
      return {
        id: group.id,
        label: group.label,
        comment: localizeUi("ui.longTermMemory.sourcesworkspace.allBranches"),
        searchText: members.map((member) => member.label).join(" "),
        groupId: group.id,
        chatIds: group.chatIds,
        members,
      } satisfies AvailabilityChatTarget;
    });
    const ungroupedTargets = chats
      .filter((chat) => !chat.groupId)
      .map(
        (chat) =>
          ({
            id: chat.id,
            label: chat.label,
            mode: chat.mode,
            characterIds: chat.characterIds,
            personaId: chat.personaId,
          }) satisfies AvailabilityChatTarget,
      );
    return {
      characters: (scopeTargets.data?.characters ?? []).map((character) => ({
        id: character.id,
        label: character.label,
        comment: character.comment,
      })),
      personas: (scopeTargets.data?.personas ?? []).map((persona) => ({
        id: persona.id,
        label: persona.label,
        comment: persona.comment,
      })),
      chats: [...familyTargets, ...ungroupedTargets],
      branches: deriveScopeBranchChats(chats).map(
        (chat) =>
          ({
            id: chat.id,
            label: chatPlaceLabel(chat),
            mode: chat.mode,
            groupId: chat.groupId ?? undefined,
            characterIds: chat.characterIds,
            personaId: chat.personaId,
          }) satisfies AvailabilityChatTarget,
      ),
    };
  }, [
    localizeUi,
    scopeTargets.data?.chats,
    scopeTargets.data?.characters,
    scopeTargets.data?.groups,
    scopeTargets.data?.personas,
  ]);
  const subjectLabel = (subject: LtmSubject) => {
    if (subject.ref)
      return scopeTargetLabel(subject.ref.kind, subject.ref.id, pickerTargets, {
        character: localizeUi("ui.longTermMemory.memoryvault.deletedCharacter"),
        persona: localizeUi("ui.longTermMemory.memoryvault.missingPersona"),
        // Missing only once the names have loaded.
        local_character: localCharacters.data
          ? localizeUi("ui.longTermMemory.memoryvault.missingLocalCharacter")
          : localCharacters.isError
            ? localizeUi("ui.longTermMemory.memoryvault.unresolvedSubject")
            : localizeUi("ui.longTermMemory.memoryvault.loadingLocalCharacter"),
      });
    return localizeUi("ui.longTermMemory.memoryvault.unresolvedSubject");
  };
  const unavailablePlaceLabels = {
    chat: localizeUi("ui.longTermMemory.memoryvault.unavailableChat"),
    group: localizeUi("ui.longTermMemory.memoryvault.unavailableChat"),
    character: localizeUi("ui.longTermMemory.memoryvault.unavailableCharacter"),
    persona: localizeUi("ui.longTermMemory.memoryvault.unavailablePersona"),
  };
  // Row line: where the memory is available and who it is about, as plain values for the memoized row.
  const rowPlaces = (note: LtmNote): RowPlace[] | undefined => {
    if (note.type === "source") return undefined;
    if (!hasExplicitScope(note.scope))
      return [{ label: localizeUi("ui.longTermMemory.memoryvault.availableEverywhere") }];
    const entries = availabilityEntries(note.scope, pickerTargets, unavailablePlaceLabels, availabilityTargets.chats);
    // The memory is exactly where the writer is looking, so a chip for that place says nothing.
    const viewed = new Set([target?.id, secondaryTarget?.id].filter((id) => id && id !== "all"));
    // The "From branch" button names that branch, so its chip would say the same thing twice. While one branch is
    // filtered the button is absent and the chip stays.
    const fromBranchChatId = activeBranchFilter ? undefined : inheritedFrom?.get(note.id)?.chatId;
    return entries
      .filter((entry) => !viewed.has(`${entry.kind}:${entry.id}`))
      .filter((entry) => !(fromBranchChatId && entry.kind === "chat" && entry.id === fromBranchChatId))
      .map((entry) => {
        const chat = entry.kind === "chat" ? scopeIndexes.chatsById.get(entry.id) : undefined;
        return chat ? chatPlaceParts(chat) : { label: entry.label };
      });
  };
  // Tidy with AI follows the place picker when it names a chat (a chat with branches is a group: entry), as the place
  // or as "Combine with place": it reads the memories that list's scopes all match, and names each suggestion's
  // availability as the rows do (without hiding the viewed place, since the suggestions differ).
  const tidyPlaces = [
    ...(target && target.id !== "all" ? [{ place: target, scope: notesScope ?? target.scope }] : []),
    ...(secondaryTarget ? [{ place: secondaryTarget, scope: secondaryNotesScope }] : []),
  ].filter((entry): entry is { place: Target; scope: LtmScope } => Boolean(entry.scope));
  const tidyFilter: LtmAiCheckFilter | undefined = tidyPlaces.some(({ place }) => /^(chat|group):/u.test(place.id))
    ? {
        scope: tidyPlaces.length === 1 ? tidyPlaces[0]!.scope : tidyPlaces.map(({ scope }) => scope),
        label:
          tidyPlaces.length === 1
            ? targetDisplayLabel(tidyPlaces[0]!.place)
            : localizeUi("ui.longTermMemory.memoryvault.combinedScope", {
                first: targetDisplayLabel(tidyPlaces[0]!.place),
                second: targetDisplayLabel(tidyPlaces[1]!.place),
              }),
      }
    : undefined;
  // Available to an unfiltered run too: All memories can suggest changes in several places.
  const tidyPlaceLabel = (scope: LtmScope) =>
    hasExplicitScope(scope)
      ? availabilityEntries(scope, pickerTargets, unavailablePlaceLabels, availabilityTargets.chats)
          .map((entry) => entry.label)
          .join(", ")
      : localizeUi("ui.longTermMemory.memoryvault.availableEverywhere");
  // The age sits on the title line; its tooltip is "Updated" and the full date and time.
  const rowUpdated = (note: LtmNote) => formatAge(note.updatedAt, locale, Date.now()) || undefined;
  const rowUpdatedTitle = (note: LtmNote) =>
    Number.isFinite(Date.parse(note.updatedAt))
      ? localizeUi("ui.longTermMemory.memoryvault.rowUpdated", {
          value1: new Date(note.updatedAt).toLocaleString(locale),
        })
      : undefined;
  // "About Rika" repeats a title that already names every subject, so it is dropped then.
  const rowSubjects = (note: LtmNote) => {
    if (!note.subjects?.length) return undefined;
    const title = memoryLabel(note);
    const labels = note.subjects.map(subjectLabel);
    // Whole words only, so a subject "Al" is not named by the title "Always late".
    const names = (label: string) =>
      Boolean(label) &&
      new RegExp(`(^|[^\\p{L}\\p{N}])${label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(
        title,
      );
    if (labels.every(names)) return undefined;
    return localizeUi("ui.longTermMemory.memoryvault.rowAbout", { value1: labels.join(" · ") });
  };
  // The place filter (not the filters) is what hides every memory: say so and offer Show all.
  const placeHidesMemories = (target?.id !== "all" || Boolean(secondaryTarget)) && (memoryPresence?.length ?? 0) > 0;
  const sourceNoteCount = allNotes.filter((note) => note.type === "source").length;
  // A blank new memory starts empty by design, so its empty text is flagged only once a save has refused it.
  const emptyDetailInvalid = (text: string) => !text.trim() && (!isNew || validation.length > 0);
  async function showAllMemories() {
    if (target?.id !== "all" && !(await selectTarget(targets[0]!))) return;
    selectSecondaryTarget(null);
  }
  const draftOriginKey = draft ? originLabelKey(draft, notesById) : undefined;
  const provenanceSourceLabel = () => {
    if (!draft?.provenance) return "";
    if (draft.provenance.kind === "character")
      return localizeUi("ui.longTermMemory.memoryvault.characterRecord", {
        name: scopeTargetLabel("character", draft.provenance.sourceId, targets),
      });
    // An Advanced Memory scene recap is the host's summary of that chat.
    if (draft.provenance.kind === "chat_summary" || draft.provenance.kind === "advanced_memory")
      return localizeUi("ui.longTermMemory.memoryvault.chatSummary", {
        title: scopeTargetLabel("chat", draft.provenance.sourceId, targets),
      });
    if (draft.provenance.kind === "chat_transcript")
      return localizeUi("ui.longTermMemory.memoryvault.chatMessages", {
        title: scopeTargetLabel("chat", draft.provenance.sourceId, targets),
      });
    if (draft.provenance.kind === "package_record") return localizeUi("ui.longTermMemory.memoryvault.fromSlurp");
    return localizeUi("ui.longTermMemory.memoryvault.lorebook");
  };

  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (!openedNoteId) return;
    const loadSession = ++noteLoadSession.current;
    const requestContext = contextKey;
    void request<LtmNote>(`/notes/${encodeURIComponent(openedNoteId)}`)
      .then((note) => {
        if (loadSession !== noteLoadSession.current || requestContext !== targetContextKey.current) return;
        return openNote(note, requestContext);
      })
      .catch(() => {
        if (loadSession === noteLoadSession.current && requestContext === targetContextKey.current)
          setError(localizeUi("ui.longTermMemory.memoryvault.requestedMemoryUnavailable"));
      });
  }, [openedNoteId, contextKey]);
  useEffect(() => {
    if (!recoveryHandoff) return;
    const next = recoveredNote(recoveryHandoff, localizeUi);
    // Another memory for the editor, so a save still running for the previous one does not land on it.
    editorSession.current += 1;
    setDraft(next);
    setSaved("");
    setIsNew(true);
    setRecoverySuggestionId(recoveryHandoff.rejectedSuggestionId ?? null);
    setKeywordInput("");
    setError("");
    setNotice(localizeUi("ui.longTermMemory.memoryvault.reviewRecoveredSuggestion"));
    setMobilePaneAndFocus("workbench");
  }, [recoveryHandoff?.key]);
  useEffect(() => {
    const pending = renameTriggerRef.current;
    if (renamingSectionKey || busy || !pending) return;
    renameTriggerRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const buttons = [...(vaultRef.current?.querySelectorAll<HTMLElement>("[data-ltm-rename-detail]") ?? [])];
    const target =
      pending.element instanceof HTMLElement && pending.element.isConnected
        ? pending.element
        : buttons[Math.min(pending.index, buttons.length - 1)];
    target?.focus();
  }, [renamingSectionKey, busy]);
  // A rename that is running keeps its dialog open.
  const closeRename = () => {
    if (busy) return;
    setRenamingSectionKey(null);
    setRenamedSectionKey("");
    setRenamePreview(null);
  };
  function finishUnsavedDecision(decision: "save" | "discard" | "stay") {
    const resolve = unsavedResolveRef.current;
    unsavedResolveRef.current = null;
    setUnsavedNavigation(null);
    resolve?.(decision);
  }
  async function confirmLeave(next: string) {
    if (!dirtyRef.current) return true;
    const decision = await new Promise<"save" | "discard" | "stay">((resolve) => {
      unsavedResolveRef.current = resolve;
      setUnsavedNavigation(next);
    });
    if (decision === "save") return save();
    return decision === "discard";
  }
  async function selectTarget(next: Target) {
    if (
      !(await confirmLeave(
        localizeUi("ui.longTermMemory.memoryvault.openingTarget", {
          target: next.label,
        }),
      ))
    )
      return false;
    editorSession.current += 1;
    noteLoadSession.current += 1;
    setTarget(next);
    setDraft(null);
    setAvailabilityOpen(false);
    setChecked(new Set());
    dismissArchiveToast();
    setSaved("");
    setIsNew(false);
    setRecoverySuggestionId(null);
    setLinkTarget("");
    setLinkRelation("involves");
    setKeywordInput("");
    setSectionKey("");
    setAddingSection(false);
    setMobilePane("navigator");
    return true;
  }
  function selectSecondaryTarget(next: Target | null) {
    setSecondaryTarget(next);
    setChecked(new Set());
  }
  async function openNote(note: LtmNote, expectedContextKey = targetContextKey.current) {
    if (expectedContextKey !== targetContextKey.current) return;
    if (
      !(await confirmLeave(
        localizeUi("ui.longTermMemory.memoryvault.openingTarget", {
          target: memoryLabel(note),
        }),
      ))
    )
      return;
    if (expectedContextKey !== targetContextKey.current) return;
    const next = structuredClone(note);
    editorSession.current += 1;
    setDraft(next);
    setAvailabilityOpen(false);
    setSaved(fingerprint(next));
    setSaveState("idle");
    setIsNew(false);
    setRecoverySuggestionId(null);
    setLinkTarget("");
    setLinkRelation("involves");
    setKeywordInput("");
    setSectionKey("");
    setAddingSection(false);
    setError("");
    setNotice("");
    setMobilePaneAndFocus("workbench");
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({
        behavior: detailScrollBehavior(),
        block: "nearest",
      }),
    );
  }
  async function startNew() {
    if (!(await confirmLeave(localizeUi("ui.longTermMemory.memoryvault.creatingNewMemory")))) return;
    const next = newNote(target?.scope ?? {}, localizeUi);
    next.modes = props.chatMode ? [props.chatMode] : [];
    // With a character in scope (the picked place's, else the chat's when no place is picked or it is All), the
    // memory starts on that character and as a Character memory about them, not as a World memory in another
    // character's place. A picked persona or group place keeps its own scope.
    const placeIsPicked = target && target.id !== "all" && target.scope;
    const characterId = selectedCharacterId || (placeIsPicked ? "" : (currentChat?.characterIds[0] ?? ""));
    if (characterId) {
      const type: LtmNoteType = "character";
      next.scope = { characterIds: [characterId] };
      next.type = type;
      next.id = `${prefixes[type]}_${randomId()}`;
      next.subjects = [{ key: `character:${characterId}`, ref: { kind: "character", id: characterId } }];
      next.sections = { [suggestedDetailKey(type)]: Object.values(next.sections)[0]! };
    }
    editorSession.current += 1;
    setDraft(next);
    setValidation([]);
    setAvailabilityOpen(false);
    setSaved("");
    setIsNew(true);
    setRecoverySuggestionId(null);
    setLinkTarget("");
    setLinkRelation("involves");
    setKeywordInput("");
    setSectionKey("");
    setAddingSection(false);
    setMobilePaneAndFocus("workbench");
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({
        behavior: detailScrollBehavior(),
        block: "nearest",
      }),
    );
  }
  useEffect(() => {
    if (!createMemoryRequest) return;
    onCreateMemoryRequestHandled?.();
    void startNew();
  }, [createMemoryRequest]);
  async function closeDraft() {
    if (!(await confirmLeave(localizeUi("ui.longTermMemory.memoryvault.closingThisMemory")))) return;
    clearDraft();
  }
  function clearDraft() {
    editorSession.current += 1;
    setDraft(null);
    setValidation([]);
    setAvailabilityOpen(false);
    setSaved("");
    setIsNew(false);
    setRecoverySuggestionId(null);
    setLinkTarget("");
    setLinkRelation("involves");
    setSectionKey("");
    setAddingSection(false);
    setMobilePaneAndFocus("navigator");
  }
  async function invalidate() {
    await invalidateLtmQueries(client, [
      queryKeys.notes,
      queryKeys.status,
      queryKeys.activity,
      queryKeys.review,
      queryKeys.pendingDrafts,
      queryKeys.rejectedSuggestions,
      queryKeys.integrity,
      queryKeys.identityRepair,
      queryKeys.lastInjectionRoot,
      queryKeys.localCharactersRoot,
      queryKeys.scopeTargetsRoot,
    ]);
  }
  // Puts a newer stored copy under the editor. Edits made since `base` stay; everything else follows the new copy.
  // `adapt` carries a change the server made to the edits first (a renamed detail).
  function takeCopy(next: LtmNote, base: LtmNote, adapt = (note: LtmNote) => note) {
    setDraft((current) => (current?.id === base.id ? rebaseEdits(adapt(current), base, next).note : current));
    savedRef.current = fingerprint(next);
    setSaved(savedRef.current);
  }
  // The same for a copy read or written outside Save. Another memory opened meanwhile, or a newer save, is left alone.
  // It says so when unsaved edits and the new copy both rewrote the same text, when the new copy's status replaced the
  // one picked here, or when Save was refused for it. After a refusal any copy is taken: a backup restored in another
  // window can bring back a lower version.
  function takeStoredCopy(next: LtmNote, refused?: "save" | "availability") {
    const current = draftRef.current;
    if (current?.id !== next.id || !savedRef.current) return;
    const base = JSON.parse(savedRef.current) as LtmNote;
    if (!refused && base.version > next.version) return;
    const { overwritten, statusReplaced } = rebaseEdits(current, base, next);
    takeCopy(next, base);
    const parts = [
      ...overwritten.fields.map((field) =>
        localizeUi(
          field === "title"
            ? "ui.longTermMemory.mutationeditor.memoryTitle"
            : next.type === "relationship"
              ? "ui.longTermMemory.memoryvault.peopleInThisRelationship"
              : "ui.longTermMemory.memoryvault.personThisMemoryDescribes",
        ),
      ),
      ...overwritten.sections.map(noteTypeLabel),
    ];
    if (!parts.length && !statusReplaced && refused !== "save") return;
    setError(
      [
        parts.length
          ? localizeUi("ui.longTermMemory.memoryvault.changedWhileEditingOverlap", { parts: parts.join(", ") })
          : localizeUi("ui.longTermMemory.memoryvault.changedWhileEditing"),
        ...(statusReplaced
          ? [
              localizeUi("ui.longTermMemory.memoryvault.changedWhileEditingStatus", {
                status: statusLabel(next.status),
              }),
            ]
          : []),
      ].join(" "),
    );
  }
  // Returns false only when the open memory could not be read.
  async function reloadOpenMemory(refused?: "save"): Promise<boolean> {
    const noteId = draftRef.current?.id;
    if (!noteId || !savedRef.current) return true;
    const session = editorSession.current;
    const next = await request<LtmNote>(`/notes/${encodeURIComponent(noteId)}`).catch(() => null);
    if (!next) return false;
    if (session === editorSession.current) takeStoredCopy(next, refused);
    return true;
  }
  // A bulk change edits notes on the server whatever the editor has opened since. Reload the lists, and the open memory
  // if the change edited it. If that reload fails, the next Save is refused as out of date and reloads it then.
  async function refreshAfterBatch(changedNoteIds: string[]) {
    await invalidate();
    if (draftRef.current && changedNoteIds.includes(draftRef.current.id)) await reloadOpenMemory();
  }
  // The toast outlives the render that made it, so read the lock from refs, not from the closure.
  const undoLocked = () => busyRef.current || batchPendingRef.current;
  /** Puts archived memories back: the toast's Undo with the status each had, or a row's Restore, which makes it active. */
  async function undoArchive(archived: ArchivedNotes, restoring = false) {
    if (undoLocked()) return;
    batchPendingRef.current = true;
    feedbackTriggerRef.current = document.activeElement;
    const session = editorSession.current;
    // The toast is the vault's, not the open memory's: opening another memory keeps it, a stale point drops it.
    const scope = archiveToastScope.current;
    setBusy("undo-archive");
    setError("");
    try {
      const notesByStatus = new Map<LtmStatus, string[]>();
      for (const note of archived) {
        const ids = notesByStatus.get(note.status) ?? [];
        ids.push(note.id);
        notesByStatus.set(note.status, ids);
      }
      const restoreGroups = [...notesByStatus].flatMap(([status, noteIds]) =>
        inRequestGroups(noteIds).map((group) => ({ status, noteIds: group })),
      );
      const results = await Promise.allSettled(
        restoreGroups.map(({ status, noteIds }) =>
          request<LtmBulkNoteResult>("/notes/batch", "POST", { noteIds, status }),
        ),
      );
      // The restores changed stored notes, so the rollback and the reload run even if another memory was opened
      // meanwhile; only the notice and the error belong to the editor session that started the undo.
      const successfulRestores = results.flatMap((result, index) => {
        const group = restoreGroups[index];
        if (!group || result.status !== "fulfilled") return [];
        const expectedIds = new Set(group.noteIds);
        const restoredIds = result.value.updatedNoteIds.filter((id) => expectedIds.has(id));
        return restoredIds.length ? [{ noteIds: restoredIds }] : [];
      });
      const allRestored = results.every((result, index) => {
        const group = restoreGroups[index];
        if (!group || result.status !== "fulfilled") return false;
        const expectedIds = new Set(group.noteIds);
        const actualIds = result.value.updatedNoteIds;
        return (
          result.value.status === "complete" &&
          result.value.skippedNoteIds.length === 0 &&
          result.value.failedNoteIds.length === 0 &&
          actualIds.length === expectedIds.size &&
          new Set(actualIds).size === expectedIds.size &&
          actualIds.every((id) => expectedIds.has(id))
        );
      });
      if (!allRestored) {
        await Promise.allSettled(
          successfulRestores.map(({ noteIds }) =>
            request<LtmBulkNoteResult>("/notes/batch", "POST", { noteIds, status: "archived" }),
          ),
        );
        await invalidate();
        throw new Error();
      }
      // Reload the open memory too if the undo restored it, so it neither shows nor saves back the archived status.
      await refreshAfterBatch(
        results.flatMap((result) => (result.status === "fulfilled" ? result.value.affectedNoteIds : [])),
      );
      if (scope !== archiveToastScope.current) return;
      toast.success(
        localizeUi(
          selectLtmPluralForm(locale, archived.length) === "one"
            ? "ui.longTermMemory.memoryvault.archiveUndoSuccessOne"
            : "ui.longTermMemory.memoryvault.archiveUndoSuccessOther",
          { count: archived.length },
        ),
      );
      if (session === editorSession.current) focusFeedback();
    } catch {
      if (scope === archiveToastScope.current) {
        // The rollback put the notes back in the archive, so the failure offers Undo again.
        archiveToastRef.current = toast.error(
          localizeUi(
            restoring
              ? "ui.longTermMemory.memoryvault.restoreFailed"
              : "ui.longTermMemory.memoryvault.archiveUndoFailed",
          ),
          {
            action: {
              label: localizeUi(
                restoring ? "ui.longTermMemory.memoryvault.restore" : "ui.longTermMemory.memoryvault.undo",
              ),
              onClick: (event) => {
                if (undoLocked()) event.preventDefault();
                else void undoArchive(archived, restoring);
              },
            },
            duration: 10_000,
          },
        );
        if (session === editorSession.current) focusFeedback();
      }
    } finally {
      batchPendingRef.current = false;
      setBusy((current) => (current === "undo-archive" ? "" : current));
    }
  }
  function openAvailability() {
    if (!draft) return;
    setAvailabilityOpen(true);
    setMobilePaneAndFocus("workbench");
  }
  async function saveAvailability(scope: LtmScope, modes: LtmMode[]) {
    if (!draft) return;
    if (isNew) {
      setDraft((current) => (current ? { ...current, scope, modes } : current));
      setAvailabilityOpen(false);
      toast.success(localizeUi("ui.longTermMemory.memoryvault.availabilityStaged"));
      return;
    }
    const session = editorSession.current;
    const path = `/notes/${encodeURIComponent(draft.id)}`;
    const send = (from: LtmNote) =>
      request<NoteResponse, Pick<LtmNote, "scope" | "modes"> & ExpectedCopy>(path, "PATCH", {
        scope,
        modes,
        ...expectedCopy(from),
      });
    let response: NoteResponse;
    try {
      response = await send(draft);
    } catch (cause) {
      if ((cause as { code?: unknown }).code !== "ltm_note_version_conflict") throw cause;
      const newest = await request<LtmNote>(path);
      takeStoredCopy(newest, "availability");
      // The whole choice is sent, so on top of places someone else changed it would undo theirs. The workbench starts
      // again from the newest places (its key). A change to anything else does not touch the choice.
      if (!sameScope(newest.scope, draft.scope) || !sameModes(newest.modes, draft.modes)) {
        toast.error(localizeUi("ui.longTermMemory.memoryvault.availabilityChangedElsewhere"), { duration: 12_000 });
        return;
      }
      response = await send(newest);
    }
    takeStoredCopy(structuredClone(response.note));
    // Another memory opened meanwhile may have its own availability open.
    if (session === editorSession.current) setAvailabilityOpen(false);
    // The save succeeded, so a failed reload must not turn it into an error.
    await invalidate().catch(() => undefined);
    toast.success(localizeUi("ui.longTermMemory.memoryvault.availabilitySaved"));
  }
  // A story date is saved on its own, outside the editor's Save.
  async function applyStoryDate(changed: LtmNote) {
    takeStoredCopy(structuredClone(changed));
    await invalidate();
  }
  function save(): Promise<boolean> {
    if (savePromiseRef.current) return savePromiseRef.current;
    const running = runSave().finally(() => {
      savePromiseRef.current = null;
    });
    savePromiseRef.current = running;
    return running;
  }
  async function runSave(): Promise<boolean> {
    if (!draft) return false;
    const errors: Array<{ message: string; focus: "title" | "details" | "subjects" | "links" | "availability" }> = [];
    if (!draft.title?.trim())
      errors.push({ message: localizeUi("ui.longTermMemory.memoryvault.memoryTitleRequired"), focus: "title" });
    if (!Object.keys(draft.sections).length)
      errors.push({ message: localizeUi("ui.longTermMemory.memoryvault.detailRequired"), focus: "details" });
    if (Object.values(draft.sections).some((section) => !section.text.trim()))
      errors.push({ message: localizeUi("ui.longTermMemory.memoryvault.detailTextRequired"), focus: "details" });
    if (draft.type === "character" && draft.subjects?.length !== 1)
      errors.push({ message: localizeUi("ui.longTermMemory.memoryvault.characterSubjectRequired"), focus: "subjects" });
    if (draft.type === "relationship" && draft.subjects?.length !== 2)
      errors.push({
        message: localizeUi("ui.longTermMemory.memoryvault.relationshipSubjectsRequired"),
        focus: "subjects",
      });
    if (draft.links.some((link) => !link.target || !link.relation))
      errors.push({
        message: localizeUi("ui.longTermMemory.memoryvault.linkTargetAndRelationRequired"),
        focus: "links",
      });
    if (draft.conflicts?.some((conflict) => conflict.resolution === "pending"))
      errors.push({ message: localizeUi("ui.longTermMemory.memoryvault.conflictNeedsResolution"), focus: "details" });
    if (isNew && !hasExplicitScope(draft.scope))
      errors.push({
        message: localizeUi("ui.longTermMemory.memoryvault.availabilityPlaceRequired"),
        focus: "availability",
      });
    if (isNew && !draft.modes.length)
      errors.push({
        message: localizeUi("ui.longTermMemory.memoryvault.availabilityModeRequired"),
        focus: "availability",
      });
    if (errors.length) {
      setValidation(errors);
      setError(errors[0]!.message);
      return false;
    }
    setValidation([]);
    const savedNote = saved ? (JSON.parse(saved) as LtmNote) : null;
    if (!isNew && savedNote && hasExplicitScope(savedNote.scope) && !hasExplicitScope(draft.scope)) {
      setError(localizeUi("ui.longTermMemory.memoryvault.clearingEveryScopeWouldMakeGlobal"));
      return false;
    }
    const session = editorSession.current;
    const submittedFingerprint = fingerprint(draft);
    setBusy("save");
    setSaveState("saving");
    setError("");
    setNotice("");
    let succeeded = false;
    try {
      const response = isNew
        ? await request<EditorMutationResponse, Omit<LtmNote, "createdAt" | "updatedAt" | "version">>(
            "/notes",
            "POST",
            (({ createdAt, updatedAt, version, ...note }) => note)(draft),
          )
        : await request<EditorMutationResponse, Partial<LtmNote> & ExpectedCopy>(
            `/notes/${encodeURIComponent(draft.id)}`,
            "PATCH",
            (({
              id,
              type,
              createdAt,
              updatedAt,
              version,
              provenance,
              extractionFingerprint,
              extracted,
              // Saved on their own by the Story date line; the server refuses them in a full-note save.
              storyTime,
              storyTimeScan,
              sections,
              ...note
            }) =>
              // The copy the edits are based on: the server refuses the save if the memory changed since.
              draft.type === "source"
                ? { ...note, ...expectedCopy(draft) }
                : {
                    ...note,
                    ...expectedCopy(draft),
                    sections,
                    removedSectionKeys: Object.keys(savedNote?.sections ?? {}).filter(
                      (key) => !Object.hasOwn(draft.sections, key),
                    ),
                  })(draft),
          );
      const next = structuredClone(response.note);
      // Another memory was opened meanwhile, or this one again: free Save and reload the lists, and the open memory if
      // it is the one just saved, so the editor does not keep the copy from before the save.
      if (session !== editorSession.current) {
        setSaveState("idle");
        await refreshAfterBatch([next.id]);
        return false;
      }
      if (response.rebuild?.status === "deferred") {
        takeCopy(next, draft);
        setIsNew(false);
        setSaveState("idle");
        warnRecallStale(localizeUi, response.rebuild.error);
        await invalidateLtmQueries(client, [
          queryKeys.notes,
          queryKeys.status,
          queryKeys.activity,
          queryKeys.localCharactersRoot,
          queryKeys.scopeTargetsRoot,
        ]).catch(() => {});
        return false;
      }
      const recoveryComplete = fingerprint(draftRef.current) === submittedFingerprint;
      const savedCurrentDraft = fingerprint(draftRef.current) === submittedFingerprint;
      // Outside the updater: a toast raised inside it would run during render, and twice in Strict Mode.
      toast.success(
        localizeUi(
          savedCurrentDraft
            ? "ui.longTermMemory.memoryvault.memorySaved"
            : "ui.longTermMemory.memoryvault.memorySavedNewerEditsUnsaved",
        ),
      );
      takeCopy(next, draft);
      setIsNew(false);
      setSaveState("saved");
      const rejectedId = recoverySuggestionId;
      if (rejectedId && recoveryComplete) {
        try {
          const cleanup = await request<{ deleted: boolean; id: string }>(
            `/rejected-suggestions/${encodeURIComponent(rejectedId)}`,
            "DELETE",
          );
          if (typeof cleanup?.deleted !== "boolean" || cleanup.id !== rejectedId) throw new Error();
          setRecoverySuggestionId(null);
        } catch {
          toast.warning(localizeUi("ui.longTermMemory.memoryvault.savedButRejectedSuggestionCouldNotBeRemoved"), {
            duration: 12_000,
          });
        }
      }
      await invalidateLtmQueries(client, [
        queryKeys.notes,
        queryKeys.status,
        queryKeys.activity,
        queryKeys.localCharactersRoot,
        queryKeys.scopeTargetsRoot,
        ...(rejectedId && recoveryComplete ? [queryKeys.rejectedSuggestions] : []),
      ]).catch(() => {});
      succeeded = savedCurrentDraft;
    } catch (cause) {
      setSaveState("idle");
      if ((cause as { code?: unknown }).code === "ltm_note_version_conflict" && session === editorSession.current) {
        // Changed elsewhere since it was opened (a tool, a bulk change, another window): keep the edits, put them on
        // the newer copy and let the writer look before the next Save, which goes through.
        feedbackTriggerRef.current = document.activeElement;
        const reloaded = await reloadOpenMemory("save");
        if (session !== editorSession.current) return false;
        if (!reloaded) setError(localizeUi("ui.longTermMemory.memoryvault.changedWhileEditingNotLoaded"));
        focusFeedback();
      } else if (session === editorSession.current)
        toast.error(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.couldNotSaveMemory")));
    } finally {
      setBusy((current) => (current === "save" ? "" : current));
    }
    return succeeded;
  }
  async function deleteSelected(ids: string[]) {
    const session = editorSession.current;
    setBusy("delete");
    try {
      const result = await request<{ deletedIds: string[] }>("/notes/permanent-delete", "POST", { ids });
      setChecked((current) => {
        const next = new Set(current);
        result.deletedIds.forEach((id) => next.delete(id));
        return next;
      });
      // Close the open memory if it was deleted, even one opened while the deletion ran.
      const closedOpenMemory = Boolean(draftRef.current && result.deletedIds.includes(draftRef.current.id));
      if (closedOpenMemory) {
        setDraft(null);
        setSaved("");
        setMobilePaneAndFocus("navigator");
      }
      await invalidate();
      // The toast belongs to the editor session that started the deletion, and also explains a memory it closed.
      if (session !== editorSession.current && !closedOpenMemory) return;
      toast.success(
        localizeUi(
          selectLtmPluralForm(locale, result.deletedIds.length) === "one"
            ? "ui.longTermMemory.memoryvault.memoryDeletedOne"
            : "ui.longTermMemory.memoryvault.memoryDeletedOther",
          { count: result.deletedIds.length },
        ),
      );
      focusFeedback();
    } catch (cause) {
      if (session === editorSession.current) {
        toast.error(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.couldNotUpdateMemories")));
        focusFeedback();
      }
    } finally {
      if (session === editorSession.current) setBusy("");
    }
  }
  async function deleteSection(key: string) {
    if (!draft || draft.type === "source" || busy) return;
    const section = draft.sections[key];
    if (!section) return;
    if (!isNew && Object.keys(draft.sections).length === 1) {
      setError(localizeUi("ui.longTermMemory.memoryvault.finalDetailRequired"));
      return;
    }
    const remove = () => {
      const { [key]: _removed, ...sections } = draft.sections;
      update("sections", sections);
      toast.success(localizeUi("ui.longTermMemory.memoryvault.detailDeleted"));
    };
    if (!section.text.trim()) {
      remove();
      return;
    }
    const session = editorSession.current;
    const confirmed = await confirm(
      props,
      localizeUi("ui.longTermMemory.memoryvault.deleteDetailTitle"),
      localizeUi("ui.longTermMemory.memoryvault.deleteDetailDescription", {
        unsavedWarning: ` ${noteTypeLabel(key)}`,
      }),
      localizeUi("ui.longTermMemory.memoryvault.deleteDetail"),
      true,
    );
    if (!confirmed) return;
    if (session !== editorSession.current) return;
    remove();
  }
  async function renameSection() {
    if (!draft || !renamingSectionKey || draft.type === "source" || busy) return;
    const fromSectionKey = renamingSectionKey;
    const toSectionKey = normalizeDetailName(renamedSectionKey);
    if (!toSectionKey) {
      setRenameError(localizeUi("ui.longTermMemory.memoryvault.detailNameRequired"));
      return;
    }
    if (toSectionKey === fromSectionKey) return;
    if (Object.hasOwn(draft.sections, toSectionKey)) {
      setRenameError(localizeUi("ui.longTermMemory.memoryvault.detailNameAlreadyExists"));
      return;
    }
    const session = editorSession.current;
    const noteId = draft.id;
    const renamed = (note: LtmNote): LtmNote => ({
      ...note,
      sections: Object.fromEntries(
        Object.entries(note.sections).map(([key, section]) => [key === fromSectionKey ? toSectionKey : key, section]),
      ),
    });
    setBusy("rename-section");
    setError("");
    setRenameError("");
    try {
      const result = await request<EditorMutationResponse>(
        `/notes/${encodeURIComponent(noteId)}/sections/rename`,
        "POST",
        { fromSectionKey, toSectionKey },
      );
      if (session !== editorSession.current) return;
      takeCopy(result.note, renamed(JSON.parse(savedRef.current) as LtmNote), renamed);
      if (result.rebuild?.status === "deferred") {
        setRenamingSectionKey(null);
        setRenamedSectionKey("");
        warnRecallStale(localizeUi, result.rebuild.error);
        await invalidate();
        return;
      }
      setRenamingSectionKey(null);
      setRenamedSectionKey("");
      setRenamePreview(null);
      toast.success(localizeUi("ui.longTermMemory.memoryvault.detailRenamed"));
      await invalidate();
    } catch (cause) {
      if (session === editorSession.current)
        setRenameError(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.couldNotUpdateMemories")));
    } finally {
      if (session === editorSession.current) setBusy("");
    }
  }
  async function runBatchForIds(ids: string[], action: "edit" | "archive" | "delete") {
    if (!ids.length || batchPendingRef.current) return;
    batchPendingRef.current = true;
    feedbackTriggerRef.current = document.activeElement;
    try {
      await applyBatchForIds(ids, action);
    } finally {
      batchPendingRef.current = false;
    }
  }
  async function applyBatchForIds(ids: string[], action: "edit" | "archive" | "delete") {
    const session = editorSession.current;
    if (action === "delete") {
      const deleteRevision = deleteTargetRevision.current;
      setBusy("delete");
      try {
        let deleteTargets: LtmNote[];
        try {
          deleteTargets = await requestNotesByIds<LtmNote>(ids);
        } catch {
          if (session === editorSession.current) {
            setError(localizeUi("ui.longTermMemory.memoryvault.deleteTargetsCouldNotLoad"));
            focusFeedback();
          }
          return;
        }
        if (session !== editorSession.current || deleteRevision !== deleteTargetRevision.current) return;
        const targetsById = new Map(deleteTargets.map((note) => [note.id, note]));
        if (targetsById.size !== ids.length || ids.some((id) => !targetsById.has(id))) {
          setError(localizeUi("ui.longTermMemory.memoryvault.deleteTargetsCouldNotLoad"));
          focusFeedback();
          return;
        }
        const confirmedTargets = ids.map((id) => targetsById.get(id)!);
        if (confirmedTargets.some((note) => note.type === "source")) {
          setError(localizeUi("ui.longTermMemory.memoryvault.manageSourceDeletionInSources"));
          onOpenSources?.();
          return;
        }
        const countForm = selectLtmPluralForm(locale, confirmedTargets.length);
        const confirmationTitle = localizeUi(
          countForm === "one"
            ? "ui.longTermMemory.memoryvault.permanentlyDeleteOne"
            : "ui.longTermMemory.memoryvault.permanentlyDeleteOther",
          { count: confirmedTargets.length },
        );
        const confirmationLabel = localizeUi(
          countForm === "one"
            ? "ui.longTermMemory.memoryvault.deletePermanentlyOne"
            : "ui.longTermMemory.memoryvault.deletePermanentlyOther",
          { count: confirmedTargets.length },
        );
        const hiddenTargetCount = ids.filter((id) => !visible.some((note) => note.id === id)).length;
        const confirmationMessage = [
          localizeUi("ui.longTermMemory.memoryvault.thisCannotBeUndone"),
          hiddenTargetCount
            ? localizeUi(
                hiddenTargetCount === 1
                  ? "ui.longTermMemory.memoryvault.deleteConfirmationHiddenOne"
                  : "ui.longTermMemory.memoryvault.deleteConfirmationHiddenOther",
                { count: hiddenTargetCount },
              )
            : "",
          "",
          ...confirmedTargets.flatMap((note, index) => [
            `${localizeUi("ui.longTermMemory.memoryvault.deleteConfirmationTarget", { value1: index + 1 })}: ${memoryLabel(note)}`,
            `  ${localizeUi("ui.longTermMemory.memoryvault.deleteConfirmationExcerpt")}: ${deleteConfirmationExcerpt(
              note,
              localizeUi("ui.longTermMemory.memoryvault.deleteConfirmationNoExcerpt"),
            )}`,
            `  ${localizeUi("ui.longTermMemory.memoryvault.deleteConfirmationScope")}: ${confirmationScopeLabel(note)}`,
            `  ${localizeUi("ui.longTermMemory.memoryvault.created")}: ${new Date(note.createdAt).toLocaleString(locale)}`,
            `  ${localizeUi("ui.longTermMemory.memoryvault.deleteConfirmationMemoryId")}: ${note.id}`,
            "",
          ]),
        ].join("\n");
        const confirmed = await confirm(props, confirmationTitle, confirmationMessage, confirmationLabel, true);
        if (!confirmed) return;
        if (session !== editorSession.current || deleteRevision !== deleteTargetRevision.current) return;
        dismissArchiveToast();
        await deleteSelected(ids);
        return;
      } finally {
        setBusy((current) => (current === "delete" ? "" : current));
      }
    }
    // Undo puts back each memory's earlier status. One that is already archived has nothing to undo, so it is not sent.
    const previousStatuses = new Map(allNotes.map((note) => [note.id, note.status]));
    const sentIds = action === "archive" ? ids.filter((id) => previousStatuses.get(id) !== "archived") : ids;
    const alreadyArchived = ids.length - sentIds.length;
    if (!sentIds.length) {
      toast.info(localizeUi("ui.longTermMemory.memoryvault.archiveNothingToDo"));
      focusFeedback();
      return;
    }
    dismissArchiveToast();
    // The result and its Undo are the vault's, not the open memory's: opening another memory meanwhile keeps them.
    const scope = archiveToastScope.current;
    setBusy(action);
    try {
      const adding = bulkAvailabilityAction === "add";
      const availabilityScope = bulkAvailabilityScope(
        adding ? bulkAvailabilityTargets : withWholeChatBranches(bulkAvailabilityTargets, availabilityTargets.chats),
      );
      const batchBody = {
        ...(action === "archive" ? { archive: "notes_only" } : {}),
        ...(action === "edit"
          ? {
              ...(bulkEditStatus ? { status: bulkEditStatus } : {}),
              ...(availabilityScope
                ? adding
                  ? { addScope: availabilityScope }
                  : { removeScope: availabilityScope }
                : {}),
              ...(bulkAvailabilityModes.length
                ? adding
                  ? { enableModes: bulkAvailabilityModes }
                  : { disableModes: bulkAvailabilityModes }
                : {}),
            }
          : {}),
      };
      const groups = inRequestGroups(sentIds);
      const result: LtmBulkNoteResult = {
        status: "complete",
        requestedNoteIds: [],
        updatedNoteIds: [],
        affectedNoteIds: [],
        skippedNoteIds: [],
        failedNoteIds: [],
      };
      for (const [index, group] of groups.entries()) {
        let groupResult: LtmBulkNoteResult;
        try {
          groupResult = await request<LtmBulkNoteResult>("/notes/batch", "POST", { noteIds: group, ...batchBody });
        } catch (cause) {
          if (!index) throw cause;
          // Stop here: the groups already sent stay changed, and the rest stay selected and count as failed.
          const notSent = groups.slice(index).flat();
          result.requestedNoteIds.push(...notSent);
          result.failedNoteIds.push(...notSent);
          result.status = "partial";
          break;
        }
        result.requestedNoteIds.push(...groupResult.requestedNoteIds);
        result.updatedNoteIds.push(...groupResult.updatedNoteIds);
        result.affectedNoteIds.push(...groupResult.affectedNoteIds);
        result.skippedNoteIds.push(...groupResult.skippedNoteIds);
        result.failedNoteIds.push(...groupResult.failedNoteIds);
        if (groupResult.status !== "complete") result.status = groups.length === 1 ? groupResult.status : "partial";
      }
      if (scope !== archiveToastScope.current) {
        await refreshAfterBatch(result.affectedNoteIds);
        return;
      }
      const unresolved = new Set([...result.skippedNoteIds, ...result.failedNoteIds]);
      // Memories ticked while this ran stay ticked.
      setChecked((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        unresolved.forEach((id) => next.add(id));
        return next;
      });
      const updatedForm = selectLtmPluralForm(locale, result.updatedNoteIds.length);
      const archiveCompleted =
        action === "archive" && result.status === "complete" && result.updatedNoteIds.length === sentIds.length;
      const archiveUndoNotes =
        action === "archive"
          ? result.updatedNoteIds.flatMap((id) => {
              const status = previousStatuses.get(id);
              return status ? [{ id, status }] : [];
            })
          : [];
      // Undo is only offered when it can put back everything this archive changed.
      const canUndo = archiveUndoNotes.length > 0 && archiveUndoNotes.length === result.updatedNoteIds.length;
      const resultMessage = localizeUi(
        archiveCompleted
          ? updatedForm === "one"
            ? "ui.longTermMemory.memoryvault.archiveSuccessOne"
            : "ui.longTermMemory.memoryvault.archiveSuccessOther"
          : unresolved.size
            ? updatedForm === "one"
              ? "ui.longTermMemory.memoryvault.batchUpdatedWithIssuesOne"
              : "ui.longTermMemory.memoryvault.batchUpdatedWithIssuesOther"
            : updatedForm === "one"
              ? "ui.longTermMemory.memoryvault.batchUpdatedOne"
              : "ui.longTermMemory.memoryvault.batchUpdatedOther",
        {
          updated: result.updatedNoteIds.length,
          skipped: result.skippedNoteIds.length,
          failed: result.failedNoteIds.length,
          count: result.updatedNoteIds.length,
        },
      );
      const message = alreadyArchived
        ? `${resultMessage} ${localizeUi(
            selectLtmPluralForm(locale, alreadyArchived) === "one"
              ? "ui.longTermMemory.memoryvault.archiveSkippedArchivedOne"
              : "ui.longTermMemory.memoryvault.archiveSkippedArchivedOther",
            { count: alreadyArchived },
          )}`
        : resultMessage;
      if (session === editorSession.current) setError("");
      // The toast comes after the reload, so the Undo it offers is never pressed while this batch still holds the lock.
      // A failed reload does not undo the batch, so it must not replace the result with an error.
      await refreshAfterBatch(result.affectedNoteIds).catch(() => undefined);
      if (scope !== archiveToastScope.current) return;
      const undo = {
        label: localizeUi("ui.longTermMemory.memoryvault.undo"),
        onClick: (event: { preventDefault: () => void }) => {
          // Sonner dismisses the toast after onClick unless the event is prevented; a locked Undo keeps it.
          if (undoLocked()) event.preventDefault();
          else void undoArchive(archiveUndoNotes);
        },
      };
      if (unresolved.size) {
        const shown = toast.warning(message, { duration: 12_000, ...(canUndo ? { action: undo } : {}) });
        if (canUndo) archiveToastRef.current = shown;
      } else if (canUndo) archiveToastRef.current = toast.success(message, { action: undo, duration: 10_000 });
      else toast.success(message);
      if (session === editorSession.current) focusFeedback();
    } catch (cause) {
      if (scope === archiveToastScope.current)
        toast.error(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.couldNotUpdateMemories")));
      if (session === editorSession.current) focusFeedback();
    } finally {
      setBusy((current) => (current === action ? "" : current));
    }
  }
  async function batch(action: "edit" | "archive" | "delete") {
    await runBatchForIds([...checked], action);
  }
  const busyActionProps = lockedActionProps(Boolean(busy));
  const backup = useVaultBackup({
    props,
    busy: Boolean(busy),
    setBusy,
    unsavedTitle: draft && dirty ? memoryLabel(draft) : null,
    // A restore replaces every memory, so the open one and any selection no longer point at stored notes.
    onReplaced: () => {
      clearDraft();
      setChecked(new Set());
      setSelectMode(false);
    },
  });
  const runNoteAction = async (note: LtmNote, action: "archive" | "restore" | "delete") => {
    if (busy) return;
    if (action === "restore") await undoArchive([{ id: note.id, status: "active" }], true);
    else await runBatchForIds([note.id], action);
  };

  const rowActions = useRef<VaultRowActions | null>(null);
  rowActions.current = {
    openNote: (note) => void openNote(note),
    toggleChecked: (noteId) =>
      setChecked((current) => {
        const next = new Set(current);
        if (next.has(noteId)) next.delete(noteId);
        else next.add(noteId);
        return next;
      }),
    runNoteAction: (event, note, action) => {
      event.preventDefault();
      event.stopPropagation();
      void runNoteAction(note, action);
    },
    filterByBranch: (chatId) => {
      setBranchFilter({ contextKey, chatId });
      // The tapped chip leaves with the rest; keep focus in the list's header, on the bar's Show all.
      focusAfterRender("[data-ltm-branch-filter] button");
    },
  };
  const update = <K extends keyof LtmNote>(key: K, value: LtmNote[K]) => {
    setSaveState("idle");
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };
  const addKeywords = () => {
    if (!draft) return;
    const values = keywordInput
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (!values.length) return;
    if (values.some((value) => value.length > 80)) {
      setKeywordError({
        input: keywordInput,
        message: localizeUi("ui.longTermMemory.memoryvault.manualKeywordTooLong"),
      });
      return;
    }
    const manualKeywords = [...getLtmKeywordIntent(draft).manual, ...values];
    const next = setLtmManualKeywords(draft, manualKeywords);
    if (next.manualKeywords.length > 30) {
      setKeywordError({ input: keywordInput, message: localizeUi("ui.longTermMemory.memoryvault.manualKeywordLimit") });
      return;
    }
    setKeywordError(null);
    setSaveState("idle");
    setDraft((current) => {
      if (!current) return current;
      return { ...current, ...setLtmManualKeywords(current, manualKeywords) };
    });
    setKeywordInput("");
  };
  const updateConflict = (index: number, text: string) => {
    if (!draft?.conflicts) return;
    update(
      "conflicts",
      draft.conflicts.map((conflict, item) =>
        item === index ? { ...conflict, existing: text, resolution: "user_decided" } : conflict,
      ),
    );
  };
  // Tidy sections reads the saved memory, so unsaved edits are saved or discarded first, as for a rename.
  const beginTidySections = async () => {
    if (!draft || isNew || busy) return;
    if (dirty) {
      const saveFirst = await confirm(
        props,
        localizeUi("ui.longTermMemory.tidySections.saveFirstTitle"),
        localizeUi("ui.longTermMemory.tidySections.saveFirstDescription"),
        localizeUi("ui.longTermMemory.memoryvault.save"),
      );
      if (saveFirst) await save();
      return;
    }
    setTidyingSections(true);
  };
  const beginRename = async (key: string) => {
    if (!draft || isNew || busy) return;
    if (dirty) {
      const saveFirst = await confirm(
        props,
        localizeUi("ui.longTermMemory.memoryvault.saveBeforeRenameTitle"),
        localizeUi("ui.longTermMemory.memoryvault.saveBeforeRenameDescription"),
        localizeUi("ui.longTermMemory.memoryvault.save"),
      );
      if (saveFirst) await save();
      return;
    }
    const buttons = [...(vaultRef.current?.querySelectorAll("[data-ltm-rename-detail]") ?? [])];
    renameTriggerRef.current = {
      element: document.activeElement,
      index: Math.max(0, buttons.indexOf(document.activeElement as Element)),
    };
    setRenamingSectionKey(key);
    setRenamedSectionKey(key);
    setRenamePreview(null);
    setRenameError("");
  };
  const previewRename = async () => {
    if (!draft || !renamingSectionKey || busy) return;
    const toSectionKey = normalizeDetailName(renamedSectionKey);
    if (!toSectionKey) {
      setRenameError(localizeUi("ui.longTermMemory.memoryvault.detailNameRequired"));
      return;
    }
    if (Object.hasOwn(draft.sections, toSectionKey) && toSectionKey !== renamingSectionKey) {
      setRenameError(localizeUi("ui.longTermMemory.memoryvault.detailNameAlreadyExists"));
      return;
    }
    try {
      setRenamePreview(
        await request<LtmRenameNoteSectionPreviewResponse>(
          `/notes/${encodeURIComponent(draft.id)}/sections/rename-preview`,
          "POST",
          { fromSectionKey: renamingSectionKey, toSectionKey },
        ),
      );
      setRenameError("");
    } catch (cause) {
      setRenameError(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.couldNotUpdateMemories")));
    }
  };
  const copyDiagnostics = async () => {
    if (!draft) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2));
      toast.success(localizeUi("ui.longTermMemory.memoryvault.diagnosticsCopied"));
    } catch {
      toast.error(localizeUi("ui.longTermMemory.memoryvault.diagnosticsCopyFailed"));
    }
  };
  const subjectSelectionIds = new Set(
    (draft?.subjects ?? []).map((subject) => (subject.ref ? `${subject.ref.kind}:${subject.ref.id}` : subject.key)),
  );
  const subjectLimit = draft?.type === "character" ? 1 : 2;
  const subjectLimitReached = Boolean(draft) && (draft?.subjects?.length ?? 0) >= subjectLimit;
  const subjectPickerItems: PickerItem[] = pickerTargets.flatMap((target) => {
    if (target.kind !== "character" && target.kind !== "persona" && target.kind !== "local_character") return [];
    const id = `${target.kind}:${target.id}`;
    if (subjectSelectionIds.has(id) || subjectSelectionIds.has(target.id)) return [];
    const kindLabel =
      target.kind === "character"
        ? localizeUi("ui.longTermMemory.memoryvault.character")
        : target.kind === "persona"
          ? localizeUi("ui.longTermMemory.memoryvault.persona")
          : "";
    return [
      {
        id,
        kind: target.kind,
        label: target.label,
        comment: [kindLabel, target.comment].filter(Boolean).join(" · ") || undefined,
      },
    ];
  });
  const selectSubjectTarget = (target: PickerTarget) => {
    if (!draft || (draft.type !== "character" && draft.type !== "relationship")) return;
    if (target.kind !== "character" && target.kind !== "persona" && target.kind !== "local_character") return;
    if ((draft.subjects?.length ?? 0) >= subjectLimit) return;
    const ref = { kind: target.kind, id: target.id };
    const key = `${ref.kind}:${ref.id}`;
    if (subjectSelectionIds.has(key)) return;
    update("subjects", sortSubjects([...(draft.subjects ?? []), { key, ref }]));
  };
  const addSection = () => {
    const key = normalizeDetailName(sectionKey);
    if (!draft || !sectionKey.trim()) return;
    // Focus returns to the name field after the reason renders, so it is read together with the field.
    const refuse = (messageKey: string) => {
      setSectionError(localizeUi(messageKey));
      requestAnimationFrame(() => sectionInputRef.current?.focus());
    };
    if (!key) return refuse("ui.longTermMemory.memoryvault.detailNameNoLetters");
    if (Object.hasOwn(draft.sections, key)) return refuse("ui.longTermMemory.memoryvault.detailNameAlreadyExists");
    setSectionError("");
    update("sections", {
      ...draft.sections,
      [key]: {
        text: "",
        updatedAt: new Date().toISOString(),
      },
    });
    setSectionKey("");
    setAddingSection(false);
    requestAnimationFrame(() => document.getElementById(`ltm-section-${key}`)?.focus());
  };
  const changeNewMemoryType = (type: LtmNoteType) => {
    if (!draft) return;
    const key = suggestedDetailKey(type);
    const now = new Date().toISOString();
    setDraft({
      ...draft,
      type,
      id: `${prefixes[type]}_${randomId()}`,
      subjects: type === "character" || type === "relationship" ? draft.subjects : undefined,
      sections:
        Object.keys(draft.sections).length === 1
          ? { [key]: { text: Object.values(draft.sections)[0]!.text, updatedAt: now } }
          : draft.sections,
    });
  };
  const addLink = () => {
    if (
      !draft ||
      !linkTarget.trim() ||
      linkTarget.trim() === draft.id ||
      draft.links.some((link) => link.target === linkTarget.trim() && link.relation === linkRelation)
    )
      return;
    update("links", [...draft.links, { target: linkTarget.trim(), relation: linkRelation }]);
    setLinkTarget("");
  };
  const openLinkedNote = async (noteId: string) => {
    try {
      const note = notesById.get(noteId) ?? (await request<LtmNote>(`/notes/${encodeURIComponent(noteId)}`));
      await openNote(note);
    } catch (cause) {
      setError(errorMessage(cause, localizeUi("ui.longTermMemory.memoryvault.linkedMemoryCouldNotLoad")));
    }
  };
  /** Opens a memory in the List's editor; the Graph is hidden, not unmounted, so the editor keeps its state. */
  const openInEditor = async (noteId: string) => {
    setView("list");
    await openLinkedNote(noteId);
  };
  const openInEditorLinks = async (noteId: string) => {
    await openInEditor(noteId);
    // The editor adopts the memory a moment later (and not at all if the user keeps their unsaved edits).
    let frames = 0;
    let opened = false;
    const reveal = () => {
      if (draftRef.current?.id !== noteId) {
        if (frames++ < 60) requestAnimationFrame(reveal);
        return;
      }
      if (!opened) {
        opened = true;
        openInfoBox("keywords");
        requestAnimationFrame(reveal);
        return;
      }
      const field = vaultRef.current?.querySelector<HTMLElement>("[data-ltm-linked-memories] input");
      if (!field?.getClientRects().length) {
        if (frames++ < 30) requestAnimationFrame(reveal);
        return;
      }
      field.focus();
    };
    requestAnimationFrame(reveal);
  };
  const [aiCheck, setAiCheck] = useState<LtmAiCheckKind | null>(null);
  const [tidyingSections, setTidyingSections] = useState(false);
  const [storyDatesOpen, setStoryDatesOpen] = useState(false);
  const fix = useVaultFix({
    props,
    busy: Boolean(busy),
    setBusy,
    notesById,
    onOpenMemory: (noteId) => void openInEditor(noteId),
    onAiCheck: setAiCheck,
  });
  const infoWide = useWidthRem(vaultRef) >= ltmWideBreakpointRem;
  // Beside the text there is room for what is looked up most; above it, every box starts closed.
  const infoBox = (id: InfoBoxKey) => ({
    id,
    open: infoBoxChoice[id] ?? (infoWide && id !== "history"),
    onOpenChange: (open: boolean) => setInfoBoxChoice((current) => ({ ...current, [id]: open })),
  });
  const draftSections = Object.entries(draft?.sections ?? {});
  const editedManually = draftSections.some(([, section]) => sectionEditedManually(section));
  const ratedSections = draftSections.filter(([, section]) => section.importance);
  const importanceSummary = importanceOrder
    .filter((value) => ratedSections.some(([, section]) => section.importance === value))
    .map((value) => localizedLabel(value, localizeUi, labelKeys.importance))[0];
  // Tidy sections' absorbed-piece markers are bookkeeping, not evidence to read.
  const tracedSections = draftSections
    .map(([key, section]) => {
      const evidence = (section.evidence ?? []).filter((value) => !value.startsWith("absorbed:"));
      return [key, section, evidence] as const;
    })
    .filter(
      ([, section, evidence]) => evidence.length || section.confidence !== undefined || sectionEditedManually(section),
    );
  const needsPlace = Boolean(draft && isNew && !hasExplicitScope(draft.scope));
  const countText = (key: "keywordCount" | "linkCount" | "placeCount" | "chatTypeCount", count: number) =>
    localizeUi(
      `ui.longTermMemory.memoryvault.${key}${selectLtmPluralForm(locale, count) === "one" ? "One" : "Other"}`,
      {
        count,
      },
    );
  const listIsEmpty =
    scopeTargetResolved &&
    !scopeTargets.isError &&
    !notes.isLoading &&
    !notes.isError &&
    notes.isSuccess &&
    !visible.length;
  // The empty Vault offers setup in place of New memory until setup is done, so the header button waits too.
  const setupInviteShown = listIsEmpty && !hasFilterableNotes && Boolean(onOpenSetup) && !placeHidesMemories;
  // While that is still unknown, the button waits too, so it does not appear and then vanish.
  const setupInvitePending =
    Boolean(onOpenSetup) && (notes.isLoading || (!scopeTargetResolved && scopeTargets.isLoading));
  // Why there is nothing to show yet, in every view: an empty Graph or Timeline would read as an empty vault.
  const loadStatus = scopeTargets.isError ? (
    <StatusSurface tone="danger">
      <span className="mr-auto">{localizeUi("ui.longTermMemory.memoryvault.memoryScopeCouldNotLoad")}</span>
      <RetryButton busy={scopeTargets.isFetching} onClick={() => void scopeTargets.refetch()}>
        {localizeUi("ui.longTermMemory.memoryvault.retryMemoryScope")}
      </RetryButton>
    </StatusSurface>
  ) : !scopeTargetResolved && scopeTargets.isLoading ? (
    <StatusSurface busy>{localizeUi("ui.longTermMemory.memoryvault.loadingMemoryScope")}</StatusSurface>
  ) : scopeTargetResolved && notes.isLoading ? (
    <StatusSurface busy>{localizeUi("ui.longTermMemory.memoryvault.loadingMemories")}</StatusSurface>
  ) : scopeTargetResolved && notes.isError ? (
    <StatusSurface tone="danger">
      <span className="mr-auto">{localizeUi("ui.longTermMemory.memoryvault.memoriesCouldNotLoad")}</span>
      <RetryButton busy={notes.isFetching} onClick={() => void notes.refetch()} />
    </StatusSurface>
  ) : null;
  const drawable = Boolean(notes.data) || !loadStatus;
  return (
    <section
      ref={vaultRef}
      data-ltm-surface="vault"
      data-ltm-vault-view={view}
      className="space-y-4"
      aria-label={localizeUi("ui.longTermMemory.longtermmemorynavigation.memories")}
    >
      <style>{`
        [data-ltm-surface="vault"][data-ltm-vault-view="graph"] [data-ltm-workspace-container],
        [data-ltm-surface="vault"][data-ltm-vault-view="timeline"] [data-ltm-workspace-container] {
          display: none;
        }
        [data-ltm-surface="vault"] details[open] > summary [data-ltm-availability-chevron],
        [data-ltm-surface="vault"] details[open] > summary [data-ltm-chevron] {
          transform: rotate(90deg);
        }
        ${ltmBoxCss}
        ${ltmRowRevealCss}
        /* The open memory is one column. With room, Memory info stands beside the name and the text, over the full height. */
        [data-ltm-note-open] {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 1rem;
          align-content: start;
        }
        [data-ltm-note-title-status] {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        [data-ltm-note-title] {
          grid-column: 1 / -1;
        }
        [data-ltm-section-box] textarea.mari-editor-field {
          border: 0;
          border-radius: 0;
          background: transparent;
          box-shadow: none;
        }
        [data-ltm-section-box] textarea.mari-editor-field:focus {
          outline: 2px solid var(--ring);
          outline-offset: -2px;
        }
        [data-ltm-section-box] button {
          border-color: transparent;
          background: transparent;
        }
        @container ltm-note-workbench (min-width: 40rem) {
          [data-ltm-note-title-status] {
            grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
          }
          [data-ltm-note-title] {
            grid-column: auto;
          }
        }
        /* The list and the open memory share one frame, with a line between them. */
        @container ltm-workspace (min-width: 48rem) {
          [data-ltm-surface="vault"] [data-ltm-workspace] {
            gap: 0;
          }
          [data-ltm-workspace-pane="navigator"] > [data-ltm-navigator-panel],
          [data-ltm-surface="vault"] [data-ltm-workspace-pane="workbench"] > .mari-editor-panel {
            height: 100%;
          }
          [data-ltm-workspace-pane="navigator"] > [data-ltm-navigator-panel] {
            border-right: 0;
            border-top-right-radius: 0;
            border-bottom-right-radius: 0;
          }
          [data-ltm-surface="vault"] [data-ltm-workspace-pane="workbench"] > .mari-editor-panel {
            border-top-left-radius: 0;
            border-bottom-left-radius: 0;
          }
        }
        @container ltm-workspace (min-width: ${ltmWideBreakpointRem}rem) {
          [data-ltm-note-open][data-details="true"] {
            grid-template-columns: minmax(0, 1fr) 18rem;
            grid-template-rows: auto 1fr;
          }
          [data-ltm-note-open] > [data-ltm-note-inspector] {
            grid-column: 2;
            grid-row: 1 / span 2;
          }
          [data-ltm-info-boxes] {
            position: sticky;
            top: 1rem;
            max-height: calc(100vh - 12rem);
            max-height: max(10rem, calc(100dvh - 12rem));
            overflow-y: auto;
          }
        }
        [data-ltm-navigator-panel] [data-ltm-bulk-actions] {
          position: sticky;
          bottom: 0;
          /* Theme card colours are see-through; the opaque page colour under them keeps the list from showing through. */
          background: linear-gradient(var(--card), var(--card)), var(--background);
        }
        [data-ltm-bulk-edit-form] {
          /* Short enough that the place picker and a few ticked memories stay in view above it. */
          max-height: min(40vh, 24rem);
          max-height: min(40dvh, 24rem);
          overflow-y: auto;
        }
        ${ltmBoundedListCss("ltm-workspace", '[data-ltm-surface="vault"] [data-ltm-memory-list]')}
      `}</style>
      {error || notice ? (
        <div data-ltm-vault-feedback className="space-y-3">
          {error ? (
            <StatusSurface tone="danger" tabIndex={-1}>
              {error}
            </StatusSurface>
          ) : null}
          {notice ? (
            <StatusSurface tone="success" tabIndex={-1}>
              <span className="min-w-0 flex-1">{notice}</span>
            </StatusSurface>
          ) : null}
        </div>
      ) : null}
      <div data-ltm-vault-header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">
            {localizeUi("ui.longTermMemory.longtermmemorynavigation.memories")}
          </h2>
          <p data-ltm-tab-subtitle className="text-xs text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.longtermmemorynavigation.memoriesHint")}
          </p>
        </div>
        {drawable ? (
          <span role="status" data-ltm-vault-count className="text-xs text-[var(--muted-foreground)]">
            {visible.length} {localizeUi("ui.longTermMemory.memoryvault.shown")}
          </span>
        ) : null}
        <span className="flex-auto" aria-hidden="true" />
        <JoinedSwitch
          label={localizeUi("ui.longTermMemory.memorygraph.view")}
          value={view}
          onChange={setView}
          data-ltm-vault-view-switch
          options={[
            {
              id: "list",
              label: localizeUi("ui.longTermMemory.memorygraph.list"),
              icon: List,
              buttonProps: { "data-ltm-vault-view-list": true },
            },
            {
              id: "graph",
              label: localizeUi("ui.longTermMemory.memorygraph.graph"),
              icon: Network,
              buttonProps: { "data-ltm-vault-view-graph": true },
            },
            {
              id: "timeline",
              label: localizeUi("ui.longTermMemory.memorygraph.timeline"),
              icon: GitCommitHorizontal,
              buttonProps: { "data-ltm-vault-view-timeline": true },
            },
          ]}
        />
        {/* One group, so the menu button never wraps onto a line of its own. */}
        <div className="flex items-center gap-2">
          {setupInviteShown || setupInvitePending ? null : (
            <Button
              onClick={() => {
                // The editor is hidden in Graph view, so a new memory opens in the list view.
                setView("list");
                void startNew();
              }}
              data-ltm-new-memory
            >
              <Plus aria-hidden="true" size="1rem" className="shrink-0" />
              {localizeUi("ui.longTermMemory.memoryvault.newMemory")}
            </Button>
          )}
          <ActionMenu
            label={localizeUi("ui.longTermMemory.memoryvault.moreVaultActions")}
            menuId="ltm-vault-more-menu"
            toggleProps={{ "data-ltm-vault-more": true }}
            menuProps={{ "data-ltm-vault-more-menu": true }}
          >
            <ActionMenuGroup label={localizeUi("ui.longTermMemory.memoryvault.menuTidyUp")}>
              <ActionMenuItem
                icon={Sparkles}
                label={localizeUi("ui.longTermMemory.whatsnew.tidyTitle")}
                description={localizeUi("ui.longTermMemory.whatsnew.tidyText")}
                onSelect={() => setAiCheck("tidy")}
                data-ltm-vault-tidy
              />
              <ActionMenuItem
                icon={Users}
                label={localizeUi("ui.longTermMemory.whatsnew.peopleTitle")}
                description={localizeUi("ui.longTermMemory.whatsnew.peopleText")}
                onSelect={() => setAiCheck("people")}
                data-ltm-vault-people
              />
              <ActionMenuItem
                icon={Link2}
                label={localizeUi("ui.longTermMemory.whatsnew.linkTitle")}
                description={localizeUi("ui.longTermMemory.whatsnew.linkText")}
                onSelect={() => setAiCheck("links")}
                data-ltm-vault-links
              />
              <ActionMenuItem
                icon={CalendarClock}
                label={localizeUi("ui.longTermMemory.storyDates.title")}
                description={localizeUi("ui.longTermMemory.memoryvault.storyDatesHint")}
                onSelect={() => setStoryDatesOpen(true)}
                data-ltm-vault-story-dates
              />
            </ActionMenuGroup>
            <ActionMenuGroup label={localizeUi("ui.longTermMemory.memoryvault.menuKeepSafe")}>
              {backup.items}
            </ActionMenuGroup>
          </ActionMenu>
        </div>
      </div>
      <div data-ltm-browser-controls className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0" style={{ flex: "1 1 16rem" }}>
            <SearchInput
              inputRef={searchInputRef}
              className="ltm-search"
              value={search}
              onChange={setSearch}
              placeholder={localizeUi("ui.longTermMemory.memoryvault.searchMemories")}
              label={localizeUi("ui.longTermMemory.memoryvault.searchMemories")}
            />
          </div>
          {/* The Graph and the Timeline draw every memory of the place, so the list's filters stay with the list. */}
          {view === "list" ? (
            <FiltersButton
              data-ltm-refine
              open={refineOpen}
              active={activeRefinements}
              aria-controls={refineOpen ? "ltm-vault-filters" : undefined}
              onClick={() => setRefineOpen(!refineOpen)}
            />
          ) : null}
          {view === "list" && (sourceNoteCount > 0 || sourceFilter) ? (
            <Button
              className="shrink-0"
              style={pressedButtonStyle(sourceFilter)}
              onClick={() => setSourceFilter((value) => !value)}
              aria-pressed={sourceFilter}
              data-ltm-source-filter
            >
              <FileText aria-hidden="true" size="1rem" className="shrink-0" />
              {localizeUi("ui.longTermMemory.memoryvault.sources", { value1: sourceNoteCount })}
            </Button>
          ) : null}
        </div>
        {view === "list" && refineOpen ? (
          <div
            id="ltm-vault-filters"
            data-ltm-refine-panel
            className="mari-editor-panel mari-editor-panel--soft grid items-start gap-3 p-3"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))" }}
          >
            <label className="min-w-0 space-y-1 text-xs font-medium">
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.memoryvault.showMemories")}
              </span>
              <Select
                label={localizeUi("ui.longTermMemory.memoryvault.showMemories")}
                className={`${inputClass} min-w-0 max-w-full`}
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: "all", label: localizeUi("ui.longTermMemory.memoryvault.all") },
                  ...statuses.map((status) => ({ value: status, label: statusLabel(status) })),
                ]}
              />
            </label>
            <label className="min-w-0 space-y-1 text-xs font-medium">
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.memoryvault.sortBy")}
              </span>
              <Select
                label={localizeUi("ui.longTermMemory.memoryvault.sortBy")}
                className={`${inputClass} min-w-0 max-w-full`}
                value={sort}
                onChange={(next) => setSort(next as "updated" | "title" | "created")}
                options={[
                  { value: "updated", label: localizeUi("ui.longTermMemory.memoryvault.recentlyUpdated") },
                  ...sortScopeTargets
                    .filter((option) => option.id !== "updated")
                    .map((option) => ({ value: option.id, label: option.label })),
                ]}
              />
            </label>
            <div data-ltm-memory-scope-secondary className="min-w-0 max-w-full space-y-1 text-xs font-medium">
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.memoryvault.combineWithPlace")}
              </span>
              <SourceScopeCombobox
                targets={secondaryPlaceOptions}
                value={secondaryTarget?.id ?? "all"}
                ariaLabel={localizeUi("ui.longTermMemory.memoryvault.combineWithPlace")}
                testId="vault-secondary"
                memoryGroups={placeMemoryGroups}
                onChange={(id) =>
                  selectSecondaryTarget(secondaryPlaceOptions.find((option) => option.id === id)?.target ?? null)
                }
              />
            </div>
            <ModeCheckboxes
              modes={modes}
              selected={filterModes}
              onChange={setFilterModes}
              labelFor={modeLabel}
              legend={localizeUi("ui.longTermMemory.memoryvault.availableModes")}
              className="space-y-1"
              legendClassName="text-xs font-medium text-[var(--marinara-editor-muted)]"
              textClassName="text-xs"
              fieldsetProps={{ "data-ltm-mode-filter": true }}
            />
            {activeRefinements.length ? (
              <Button
                className="justify-self-start"
                style={{ gridColumn: "1 / -1" }}
                onClick={() => {
                  clearRefinements();
                  // The button leaves with the last filter, so the keyboard goes to the one that opened the panel.
                  vaultRef.current?.querySelector<HTMLElement>("button[data-ltm-refine]")?.focus();
                }}
                data-ltm-refine-clear
              >
                {localizeUi("ui.longTermMemory.memoryvault.clearFilters")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {/* One wrapper, so the empty live-region lines of Restore and Fix do not add a gap of their own. */}
      <div className="space-y-2">
        {aiCheck ? (
          <TidyDialog
            kind={aiCheck}
            onClose={() => {
              setAiCheck(null);
              void reloadOpenMemory();
            }}
            filter={aiCheck === "tidy" ? tidyFilter : undefined}
            placeLabel={tidyPlaceLabel}
          />
        ) : null}
        {storyDatesOpen ? (
          <FindStoryDatesDialog
            onClose={() => {
              setStoryDatesOpen(false);
              void reloadOpenMemory();
            }}
          />
        ) : null}
        {backup.panel}
        {fix}
      </div>
      {view === "list" ? null : loadStatus}
      {view === "graph" && drawable ? (
        <MemoryGraph
          chatId={props.chatId}
          notes={exampleNotes ?? graphNotes}
          lookupNotes={exampleNotes ?? linkContextNotes}
          example={Boolean(exampleNotes)}
          selectedId={draft && !isNew ? draft.id : null}
          titleOf={(note) => (note ? memoryLabel(note) : "")}
          typeLabel={noteTypeLabel}
          relationLabel={relationLabel}
          memoryLabel={memoryLabel}
          onOpenInEditor={(noteId) => void (exampleNotes || openInEditor(noteId))}
          onOpenLinks={(noteId) => void (exampleNotes || openInEditorLinks(noteId))}
        />
      ) : null}
      {view === "timeline" && drawable ? (
        <MemoryTimeline
          chatId={props.chatId}
          notes={timelineNotes}
          lookupNotes={linkContextNotes}
          matchIds={timelineMatchIds}
          titleOf={(note) => (note ? memoryLabel(note) : "")}
          typeLabel={noteTypeLabel}
          relationLabel={relationLabel}
          memoryLabel={memoryLabel}
          busy={Boolean(busy)}
          onFindStoryDates={() => setStoryDatesOpen(true)}
          onStoryDateSaved={applyStoryDate}
          onOpenInEditor={(id) => void openInEditor(id)}
          onOpenLinks={(id) => void openInEditorLinks(id)}
        />
      ) : null}
      <LtmWorkspace
        activeMobilePane={mobilePane}
        onMobilePaneChange={setMobilePane}
        switcherLabel={localizeUi("ui.longTermMemory.longtermmemorynavigation.workspacePanes")}
        navigator={{
          label: localizeUi("ui.longTermMemory.longtermmemorynavigation.memories"),
          content: (
            <div
              data-ltm-navigator-panel
              className="mari-editor-panel min-w-0"
              onFocus={(event) => revealFocusUnderStickyBar(event, selectionBarRef.current)}
            >
              <div data-ltm-navigator-tools className="shrink-0 space-y-2 border-b border-[var(--border)] p-2">
                <div className="flex items-center gap-2">
                  <div data-ltm-memory-scope className="min-w-0 flex-1">
                    {primaryPlaceOptions.length > 1 || scopeTargets.isLoading ? (
                      <SourceScopeCombobox
                        targets={primaryPlaceOptions}
                        value={target?.id ?? "all"}
                        ariaLabel={localizeUi("ui.longTermMemory.memoryvault.currentlyViewingMemoriesIn")}
                        testId="vault"
                        memoryGroups={placeMemoryGroups}
                        onChange={(id) => {
                          const next = primaryPlaceOptions.find((option) => option.id === id)?.target;
                          if (next) void selectTarget(next);
                        }}
                      />
                    ) : (
                      // One place to look in is not a choice, so it reads as text.
                      <span data-ltm-memory-scope-static className="min-w-0 truncate text-sm">
                        {primaryPlaceOptions[0]!.label}
                      </span>
                    )}
                  </div>
                  <Button
                    className="shrink-0"
                    style={pressedButtonStyle(selectMode)}
                    onClick={() => {
                      setSelectMode((value) => !value);
                      setChecked(new Set());
                    }}
                    data-ltm-select-mode
                  >
                    {selectMode
                      ? localizeUi("ui.longTermMemory.memoryvault.done")
                      : localizeUi("ui.longTermMemory.memoryvault.select")}
                  </Button>
                </div>
                {selectMode || checked.size ? (
                  <div className="flex flex-wrap items-center gap-x-3 px-2 text-xs">
                    <label className="flex min-h-11 items-center gap-2">
                      <Checkbox
                        className="shrink-0"
                        checked={selectable.length > 0 && selectable.every((note) => checked.has(note.id))}
                        onChange={(event) => toggleVisibleSelection(event.target.checked)}
                      />
                      {localizeUi("ui.longTermMemory.memoryvault.selectVisible")}
                    </label>
                    <span
                      data-ltm-selection-count
                      id="ltm-selection-count"
                      className="ml-auto text-[var(--muted-foreground)]"
                    >
                      {checked.size} {localizeUi("ui.longTermMemory.memoryvault.selected")}
                      {hiddenChecked
                        ? localizeUi("ui.longTermMemory.memoryvault.value1HiddenByFilters", { value1: hiddenChecked })
                        : ""}
                    </span>
                  </div>
                ) : null}
              </div>
              <section
                ref={navigatorScrollRef}
                data-ltm-memory-list
                className="min-w-0"
                aria-label={localizeUi("ui.longTermMemory.memoryvault.memoryList")}
                onScroll={(event) => {
                  const state = navigatorStates.get(contextKey);
                  if (state) state.scrollTop = event.currentTarget.scrollTop;
                }}
              >
                {loadStatus}
                {activeBranchFilter && notes.data ? (
                  <StatusSurface data-ltm-branch-filter={activeBranchFilter}>
                    <span className="min-w-0 flex-1">
                      {localizeUi("ui.longTermMemory.memoryvault.branchFilterActive", {
                        value1: activeBranchName ?? localizeUi("ui.longTermMemory.memoryvault.chat"),
                      })}
                    </span>
                    <Button
                      onClick={() => {
                        setBranchFilter(null);
                        // The bar leaves; land on the branch's first chip so keyboard and screen-reader users keep their place.
                        focusAfterRender(`[data-ltm-row-from-branch="${CSS.escape(activeBranchFilter)}"]`);
                      }}
                    >
                      {localizeUi("ui.longTermMemory.memoryvault.branchFilterShowAll")}
                    </Button>
                  </StatusSurface>
                ) : null}
                {navigatorGroups.map(({ type, labelKey, count, shown, nextNoteId }) => {
                  return (
                    <details
                      key={type}
                      // The first group opens by itself so the list is never a column of closed headings.
                      open={deferredSearch.trim() || type === autoOpenGroup.current.type ? true : undefined}
                      className="group"
                      data-ltm-memory-group={type}
                    >
                      <summary
                        data-ltm-tab-focus
                        data-ltm-band
                        className="flex cursor-pointer items-center gap-2 border-b border-[var(--border)] px-3 font-semibold"
                      >
                        <ChevronRight
                          aria-hidden="true"
                          size="0.875rem"
                          className="transition-transform group-open:rotate-90"
                        />
                        <span>{localizeUi(labelKey)}</span>
                        <span
                          className="ml-auto text-xs font-normal text-[var(--muted-foreground)]"
                          data-ltm-group-count
                        >
                          {count}
                        </span>
                      </summary>
                      {shown.map(({ note, preview: notePreview, originKey }) => (
                        <VaultRow
                          key={note.id}
                          note={note}
                          label={memoryLabel(note)}
                          previewLabel={notePreview?.label}
                          previewText={notePreview?.text}
                          originLabel={originKey ? localizeUi(originKey) : undefined}
                          // While one branch is shown, the bar above names it, so its rows need no button.
                          fromBranchChatId={activeBranchFilter ? undefined : inheritedFrom?.get(note.id)?.chatId}
                          fromBranchText={
                            inheritedFrom?.has(note.id) && !activeBranchFilter
                              ? localizeUi("ui.longTermMemory.memoryvault.fromBranch", {
                                  value1: branchName(inheritedFrom.get(note.id)!),
                                })
                              : undefined
                          }
                          fromBranchLabel={
                            inheritedFrom?.has(note.id) && !activeBranchFilter
                              ? localizeUi("ui.longTermMemory.memoryvault.fromBranchShowOnly", {
                                  value1: branchName(inheritedFrom.get(note.id)!),
                                })
                              : undefined
                          }
                          places={rowPlaces(note)}
                          updatedText={rowUpdated(note)}
                          updatedTitle={rowUpdatedTitle(note)}
                          subjectText={rowSubjects(note)}
                          showStatus={archivedApart && type !== "archived"}
                          selected={draft?.id === note.id}
                          selectMode={selectMode}
                          checked={checked.has(note.id)}
                          busy={Boolean(busy)}
                          actions={rowActions}
                        />
                      ))}
                      {count > shown.length ? (
                        <div className="border-b border-[var(--border)]/70 p-2">
                          <ShowMore className="w-full" onClick={() => showMoreRows(type, shown.length, nextNoteId)}>
                            {localizeUi("ui.longTermMemory.memoryvault.showMoreMemories", {
                              value1: Math.min(vaultGroupRowLimit, count - shown.length),
                            })}
                            {/* Two groups past the cap would otherwise give two buttons the same accessible name. */}
                            <span className="sr-only"> {localizeUi(labelKey)}</span>
                          </ShowMore>
                        </div>
                      ) : null}
                    </details>
                  );
                })}
                {listIsEmpty ? (
                  <div className="p-5 text-center text-xs text-[var(--muted-foreground)]">
                    {hasFilterableNotes ? (
                      <>
                        <p>
                          {localizeUi("ui.longTermMemory.memoryvault.filteredEmptyDescription", {
                            value1: scopeEntryLabel,
                          })}
                        </p>
                        <p className="mt-2">
                          {localizeUi("ui.longTermMemory.memoryvault.filteredEmptyFilters", {
                            value1: activeFilterLabels.join(", "),
                          })}
                        </p>
                        <Button className="mt-3" onClick={clearNavigatorFilters}>
                          {localizeUi("ui.longTermMemory.memoryvault.clearFilters")}
                        </Button>
                      </>
                    ) : onOpenSetup && !placeHidesMemories ? (
                      <VaultSetupInvite
                        packageVersion={props.packageVersion}
                        onOpenSetup={onOpenSetup}
                        sourceNotes={
                          sourceNoteCount > 0 && !sourceFilter ? (
                            <Button onClick={() => setSourceFilter(true)}>
                              {localizeUi("ui.longTermMemory.memoryvault.showSourceNotes", { value1: sourceNoteCount })}
                            </Button>
                          ) : null
                        }
                      />
                    ) : (
                      <>
                        {/* Never "no memories" while some exist: the place filter says it hides them and Show all lifts it. */}
                        <p>
                          {placeHidesMemories
                            ? localizeUi("ui.longTermMemory.memoryvault.placeHidesMemories", {
                                value1: scopeEntryLabel,
                                value2: memoryPresence?.length ?? 0,
                              })
                            : localizeUi("ui.longTermMemory.memoryvault.noMemoriesYet")}
                        </p>
                        <div className="mt-3 flex flex-wrap justify-center gap-2">
                          {placeHidesMemories ? (
                            <Button onClick={() => void showAllMemories()}>
                              {localizeUi("ui.longTermMemory.memoryvault.showAll")}
                            </Button>
                          ) : null}
                          {sourceNoteCount > 0 && !sourceFilter ? (
                            <Button onClick={() => setSourceFilter(true)}>
                              {localizeUi("ui.longTermMemory.memoryvault.showSourceNotes", { value1: sourceNoteCount })}
                            </Button>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>
                ) : null}
              </section>
              {checked.size ? (
                <section
                  ref={selectionBarRef}
                  data-ltm-bulk-actions
                  aria-labelledby="ltm-selection-count"
                  className="border-t border-[var(--border)]"
                >
                  <div className="flex flex-wrap items-center gap-2 p-2">
                    <Button
                      {...busyActionProps}
                      aria-expanded={bulkEditOpen}
                      aria-controls={bulkEditOpen ? "ltm-bulk-edit" : undefined}
                      style={pressedButtonStyle(bulkEditOpen)}
                      onClick={() => {
                        if (busy) return;
                        setBulkAvailabilityAction("add");
                        setBulkAvailabilityTargets([]);
                        setBulkAvailabilityModes([]);
                        setBulkEditStatus("");
                        setBulkEditOpen(!bulkEditOpen);
                      }}
                      data-ltm-bulk-edit
                    >
                      {localizeUi("ui.longTermMemory.memoryvault.editSelected")}
                    </Button>
                    <Button
                      {...busyActionProps}
                      onClick={() => {
                        if (!busy) void batch("archive");
                      }}
                    >
                      <Archive aria-hidden="true" size="1rem" className="shrink-0" />
                      {localizeUi("ui.longTermMemory.memoryvault.archive")}
                    </Button>
                    <Button
                      destructive
                      {...busyActionProps}
                      onClick={() => {
                        if (!busy) void batch("delete");
                      }}
                    >
                      <Trash2 aria-hidden="true" size="1rem" className="shrink-0" />
                      {localizeUi("ui.longTermMemory.extractionprompttemplates.delete")}
                    </Button>
                  </div>
                  {bulkEditOpen ? (
                    <div id="ltm-bulk-edit" data-ltm-bulk-edit-form className="border-t border-[var(--border)]">
                      <BulkAvailabilityWorkbench
                        notes={allNotes.filter((note) => checked.has(note.id))}
                        action={bulkAvailabilityAction}
                        selectedTargets={bulkAvailabilityTargets}
                        modes={bulkAvailabilityModes}
                        availabilityTargets={availabilityTargets}
                        locale={locale}
                        pending={Boolean(busy)}
                        localizeUi={localizeUi}
                        modeLabel={modeLabel}
                        onActionChange={setBulkAvailabilityAction}
                        onModesChange={setBulkAvailabilityModes}
                        onTargetsChange={setBulkAvailabilityTargets}
                        status={bulkEditStatus}
                        statuses={statuses}
                        statusLabel={statusLabel}
                        onStatusChange={setBulkEditStatus}
                        onApply={() => {
                          if (busy || batchPendingRef.current) return;
                          setBulkEditOpen(false);
                          void batch("edit");
                        }}
                        onCancel={() => {
                          setBulkEditOpen(false);
                          vaultRef.current?.querySelector<HTMLElement>("[data-ltm-bulk-edit]")?.focus();
                        }}
                      />
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ),
        }}
        workbench={{
          label: localizeUi("ui.longTermMemory.memoryvault.memoryEditor"),
          disabled: !draft,
          content:
            availabilityOpen && draft ? (
              <MemoryAvailabilityWorkbench
                key={JSON.stringify([draft.scope, draft.modes])}
                note={draft}
                originalNote={saved ? (JSON.parse(saved) as LtmNote) : null}
                isNew={isNew}
                targets={pickerTargets}
                availabilityTargets={availabilityTargets}
                localizeUi={localizeUi}
                modeLabel={modeLabel}
                onSave={saveAvailability}
                onCancel={() => setAvailabilityOpen(false)}
              />
            ) : (
              <section
                ref={detailRef}
                tabIndex={-1}
                data-ltm-note-workbench
                className="mari-editor-panel min-w-0 p-3"
                style={{
                  scrollMarginTop: "5rem",
                  containerName: "ltm-note-workbench",
                  containerType: "inline-size",
                }}
                aria-label={localizeUi("ui.longTermMemory.memoryvault.memoryEditor")}
              >
                {!draft ? (
                  <div className="flex min-h-52 items-center justify-center text-center text-sm text-[var(--muted-foreground)]">
                    {localizeUi("ui.longTermMemory.memoryvault.openAMemoryForDetailsOrAddOne")}
                  </div>
                ) : draft.type === "source" ? (
                  <div className="space-y-4" data-ltm-source-readonly>
                    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold">{memoryLabel(draft)}</h3>
                        <p className="mt-1 text-xs text-[var(--muted-foreground)]">{provenanceSourceLabel()}</p>
                        {draftOriginKey ? (
                          <Chip className="mt-2 inline-block text-xs" data-ltm-origin-chip>
                            {localizeUi(draftOriginKey)}
                          </Chip>
                        ) : null}
                      </div>
                      {draft.provenance?.kind !== "package_record" && (
                        <Button
                          onClick={() =>
                            void onOpenSources?.(
                              draft.provenance?.kind === "character" || draft.tags.includes("imported_character")
                                ? "characters"
                                : draft.provenance?.kind === "lorebook" || draft.tags.includes("imported_lorebook")
                                  ? "lorebooks"
                                  : draft.provenance?.kind === "chat_transcript"
                                    ? "messages"
                                    : "chats",
                              draft.id,
                            )
                          }
                        >
                          <FileText aria-hidden="true" size="1rem" className="shrink-0" />
                          {localizeUi("ui.longTermMemory.memoryvault.openInSources")}
                        </Button>
                      )}
                    </header>
                    <section className="space-y-2">
                      <h4 className="text-xs font-semibold">
                        {localizeUi("ui.longTermMemory.memoryvault.importedContent")}
                      </h4>
                      {Object.entries(draft.sections).map(([key, section]) => (
                        <article key={key} className="border-b border-[var(--border)] pb-3">
                          <h5 className="text-xs font-medium">{noteTypeLabel(key)}</h5>
                          <p className="mt-1 whitespace-pre-wrap text-sm">{section.text}</p>
                        </article>
                      ))}
                    </section>
                    <section className="space-y-2 border-t border-[var(--border)] pt-4">
                      <h4 className="text-xs font-semibold">
                        {localizeUi("ui.longTermMemory.memoryvault.memoriesCreatedFromThisSource")}
                      </h4>
                      {sourceDerived.map((note) => (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => void openLinkedNote(note.id)}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--border)] px-3 text-left hover:bg-[var(--accent)]"
                        >
                          <span className="truncate text-sm">{memoryLabel(note)}</span>
                          <ChevronRight aria-hidden="true" size="0.875rem" />
                        </button>
                      ))}
                      {sourceDerivedQuery.isSuccess && !sourceDerived.length ? (
                        <EmptyState>
                          {localizeUi("ui.longTermMemory.memoryvault.noSavedMemoriesLinkToThisSourceYet")}
                        </EmptyState>
                      ) : null}
                    </section>
                  </div>
                ) : (
                  <div data-ltm-note-open data-details={detailsOpen}>
                    <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-[var(--border)] pb-3">
                      <div className="min-w-0 space-y-1" style={{ flex: "1 1 12rem" }}>
                        <h3 className="break-words text-lg font-semibold leading-snug">
                          {isNew ? localizeUi("ui.longTermMemory.memoryvault.newMemory") : memoryLabel(draft)}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted-foreground)]">
                          {isNew ? null : (
                            <span data-ltm-note-facts>
                              {[
                                noteTypeLabel(draft.type),
                                rowUpdated(draft)
                                  ? localizeUi("ui.longTermMemory.memoryvault.updatedAge", { age: rowUpdated(draft)! })
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                          {draftOriginKey ? <Chip data-ltm-origin-chip>{localizeUi(draftOriginKey)}</Chip> : null}
                          {draft.conflicts?.some((conflict) => conflict.resolution === "pending") ? (
                            <Chip tone="critical">{localizeUi("ui.longTermMemory.memoryvault.conflicts")}</Chip>
                          ) : null}
                          {editedManually ? (
                            <Chip data-ltm-accent-border>
                              {localizeUi("ui.longTermMemory.memoryvault.editedManually")}
                            </Chip>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          data-ltm-details-toggle
                          aria-expanded={detailsOpen}
                          aria-controls={detailsOpen ? "ltm-memory-info" : undefined}
                          title={localizeUi("ui.longTermMemory.memoryvault.memoryDetailsHint")}
                          className="shrink-0"
                          style={pressedButtonStyle(detailsOpen)}
                          onClick={() => setDetailsOpen(!detailsOpen)}
                        >
                          <PanelRight aria-hidden="true" size="1rem" className="shrink-0" />
                          {localizeUi("ui.longTermMemory.memoryvault.memoryDetails")}
                        </Button>
                        {isNew ? (
                          <Button onClick={() => void closeDraft()} data-ltm-cancel-new>
                            {localizeUi("ui.longTermMemory.memoryvault.cancel")}
                          </Button>
                        ) : null}
                        {/* Save keeps its label and primary tone and stays focusable while off (UI.md: `aria-disabled`,
                            guarded handler); the polite status beside it carries Saving, and shows Saved for the eye while
                            the vault banner's "Memory saved" notice announces it, so one save speaks once. The region is
                            always mounted so the change is announced, and only takes room (`ml-2`) while it has text. */}
                        <span className="inline-flex items-center">
                          <Button
                            primary
                            data-ltm-save
                            aria-disabled={!dirty || busy === "save" ? true : undefined}
                            className={!dirty || busy === "save" ? "opacity-50" : ""}
                            onClick={() => {
                              if (dirty) void save();
                            }}
                          >
                            {localizeUi("ui.longTermMemory.memoryvault.save")}
                          </Button>
                          <span
                            role="status"
                            data-ltm-save-status
                            className={`text-xs text-[var(--muted-foreground)] ${saveStatus ? "ml-2" : ""}`}
                          >
                            {saveState === "saved" ? <span aria-hidden="true">{saveStatus}</span> : saveStatus}
                          </span>
                        </span>
                        {isNew ? null : (
                          <ActionMenu
                            label={localizeUi("ui.longTermMemory.memoryvault.moreMemoryActions")}
                            toggleProps={{ "data-ltm-note-more": true }}
                            menuProps={{ "data-ltm-note-more-menu": true }}
                          >
                            <ActionMenuItem
                              icon={draft.status === "archived" ? ArchiveRestore : Archive}
                              label={localizeUi(
                                draft.status === "archived"
                                  ? "ui.longTermMemory.memoryvault.restore"
                                  : "ui.longTermMemory.memoryvault.archive",
                              )}
                              locked={Boolean(busy)}
                              onSelect={() =>
                                void runNoteAction(draft, draft.status === "archived" ? "restore" : "archive")
                              }
                              data-ltm-note-archive
                            />
                            {draft.type === "character" && draft.status !== "archived" ? (
                              <ActionMenuItem
                                icon={Sparkles}
                                label={localizeUi("ui.longTermMemory.tidySections.title")}
                                locked={Boolean(busy)}
                                onSelect={() => void beginTidySections()}
                                data-ltm-tidy-sections
                              />
                            ) : null}
                            <ActionMenuItem
                              icon={History}
                              label={localizeUi("ui.longTermMemory.memoryvault.openDebugLog")}
                              onSelect={() => onOpenActivity?.(draft.id)}
                              data-ltm-note-activity
                            />
                            <ActionMenuItem
                              icon={X}
                              label={localizeUi("ui.longTermMemory.memoryvault.close")}
                              onSelect={() => void closeDraft()}
                              data-ltm-note-close
                            />
                            <ActionMenuItem
                              icon={Trash2}
                              label={localizeUi("ui.longTermMemory.extractionprompttemplates.delete")}
                              destructive
                              locked={Boolean(busy)}
                              onSelect={() => void runNoteAction(draft, "delete")}
                              data-ltm-note-delete
                            />
                          </ActionMenu>
                        )}
                      </div>
                    </header>
                    {detailsOpen ? (
                      <aside
                        id="ltm-memory-info"
                        data-ltm-note-inspector
                        aria-label={localizeUi("ui.longTermMemory.memoryvault.memoryDetails")}
                        className="min-w-0"
                      >
                        <div data-ltm-info-boxes className="space-y-2">
                          {isNew ? null : (
                            <InfoBox
                              {...infoBox("importance")}
                              title={localizeUi("ui.longTermMemory.memoryvault.importanceAndDate")}
                              summary={<StoryDateSummary noteId={draft.id} before={importanceSummary} />}
                            >
                              <dl className="space-y-3 text-xs text-[var(--muted-foreground)]">
                                <div data-ltm-note-importance>
                                  <dt className="font-medium text-[var(--foreground)]">
                                    {localizeUi("ui.longTermMemory.memoryvault.importance")}
                                  </dt>
                                  {ratedSections.length ? (
                                    ratedSections.map(([key, section]) => (
                                      <dd key={key} className="mt-0.5">
                                        {ratedSections.length > 1 ? `${noteTypeLabel(key)}: ` : ""}
                                        {localizedLabel(section.importance!, localizeUi, labelKeys.importance)}
                                      </dd>
                                    ))
                                  ) : (
                                    <dd className="mt-0.5">{localizeUi("ui.longTermMemory.memoryvault.notSet")}</dd>
                                  )}
                                </div>
                                <div data-ltm-record-story-date>
                                  <dt className="font-medium text-[var(--foreground)]">
                                    {localizeUi("ui.longTermMemory.memoryvault.storyDate")}
                                  </dt>
                                  <dd className="mt-0.5 break-words">
                                    <StoryDateLine
                                      key={draft.id}
                                      noteId={draft.id}
                                      vaultBusy={Boolean(busy)}
                                      onSaved={applyStoryDate}
                                    />
                                  </dd>
                                </div>
                              </dl>
                            </InfoBox>
                          )}
                          <InfoBox
                            {...infoBox("keywords")}
                            title={localizeUi("ui.longTermMemory.memoryvault.keywordsAndLinks")}
                            summary={[
                              countText("keywordCount", activeKeywordValues(draft).length),
                              countText("linkCount", outgoingLinks.length + incomingLinks.length),
                            ].join(" · ")}
                          >
                            <section data-ltm-keyword-editor className="space-y-2">
                              <h4 className="text-xs font-medium">
                                {localizeUi("ui.longTermMemory.memoryvault.keywords")}
                              </h4>
                              <div className="flex flex-wrap gap-1.5">
                                {activeKeywordValues(draft).map((keyword) => {
                                  const generated = getLtmKeywordIntent(draft).generated.some(
                                    (value) => ltmKeywordKey(value) === ltmKeywordKey(keyword),
                                  );
                                  return (
                                    <RemovableChip
                                      key={keyword}
                                      label={`${generated ? localizeUi("ui.longTermMemory.memoryvault.generated") : localizeUi("ui.longTermMemory.memoryvault.addedManually")}: ${keyword}`}
                                      onRemove={() =>
                                        setDraft((current) =>
                                          current ? { ...current, ...removeLtmKeyword(current, keyword) } : current,
                                        )
                                      }
                                    >
                                      <span className="font-medium">
                                        {generated
                                          ? localizeUi("ui.longTermMemory.memoryvault.generated")
                                          : localizeUi("ui.longTermMemory.memoryvault.addedManually")}
                                      </span>
                                      : {keyword}
                                    </RemovableChip>
                                  );
                                })}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <input
                                  className={`${inputClass} min-w-0 flex-1 basis-[min(100%,10rem)]`}
                                  value={keywordInput}
                                  onChange={(event) => setKeywordInput(event.target.value)}
                                  onKeyDown={(event) => {
                                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                                    event.preventDefault();
                                    addKeywords();
                                  }}
                                  placeholder={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
                                  aria-label={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
                                  aria-invalid={visibleKeywordError ? true : undefined}
                                  aria-describedby={visibleKeywordError ? "ltm-keyword-error" : undefined}
                                  data-ltm-keyword-input
                                />
                                <Button disabled={!keywordInput.trim()} onClick={addKeywords} data-ltm-keyword-add>
                                  <Plus aria-hidden="true" size="0.75rem" />
                                  {localizeUi("ui.longTermMemory.tokeneditor.add")}
                                </Button>
                              </div>
                              {visibleKeywordError ? (
                                <p
                                  id="ltm-keyword-error"
                                  role="alert"
                                  data-ltm-keyword-error
                                  className="text-xs text-[var(--destructive)]"
                                >
                                  {visibleKeywordError}
                                </p>
                              ) : null}
                            </section>
                            {draft.type === "thread" || draft.type === "world" || draft.type === "tone" ? (
                              <section>
                                {draft.type === "thread" ? (
                                  <label className="flex min-h-11 items-center gap-2 text-sm">
                                    <Checkbox
                                      className="shrink-0"
                                      checked={draft.tags.includes("quest")}
                                      onChange={(event) =>
                                        update(
                                          "tags",
                                          event.target.checked
                                            ? [...draft.tags, "quest"]
                                            : draft.tags.filter((tag) => tag !== "quest"),
                                        )
                                      }
                                    />
                                    {localizeUi("ui.longTermMemory.memoryvault.questMemory")}
                                  </label>
                                ) : null}
                                {draft.type !== "thread" ? (
                                  <label className="flex min-h-11 items-center gap-2 text-sm">
                                    <Checkbox
                                      className="shrink-0"
                                      checked={draft.tags.includes("anchor")}
                                      onChange={(event) =>
                                        update(
                                          "tags",
                                          event.target.checked
                                            ? [...draft.tags, "anchor"]
                                            : draft.tags.filter((tag) => tag !== "anchor"),
                                        )
                                      }
                                    />
                                    {localizeUi("ui.longTermMemory.memoryvault.recurringMemory")}
                                  </label>
                                ) : null}
                              </section>
                            ) : null}
                            <section
                              data-ltm-linked-memories
                              className="space-y-2 border-t border-[var(--border)] pt-3"
                            >
                              <div className="flex items-center gap-1">
                                <h4 className="text-xs font-medium">
                                  {localizeUi("ui.longTermMemory.memoryvault.linkedMemories")}
                                </h4>
                                <InfoPopover
                                  label={localizeUi("ui.longTermMemory.memoryvault.linkedMemories")}
                                  content={localizeUi(
                                    "ui.longTermMemory.memoryvault.explicitRelationshipsUsedToConnectThisMemoryToRelated",
                                  )}
                                  compact
                                />
                              </div>
                              <LinkedMemories
                                outgoing={outgoingLinks}
                                incoming={incomingLinks}
                                notesById={linkTitlesById}
                                deletedIds={deletedLinkIds}
                                memoryLabel={memoryLabel}
                                relationLabel={relationLabel}
                                onOpen={(noteId) => void openLinkedNote(noteId)}
                                onRemove={(link) =>
                                  update(
                                    "links",
                                    draft.links.filter((candidate) => candidate !== link),
                                  )
                                }
                              />
                              <div data-ltm-inspector-fields className="space-y-2">
                                {linkTarget ? (
                                  <RemovableChip
                                    removeLabel={localizeUi("ui.longTermMemory.memoryvault.clearLinkTarget")}
                                    onRemove={() => {
                                      flushSync(() => setLinkTarget(""));
                                      document
                                        .querySelector<HTMLInputElement>('[data-ltm-picker-search="link"]')
                                        ?.focus();
                                    }}
                                    data-ltm-link-target={linkTarget}
                                  >
                                    {memoryLabel(linkTitlesById.get(linkTarget))}
                                  </RemovableChip>
                                ) : (
                                  <SearchPicker
                                    testId="link"
                                    items={linkPickerItems}
                                    placeholder={localizeUi("ui.longTermMemory.memoryvault.searchMemoryToLink")}
                                    emptyLabel={localizeUi("ui.longTermMemory.memoryvault.noMatchingMemories")}
                                    onSelect={(item) => {
                                      flushSync(() => setLinkTarget(item.id));
                                      document.getElementById(linkRelationId)?.focus();
                                    }}
                                  />
                                )}
                                {/* How to link is a question only once there is a memory to link to. */}
                                {linkTarget ? (
                                  <>
                                    <Select
                                      id={linkRelationId}
                                      label={localizeUi("ui.longTermMemory.memorysettings.relationship")}
                                      className={inputClass}
                                      value={linkRelation}
                                      onChange={setLinkRelation}
                                      options={recommendedRelations[draft.type].map((relation) => ({
                                        value: relation,
                                        label: relationLabel(relation),
                                      }))}
                                    />
                                    <details>
                                      <summary
                                        data-ltm-tab-focus
                                        className="flex min-h-11 w-full cursor-pointer list-none items-center gap-1 text-xs underline underline-offset-2 [&::-webkit-details-marker]:hidden"
                                      >
                                        <ChevronRight
                                          aria-hidden="true"
                                          size="0.875rem"
                                          data-ltm-chevron
                                          className="shrink-0 transition-transform"
                                        />
                                        {localizeUi("ui.longTermMemory.memoryvault.moreLinkTypes")}
                                      </summary>
                                      <Select
                                        label={localizeUi("ui.longTermMemory.memoryvault.moreLinkTypes")}
                                        className={`${inputClass} mt-2`}
                                        value={linkRelation}
                                        onChange={setLinkRelation}
                                        options={relations
                                          .filter(
                                            (relation) =>
                                              relation !== "extracted_from" &&
                                              !recommendedRelations[draft.type].includes(relation),
                                          )
                                          .map((relation) => ({ value: relation, label: relationLabel(relation) }))}
                                      />
                                    </details>
                                    <Button onClick={addLink}>
                                      <Link2 aria-hidden="true" size="1rem" className="shrink-0" />
                                      {localizeUi("ui.longTermMemory.memoryvault.link")}
                                    </Button>
                                  </>
                                ) : null}
                              </div>
                            </section>
                          </InfoBox>
                          {isNew && !draft.provenance ? null : (
                            <InfoBox
                              {...infoBox("origin")}
                              title={localizeUi("ui.longTermMemory.memoryvault.whereItCameFrom")}
                              summary={
                                draft.provenance
                                  ? provenanceSourceLabel()
                                  : extractedFrom.map(linkedLabel).join(", ") || undefined
                              }
                            >
                              {draft.provenance ? (
                                <div className="flex items-start gap-1 text-xs">
                                  <p className="min-w-0 break-words">
                                    {localizeUi("ui.longTermMemory.memoryvault.importedFrom", {
                                      source: provenanceSourceLabel(),
                                    })}
                                  </p>
                                  <InfoPopover
                                    label={localizeUi("ui.longTermMemory.memoryvault.provenance")}
                                    content={localizeUi("ui.longTermMemory.memoryvault.provenanceHelp")}
                                    compact
                                  />
                                </div>
                              ) : null}
                              {extractedFrom.map((link) => (
                                <p key={link.target} data-ltm-extracted-from className="break-words text-xs">
                                  {localizeUi("ui.longTermMemory.memoryvault.relationExtractedFrom")}:{" "}
                                  {linkedLabel(link)}
                                </p>
                              ))}
                              {tracedSections.length ? (
                                <dl className="space-y-3 text-xs text-[var(--muted-foreground)]">
                                  {tracedSections.map(([key, section, evidence]) => (
                                    <div key={key} className="space-y-0.5 break-words">
                                      <dt className="font-medium text-[var(--foreground)]">{noteTypeLabel(key)}</dt>
                                      {sectionEditedManually(section) ? (
                                        <dd>{localizeUi("ui.longTermMemory.memoryvault.editedManually")}</dd>
                                      ) : null}
                                      {evidence.length ? (
                                        <dd>
                                          {localizeUi("ui.longTermMemory.memoryvault.evidence")}: {evidence.join("; ")}
                                        </dd>
                                      ) : null}
                                      {section.confidence !== undefined ? (
                                        <dd>
                                          {localizeUi("ui.longTermMemory.memoryvault.extractionConfidence")}:{" "}
                                          {Math.round(section.confidence * 100)}%
                                        </dd>
                                      ) : null}
                                    </div>
                                  ))}
                                </dl>
                              ) : null}
                              {!draft.provenance && !extractedFrom.length && !tracedSections.length ? (
                                <p className="text-xs text-[var(--muted-foreground)]">
                                  {localizeUi("ui.longTermMemory.memoryvault.noOriginRecorded")}
                                </p>
                              ) : null}
                            </InfoBox>
                          )}
                          {isNew ? null : (
                            <InfoBox
                              {...infoBox("history")}
                              title={localizeUi("ui.longTermMemory.memoryvault.history")}
                              summary={localizeUi("ui.longTermMemory.memoryvault.lastUpdated", {
                                date: new Date(draft.updatedAt).toLocaleDateString(locale),
                              })}
                            >
                              <div className="space-y-3 text-xs text-[var(--muted-foreground)]">
                                {noteEvents.data?.events.length ? (
                                  <ul className="space-y-1" data-ltm-note-events>
                                    {noteEvents.data.events.map((event) => (
                                      <li key={event.id}>
                                        {event.summary ?? humanizeLabel(event.type)}{" "}
                                        <span className="text-[var(--muted-foreground)]">
                                          {new Date(event.ts).toLocaleString(locale)}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p>{localizeUi("ui.longTermMemory.memoryvault.noHistory")}</p>
                                )}
                                <dl className="space-y-1">
                                  <div className="flex flex-wrap gap-x-2">
                                    <dt className="font-medium text-[var(--foreground)]">
                                      {localizeUi("ui.longTermMemory.memoryvault.created")}
                                    </dt>
                                    <dd>{new Date(draft.createdAt).toLocaleString(locale)}</dd>
                                  </div>
                                  <div className="flex flex-wrap gap-x-2">
                                    <dt className="font-medium text-[var(--foreground)]">
                                      {localizeUi("ui.longTermMemory.memoryvault.updated")}
                                    </dt>
                                    <dd>{new Date(draft.updatedAt).toLocaleString(locale)}</dd>
                                  </div>
                                </dl>
                                <div className="flex flex-wrap gap-x-4">
                                  <button
                                    type="button"
                                    className="inline-flex min-h-11 items-center text-[var(--foreground)] underline underline-offset-2"
                                    onClick={() => onOpenActivity?.(draft.id)}
                                  >
                                    {localizeUi("ui.longTermMemory.memoryvault.openDebugLog")}
                                  </button>
                                  <button
                                    type="button"
                                    className="inline-flex min-h-11 items-center text-[var(--foreground)] underline underline-offset-2"
                                    onClick={() => void copyDiagnostics()}
                                  >
                                    {localizeUi("ui.longTermMemory.memoryvault.copyDiagnostics")}
                                  </button>
                                </div>
                              </div>
                            </InfoBox>
                          )}
                        </div>
                      </aside>
                    ) : null}
                    <div data-ltm-note-editor className="min-w-0 space-y-4">
                      {validation.length ? (
                        <div ref={validationRef} tabIndex={-1} data-ltm-validation-summary>
                          <StatusSurface tone="danger">
                            <ul className="space-y-1">
                              {validation.map((issue) => (
                                <li key={`${issue.focus}-${issue.message}`}>
                                  <button
                                    type="button"
                                    className="inline-flex min-h-11 items-center text-left underline underline-offset-2"
                                    onClick={() => focusValidation(issue.focus)}
                                  >
                                    {issue.message}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </StatusSurface>
                        </div>
                      ) : null}
                      {isNew ? (
                        <label className="block text-xs font-medium">
                          <span>{localizeUi("ui.longTermMemory.memoryvault.memoryType")}</span>
                          <Select
                            label={localizeUi("ui.longTermMemory.memoryvault.memoryType")}
                            className={`${inputClass} mt-1`}
                            value={draft.type}
                            onChange={changeNewMemoryType}
                            // Another type is another id, which the save on its way does not know.
                            disabled={busy === "save"}
                            options={noteTypes.map((type) => ({ value: type, label: noteTypeLabel(type) }))}
                          />
                        </label>
                      ) : null}
                      <div data-ltm-note-title-status className="grid items-start gap-3">
                        <div className="min-w-0 space-y-1 text-xs font-medium" data-ltm-note-title>
                          <label htmlFor={`${statusInputId}-title`} className="flex min-h-7 items-center">
                            {localizeUi("ui.longTermMemory.memoryvault.title")}
                          </label>
                          <input
                            id={`${statusInputId}-title`}
                            className={inputClass}
                            data-ltm-field="title"
                            value={draft.title ?? ""}
                            aria-invalid={!draft.title?.trim()}
                            aria-describedby={!draft.title?.trim() ? `${statusInputId}-title-error` : undefined}
                            onChange={(event) => update("title", event.target.value)}
                          />
                          {!draft.title?.trim() ? (
                            <p id={`${statusInputId}-title-error`} className="text-xs text-[var(--destructive)]">
                              {localizeUi("ui.longTermMemory.memoryvault.memoryTitleRequired")}
                            </p>
                          ) : null}
                        </div>
                        <div className="min-w-0 space-y-1 text-xs font-medium">
                          <div className="flex min-h-7 items-center gap-1">
                            <label htmlFor={statusInputId}>{localizeUi("ui.longTermMemory.memoryvault.status")}</label>
                            <InfoPopover
                              label={localizeUi("ui.longTermMemory.memoryvault.status")}
                              content={
                                draft.status === "resolved"
                                  ? localizeUi(
                                      settings.data?.longTermMemoryIncludeResolved
                                        ? "ui.longTermMemory.memoryvault.resolvedIncludedInRecall"
                                        : "ui.longTermMemory.memoryvault.resolvedExcludedFromRecall",
                                    )
                                  : localizeUi("ui.longTermMemory.memoryvault.statusHelp")
                              }
                              compact
                            />
                          </div>
                          <Select
                            id={statusInputId}
                            label={localizeUi("ui.longTermMemory.memoryvault.status")}
                            className={`${inputClass} relative`}
                            value={draft.status}
                            onChange={(status) => update("status", status)}
                            options={statuses.map((status) => ({ value: status, label: statusLabel(status) }))}
                          />
                        </div>
                        <div className="min-w-0 space-y-1 text-xs font-medium" data-ltm-availability-summary>
                          <span id={`${statusInputId}-places-label`} className="flex min-h-7 items-center">
                            {localizeUi("ui.longTermMemory.memoryvault.availableIn")}
                          </span>
                          <button
                            type="button"
                            data-ltm-edit-availability
                            className={`${inputClass} flex items-center justify-between gap-2 text-left font-normal`}
                            aria-labelledby={`${statusInputId}-places-label ${statusInputId}-places`}
                            aria-describedby={needsPlace ? `${statusInputId}-places-error` : undefined}
                            title={localizeUi(
                              hasExplicitScope(draft.scope)
                                ? "ui.longTermMemory.memoryvault.editAvailability"
                                : "ui.longTermMemory.memoryvault.chooseWhereUsed",
                            )}
                            onClick={openAvailability}
                          >
                            <span id={`${statusInputId}-places`} className="min-w-0">
                              {hasExplicitScope(draft.scope)
                                ? [
                                    countText(
                                      "placeCount",
                                      availabilityEntries(
                                        draft.scope,
                                        pickerTargets,
                                        unavailablePlaceLabels,
                                        availabilityTargets.chats,
                                      ).length,
                                    ),
                                    countText("chatTypeCount", draft.modes.length),
                                  ].join(", ")
                                : localizeUi("ui.longTermMemory.memoryvault.availableEverywhere")}
                            </span>
                            <ChevronRight aria-hidden="true" size="0.875rem" className="shrink-0" />
                          </button>
                          {needsPlace ? (
                            <p id={`${statusInputId}-places-error`} className="text-xs text-[var(--destructive)]">
                              {localizeUi("ui.longTermMemory.memoryvault.availabilityPlaceRequired")}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {draft.type === "character" || draft.type === "relationship" ? (
                        <section className="space-y-2 text-xs font-medium" data-ltm-field="subjects">
                          <span>
                            {draft.type === "character"
                              ? localizeUi("ui.longTermMemory.memoryvault.personThisMemoryDescribes")
                              : localizeUi("ui.longTermMemory.memoryvault.peopleInThisRelationship")}
                          </span>
                          {localCharacters.isLoading && !localCharacters.data ? (
                            <StatusSurface compact busy>
                              {localizeUi("ui.longTermMemory.memoryvault.loadingLocalCharacters")}
                            </StatusSurface>
                          ) : localCharacters.isError && !localCharacters.data ? (
                            <StatusSurface compact tone="danger">
                              <span className="mr-auto">
                                {localizeUi("ui.longTermMemory.memoryvault.localCharactersUnavailable")}
                              </span>
                              <RetryButton
                                busy={localCharacters.isFetching}
                                onClick={() => void localCharacters.refetch()}
                              >
                                {localizeUi("ui.longTermMemory.memoryvault.retryLocalCharacters")}
                              </RetryButton>
                            </StatusSurface>
                          ) : null}
                          <div className="flex flex-wrap gap-1.5">
                            {(draft.subjects ?? []).map((subject, index) => (
                              <RemovableChip
                                key={subject.key}
                                label={subjectLabel(subject)}
                                onRemove={() =>
                                  update("subjects", draft.subjects?.filter((_, item) => item !== index) ?? [])
                                }
                              >
                                {subjectLabel(subject)}
                              </RemovableChip>
                            ))}
                          </div>
                          {!subjectLimitReached ? (
                            <SearchPicker
                              testId="subject"
                              items={subjectPickerItems}
                              placeholder={localizeUi("ui.longTermMemory.memoryvault.chooseSubject")}
                              emptyLabel={localizeUi("ui.longTermMemory.memoryvault.noSubjectTargets")}
                              onSelect={(item) => {
                                const target = pickerTargets.find(
                                  (candidate) => `${candidate.kind}:${candidate.id}` === item.id,
                                );
                                if (target) selectSubjectTarget(target);
                              }}
                            />
                          ) : null}
                        </section>
                      ) : null}
                      <section
                        className="space-y-3"
                        data-ltm-details
                        tabIndex={-1}
                        aria-label={localizeUi("ui.longTermMemory.memoryvault.memorySections")}
                      >
                        {Object.entries(draft.sections).map(([key, section]) => (
                          <article
                            key={key}
                            data-ltm-section-box
                            className="overflow-hidden rounded-md border border-[var(--border)]"
                          >
                            <div data-ltm-band className="flex items-center gap-1 border-b border-[var(--border)] pl-3">
                              <label
                                htmlFor={`ltm-section-${key}`}
                                className="mr-auto min-w-0 break-words font-semibold"
                              >
                                {noteTypeLabel(key)}
                              </label>
                              {isNew ? null : (
                                <IconButton
                                  icon={Pencil}
                                  label={`${localizeUi("ui.longTermMemory.memoryvault.renameDetail")}: ${noteTypeLabel(key)}`}
                                  data-ltm-rename-detail={key}
                                  {...busyActionProps}
                                  onClick={() => void beginRename(key)}
                                />
                              )}
                              <IconButton
                                icon={Trash2}
                                label={localizeUi("ui.longTermMemory.memoryvault.removeValue1Section", {
                                  value1: noteTypeLabel(key),
                                })}
                                destructive
                                {...busyActionProps}
                                onClick={() => void deleteSection(key)}
                              />
                            </div>
                            <textarea
                              id={`ltm-section-${key}`}
                              data-ltm-field="section"
                              className={`${inputClass} block min-h-28 py-2`}
                              style={{ maxHeight: "16rem", overflowY: "auto" }}
                              value={section.text}
                              placeholder={localizeUi("ui.longTermMemory.memoryvault.addDurableContextHere")}
                              aria-invalid={emptyDetailInvalid(section.text)}
                              aria-describedby={
                                emptyDetailInvalid(section.text) ? `ltm-section-${key}-error` : undefined
                              }
                              onInput={(event) => {
                                const textarea = event.currentTarget;
                                textarea.style.height = "auto";
                                textarea.style.height = `${Math.min(textarea.scrollHeight, 256)}px`;
                              }}
                              onChange={(event) =>
                                update("sections", {
                                  ...draft.sections,
                                  [key]: {
                                    ...section,
                                    text: event.target.value,
                                    updatedAt: new Date().toISOString(),
                                  },
                                })
                              }
                            />
                            {emptyDetailInvalid(section.text) ? (
                              <p
                                id={`ltm-section-${key}-error`}
                                className="px-3 pb-2 text-xs text-[var(--destructive)]"
                              >
                                {localizeUi("ui.longTermMemory.memoryvault.detailTextRequired")}
                              </p>
                            ) : null}
                            {draft.conflicts?.map((conflict, index) =>
                              conflict.resolution === "pending" && conflictMatchesSection(conflict.field, key) ? (
                                <section
                                  key={`${conflict.field}-${index}`}
                                  className="space-y-2 border-t border-[var(--destructive)]/35 p-3"
                                  data-ltm-detail-conflict
                                >
                                  <p className="text-xs font-semibold text-[var(--destructive)]">
                                    {localizeUi("ui.longTermMemory.memoryvault.conflictNeedsResolution")}
                                  </p>
                                  <p className="text-xs text-[var(--muted-foreground)]">{conflict.proposed}</p>
                                  <Button onClick={() => updateConflict(index, section.text)}>
                                    {localizeUi("ui.longTermMemory.reviewqueue.keepExistingText")}
                                  </Button>
                                </section>
                              ) : null,
                            )}
                          </article>
                        ))}
                        {addingSection ? (
                          <div className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--border)] p-3">
                            <label className="min-w-0 flex-1 space-y-1 text-xs font-medium">
                              <span>{localizeUi("ui.longTermMemory.memoryvault.nameThisDetail")}</span>
                              <input
                                ref={sectionInputRef}
                                autoFocus
                                className={inputClass}
                                value={sectionKey}
                                onChange={(event) => {
                                  setSectionKey(event.target.value);
                                  setSectionError("");
                                }}
                                placeholder={localizeUi("ui.longTermMemory.memoryvault.detailNameExample")}
                                aria-label={localizeUi("ui.longTermMemory.memoryvault.newSectionName")}
                                aria-invalid={sectionError ? true : undefined}
                                aria-describedby={
                                  sectionError ? "ltm-new-section-error ltm-new-section-key" : "ltm-new-section-key"
                                }
                              />
                              <span id="ltm-new-section-key" className="block text-[var(--muted-foreground)]">
                                {localizeUi("ui.longTermMemory.memoryvault.storedKey")}:{" "}
                                {normalizeDetailName(sectionKey) || localizeUi("ui.longTermMemory.memoryvault.notSet")}
                              </span>
                              {sectionError ? (
                                <span id="ltm-new-section-error" className="block text-[var(--destructive)]">
                                  {sectionError}
                                </span>
                              ) : null}
                            </label>
                            <Button onClick={addSection} disabled={!sectionKey.trim()}>
                              <Plus aria-hidden="true" size="1rem" className="shrink-0" />
                              {localizeUi("ui.longTermMemory.memoryvault.addSection")}
                            </Button>
                            <Button
                              onClick={() => {
                                setAddingSection(false);
                                setSectionKey("");
                                setSectionError("");
                                requestAnimationFrame(() => addSectionButtonRef.current?.focus());
                              }}
                            >
                              {localizeUi("ui.longTermMemory.memoryvault.cancel")}
                            </Button>
                          </div>
                        ) : (
                          <Button
                            ref={addSectionButtonRef}
                            data-ltm-add-section
                            onClick={() => {
                              setSectionError("");
                              setAddingSection(true);
                            }}
                          >
                            <Plus aria-hidden="true" size="1rem" className="shrink-0" />
                            {localizeUi("ui.longTermMemory.memoryvault.createNewMemoryDetail")}
                          </Button>
                        )}
                      </section>
                    </div>
                  </div>
                )}
              </section>
            ),
        }}
      />
      {unsavedNavigation ? (
        <UnsavedChangesDialog
          description={localizeUi("ui.longTermMemory.memoryvault.unsavedNavigationDescription")}
          onDecision={finishUnsavedDecision}
        />
      ) : null}
      {tidyingSections && draft ? (
        <TidySectionsDialog
          noteId={draft.id}
          sectionLabel={noteTypeLabel}
          onClose={() => setTidyingSections(false)}
          onApplied={async (response) => {
            if (response.rebuild.status === "deferred") warnRecallStale(localizeUi, response.rebuild.error);
            else toast.success(localizeUi("ui.longTermMemory.tidySections.done"));
            await refreshAfterBatch([response.noteId]);
          }}
        />
      ) : null}
      {renamingSectionKey ? (
        <ModalDialog
          title={localizeUi("ui.longTermMemory.memoryvault.renameDetails")}
          initialFocus="input"
          onCancel={closeRename}
          closeLocked={Boolean(busy)}
          data-ltm-rename-dialog
        >
          <label className="block space-y-1 text-xs font-medium">
            <span>{localizeUi("ui.longTermMemory.memoryvault.nameThisDetail")}</span>
            <input
              className={inputClass}
              value={renamedSectionKey}
              aria-label={localizeUi("ui.longTermMemory.memoryvault.newSectionName")}
              aria-invalid={renameError ? true : undefined}
              aria-describedby={renameError ? "ltm-rename-detail-error" : undefined}
              onChange={(event) => {
                setRenamedSectionKey(event.target.value);
                setRenameError("");
              }}
            />
            <span className="block text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.memoryvault.storedKey")}:{" "}
              {normalizeDetailName(renamedSectionKey) || localizeUi("ui.longTermMemory.memoryvault.notSet")}
            </span>
          </label>
          {renameError ? (
            <p id="ltm-rename-detail-error" role="alert" className="text-xs text-[var(--destructive)]">
              {renameError}
            </p>
          ) : null}
          {renamePreview ? (
            <p role="status" className="text-xs text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.memoryvault.renamePreview", {
                name: renamedSectionKey,
                key: renamePreview.toSectionKey,
                count: renamePreview.rewrittenDraftCount,
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={closeRename} {...busyActionProps}>
              {localizeUi("ui.longTermMemory.memoryvault.cancel")}
            </Button>
            <Button onClick={() => void previewRename()} disabled={!renamedSectionKey.trim()} {...busyActionProps}>
              {localizeUi("ui.longTermMemory.memoryvault.previewRename")}
            </Button>
            <Button
              primary
              onClick={() => void renameSection()}
              disabled={!renamedSectionKey.trim()}
              {...busyActionProps}
            >
              {localizeUi("ui.longTermMemory.memoryvault.saveDetailName")}
            </Button>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  );
}
