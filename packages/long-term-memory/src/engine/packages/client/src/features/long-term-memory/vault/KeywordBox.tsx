import { useId, useState, type MouseEvent } from "react";
import { Pencil, X } from "lucide-react";
import type { LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmKeywordIntent,
  ltmKeywordKey,
  removeLtmKeyword,
  setLtmManualKeywords,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import { useLtmTranslation } from "../localization";
import { ltmMouseOnlyWideQuery } from "../LtmWorkspace";
import { removeAndKeepFocus } from "../shared-controls";
import { activeKeywords } from "./active-keywords";

const SHOWN_KEYWORDS = 10;
const KEYWORD_MAX_LENGTH = 80;
const MANUAL_KEYWORD_LIMIT = 30;
// Pressing a button in the box would leave the field first, which adds what was typed and moves the button away.
const keepFieldFocus = (event: MouseEvent) => event.preventDefault();

// The box has the Engine's chip box look (its `mari-editor-chipbox` came after 2.5.3, so the values are repeated here).
// Sizes are the touch ones; a wide window with only a mouse gets the small ones. On touch, the remove button reaches over
// the end of the keyword, so it is large and the chip stays narrow.
export const keywordBoxCss = `
        .ltm-quiet-link {
          min-height: 2.75rem;
        }
        [data-ltm-keyword-editor] {
          --ltm-pencil: #a8527c;
        }
        [data-theme="dark"] [data-ltm-keyword-editor] {
          --ltm-pencil: #c586a5;
        }
        [data-ltm-keyword-box] {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.5rem 0.375rem;
          border: 1px solid var(--marinara-editor-border);
          border-radius: 0.65625rem;
          background: var(--marinara-editor-control-bg);
          padding: 0.4375rem;
        }
        [data-ltm-keyword-box]:focus-within {
          border-color: var(--marinara-editor-border-strong);
        }
        [data-ltm-keyword-chip] {
          display: inline-flex;
          max-width: 100%;
          min-height: 2.25rem;
          align-items: center;
          padding-inline-start: 0.5625rem;
          border: 1px solid color-mix(in srgb, var(--foreground) 22%, transparent);
          border-radius: 999px;
          font-size: 0.8125rem;
          font-weight: 500;
        }
        [data-ltm-keyword-chip="manual"] {
          background: color-mix(in srgb, var(--foreground) 5%, transparent);
        }
        [data-ltm-keyword-chip] > svg,
        [data-ltm-keyword-key] svg {
          flex: none;
          color: var(--ltm-pencil);
        }
        [data-ltm-keyword-remove] {
          display: grid;
          flex: none;
          place-items: center end;
          width: 2.75rem;
          height: 2.75rem;
          margin: -0.3125rem 0 -0.3125rem -1rem;
          padding-inline-end: 0.625rem;
          border-radius: 999px;
          opacity: 0.7;
        }
        [data-ltm-keyword-remove]:hover,
        [data-ltm-keyword-remove]:focus-visible {
          opacity: 1;
        }
        [data-ltm-keyword-more] {
          padding-inline: 0.375rem;
        }
        [data-ltm-keyword-box] > input[data-ltm-keyword-input] {
          flex: 1 1 7rem;
          min-width: 7rem;
          height: 2.75rem;
          border: 0 !important;
          border-radius: 0 !important;
          background: transparent !important;
          box-shadow: none !important;
          padding: 0.125rem 0.25rem;
          font-size: max(1rem, 16px);
          outline: none;
        }
        @media ${ltmMouseOnlyWideQuery} {
          [data-ltm-keyword-box] {
            gap: 0.3125rem;
            padding: 0.3125rem;
          }
          [data-ltm-keyword-chip] {
            min-height: 1.5625rem;
            font-size: 0.78125rem;
          }
          [data-ltm-keyword-remove] {
            place-items: center;
            width: 1.5rem;
            height: 1.5rem;
            margin: 0;
            padding: 0;
          }
          [data-ltm-keyword-remove]:hover {
            background: color-mix(in srgb, var(--foreground) 10%, transparent);
          }
          .ltm-quiet-link {
            min-height: 1.5rem;
          }
          [data-ltm-keyword-box] > input[data-ltm-keyword-input] {
            height: 1.5625rem;
            font-size: 0.8125rem;
          }
        }`;

/** A small text button in Keywords and links ("3 more", "Link a memory"); `keywordBoxCss` gives it its height. */
export const quietLinkClass =
  "ltm-quiet-link inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

/**
 * A memory's keywords as one box to type in: the ones the person added first, with a pencil, then the generated ones.
 * Enter, a comma or leaving the field adds what was typed. Give it the memory's id as `key`: what is typed and how much
 * of the list shows belong to one memory.
 */
export function KeywordBox({
  note,
  onChange,
}: {
  note: LtmNote;
  onChange: (change: (current: LtmNote) => Partial<LtmNote>) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const errorId = useId();
  const [input, setInput] = useState("");
  // An error belongs to the text that caused it, so it hides once that text changes.
  const [error, setError] = useState<{ input: string; message: string } | null>(null);
  const [repeated, setRepeated] = useState("");
  const [showAll, setShowAll] = useState(false);
  const visibleError = error?.input === input ? error.message : "";
  const { manual, generated } = activeKeywords(note);
  const chips = [
    ...manual.map((keyword) => ({ keyword, manual: true })),
    ...generated.map((keyword) => ({ keyword, manual: false })),
  ];
  const shown = showAll ? chips : chips.slice(0, SHOWN_KEYWORDS);

  /** Adds the keywords in `text`; `rest` is what stays in the field (the part after the last comma). */
  const add = (text: string, rest = "") => {
    const values = text
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (!values.length) {
      setRepeated("");
      return setInput(rest);
    }
    const typed = rest ? `${text},${rest}` : text;
    const refuse = (message: string) => {
      setInput(typed);
      setRepeated("");
      setError({ input: typed, message });
    };
    if (values.some((value) => value.length > KEYWORD_MAX_LENGTH))
      return refuse(localizeUi("ui.longTermMemory.memoryvault.manualKeywordTooLong"));
    const known = new Set(chips.map(({ keyword }) => ltmKeywordKey(keyword)));
    const added = values.filter((value) => !known.has(ltmKeywordKey(value)));
    const manualKeywords = [...getLtmKeywordIntent(note).manual, ...added];
    if (added.length && setLtmManualKeywords(note, manualKeywords).manualKeywords.length > MANUAL_KEYWORD_LIMIT)
      return refuse(localizeUi("ui.longTermMemory.memoryvault.manualKeywordLimit"));
    setError(null);
    setInput(rest);
    setRepeated(values.filter((value) => known.has(ltmKeywordKey(value))).join(", "));
    if (!added.length) return;
    if (chips.length + added.length > SHOWN_KEYWORDS) setShowAll(true);
    onChange((current) => setLtmManualKeywords(current, manualKeywords));
  };

  return (
    <section data-ltm-keyword-editor className="space-y-1.5">
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <h4 className="text-xs font-medium">{localizeUi("ui.longTermMemory.memoryvault.keywords")}</h4>
        {chips.length ? (
          <p
            data-ltm-keyword-key
            className="flex flex-wrap items-center gap-x-3 text-[0.6875rem] text-[var(--muted-foreground)]"
          >
            {manual.length ? (
              <span className="inline-flex items-center gap-1">
                <Pencil aria-hidden="true" size="0.6875rem" />
                {localizeUi("ui.longTermMemory.memoryvault.keywordsAddedByYou", { count: manual.length })}
              </span>
            ) : null}
            {generated.length ? (
              <span className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full border border-current opacity-70"
                />
                {manual.length
                  ? localizeUi("ui.longTermMemory.memoryvault.keywordsGenerated", { count: generated.length })
                  : localizeUi("ui.longTermMemory.memoryvault.keywordsAllGenerated")}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      <div data-ltm-keyword-box>
        {/* The chips have a parent of their own, so removing the last one moves focus on to the field. */}
        <div data-ltm-keyword-chips style={{ display: "contents" }}>
          {shown.map(({ keyword, manual: mine }) => {
            const origin = localizeUi(
              mine ? "ui.longTermMemory.memoryvault.addedByYou" : "ui.longTermMemory.memoryvault.generated",
            );
            const removeLabel = localizeUi("ui.longTermMemory.pill.removeValue1", { value1: keyword });
            return (
              <span
                key={ltmKeywordKey(keyword)}
                data-ltm-pill
                data-ltm-keyword-chip={mine ? "manual" : "generated"}
                title={`${keyword} · ${origin}`}
              >
                {mine ? <Pencil aria-hidden="true" size="0.6875rem" className="mr-1" /> : null}
                <span className="truncate">{keyword}</span>
                <span className="sr-only">, {origin}</span>
                <button
                  type="button"
                  data-ltm-pill-remove
                  data-ltm-keyword-remove
                  aria-label={removeLabel}
                  title={removeLabel}
                  onMouseDown={keepFieldFocus}
                  onClick={(event) => {
                    setRepeated("");
                    removeAndKeepFocus(event, () => onChange((current) => removeLtmKeyword(current, keyword)));
                  }}
                >
                  <X aria-hidden="true" size="0.75rem" />
                </button>
              </span>
            );
          })}
        </div>
        {chips.length > SHOWN_KEYWORDS ? (
          <button
            type="button"
            data-ltm-keyword-more
            className={quietLinkClass}
            aria-expanded={showAll}
            onMouseDown={keepFieldFocus}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll
              ? localizeUi("ui.longTermMemory.memoryvault.showFewer")
              : localizeUi("ui.longTermMemory.memorygraph.moreLinks", { count: chips.length - SHOWN_KEYWORDS })}
          </button>
        ) : null}
        <input
          data-ltm-keyword-input
          value={input}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(event) => {
            const text = event.target.value;
            const comma = text.lastIndexOf(",");
            setRepeated("");
            if (comma < 0 || (event.nativeEvent as InputEvent).isComposing) setInput(text);
            else add(text.slice(0, comma), text.slice(comma + 1).trimStart());
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add(input);
          }}
          // There is no Add button, so a keyword typed just before Save must not get lost.
          // Switching to another window also blurs the field, but it stays the active element.
          onBlur={(event) => {
            if (document.activeElement !== event.currentTarget) add(input);
          }}
          placeholder={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
          aria-label={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={visibleError ? errorId : undefined}
        />
      </div>
      {visibleError ? (
        <p id={errorId} role="alert" data-ltm-keyword-error className="text-xs text-[var(--destructive)]">
          {visibleError}
        </p>
      ) : null}
      <p role="status" data-ltm-keyword-repeated className="text-xs text-[var(--muted-foreground)] empty:hidden">
        {repeated ? localizeUi("ui.longTermMemory.memoryvault.keywordAlreadyHere", { value1: repeated }) : ""}
      </p>
    </section>
  );
}
