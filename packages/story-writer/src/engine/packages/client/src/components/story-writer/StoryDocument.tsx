// ──────────────────────────────────────────────
// Story Writer: the Document theme, every chapter one under another in a column that scrolls down
// ──────────────────────────────────────────────
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ChevronsDown, ChevronsUp } from "lucide-react";
import {
  CHAT_VISUAL_VIEWPORT_CHANGE_EVENT,
  type ChatVisualViewportChangeDetail,
} from "../../hooks/use-visual-viewport-chat-bottom";
import { ChapterBlock } from "./ChapterBlock";
import { prefersReducedMotion } from "./page-flip";
import { caretRangeNear, focusEditableAt, selectionFocusRect } from "./reader-caret";
import {
  TITLE_KEY,
  TitlePage,
  blockPlaceholder,
  usePictureLabels,
  useReaderBlocks,
  type StoryReaderHandle,
  type StoryReaderProps,
} from "./StoryReader";

/** Room kept between the edge of the view and the caret, or the last line of the chapter it follows. */
const EDGE = 24;
const NO_PAGES: Record<string, number> = {};
function ignoreContentChange() {}

/** The chapter bar is portalled out of the document, but React still bubbles its events through it. */
function fromDocument(event: SyntheticEvent) {
  return event.currentTarget.contains(event.target as Node);
}

/** Where the visible part of the document ends: its own bottom, or the top of the on-screen keyboard. */
function visibleBottom(root: HTMLElement, box = root.getBoundingClientRect()) {
  const screen = window.visualViewport;
  return screen ? Math.min(box.bottom, screen.offsetTop + screen.height) : box.bottom;
}

/**
 * The paperless reader: no pages, columns, page numbers or page turns, so text selects across what were pages and a
 * phone reads it by scrolling. It takes StoryReader's props and handle and ignores the paging ones (theme,
 * pageAnimation). A story opens at its end, and a chapter being written stays in view until the reader scrolls.
 * ponytail: any pointer, wheel or key input in the document stops the following, so a scrollbar drag a browser sends
 * no pointer event for is not noticed; and a new font size or width keeps the place only through the browser's own
 * scroll anchoring, which Safari lacks. Upgrade: compare the offset with the followed one in a scroll handler, and
 * keep the block at the top and its offset across a resize, as StoryReader's anchor does.
 */
export const StoryDocument = forwardRef<StoryReaderHandle, StoryReaderProps>(function StoryDocument(props, ref) {
  const { storyTitle, storyDetails, chapters, generatingChapterId, editable, mariImageUrl, chapterBarHost } = props;
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const { blocks, handleEdit } = useReaderBlocks(props, NO_PAGES);
  const pictureLabels = usePictureLabels();
  const blocksRef = useRef(blocks);
  useLayoutEffect(() => {
    blocksRef.current = blocks;
  });
  // The block whose end stays in view: the last chapter when the story opens, then the chapter being written.
  const pinRef = useRef<string | null>(chapters[chapters.length - 1]?.id ?? null);
  // While the Engine's keyboard reveal runs (#2569): the place the document keeps, and where its visible part ended.
  const keptRef = useRef<{ top: number; bottom: number } | null>(null);
  const [bar, setBar] = useState({ key: TITLE_KEY, canPrevious: false, canNext: false });
  const structureKey = blocks.map((block) => block.key).join("|");

  const blockElement = useCallback(
    (key: string) => columnRef.current?.querySelector<HTMLElement>(`[data-sw-block="${CSS.escape(key)}"]`) ?? null,
    [],
  );

  const isEditingHere = useCallback(() => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active.isContentEditable && !!columnRef.current?.contains(active);
  }, []);

  const keepPinnedInView = useCallback(() => {
    const root = rootRef.current;
    const block = pinRef.current ? blockElement(pinRef.current) : null;
    if (!root || !block) return;
    const top = Math.max(0, block.offsetTop + block.offsetHeight + EDGE - root.clientHeight);
    if (Math.abs(root.scrollTop - top) >= 1) root.scrollTop = top;
  }, [blockElement]);

  /** Scrolls the caret into the part of the document left visible (above the on-screen keyboard too). */
  const revealCaret = useCallback(() => {
    const root = rootRef.current;
    const selection = document.getSelection();
    if (!root || !selection?.focusNode || !root.contains(selection.focusNode)) return;
    const caret = selectionFocusRect(selection);
    if (!caret) return;
    const box = root.getBoundingClientRect();
    const top = box.top + EDGE;
    const bottom = visibleBottom(root, box) - EDGE;
    if (caret.top < top) root.scrollTop += caret.top - top;
    else if (caret.bottom > bottom) root.scrollTop += caret.bottom - bottom;
  }, []);

  /**
   * Where the chapter bar's buttons go: the last chapter head above the top edge (this chapter's own from inside it),
   * and the first one below it while the document can still scroll down. The bar's state comes from the same reading.
   */
  const chapterHeads = useCallback(() => {
    const root = rootRef.current;
    if (!root) return null;
    const heads = Array.from(columnRef.current?.querySelectorAll<HTMLElement>("[data-sw-block]") ?? []);
    const top = root.scrollTop;
    const atEnd = top >= root.scrollHeight - root.clientHeight - 1;
    return {
      heads,
      line: top + root.clientHeight / 3,
      previous: heads.findLast((head) => head.offsetTop < top - 1),
      // The title block sits below the column's top padding: never a Next target, or Next from the very top would
      // only move that padding.
      next: atEnd ? undefined : heads.find((head, index) => index > 0 && head.offsetTop > top + 1),
    };
  }, []);

  // Read on scroll (at most once a frame, before the streamed text is written) and after a resize, so it never forces
  // a layout of its own.
  const measureBar = useCallback(() => {
    const at = chapterHeads();
    if (!at) return;
    const { heads, line, previous, next } = at;
    // At the top the title, at the end the last block; between them the chapter crossing a line a third of the way down.
    const current =
      previous && !next
        ? heads[heads.length - 1]
        : next && !previous
          ? heads[0]
          : (heads.findLast((head) => head.offsetTop <= line) ?? heads[0]);
    const key = current?.dataset.swBlock ?? TITLE_KEY;
    const canPrevious = !!previous;
    const canNext = !!next;
    setBar((shown) =>
      shown.key === key && shown.canPrevious === canPrevious && shown.canNext === canNext
        ? shown
        : { key, canPrevious, canNext },
    );
  }, [chapterHeads]);

  // ResizeObserver reports after the browser's own layout, so following a streamed chapter never forces one.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const column = columnRef.current;
    if (!root || !column) return;
    const observer = new ResizeObserver(() => {
      if (pinRef.current) keepPinnedInView();
      // A new size (the on-screen keyboard, a bar coming or going) keeps the caret in view.
      else if (isEditingHere()) {
        revealCaret();
        // The keyboard hold below keeps this place, not the one from before the keyboard shrank the document.
        if (keptRef.current) keptRef.current.top = root.scrollTop;
      }
      measureBar();
    });
    observer.observe(root);
    observer.observe(column);
    return () => observer.disconnect();
  }, [keepPinnedInView, revealCaret, isEditingHere, measureBar]);

  // Since Marinara Engine 2.5.3 the Engine moves every focused field into view when the on-screen keyboard opens, and
  // shows one taller than the screen from its top, so a long chapter jumped away from its caret (#2569). The document
  // keeps its place while the Engine moves it. The keyboard's own resize still shows the caret (the observer above
  // moves the kept place), and so does a visible part that shrank while the hold ran; a caret already in view stays.
  // ponytail: three frames cover the Engine's two (its move and its check once layout settles), whichever listener runs
  // first; an Engine that moved it later would still win. Upgrade: drop this once the Engine reveals a contenteditable
  // field's caret instead of the field.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    let framesLeft = 0;
    const keep = () => {
      const kept = keptRef.current;
      if (!kept) return;
      if (Math.abs(root.scrollTop - kept.top) >= 1) root.scrollTop = kept.top;
      framesLeft -= 1;
      if (framesLeft > 0) {
        frame = requestAnimationFrame(keep);
        return;
      }
      frame = 0;
      keptRef.current = null;
      if (Math.abs(visibleBottom(root) - kept.bottom) >= 1) revealCaret();
    };
    const hold = (event: Event) => {
      const { detail } = event as CustomEvent<ChatVisualViewportChangeDetail>;
      if (!detail?.keyboardOpen || pinRef.current || !isEditingHere()) return;
      // A keyboard still opening sends more events: the place kept is the one from before the first.
      if (frame) cancelAnimationFrame(frame);
      else keptRef.current = { top: root.scrollTop, bottom: visibleBottom(root) };
      framesLeft = 3;
      frame = requestAnimationFrame(keep);
    };
    window.addEventListener(CHAT_VISUAL_VIEWPORT_CHANGE_EVENT, hold);
    return () => {
      cancelAnimationFrame(frame);
      keptRef.current = null;
      window.removeEventListener(CHAT_VISUAL_VIEWPORT_CHANGE_EVENT, hold);
    };
  }, [revealCaret, isEditingHere]);

  // Every new run is followed, wherever the reader was.
  useLayoutEffect(() => {
    if (!generatingChapterId) return;
    pinRef.current = generatingChapterId;
    keepPinnedInView();
  }, [generatingChapterId, keepPinnedInView]);

  // A block added, removed or renamed (the ghost page becoming a chapter) can leave the height as it was.
  useLayoutEffect(() => measureBar(), [structureKey, measureBar]);

  const scrollToBlock = useCallback(
    (key: string) => {
      const root = rootRef.current;
      const element = blockElement(key);
      if (!root || !element) return;
      pinRef.current = null;
      root.scrollTo({
        top: key === TITLE_KEY ? 0 : element.offsetTop,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    },
    [blockElement],
  );

  // A chapter picked from the shell's list is selected there already. The scroll to it reports nothing, even when a
  // short last chapter leaves the bar on the blank page below it (#2567), until the author moves on themselves.
  const pickedRef = useRef(false);
  /** The chapter the bar names, as of the last render, for an input handler. */
  const shownRef = useRef<string | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      scrollToChapter: (key: string) => {
        pickedRef.current = true;
        scrollToBlock(key);
      },
    }),
    [scrollToBlock],
  );

  const scrollToChapterHead = (direction: -1 | 1) => {
    pickedRef.current = false;
    const at = chapterHeads();
    const target = direction < 0 ? at?.previous : at?.next;
    if (target?.dataset.swBlock) scrollToBlock(target.dataset.swBlock);
  };

  const startWriting = useCallback(() => {
    const ghost = blocksRef.current.find((block) => block.kind === "ghost");
    const body = ghost ? blockElement(ghost.key)?.querySelector<HTMLElement>(".sw-body") : null;
    if (!body?.isContentEditable) return;
    focusEditableAt(body, null, "start");
    revealCaret();
  }, [blockElement, revealCaret]);

  // Scrolling, clicking or typing in the document lets go of the end it was keeping in view.
  const letGo = (event: SyntheticEvent) => {
    if (!fromDocument(event)) return;
    pinRef.current = null;
    if (!pickedRef.current) return;
    // The author moves on from the chapter picked in the list: the one the bar names is theirs now, even unchanged.
    pickedRef.current = false;
    if (!isEditingHere()) props.onShownChapterChange?.(shownRef.current);
  };
  // ChapterBlock blurs its body on Escape, which in the paged reader hands the keys back to page turning. Here focus
  // goes to the document itself, so PageDown, Space and the arrows scroll it instead of falling to the page.
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    letGo(event);
    if (event.key === "Escape" && (event.target as HTMLElement).isContentEditable)
      rootRef.current?.focus({ preventScroll: true });
  };

  /** A click beside the text, on a chapter heading or below its last line puts the caret in that chapter. */
  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (!editable || event.button !== 0 || !fromDocument(event)) return;
    if (target.closest("button, a, input, textarea, select")) return;
    if ((target.closest(".sw-body") as HTMLElement | null)?.isContentEditable) return;
    // A selection dragged out of the text stays selected.
    if (!(document.getSelection()?.isCollapsed ?? true)) return;
    const elements = Array.from(columnRef.current?.querySelectorAll<HTMLElement>("[data-sw-block]") ?? []);
    const element =
      elements.find((candidate) => event.clientY < candidate.getBoundingClientRect().bottom) ??
      elements[elements.length - 1];
    const body = element?.querySelector<HTMLElement>(".sw-body");
    if (!body?.isContentEditable) return;
    const box = body.getBoundingClientRect();
    const x = Math.min(box.right - 2, Math.max(box.left + 2, event.clientX));
    const y = Math.min(box.bottom - 2, Math.max(box.top + 2, event.clientY));
    focusEditableAt(
      body,
      caretRangeNear(body, x, y, box.top, box.bottom),
      event.clientY > box.bottom ? "end" : "start",
    );
    revealCaret();
  };

  const shown = blocks.find((block) => block.key === bar.key) ?? blocks[0]!;
  // The blank page after the last chapter counts too: Generate starts a chapter there (#2567).
  const shownChapterId = shown.kind === "title" ? null : shown.key;
  shownRef.current = shownChapterId;
  const { onShownChapterChange } = props;
  // Only the author's own scrolling picks a chapter: not the story opening at its end, nor the text following a chapter
  // being written, nor the caret while they type.
  useEffect(() => {
    if (!pinRef.current && !pickedRef.current && !isEditingHere()) onShownChapterChange?.(shownChapterId);
  }, [shownChapterId, onShownChapterChange, isEditingHere]);
  const total = blocks.filter((block) => block.kind === "chapter").length;
  const [indicator, indicatorShort] =
    shown.kind === "chapter"
      ? [
          t("reader.indicatorChapter", { chapter: shown.number, total }),
          t("reader.indicatorChapterShort", { chapter: shown.number, total }),
        ]
      : shown.kind === "ghost"
        ? [
            t("reader.indicatorNextChapter", { chapter: shown.number }),
            t("reader.indicatorNextChapterShort", { chapter: shown.number }),
          ]
        : [t("reader.indicatorTitle"), t("reader.indicatorTitle")];

  return (
    <div
      ref={rootRef}
      className="sw-reader sw-document"
      data-theme="document"
      data-editable={editable ? "true" : "false"}
      role="region"
      aria-label={t("reader.region")}
      tabIndex={0}
      onPointerDown={letGo}
      onWheel={letGo}
      onKeyDown={handleKeyDown}
      onClick={handleClick}
      onScroll={measureBar}
    >
      <div ref={columnRef} className="sw-document-column">
        {blocks.map((block) =>
          block.kind === "title" ? (
            <TitlePage
              key={block.key}
              title={storyTitle}
              details={storyDetails}
              showStart={chapters.length === 0}
              canStart={editable}
              mariImageUrl={mariImageUrl}
              startHere={t("reader.startHere")}
              startWriting={t("reader.startWriting")}
              onStart={startWriting}
            />
          ) : (
            <ChapterBlock
              key={block.key}
              blockKey={block.key}
              kind={block.kind}
              label={t("reader.chapterLabel", { number: block.number })}
              bodyLabel={t("reader.chapterBody", { number: block.number })}
              placeholder={blockPlaceholder(t, block, generatingChapterId, editable, props.writerDecides)}
              markdown={block.markdown}
              editable={editable}
              generating={block.key === generatingChapterId}
              illustrations={block.illustrations}
              pictureLabels={pictureLabels}
              onPictureAction={props.onPictureAction}
              onEdit={handleEdit}
              onContentChange={ignoreContentChange}
            />
          ),
        )}
      </div>
      {chapterBarHost
        ? createPortal(
            <nav className="sw-chapterbar-pill" aria-label={t("tools.chapters")}>
              <button
                type="button"
                disabled={!bar.canPrevious}
                aria-label={t("reader.previousChapter")}
                title={t("reader.previousChapter")}
                onClick={() => scrollToChapterHead(-1)}
              >
                <ChevronsUp aria-hidden="true" size={18} />
              </button>
              <span className="sw-indicator" aria-live="polite">
                <span className="sw-indicator-long">{indicator}</span>
                <span className="sw-indicator-short" aria-hidden="true">
                  {indicatorShort}
                </span>
              </span>
              <button
                type="button"
                disabled={!bar.canNext}
                aria-label={t("reader.nextChapter")}
                title={t("reader.nextChapter")}
                onClick={() => scrollToChapterHead(1)}
              >
                <ChevronsDown aria-hidden="true" size={18} />
              </button>
            </nav>,
            chapterBarHost,
          )
        : null}
    </div>
  );
});
