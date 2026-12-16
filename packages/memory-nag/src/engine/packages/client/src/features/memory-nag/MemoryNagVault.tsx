import { BookOpen, Check, Maximize2, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { MemoryNagVault } from "../../../../shared/src/features/agents/memory-nag/schema.js";
import { Modal } from "../../components/ui/Modal";
import { Select } from "../../components/ui/Select";
import { memoryNagRequest } from "./api";
import { useMemoryNagTranslation } from "./localization";
import type { CapabilityProps, MemoryNagMemory, MemoryNagParticipant } from "./types";

type MemoryDraft = {
  id?: string;
  text: string;
  characterIds: string[];
};

function MemoryEditor({
  chatId,
  participants,
  memory,
  onClose,
  onSaved,
}: {
  chatId: string;
  participants: MemoryNagParticipant[];
  memory: MemoryNagMemory | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useMemoryNagTranslation();
  const [draft, setDraft] = useState<MemoryDraft>({
    id: memory?.id,
    text: memory?.text ?? "",
    characterIds: memory?.characterIds ?? [],
  });
  const [expanded, setExpanded] = useState(false);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);

  const insertMacro = (macro: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? draft.text.length;
    const end = textarea?.selectionEnd ?? start;
    const text = `${draft.text.slice(0, start)}${macro}${draft.text.slice(end)}`;
    setDraft((current) => ({ ...current, text }));
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(start + macro.length, start + macro.length);
    });
  };

  const save = async () => {
    if (!draft.text.trim()) return;
    if (draft.characterIds.length === 0) {
      setMessage(t("memoryNag.vault.chooseCharacter"));
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const path = draft.id
        ? `/memories/${encodeURIComponent(chatId)}/${encodeURIComponent(draft.id)}`
        : `/memories/${encodeURIComponent(chatId)}`;
      await memoryNagRequest(path, draft.id ? "PATCH" : "POST", {
        text: draft.text,
        characterIds: draft.characterIds,
      });
      await onSaved();
      onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const editor = (
    <div className="mn-stack">
      <div className="mn-row mn-between">
        <strong>{t(memory ? "memoryNag.vault.editorEdit" : "memoryNag.vault.editorNew")}</strong>
        {!expanded ? (
          <button
            type="button"
            className="mari-chrome-control mari-chrome-control--small mn-modal-close"
            onClick={onClose}
            aria-label={t("memoryNag.vault.cancel")}
          >
            <X className="mn-icon" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="mn-label">
        <span>{t("memoryNag.vault.memory")}</span>
        <div className="mn-prompt-field">
          <textarea
            ref={textareaRef}
            className="mari-chrome-field mn-field mn-textarea mn-vault-textarea"
            value={draft.text}
            maxLength={500}
            placeholder={t("memoryNag.vault.memoryPlaceholder")}
            onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))}
          />
          <div className="mn-prompt-tools">
            {!expanded ? (
              <button
                ref={expandButtonRef}
                type="button"
                className="mn-prompt-tool"
                onClick={() => {
                  setMacrosOpen(false);
                  setExpanded(true);
                }}
                title={t("memoryNag.vault.expand")}
                aria-label={t("memoryNag.vault.expand")}
              >
                <Maximize2 className="mn-icon" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="mn-prompt-tool"
              onClick={() => setMacrosOpen((open) => !open)}
              title={t("memoryNag.vault.macros")}
              aria-label={t("memoryNag.vault.macros")}
              aria-expanded={macrosOpen}
            >
              <BookOpen className="mn-icon" aria-hidden="true" />
            </button>
          </div>
          {macrosOpen ? (
            <div className="mn-vault-macro-menu" aria-label={t("memoryNag.vault.macros")}>
              {["{{char}}", "{{user}}"].map((macro) => (
                <button
                  key={macro}
                  type="button"
                  className="mari-chrome-control mari-chrome-control--small"
                  onClick={() => {
                    insertMacro(macro);
                    setMacrosOpen(false);
                  }}
                >
                  {macro}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <fieldset className="mn-stack">
        <legend className="mn-muted">{t("memoryNag.vault.characters")}</legend>
        <div className="mn-checks">
          {participants.map((participant) => (
            <label className="mn-check" key={participant.id}>
              <input
                type="checkbox"
                checked={draft.characterIds.includes(participant.id)}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    characterIds: event.target.checked
                      ? [...new Set([...current.characterIds, participant.id])]
                      : current.characterIds.filter((id) => id !== participant.id),
                  }))
                }
              />
              <span>{participant.name}</span>
              {!participant.current ? <small>({t("memoryNag.vault.pastParticipant")})</small> : null}
            </label>
          ))}
        </div>
      </fieldset>
      {message ? (
        <div className="mn-status" role="alert">
          {message}
        </div>
      ) : null}
      <div className="mn-actions">
        <button
          type="button"
          className="mari-chrome-control mari-chrome-control--primary mari-chrome-control--small"
          disabled={saving}
          onClick={() => void save()}
        >
          <Check className="mn-icon" aria-hidden="true" />
          {t("memoryNag.vault.save")}
        </button>
        <button
          type="button"
          className="mari-chrome-control mari-chrome-control--small"
          disabled={saving}
          onClick={onClose}
        >
          {t("memoryNag.vault.cancel")}
        </button>
      </div>
    </div>
  );

  if (!expanded) return <section className="mn-panel">{editor}</section>;
  return (
    <Modal
      open
      onClose={() => setExpanded(false)}
      title={t("memoryNag.vault.expandedTitle")}
      width="max-w-3xl"
      restoreFocusRef={expandButtonRef}
      panelClassName="mn-shell"
      chatFloatingPanel
      mobileFullscreen
    >
      {editor}
    </Modal>
  );
}

export function MemoryNagVaultModal({ props, onClose }: { props: CapabilityProps; onClose: () => void }) {
  const { t } = useMemoryNagTranslation();
  const chatId = props.chatId ?? "";
  const [status, setStatus] = useState<"active" | "resolved">("active");
  const [characterId, setCharacterId] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<MemoryNagMemory | "new" | null>(null);
  const [message, setMessage] = useState("");
  const vault = useQuery({
    enabled: Boolean(chatId),
    queryKey: ["memory-nag", "vault", chatId],
    queryFn: () => memoryNagRequest<MemoryNagVault>(`/vault/${encodeURIComponent(chatId)}`),
  });
  const participantQuery = useQuery({
    enabled: Boolean(chatId),
    queryKey: ["memory-nag", "participants", chatId],
    queryFn: () => memoryNagRequest<MemoryNagParticipant[]>(`/participants/${encodeURIComponent(chatId)}`),
  });
  const participants = useMemo(
    () => participantQuery.data ?? vault.data?.participants ?? [],
    [participantQuery.data, vault.data?.participants],
  );
  const participantsById = useMemo(
    () => new Map(participants.map((participant) => [participant.id, participant])),
    [participants],
  );
  const memories = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (vault.data?.memories ?? []).filter(
      (memory) =>
        memory.status === status &&
        (!characterId || memory.characterIds.includes(characterId)) &&
        (!needle || memory.text.toLocaleLowerCase().includes(needle)),
    );
  }, [characterId, search, status, vault.data?.memories]);

  const updateMemory = async (memory: MemoryNagMemory, patch: Record<string, unknown>) => {
    setMessage("");
    try {
      await memoryNagRequest(
        `/memories/${encodeURIComponent(chatId)}/${encodeURIComponent(memory.id)}`,
        "PATCH",
        patch,
      );
      await vault.refetch();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const removeMemory = async (memory: MemoryNagMemory) => {
    const confirmed = props.confirmAction
      ? await props.confirmAction({
          title: t("memoryNag.vault.deleteTitle"),
          message: t("memoryNag.vault.deleteMessage"),
          confirmLabel: t("memoryNag.vault.delete"),
          tone: "destructive",
        })
      : window.confirm(t("memoryNag.vault.deleteMessage"));
    if (!confirmed) return;
    setMessage("");
    try {
      await memoryNagRequest(`/memories/${encodeURIComponent(chatId)}/${encodeURIComponent(memory.id)}`, "DELETE");
      await vault.refetch();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("memoryNag.vault.title")}
      width="max-w-3xl"
      panelClassName="mn-shell"
      contentClassName="mn-stack"
      chatFloatingPanel
      mobileFullscreen
    >
      <div className="mn-row mn-between">
        <div className="mn-tabs" role="tablist">
          {(["active", "resolved"] as const).map((tab) => (
            <button
              type="button"
              role="tab"
              aria-selected={status === tab}
              className="mari-chrome-control mari-chrome-control--small mn-tab"
              key={tab}
              onClick={() => setStatus(tab)}
            >
              {t(`memoryNag.vault.${tab}`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mari-chrome-control mari-chrome-control--primary mari-chrome-control--small"
          onClick={() => setEditing("new")}
        >
          <Plus className="mn-icon" aria-hidden="true" />
          {t("memoryNag.vault.add")}
        </button>
      </div>
      <div className="mn-grid">
        <Select
          label={t("memoryNag.vault.characters")}
          className="mari-chrome-field mn-field"
          value={characterId}
          onChange={setCharacterId}
          options={[
            { value: "", label: t("memoryNag.vault.allCharacters") },
            ...participants.map((participant) => ({
              value: participant.id,
              label: `${participant.name}${participant.current ? "" : ` (${t("memoryNag.vault.pastParticipant")})`}`,
            })),
          ]}
        />
        <input
          type="search"
          className="mari-chrome-field mn-field"
          value={search}
          placeholder={t("memoryNag.vault.search")}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {editing ? (
        <MemoryEditor
          key={editing === "new" ? "new" : editing.id}
          chatId={chatId}
          participants={participants}
          memory={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await vault.refetch();
          }}
        />
      ) : null}
      {message ? (
        <div className="mn-status" role="alert">
          {message}
        </div>
      ) : null}
      {vault.isLoading ? <div className="mn-status">{t("memoryNag.vault.loading")}</div> : null}
      {!vault.isLoading && memories.length === 0 ? <div className="mn-status">{t("memoryNag.vault.empty")}</div> : null}
      {memories.map((memory) => (
        <article className="mn-memory" key={memory.id}>
          <div className="mn-memory-text">{memory.text}</div>
          <div className="mn-tags">
            {memory.characterIds.map((id) => (
              <span className="mn-tag" key={id}>
                {participantsById.get(id)?.name ?? id}
              </span>
            ))}
          </div>
          <div className="mn-actions">
            <button
              type="button"
              className="mari-chrome-control mari-chrome-control--small"
              onClick={() => setEditing(memory)}
            >
              <Pencil className="mn-icon" aria-hidden="true" />
              {t("memoryNag.vault.edit")}
            </button>
            <button
              type="button"
              className="mari-chrome-control mari-chrome-control--small"
              onClick={() => void updateMemory(memory, { status: memory.status === "active" ? "resolved" : "active" })}
            >
              {memory.status === "active" ? (
                <Check className="mn-icon" aria-hidden="true" />
              ) : (
                <RotateCcw className="mn-icon" aria-hidden="true" />
              )}
              {t(memory.status === "active" ? "memoryNag.vault.resolve" : "memoryNag.vault.restore")}
            </button>
            <button
              type="button"
              className="mari-chrome-control mari-chrome-control--danger mari-chrome-control--small"
              onClick={() => void removeMemory(memory)}
            >
              <Trash2 className="mn-icon" aria-hidden="true" />
              {t("memoryNag.vault.delete")}
            </button>
          </div>
        </article>
      ))}
    </Modal>
  );
}
