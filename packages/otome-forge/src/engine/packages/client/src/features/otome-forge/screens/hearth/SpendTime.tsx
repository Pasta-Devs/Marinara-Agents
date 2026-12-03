// ──────────────────────────────────────────────
// Otome Hearth: Spend time (#2542). A window over the Hearth: pick which guest, and a mood (Relax, Talk, Get close),
// then read one scene at home with him in the reader. Get close is offered at every Heat and goes as far as the
// story's Heat does; nothing here decides content.
// ──────────────────────────────────────────────
// POST /runs/:run/hearth/visit {li, mood} → {key, resumed} (S/routes/hearth.ts) makes the scene's chapter with no
// model call; the reader then writes it as it opens (ONE model call, with places, voices and music as in any scene),
// and its Back returns to the Hearth. One scene with a guest is open at a time: while one waits unread, the server
// answers that one again, so this window says so and offers to continue it instead.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Armchair, Feather, Heart, MessagesSquare } from "lucide-react";
import { useOtomeApi } from "../../api";
import { Dialog } from "../../components/Dialog";
import { runPath } from "../../hooks/use-reader";
import type { LiId, RunLiView } from "../../shared/api-types";
import { HEARTH_MOODS, type HearthMood, type HearthSceneView, type HearthVisitResult } from "../../shared/hearth";
import { ChoiceCards, Pills, type Choice } from "../setup/parts";

// Literal keys, so the locale validator sees each one.
export const MOOD_KEYS: Record<HearthMood, { title: string; text: string }> = {
  relax: { title: "ui.otomeForge.hearth.visitMoodRelax", text: "ui.otomeForge.hearth.visitMoodRelaxText" },
  talk: { title: "ui.otomeForge.hearth.visitMoodTalk", text: "ui.otomeForge.hearth.visitMoodTalkText" },
  close: { title: "ui.otomeForge.hearth.visitMoodClose", text: "ui.otomeForge.hearth.visitMoodCloseText" },
};
const MOOD_ICONS = { relax: Armchair, talk: MessagesSquare, close: Heart } as const;

interface SpendTimeProps {
  runKey: string;
  /** The guests she can be with now, in cast order; never empty. */
  guests: readonly RunLiView[];
  /** Who is picked as it opens: the guest at home. */
  initial: LiId;
  /** The home scenes started and not read to their end. */
  scenes: readonly HearthSceneView[];
  /** Opens the scene in the reader. */
  onOpenScene: (key: string) => void;
  onClose: () => void;
}

export function SpendTime({ runKey, guests, initial, scenes, onOpenScene, onClose }: SpendTimeProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const [li, setLi] = useState<LiId>(guests.some((guest) => guest.id === initial) ? initial : (guests[0]?.id ?? ""));
  const [mood, setMood] = useState<HearthMood>("relax");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = guests.find((guest) => guest.id === li)?.name ?? "";
  const waiting = scenes.find((scene) => scene.li === li) ?? null;
  const choices: Choice<HearthMood>[] = HEARTH_MOODS.map((value) => ({
    value,
    title: t(MOOD_KEYS[value].title),
    description: t(MOOD_KEYS[value].text),
    Icon: MOOD_ICONS[value],
  }));

  const begin = async () => {
    if (busy || !li) return;
    setBusy(true);
    setError(null);
    try {
      const { key } = await otome.post<HearthVisitResult>(`${runPath(runKey)}/hearth/visit`, { li, mood });
      onOpenScene(key);
    } catch (failure) {
      setError(otome.errorMessage(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={t("ui.otomeForge.hearth.visitDialogTitle")}
      onClose={busy ? undefined : onClose}
      actions={
        <>
          <button
            type="button"
            className="of-button of-button--quiet of-glass"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onClose();
            }}
          >
            {t("ui.otomeForge.hearth.cancel")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary"
            aria-disabled={busy}
            onClick={() => void begin()}
          >
            {busy
              ? t("ui.otomeForge.hearth.visitBeginning")
              : waiting
                ? t("ui.otomeForge.hearth.visitContinue")
                : t("ui.otomeForge.hearth.visitBegin")}
          </button>
        </>
      }
    >
      {/* What is chosen scrolls by itself on a short stage: the cost line, Cancel and Begin stay on show under it. */}
      <div className="of-hearth-choices">
        {guests.length > 1 ? (
          <Pills
            legend={t("ui.otomeForge.hearth.visitWho")}
            value={li}
            options={guests.map((guest) => ({ value: guest.id, label: guest.name }))}
            onChange={setLi}
          />
        ) : null}
        {waiting ? (
          <p className="of-notice">
            {t("ui.otomeForge.hearth.visitWaiting", { name, mood: t(MOOD_KEYS[waiting.mood].title) })}
          </p>
        ) : (
          <ChoiceCards
            legend={t("ui.otomeForge.hearth.visitMood", { name })}
            value={mood}
            choices={choices}
            onChange={setMood}
            columns={1}
          />
        )}
      </div>
      <p className="of-cost">
        <Feather size={14} strokeWidth={2} aria-hidden="true" />
        <span>{t("ui.otomeForge.hearth.visitCost")}</span>
      </p>
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
