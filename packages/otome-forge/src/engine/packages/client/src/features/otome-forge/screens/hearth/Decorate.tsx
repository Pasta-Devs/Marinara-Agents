// ──────────────────────────────────────────────
// Otome Hearth: Decorate (#2542). A window over the Hearth: one wallpaper and, for each spot of the room, one of the
// furniture pieces she owns that fit it, or nothing. The room is drawn again above the choices as she makes them: it
// stays on show, as Cancel and Save do, while the choices scroll between them.
// ──────────────────────────────────────────────
// Every choice is a native radio group, so it plays by keyboard (Tab between groups, the arrow keys inside one) and by
// touch. A spot she owns no fitting piece for is not listed. A piece stands in one spot only: choosing it for another
// spot takes it from where it stood (SH/hearth.ts designProblem). Save sends the whole design in one request, POST
// /runs/:run/hearth/design {wallpaper, placed} → {hearth} (S/routes/hearth.ts), which calls no model and paints
// nothing; a painted room then waits for Repaint. Who is at home is not sent, so it stays as it was. While the save is
// on its way the choices are disabled, so what is saved is what shows; they work again after a save that failed.
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOtomeApi } from "../../api";
import { Dialog } from "../../components/Dialog";
import { runPath } from "../../hooks/use-reader";
import {
  HEARTH_SPOTS,
  SPOT_SHAPES,
  type HearthDesign,
  type HearthSpot,
  type HearthView,
  type HomePiece,
} from "../../shared/hearth";
import { PieceSwatch, RoomDrawing, SPOT_KEYS, usePieceText } from "./RoomDrawing";

interface PieceChoiceProps {
  legend: string;
  options: readonly HomePiece[];
  /** The chosen piece's id, or null for none. */
  value: string | null;
  onChange: (id: string | null) => void;
  /** Offers "Leave it empty" (a spot may stay empty; the room always has a wallpaper). */
  empty?: boolean;
  /** Where else a piece stands now, for the option that would move it. */
  standsIn?: (id: string) => HearthSpot | null;
  /** The design is being saved: no choice changes meanwhile. */
  disabled: boolean;
}

function PieceChoice({ legend, options, value, onChange, empty = false, standsIn, disabled }: PieceChoiceProps) {
  const { t } = useTranslation();
  const pieceText = usePieceText();
  const name = useId();
  return (
    <fieldset className="of-fieldset" disabled={disabled}>
      <legend className="of-legend of-legend--small">{legend}</legend>
      <div className="of-hearth-options">
        {empty ? (
          <label className="of-hearth-option" data-checked={value === null}>
            <input
              className="of-visually-hidden"
              type="radio"
              name={name}
              value=""
              checked={value === null}
              onChange={() => onChange(null)}
            />
            <span className="of-hearth-option-art of-hearth-option-art--empty" aria-hidden="true" />
            <span className="of-hearth-option-name">{t("ui.otomeForge.hearth.decorateEmpty")}</span>
          </label>
        ) : null}
        {options.map((piece) => {
          const text = pieceText(piece);
          const other = standsIn?.(piece.id) ?? null;
          return (
            <label
              key={piece.id}
              className="of-hearth-option"
              data-checked={value === piece.id}
              title={text.line || undefined}
            >
              <input
                className="of-visually-hidden"
                type="radio"
                name={name}
                value={piece.id}
                checked={value === piece.id}
                onChange={() => onChange(piece.id)}
              />
              <PieceSwatch piece={piece} className="of-hearth-option-art" />
              <span className="of-hearth-option-name">{text.name}</span>
              {other ? (
                <span className="of-hearth-option-note">
                  {t("ui.otomeForge.hearth.decorateStands", { spot: t(SPOT_KEYS[other]) })}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

interface DecorateProps {
  runKey: string;
  hearth: HearthView;
  /** The Hearth as the server saved it. */
  onSaved: (hearth: HearthView) => void;
  onClose: () => void;
}

export function Decorate({ runKey, hearth, onSaved, onClose }: DecorateProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const [draft, setDraft] = useState<HearthDesign>(() => ({
    wallpaper: hearth.design.wallpaper,
    placed: { ...hearth.design.placed },
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallpapers = hearth.pieces.filter((piece) => piece.kind === "wallpaper");
  const furniture = hearth.pieces.filter((piece) => piece.kind === "furniture");

  const place = (spot: HearthSpot, id: string | null) =>
    setDraft((current) => {
      // A piece stands in one spot only: choosing it here takes it from where it stood.
      const placed: HearthDesign["placed"] = {};
      for (const other of HEARTH_SPOTS) {
        const there = current.placed[other];
        if (there && other !== spot && there !== id) placed[other] = there;
      }
      if (id) placed[spot] = id;
      return { ...current, placed };
    });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { hearth: saved } = await otome.post<{ hearth: HearthView }>(`${runPath(runKey)}/hearth/design`, {
        ...draft,
      });
      onSaved(saved);
    } catch (failure) {
      setError(otome.errorMessage(failure, "ui.otomeForge.hearth.saveFailed"));
      setBusy(false);
    }
  };

  return (
    <Dialog
      wide
      title={t("ui.otomeForge.hearth.decorateTitle")}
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
            onClick={() => void save()}
          >
            {busy ? t("ui.otomeForge.hearth.decorateSaving") : t("ui.otomeForge.hearth.decorateSave")}
          </button>
        </>
      }
    >
      <div className="of-hearth-preview">
        <RoomDrawing design={draft} pieces={hearth.pieces} />
      </div>
      {/* The choices scroll by themselves: the room above them and Cancel / Save under them stay on show. */}
      <div className="of-hearth-choices">
        <p className="of-hint">{t("ui.otomeForge.hearth.decorateHint")}</p>
        <PieceChoice
          legend={t("ui.otomeForge.hearth.decorateWallpaper")}
          options={wallpapers}
          value={draft.wallpaper}
          disabled={busy}
          onChange={(id) => {
            if (id) setDraft((current) => ({ ...current, wallpaper: id }));
          }}
        />
        {HEARTH_SPOTS.map((spot) => {
          const fits = furniture.filter((piece) => (SPOT_SHAPES[spot] as readonly string[]).includes(piece.shape));
          if (!fits.length) return null;
          return (
            <PieceChoice
              key={spot}
              legend={t(SPOT_KEYS[spot])}
              options={fits}
              value={draft.placed[spot] ?? null}
              empty
              disabled={busy}
              onChange={(id) => place(spot, id)}
              standsIn={(id) => HEARTH_SPOTS.find((other) => other !== spot && draft.placed[other] === id) ?? null}
            />
          );
        })}
        <p className="of-hint">{t("ui.otomeForge.hearth.decorateShop")}</p>
      </div>
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
