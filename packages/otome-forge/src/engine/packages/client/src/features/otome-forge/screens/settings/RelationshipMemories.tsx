// Settings → Memories. Keep one person's private memories on screen and one draft open at a time.
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PencilLine, Pin, Plus, Trash2 } from "lucide-react";
import { otomeErrorCode } from "../../api";
import { Dialog } from "../../components/Dialog";
import { RetryNotice } from "../../components/RetryNotice";
import { useRelationshipMemories } from "../../hooks/use-relationship-memories";
import type { RelationshipMemory, RelationshipMemoryEdit, RunView } from "../../shared/api-types";
import { RELATIONSHIP_MEMORY_MAX } from "../../shared/memory";
import { Pills, Section, Switch, TextField } from "../setup/parts";

const PAGE_SIZE = 24;

type Draft = Exclude<RelationshipMemoryEdit, { remove: true }>;
type Editor = { kind: "write"; draft: Draft } | { kind: "remove"; memory: RelationshipMemory };

export function RelationshipMemories({ run }: { run: RunView }) {
  const { t } = useTranslation();
  const { list, save, error } = useRelationshipMemories(run.runKey);
  const [selected, setSelected] = useState(run.lis[0]!.id);
  const person = run.lis.find((li) => li.id === selected) ?? run.lis[0]!;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [status, setStatus] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const memories = list.data?.memories.filter((memory) => memory.li === person.id) ?? [];
  const find = search.trim().toLocaleLowerCase();
  const sourceOf = ({ kind, sourceNumber, sourceTitle }: RelationshipMemory) =>
    [
      kind === "preference"
        ? t("ui.otomeForge.common.screenReadMe")
        : kind === "promise"
          ? t("ui.otomeForge.relationships.promise")
          : "",
      sourceNumber ? t("ui.otomeForge.story.chapterNumber", { number: sourceNumber }) : "",
      sourceTitle,
    ]
      .filter(Boolean)
      .join(" · ");
  const matches = find
    ? memories.filter(
        (memory) =>
          memory.text.toLocaleLowerCase().includes(find) || sourceOf(memory).toLocaleLowerCase().includes(find),
      )
    : memories;
  const writing = editor?.kind === "write" ? editor.draft : null;
  const fromNotebook =
    writing?.id && memories.some((memory) => memory.id === writing.id && memory.kind === "preference");
  const busy = save.isPending;

  const open = (next: Editor | null) => {
    if (busy) return;
    save.reset();
    setStatus("");
    setEditor(next);
  };
  const submit = (change: RelationshipMemoryEdit) => {
    if (busy || ("text" in change && !change.text.trim())) return;
    setStatus("");
    save.mutate(change, {
      onSuccess: () => {
        if (writing) setSearch("");
        setEditor(null);
        setStatus(t("remove" in change ? "ui.otomeForge.relationships.removed" : "ui.otomeForge.relationships.saved"));
        // The dialog normally restores focus to its opener, which is gone after removal.
        if ("remove" in change) requestAnimationFrame(() => addButton.current?.focus());
      },
    });
  };

  const failed = error ? (
    <p role="alert" className="of-notice of-notice--error">
      {otomeErrorCode(save.error) === "capacity" ? t("ui.otomeForge.relationships.full") : error}
    </p>
  ) : null;
  const cancel = (
    <button
      type="button"
      className="of-button of-button--quiet of-glass"
      aria-disabled={busy}
      onClick={() => open(null)}
    >
      {t("ui.otomeForge.relationships.cancel")}
    </button>
  );

  return (
    <div className="of-step-body of-relationships">
      <Section title={t("ui.otomeForge.relationships.title")}>
        <Pills
          legend={t("ui.otomeForge.relationships.choose")}
          value={person.id}
          options={run.lis.map(({ id, name }) => ({ value: id, label: name }))}
          disabled={busy}
          onChange={(li) => {
            open(null);
            setSearch("");
            setLimit(PAGE_SIZE);
            setSelected(li);
          }}
        />
        <p className="of-hint">{t("ui.otomeForge.relationships.hint", { name: person.name })}</p>
        {list.isError ? (
          <RetryNotice
            message={t("ui.otomeForge.relationships.failed")}
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : !list.data ? (
          <p role="status" className="of-hint">
            {t("ui.otomeForge.relationships.loading")}
          </p>
        ) : (
          <>
            {memories.length ? (
              <TextField
                label={t("ui.otomeForge.relationships.search")}
                value={search}
                onChange={(value) => {
                  setLimit(PAGE_SIZE);
                  setSearch(value);
                }}
              />
            ) : null}
            {!run.ended ? (
              <div className="of-inline-actions">
                <button
                  type="button"
                  ref={addButton}
                  className="of-button of-button--primary"
                  aria-disabled={busy}
                  onClick={() => open({ kind: "write", draft: { li: person.id, text: "", pinned: false } })}
                >
                  <Plus size={16} aria-hidden="true" />
                  {t("ui.otomeForge.relationships.add")}
                </button>
                <span className="of-hint" role="status">
                  {status}
                </span>
              </div>
            ) : null}
            {!editor ? failed : null}
            {matches.length ? (
              <ul className="of-rm-entries">
                {matches.slice(0, limit).map((memory, index) => {
                  const { id: key, li, text, pinned } = memory;
                  const description = `${id}-memory-${index}`;
                  const source = sourceOf(memory);
                  return (
                    <li className="of-rm-entry" key={key}>
                      {source || pinned ? (
                        <div className="of-inline-actions">
                          {pinned ? (
                            <span className="of-rm-mark">
                              <Pin size={12} aria-hidden="true" />
                              {t("ui.otomeForge.relationships.pinned")}
                            </span>
                          ) : null}
                          {source ? <p className="of-eyebrow">{source}</p> : null}
                        </div>
                      ) : null}
                      <p className="of-rm-entry-text" id={description}>
                        {text}
                      </p>
                      {!run.ended ? (
                        <div className="of-inline-actions">
                          <button
                            type="button"
                            className="of-button of-button--quiet of-glass of-button--small"
                            aria-disabled={busy}
                            aria-describedby={description}
                            onClick={() => submit({ id: key, li, text, pinned: !pinned })}
                          >
                            <Pin size={14} aria-hidden="true" />
                            {t(pinned ? "ui.otomeForge.relationships.unpin" : "ui.otomeForge.relationships.pin")}
                          </button>
                          <button
                            type="button"
                            className="of-button of-button--quiet of-glass of-button--small"
                            aria-disabled={busy}
                            aria-describedby={description}
                            onClick={() => open({ kind: "write", draft: { id: key, li, text, pinned } })}
                          >
                            <PencilLine size={14} aria-hidden="true" />
                            {t("ui.otomeForge.relationships.edit")}
                          </button>
                          <button
                            type="button"
                            className="of-button of-button--text of-button--small"
                            aria-disabled={busy}
                            aria-describedby={description}
                            onClick={() => open({ kind: "remove", memory })}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            {t("ui.otomeForge.relationships.remove")}
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="of-hint">
                {t(find ? "ui.otomeForge.relationships.noMatch" : "ui.otomeForge.relationships.empty", {
                  name: person.name,
                })}
              </p>
            )}
            {matches.length > limit ? (
              <button
                type="button"
                className="of-button of-button--quiet of-glass"
                onClick={() => setLimit(limit + PAGE_SIZE)}
              >
                {t("ui.otomeForge.relationships.more")}
              </button>
            ) : null}
          </>
        )}
      </Section>
      {writing ? (
        <Dialog
          title={t(writing.id ? "ui.otomeForge.relationships.editTitle" : "ui.otomeForge.relationships.add")}
          onClose={() => open(null)}
          wide
          actions={
            <>
              {cancel}
              <button
                type="button"
                className="of-button of-button--primary"
                aria-disabled={busy || !writing.text.trim()}
                onClick={() => submit(writing)}
              >
                {t(busy ? "ui.otomeForge.settings.saving" : "ui.otomeForge.relationships.save")}
              </button>
            </>
          }
        >
          <TextField
            label={t("ui.otomeForge.relationships.field", { name: person.name })}
            rows={5}
            hint={fromNotebook ? t("ui.otomeForge.relationships.notebook") : undefined}
            max={RELATIONSHIP_MEMORY_MAX}
            counter
            value={writing.text}
            onChange={(text) => {
              if (!busy) setEditor({ kind: "write", draft: { ...writing, text } });
            }}
          />
          <Switch
            label={t("ui.otomeForge.relationships.pinInEditor")}
            checked={writing.pinned}
            disabled={busy}
            onChange={(pinned) => setEditor({ kind: "write", draft: { ...writing, pinned } })}
          />
          {failed}
        </Dialog>
      ) : editor?.kind === "remove" ? (
        <Dialog
          title={t("ui.otomeForge.relationships.removeTitle")}
          onClose={() => open(null)}
          describedBy={`${id}-remove`}
          actions={
            <>
              {cancel}
              <button
                type="button"
                className="of-button of-button--danger"
                aria-disabled={busy}
                onClick={() => submit({ id: editor.memory.id, li: editor.memory.li, remove: true })}
              >
                {t("ui.otomeForge.relationships.remove")}
              </button>
            </>
          }
        >
          <p id={`${id}-remove`} className="of-rm-entry-text">
            {editor.memory.text}
          </p>
          <p className="of-hint">
            {t(
              editor.memory.kind === "preference"
                ? "ui.otomeForge.relationships.notebook"
                : "ui.otomeForge.relationships.removeHint",
            )}
          </p>
          {failed}
        </Dialog>
      ) : null}
    </div>
  );
}
