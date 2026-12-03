// ──────────────────────────────────────────────
// Story Writer: the full-page view (stage, book, chapter bar, sticky note, action and quick bars, settings drawer,
// prompt peek)
// ──────────────────────────────────────────────
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { host } from "marinara:host";
import {
  resolveDefaultConnectionId,
  resolveImageConnectionId,
  useStoryConnections,
} from "../../hooks/use-engine-resources";
import { useKnownLorebooks, useLorebookOptions } from "../../hooks/use-engine-resources";
import { useStoryGeneration } from "../../hooks/use-story-generation";
import { useStoryIllustration } from "../../hooks/use-story-illustration";
import { storyWriterKeys, usePreferences, useStoryDocument, useStoryList } from "../../hooks/use-story-writer";
import { STORY_WRITER_ASSETS, storyWriterAssetUrl, type StoryWriterAsset } from "../../lib/story-writer/assets";
import { downloadTextFile, storyFileName, storyToMarkdown, storyToPlainText } from "../../lib/story-writer/export";
import {
  countWords,
  storyDisplayTitle,
  type StoryChapter,
  type StoryProfile,
  type StorySummary,
} from "../../lib/story-writer/model";
import { generateStartsChapter, generateTarget } from "../../lib/story-writer/prompt";
import { storyThemeVariables, type ResolvedColorMode } from "../../lib/story-writer/styles-shell";
import { generateClientId } from "../../lib/utils";
import { ActionBar, QuickReplyBar, type FullscreenControl } from "./ActionBar";
import type { PictureAction } from "./ChapterBlock";
import { IllustrateDialog } from "./IllustrateDialog";
import { PromptPeekDialog } from "./PromptPeek";
import { StickyNote } from "./StickyNote";
import { StoryDocument } from "./StoryDocument";
import { StoryReader, type StoryReaderHandle } from "./StoryReader";
import { StorySidebar, type SidebarSectionId } from "./StorySidebar";

/** The Engine's mobile shell query. */
const MOBILE_QUERY = "(max-width: 767px), (max-width: 1440px) and (hover: none) and (any-pointer: coarse)";
const NO_CHAPTERS: StoryChapter[] = [];

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: "default" | "destructive";
}

function member(source: unknown, key: string): unknown {
  return source && typeof source === "object" ? (source as Record<string, unknown>)[key] : undefined;
}

/** The Engine's confirm dialog when this Engine has one, else the browser's. */
async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const dialogs = member(member(host, "services"), "dialogs");
  const show = member(dialogs, "showConfirmDialog");
  if (typeof show === "function") return (await show.call(dialogs, options)) === true;
  return window.confirm(`${options.title}\n\n${options.message}`);
}

/** The Engine's live UI store state, read member by member: older Engines may lack any of it. */
function engineUiState(): Record<string, unknown> | null {
  const store = member(member(host, "stores"), "ui");
  const getState = member(store, "getState");
  if (typeof getState !== "function") return null;
  const state: unknown = getState.call(store);
  return state && typeof state === "object" ? (state as Record<string, unknown>) : null;
}

function readFullscreen(value: unknown, labels: { enter: string; exit: string }): FullscreenControl | null {
  if (!value || typeof value !== "object") return null;
  const control = value as Partial<FullscreenControl>;
  if (typeof control.setActive !== "function") return null;
  return {
    active: control.active === true,
    setActive: control.setActive,
    enterLabel: typeof control.enterLabel === "string" && control.enterLabel ? control.enterLabel : labels.enter,
    exitLabel: typeof control.exitLabel === "string" && control.exitLabel ? control.exitLabel : labels.exit,
  };
}

function readEngineTheme(): ResolvedColorMode {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function subscribeEngineTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Total words, recounting only the chapters whose text changed (the streamed one, the one being edited). */
function useTotalWords(chapters: StoryChapter[]): number {
  const counts = useRef(new Map<string, { text: string; words: number }>());
  return useMemo(() => {
    const next = new Map<string, { text: string; words: number }>();
    let total = 0;
    for (const chapter of chapters) {
      const cached = counts.current.get(chapter.id);
      const words = cached && cached.text === chapter.text ? cached.words : countWords(chapter.text);
      next.set(chapter.id, { text: chapter.text, words });
      total += words;
    }
    counts.current = next;
    return total;
  }, [chapters]);
}

export function StoryWriterView({ capabilityProps }: { capabilityProps: Record<string, unknown> }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { preferences, isLoading: preferencesLoading, update: updatePreferences } = usePreferences();
  const list = useStoryList();
  const [storyId, setStoryId] = useState<string | null>(null);
  const doc = useStoryDocument(storyId);
  const { connections, imageConnections, isLoading: connectionsLoading } = useStoryConnections();
  // The chapter the author is on: the one they last moved to in the reader or clicked into; until then the last one.
  // Generate continues it. It is the ghost page's id while they are on the blank page after the last chapter, where
  // Generate starts a chapter.
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [ghostChapterId, setGhostChapterId] = useState(generateClientId);
  // The selection belongs to the story it was made in: another story opens on its own last chapter, with its own blank
  // page (#2567).
  const [selectionStoryId, setSelectionStoryId] = useState(storyId);
  if (selectionStoryId !== storyId) {
    setSelectionStoryId(storyId);
    setSelectedChapterId(null);
    setGhostChapterId(generateClientId());
  }
  const generation = useStoryGeneration({
    doc,
    streaming: preferences.streaming,
    debugMode: capabilityProps.debugMode === true,
    connections,
    selectedChapterId,
    ghostChapterId,
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sectionRequest, setSectionRequest] = useState<{ id: SidebarSectionId; nonce: number } | null>(null);
  const openSection = useCallback((id: SidebarSectionId) => {
    setSidebarOpen(true);
    setSectionRequest((current) => ({ id, nonce: (current?.nonce ?? 0) + 1 }));
  }, []);
  const illustration = useStoryIllustration({
    doc,
    connections,
    imageConnections,
    debugMode: capabilityProps.debugMode === true,
    // The Engine's "Expose media prompts before sending" (capability props): an Engine that does not say gets the review.
    reviewPrompts:
      typeof capabilityProps.reviewImagePromptsBeforeSend === "boolean"
        ? capabilityProps.reviewImagePromptsBeforeSend
        : null,
    selectedChapterId,
    onNeedsConnection: () =>
      toast.info(t("illustrate.needsConnection"), {
        action: { label: t("illustrate.chooseConnection"), onClick: () => openSection("writing") },
      }),
    confirmRemove: () =>
      confirmAction({
        title: t("illustrate.removeTitle"),
        message: t("illustrate.removeMessage"),
        confirmLabel: t("illustrate.removeConfirm"),
        tone: "destructive",
      }),
  });
  const { remove: removePicture, illustrateAgain } = illustration;
  const onPictureAction = useCallback(
    (chapterId: string, illustrationId: string, action: PictureAction) =>
      void (action === "remove"
        ? removePicture(chapterId, illustrationId)
        : illustrateAgain(chapterId, illustrationId)),
    [removePicture, illustrateAgain],
  );
  const [noteOpen, setNoteOpen] = useState(false);
  const [peekOpen, setPeekOpen] = useState(false);
  const peekOpener = useRef<HTMLElement | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [chapterBarHost, setChapterBarHost] = useState<HTMLDivElement | null>(null);
  const [firstStoryFailed, setFirstStoryFailed] = useState(false);
  const readerRef = useRef<StoryReaderHandle>(null);
  // The review closes into the action bar's toolbar, as the hidden note does.
  const reviewOpen = !!illustration.review;
  const wasReviewing = useRef(false);
  useEffect(() => {
    if (wasReviewing.current && !reviewOpen) {
      requestAnimationFrame(() =>
        dockRef.current?.querySelector<HTMLElement>(".sw-actionbar")?.focus({ preventScroll: true }),
      );
    }
    wasReviewing.current = reviewOpen;
  }, [reviewOpen]);
  const engineTheme = useSyncExternalStore(subscribeEngineTheme, readEngineTheme, (): ResolvedColorMode => "dark");
  const mobile = useMediaQuery(MOBILE_QUERY);
  const packageVersion = typeof capabilityProps.packageVersion === "string" ? capabilityProps.packageVersion : null;
  const assetUrl = useCallback((file: StoryWriterAsset) => storyWriterAssetUrl(file, packageVersion), [packageVersion]);

  // A new story starts from the default profile, with only the lorebooks of it that still exist (#2567).
  const knownLorebooks = useKnownLorebooks();
  const defaultLorebookIds = preferences.profiles.find((profile) => profile.id === preferences.defaultProfileId)
    ?.settings.lorebookIds;
  const newStory = useMemo(
    () => (defaultLorebookIds?.length ? { lorebookIds: knownLorebooks(defaultLorebookIds) } : undefined),
    [defaultLorebookIds, knownLorebooks],
  );
  // The first story waits for the lorebook list when the default profile has lorebooks; a failed list does not hold it.
  const lorebooksLoading = useLorebookOptions().isLoading;
  const newStoryWaits = !!defaultLorebookIds?.length && lorebooksLoading;
  // Open the remembered story, else the newest. A first visit gets a fresh untitled story to write in.
  const creatingFirst = useRef(false);
  const { stories, isLoading: storiesLoading, isError: storiesError, create: createStory } = list;
  useEffect(() => {
    if (preferencesLoading || storiesLoading || storiesError || firstStoryFailed || newStoryWaits) return;
    // The cache, not the last render: a story just created or deleted is already there.
    const current = qc.getQueryData<StorySummary[]>(storyWriterKeys.stories) ?? stories;
    if (storyId && current.some((story) => story.id === storyId)) return;
    if (current.length > 0) {
      setStoryId((current.find((story) => story.id === preferences.lastStoryId) ?? current[0]).id);
      return;
    }
    if (creatingFirst.current) return;
    creatingFirst.current = true;
    createStory(newStory)
      .then(
        (created) => setStoryId(created.story.id),
        () => setFirstStoryFailed(true),
      )
      .finally(() => {
        creatingFirst.current = false;
      });
  }, [
    preferencesLoading,
    storiesLoading,
    storiesError,
    firstStoryFailed,
    storyId,
    stories,
    preferences.lastStoryId,
    createStory,
    newStory,
    newStoryWaits,
    qc,
  ]);

  useEffect(() => {
    if (storyId && !preferencesLoading && preferences.lastStoryId !== storyId) {
      updatePreferences({ lastStoryId: storyId });
    }
  }, [storyId, preferencesLoading, preferences.lastStoryId, updatePreferences]);

  const mode: ResolvedColorMode = preferences.colorMode === "app" ? engineTheme : preferences.colorMode;
  const themeStyle = useMemo(
    () =>
      storyThemeVariables({
        theme: preferences.theme,
        mode,
        fontFamily: preferences.fontFamily,
        fontColor: preferences.fontColor,
        fontSize: preferences.fontSize,
        assetUrl,
      }) as CSSProperties,
    [preferences.theme, mode, preferences.fontFamily, preferences.fontColor, preferences.fontSize, assetUrl],
  );

  const data = doc.data;
  const settings = data?.story.settings ?? null;
  const chapters = data?.chapters ?? NO_CHAPTERS;
  const totalWords = useTotalWords(chapters);
  const lastChapter = chapters.length > 0 ? chapters[chapters.length - 1] : null;
  const hasConnection = !!resolveDefaultConnectionId(connections, settings?.connectionId ?? null);
  const generatingIndex = generation.generatingChapterId
    ? chapters.findIndex((chapter) => chapter.id === generation.generatingChapterId)
    : -1;
  const storyDetails = settings
    ? [settings.fandom, settings.genre, settings.rating, settings.tags]
        .map((value) => value.trim())
        .filter(Boolean)
        .join(" · ")
    : "";
  const showQuickReplies = preferences.showQuickReplies && preferences.quickReplies.length > 0;
  // Chapter length "Off": Generate and the quick replies write into the selected chapter, or start one on the blank
  // page after the last.
  const writerDecides = settings?.writerDecides === true;
  const generateStarts = writerDecides && generateStartsChapter(chapters, selectedChapterId, ghostChapterId);
  const generateChapter = writerDecides && !generateStarts ? generateTarget(chapters, selectedChapterId) : null;
  const generateChapterNumber = !writerDecides
    ? null
    : generateStarts
      ? chapters.length + 1
      : generateChapter
        ? chapters.indexOf(generateChapter) + 1
        : 0;
  const writeMode = writerDecides ? "generate" : "next";
  const fullscreen = readFullscreen(capabilityProps.browserFullscreen, {
    enter: t("actions.enterFullscreen"),
    exit: t("actions.exitFullscreen"),
  });

  const { createChapter, saveChapter, flush } = doc;
  const onStartChapter = useCallback(
    (chapterId: string, markdown: string) => {
      // createChapter reports its own errors.
      createChapter({ id: chapterId, text: markdown, status: "draft" }).catch(() => undefined);
      setGhostChapterId(generateClientId());
    },
    [createChapter],
  );
  const onChapterChange = useCallback(
    (chapterId: string, markdown: string) => void saveChapter(chapterId, { text: markdown }),
    [saveChapter],
  );
  // Generate on the blank page writes a chapter with the page's id. Once it has text, a new blank page follows, and the
  // author stays on the chapter the page became. A run that ends with no text deletes that chapter: an author still on
  // it is back on the blank page (#2567).
  const becameRef = useRef<string | null>(null);
  useEffect(() => {
    if (chapters.some((chapter) => chapter.id === ghostChapterId && chapter.text.trim())) {
      becameRef.current = ghostChapterId;
      setGhostChapterId(generateClientId());
      return;
    }
    const became = becameRef.current;
    if (became && selectedChapterId === became && !chapters.some((chapter) => chapter.id === became)) {
      becameRef.current = null;
      setSelectedChapterId(ghostChapterId);
    }
  }, [chapters, ghostChapterId, selectedChapterId]);

  // On phones the drawer covers the book: show the story the author just picked.
  const showStory = (id: string) => {
    setStoryId(id);
    if (mobile) setSidebarOpen(false);
  };
  const selectStory = (id: string) => {
    if (id === storyId) return;
    void flush();
    showStory(id);
  };
  const createNewStory = async () => {
    try {
      showStory((await list.create(newStory)).story.id);
    } catch {
      // Reported by the hook.
    }
  };
  const duplicateStory = async () => {
    if (!storyId) return;
    try {
      showStory((await list.duplicate(storyId)).story.id);
    } catch {
      // Reported by the hook.
    }
  };
  const deleteStory = async () => {
    if (!storyId || !settings) return;
    const confirmed = await confirmAction({
      title: t("stories.deleteTitle", { title: storyDisplayTitle(settings, t("app.untitled")) }),
      message: t("stories.deleteMessage"),
      confirmLabel: t("stories.deleteConfirm"),
      tone: "destructive",
    });
    if (!confirmed) return;
    const next = stories.find((story) => story.id !== storyId)?.id ?? null;
    try {
      await list.remove(storyId);
    } catch {
      return;
    }
    // With no story left, the effect above makes a new one.
    setStoryId(next);
  };
  const deleteProfile = async (profile: StoryProfile) => {
    const confirmed = await confirmAction({
      title: t("profiles.deleteTitle", { name: profile.name }),
      message: t("profiles.deleteMessage"),
      confirmLabel: t("profiles.deleteConfirm"),
      tone: "destructive",
    });
    if (confirmed) updatePreferences({ profiles: preferences.profiles.filter((item) => item.id !== profile.id) });
  };
  const exportStory = (format: "md" | "txt") => {
    if (!data) return;
    const fallback = t("app.untitled");
    const options = {
      chapterLabel: (number: number) => t("reader.chapterLabel", { number }),
      // The pictures stay in this Engine's Global Gallery: the Markdown links to them there.
      pictureBaseUrl: window.location.origin,
    };
    try {
      const text =
        format === "md" ? storyToMarkdown(data, fallback, options) : storyToPlainText(data, fallback, options);
      const mime = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
      downloadTextFile(storyFileName(storyDisplayTitle(data.story.settings, fallback), format), text, mime);
    } catch {
      toast.error(t("errors.export"));
    }
  };
  const openConnection = async (connectionId: string) => {
    // Capability API 1.386 (declared by this package). On desktop the editor replaces Home, so save first.
    const open = capabilityProps.openConnection;
    if (typeof open !== "function") {
      toast.error(t("errors.openConnection"));
      return;
    }
    await flush();
    (open as (id: string) => void)(connectionId);
  };
  const saveNow = async () => {
    if (await flush()) toast.success(t("stories.savedToast"));
    else toast.warning(t("stories.saveFailed"));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Ctrl/Cmd+S saves the story instead of opening the browser's "Save page" dialog.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveNow();
    }
  };
  const manageConnections = () => {
    const openPanel = engineUiState()?.openRightPanel;
    if (typeof openPanel === "function") {
      (openPanel as (panel: string) => void)("connections");
      return;
    }
    toast.error(t("errors.openConnection"));
  };
  const finishChapter = async () => {
    // A draft that is done as it is: mark it finished, then the next Write starts a new chapter.
    if (!lastChapter) return;
    await saveChapter(lastChapter.id, { status: "complete" }, { immediate: true });
    void generation.write("next");
  };
  const rewriteLastChapter = async () => {
    const number = chapters.length;
    const confirmed = await confirmAction({
      title: t("actions.rewriteTitle", { number }),
      message: t("actions.rewriteMessage", { number }),
      confirmLabel: t("actions.rewriteConfirm"),
      tone: "destructive",
    });
    if (confirmed) void generation.write("rewrite");
  };
  const redoLatest = async () => {
    const number = generation.redoChapter;
    if (number === null) return;
    const confirmed = await confirmAction({
      title: t("actions.redoTitle"),
      message: t("actions.redoMessage", { number }),
      confirmLabel: t("actions.redoConfirm"),
      tone: "destructive",
    });
    if (confirmed) void generation.redo();
  };
  const deleteChapter = async (chapterId: string) => {
    const number = chapters.findIndex((chapter) => chapter.id === chapterId) + 1;
    const confirmed = await confirmAction({
      title: t("tools.deleteChapterTitle", { number }),
      message: t("tools.deleteChapterMessage"),
      confirmLabel: t("tools.deleteChapter"),
      tone: "destructive",
    });
    if (confirmed) await doc.deleteChapter(chapterId);
  };
  const hideNote = () => {
    // The note unmounts with its hide button: focus held there goes to the action bar's toolbar, never to one of its
    // buttons, where the next Enter would write or stop a chapter. The toolbar, not the dock: in short landscape the
    // dock is display: contents and has no box to focus (Dottore, #2364).
    const hadFocus =
      document.activeElement instanceof HTMLElement && !!document.activeElement.closest(".sw-note-anchor");
    setNoteOpen(false);
    updatePreferences({ showAuthorNote: false });
    toast.info(t("note.hidden"));
    if (hadFocus)
      requestAnimationFrame(() =>
        dockRef.current?.querySelector<HTMLElement>(".sw-actionbar")?.focus({ preventScroll: true }),
      );
  };
  const openPeek = () => {
    peekOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPeekOpen(true);
  };
  const closePeek = () => {
    setPeekOpen(false);
    // The view behind the dialog is inert until this render lands; focus goes back to the button after it.
    requestAnimationFrame(() => peekOpener.current?.focus({ preventScroll: true }));
  };
  // Clicking or tabbing into a chapter selects it, until the author moves to another one.
  const selectFocusedChapter = (event: FocusEvent) => {
    const key = (event.target as Element).closest?.("[data-sw-block]")?.getAttribute("data-sw-block");
    if (key) setSelectedChapterId(key);
  };
  // Book and E-book paginate; the Document theme scrolls, with its own component in the same place.
  const Reader = preferences.theme === "document" ? StoryDocument : StoryReader;
  const jumpToChapter = (chapterId: string) => {
    readerRef.current?.scrollToChapter(chapterId);
    // A chapter picked from the list is the one Generate continues, even on a spread that opens on the one before.
    setSelectedChapterId(chapterId);
    // The drawer covers the book on phones.
    if (mobile) setSidebarOpen(false);
  };

  let slotMessage: { text: string; retry?: () => void } | null = null;
  if (!data || !settings) {
    if (storiesError) {
      slotMessage = {
        text: t("errors.loadStories"),
        retry: () => void qc.invalidateQueries({ queryKey: storyWriterKeys.stories }),
      };
    } else if (doc.isError) {
      slotMessage = { text: t("app.loadFailed"), retry: doc.reload };
    } else if (firstStoryFailed) {
      slotMessage = { text: t("errors.createStory"), retry: () => setFirstStoryFailed(false) };
    } else {
      slotMessage = { text: storyId ? t("app.loading") : t("app.creating") };
    }
  }

  return (
    <div
      className="sw-root"
      data-sw-theme={preferences.theme}
      data-sw-mode={mode}
      data-sw-sidebar={preferences.sidebarSide}
      data-sw-note={preferences.noteSide}
      data-sw-sidebar-open={sidebarOpen ? "true" : "false"}
      data-sw-quick={showQuickReplies ? "true" : "false"}
      data-sw-note-shown={preferences.showAuthorNote ? "true" : "false"}
      style={themeStyle}
      onKeyDown={onKeyDown}
    >
      <div className="sw-frame" inert={peekOpen || !!illustration.review}>
        <div className="sw-stage" />
        <div className="sw-reader-slot" onFocus={selectFocusedChapter}>
          {data && settings ? (
            <Reader
              key={data.story.id}
              ref={readerRef}
              theme={preferences.theme}
              pageAnimation={preferences.pageAnimation}
              storyTitle={storyDisplayTitle(settings, t("app.untitled"))}
              storyDetails={storyDetails}
              chapters={chapters}
              generatingChapterId={generation.generatingChapterId}
              ghostChapterId={ghostChapterId}
              editable={generation.status === "idle"}
              writerDecides={writerDecides}
              mariImageUrl={assetUrl(STORY_WRITER_ASSETS.mari)}
              chapterBarHost={chapterBarHost}
              onChapterChange={onChapterChange}
              onStartChapter={onStartChapter}
              onShownChapterChange={setSelectedChapterId}
              onPictureAction={onPictureAction}
            />
          ) : slotMessage ? (
            <div className="sw-slot-message" role="status">
              {slotMessage.retry ? null : <Loader2 className="sw-spin" size={28} aria-hidden="true" />}
              <p>{slotMessage.text}</p>
              {slotMessage.retry ? (
                <button type="button" className="sw-button" onClick={slotMessage.retry}>
                  <RefreshCw size={15} aria-hidden="true" />
                  {t("app.retry")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {data && settings ? (
          <>
            <div ref={setChapterBarHost} className="sw-chapterbar" />
            {preferences.showAuthorNote ? (
              <StickyNote
                key={data.story.id}
                side={preferences.noteSide}
                text={settings.authorNote}
                clearAfterChapter={settings.clearNoteAfterChapter}
                depth={settings.authorNoteDepth}
                open={noteOpen}
                onOpenChange={setNoteOpen}
                onChange={(authorNote) => doc.updateSettings({ authorNote })}
                onDepthChange={(authorNoteDepth) => doc.updateSettings({ authorNoteDepth })}
                onHide={hideNote}
              />
            ) : null}
            <div ref={dockRef} className="sw-dock">
              <ActionBar
                status={generation.status}
                canWrite={generation.canWrite}
                hasConnection={hasConnection || connectionsLoading}
                chapterCount={chapters.length}
                lastChapterDraft={lastChapter?.status === "draft"}
                generateChapterNumber={generateChapterNumber}
                canRedo={generation.redoChapter !== null}
                generatingChapterNumber={generatingIndex >= 0 ? generatingIndex + 1 : null}
                liveWords={generation.liveWords}
                totalWords={totalWords}
                targetWords={settings.targetWords}
                fullscreen={fullscreen}
                illustrating={illustration.phase !== "idle"}
                hasImageConnection={resolveImageConnectionId(imageConnections, settings.imageConnectionId) !== null}
                onWrite={() => void generation.write(writeMode)}
                onContinue={() => void generation.write("continue")}
                onRewrite={() => void rewriteLastChapter()}
                onRedo={() => void redoLatest()}
                onStop={generation.stop}
                onOpenLibrary={() => openSection("stories")}
                onFinishChapter={() => void finishChapter()}
                onIllustrate={() => void illustration.illustrate()}
              />
              {showQuickReplies ? (
                <QuickReplyBar
                  replies={preferences.quickReplies}
                  canWrite={generation.canWrite && generateChapterNumber !== 0}
                  hasConnection={hasConnection || connectionsLoading}
                  onSend={(request) => void generation.write(writeMode, request)}
                  onEdit={() => openSection("quickReplies")}
                />
              ) : null}
            </div>
          </>
        ) : null}
        <StorySidebar
          open={sidebarOpen}
          onOpenChange={setSidebarOpen}
          sectionRequest={sectionRequest}
          iconUrl={assetUrl(STORY_WRITER_ASSETS.icon)}
          preferences={preferences}
          resolvedMode={mode}
          onPreferencesChange={updatePreferences}
          stories={stories}
          activeStoryId={storyId}
          onSelectStory={selectStory}
          onCreateStory={() => void createNewStory()}
          onDuplicateStory={() => void duplicateStory()}
          onDeleteStory={() => void deleteStory()}
          onExport={exportStory}
          onSaveNow={() => void saveNow()}
          doc={doc}
          generation={generation}
          connections={connections}
          imageConnections={imageConnections}
          connectionsLoading={connectionsLoading}
          hasConnection={hasConnection}
          onEditConnection={(connectionId) => void openConnection(connectionId)}
          onManageConnections={manageConnections}
          onJumpToChapter={jumpToChapter}
          onDeleteChapter={(chapterId) => void deleteChapter(chapterId)}
          onPeekPrompt={openPeek}
          onDeleteProfile={(profile) => void deleteProfile(profile)}
          totalWords={totalWords}
        />
      </div>
      {peekOpen ? <PromptPeekDialog load={generation.peekPrompt} onClose={closePeek} /> : null}
      {illustration.review ? (
        <IllustrateDialog
          key={illustration.review.status}
          review={illustration.review}
          onPaint={illustration.finishReview}
          onCancel={illustration.cancel}
        />
      ) : null}
    </div>
  );
}
