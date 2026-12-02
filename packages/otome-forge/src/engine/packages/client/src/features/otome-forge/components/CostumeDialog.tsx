// ──────────────────────────────────────────────
// Otome Hearth: who a costume from the Shop is for (#2583)
// ──────────────────────────────────────────────
// The chooser a costume's Buy opens in the Shop (C/screens/wish/ShopPanel.tsx, which sends the purchase and shows its
// outcome). "Who is it for?" is one radio group of the people the server lists (SH/costumes.ts ShopCostumeView): the
// protagonist first ("You"), then each love interest in their accent colour. Someone who has it cannot be chosen, nor
// can someone the kink suit is locked for (their tastes are not written), and each says why: such a radio stays
// focusable (aria-disabled) so its reason is read. When the protagonist is chosen, "Who sees you in it first?" asks
// which love interest the first-wear scene is with (any of them). The only possible choice starts chosen.
// Buy names the costume and its price. It is held in place (aria-disabled) until the choice is complete and while the
// purchase runs, when the dialog says the costume is being designed, keeps its choices and cannot be closed. Above it,
// and read with it, is what buying costs: the one model call that designs the look, and with an image connection its
// one image (painted at once, or on a tap of Paint it in the Wardrobe under Ask before painting or prompt review). A
// purchase that fails says why here, and Buy sends it again. Whoever it is for stays chosen while it runs and until it
// is answered (`held`), whatever the Shop lists by then: it is theirs on the server before its look is written, so a
// read in between, or after a lost answer, already says they have it.
import { useId, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Feather, Heart, Sparkle, Sparkles } from "lucide-react";
import { accentOf, initialsOf } from "../lib/accent";
import { useOtomeProps } from "../props";
import type { ImageSettings, LiId, RunLiView } from "../shared/api-types";
import { COSTUME_ME, type CostumeOwner, type ShopCostumePerson, type ShopCostumeView } from "../shared/costumes";
import { CostHint, usePaintsByItself } from "./CostHint";
import { COSTUME_NAME_KEYS } from "./CostumeArt";
import { Dialog } from "./Dialog";

interface CostumeDialogProps {
  costume: ShopCostumeView;
  /** The story's love interests, for the accent colour each is drawn in. */
  lis: readonly RunLiView[];
  images: Pick<ImageSettings, "connectionId" | "ask">;
  /** The purchase is running. */
  busy: boolean;
  /** Why the last try failed. */
  error: string | null;
  /** Whose purchase of it is running, or was sent and not answered: they stay a choice (see the header). */
  held: CostumeOwner | null;
  /** `seenBy` only for the protagonist's own. */
  onBuy: (owner: CostumeOwner, seenBy?: LiId) => void;
  onClose: () => void;
}

export function CostumeDialog({ costume, lis, images, busy, error, held, onBuy, onClose }: CostumeDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const { locale } = useOtomeProps().localization;
  const paintsByItself = usePaintsByItself(images);
  const them = costume.people.filter((person) => person.owner !== COSTUME_ME);
  const free = costume.people.filter((person) => person.owner === held || (!person.owned && !person.locked));
  const [owner, setOwner] = useState<CostumeOwner | null>(free.length === 1 ? free[0]!.owner : null);
  const [seenBy, setSeenBy] = useState<LiId | null>(them.length === 1 ? them[0]!.owner : null);
  const name = t(COSTUME_NAME_KEYS[costume.id]);
  const price = new Intl.NumberFormat(locale).format(costume.price);
  // The Shop is read again after a refusal: someone chosen who has it by then is no longer a choice.
  const chosen = free.find((person) => person.owner === owner)?.owner ?? null;
  const ready = !!chosen && (chosen !== COSTUME_ME || !!seenBy);

  /** Why this person cannot be chosen, or null. */
  const reasonOf = (person: ShopCostumePerson) => {
    if (person.owner === held) return null;
    const me = person.owner === COSTUME_ME;
    if (person.owned) return t(me ? "ui.otomeForge.costumes.yours" : "ui.otomeForge.costumes.hasIt");
    if (!person.locked) return null;
    return me ? t("ui.otomeForge.costumes.lockedYou") : t("ui.otomeForge.costumes.lockedThem", { name: person.name });
  };

  const choice = (
    person: ShopCostumePerson,
    group: string,
    checked: boolean,
    reason: string | null,
    pick: () => void,
  ) => {
    const me = person.owner === COSTUME_ME;
    return (
      <label
        key={person.owner}
        className="of-choice of-glass of-costume-person"
        data-checked={checked}
        data-off={!!reason}
        style={
          me
            ? undefined
            : ({
                "--of-li-accent": accentOf(
                  lis.find((li) => li.id === person.owner) ?? { accent: person.accent ?? "", name: person.name },
                ),
              } as CSSProperties)
        }
      >
        <input
          type="radio"
          className="of-visually-hidden"
          name={group}
          value={person.owner}
          checked={checked}
          aria-disabled={reason ? true : undefined}
          onChange={() => {
            if (!reason && !busy) pick();
          }}
        />
        <span className="of-choice-head">
          <span className="of-ward-owner-dot" aria-hidden="true">
            {me ? <Sparkles size={12} strokeWidth={2} /> : initialsOf(person.name)}
          </span>
          <span className="of-choice-title">{me ? t("ui.otomeForge.costumes.you") : person.name}</span>
        </span>
        {reason ? <span className="of-choice-text">{reason}</span> : null}
      </label>
    );
  };

  return (
    <Dialog
      wide
      title={name}
      describedBy={`${id}-text`}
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
            {t("ui.otomeForge.reader.notNow")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary"
            aria-label={busy ? undefined : t("ui.otomeForge.shop.buyLabel", { name, price })}
            aria-describedby={`${id}-cost`}
            aria-disabled={busy || !ready}
            onClick={() => {
              if (!busy && chosen && ready) onBuy(chosen, chosen === COSTUME_ME ? (seenBy ?? undefined) : undefined);
            }}
          >
            {busy ? t("ui.otomeForge.costumes.designing") : t("ui.otomeForge.shop.buy")}
            <span className="of-banner-price" aria-hidden="true">
              <Sparkle size={12} strokeWidth={0} fill="currentColor" />
              {price}
            </span>
          </button>
        </>
      }
    >
      <p id={`${id}-text`} className="of-hint">
        {t("ui.otomeForge.costumes.dialogText")}
      </p>
      <fieldset className="of-fieldset">
        <legend className="of-legend of-legend--small">{t("ui.otomeForge.costumes.forLegend")}</legend>
        <div className="of-choices">
          {costume.people.map((person) =>
            choice(person, `${id}-for`, chosen === person.owner, reasonOf(person), () => setOwner(person.owner)),
          )}
        </div>
      </fieldset>
      {chosen === COSTUME_ME ? (
        <fieldset className="of-fieldset">
          <legend className="of-legend of-legend--small">{t("ui.otomeForge.costumes.seenByLegend")}</legend>
          {them.length ? (
            <div className="of-choices">
              {them.map((person) =>
                choice(person, `${id}-seen`, seenBy === person.owner, null, () => setSeenBy(person.owner)),
              )}
            </div>
          ) : (
            <p className="of-hint">{t("ui.otomeForge.shop.noFigurines")}</p>
          )}
        </fieldset>
      ) : null}
      <div id={`${id}-cost`} className="of-item-cost">
        <p className="of-cost">
          <Feather size={14} strokeWidth={2} aria-hidden="true" />
          <span>{t("ui.otomeForge.costumes.cost")}</span>
        </p>
        {images.connectionId ? (
          <CostHint images={1} note={paintsByItself ? undefined : t("ui.otomeForge.costumes.paintHeldNote")} />
        ) : null}
      </div>
      {/* Always there, so what it says while the purchase runs is read as it appears. */}
      <div className="of-live" role="status">
        {busy ? (
          <div className="of-planning">
            <Heart className="of-pulse" size={24} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t("ui.otomeForge.costumes.designingText")}</p>
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
