// Otome Hearth Settings → Images: the story's image connection (or none: the game is fully playable without one), the
// backgrounds' and scene art's own connections (each the image connection unless chosen), its rating (above SFW needs
// the 18+ confirmation), its image style and image prompt style (the Engine profile), "Ask before painting",
// expressions and side character sprites, off by default, with what they cost, and whether a known
// side character's sprite prompt names them, on by default, and (#2712) "Use my backgrounds", off by default, which
// needs no image connection. #2923: under Explicit Heat with the Explicit rating only, the Explicit pictures connection
// (scene art's unless chosen) paints the pictures painted explicit (SH/content.ts paintsOnExplicitConnection); under any
// other setting it is not shown and what the story saved is kept.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAgeGate } from "../../components/AgeGateDialog";
import { CostHint } from "../../components/CostHint";
import { RetryNotice } from "../../components/RetryNotice";
import { useConnections } from "../../hooks/use-engine-resources";
import { useSaveSettings, type SaveSettings } from "../../hooks/use-run";
import type { ImageSettings, RunView } from "../../shared/api-types";
import { explicitCgAllowed } from "../../shared/content";
import { ImageControls } from "../setup/ConnectionsStep";
import { ImageRatingControl } from "../setup/ContentStep";
import { ConnectionSelect, Section, Switch } from "../setup/parts";
import { NoStory, SaveBar, storedKey } from "./ContentSettings";

type ImageForm = Pick<ImageSettings, "connectionId" | "rating" | "ask" | "expressions"> & {
  style: string;
  styleProfileId: string;
  sideSprites: boolean;
  nameKnownCharacters: boolean;
  library: boolean;
  /** "" for the image connection. */
  backgroundConnectionId: string;
  sceneConnectionId: string;
  /** "" for scene art's. */
  explicitConnectionId: string;
};

const toForm = ({
  connectionId,
  rating,
  ask,
  expressions,
  style,
  styleProfileId,
  sideSprites,
  nameKnownCharacters,
  library,
  backgroundConnectionId,
  sceneConnectionId,
  explicitConnectionId,
}: ImageSettings): ImageForm => ({
  connectionId,
  rating,
  ask,
  expressions,
  style: style ?? "",
  styleProfileId: styleProfileId ?? "",
  sideSprites: sideSprites === true,
  nameKnownCharacters: nameKnownCharacters !== false,
  library: library === true,
  backgroundConnectionId: backgroundConnectionId ?? "",
  sceneConnectionId: sceneConnectionId ?? "",
  explicitConnectionId: explicitConnectionId ?? "",
});

function StoryImages({ run, settings }: { run: RunView; settings: SaveSettings }) {
  const { t } = useTranslation();
  const gate = useAgeGate();
  const connections = useConnections();
  const [form, setForm] = useState(() => toForm(run.world.images));
  const changed = JSON.stringify(form) !== JSON.stringify(toForm(run.world.images));
  return (
    <>
      <Section title={t("ui.otomeForge.setup.imageConnections")}>
        {connections.isLoading ? (
          <p className="of-hint" role="status">
            {t("ui.otomeForge.setup.loadingConnections")}
          </p>
        ) : connections.isError && connections.image.length === 0 ? (
          <RetryNotice
            message={t("ui.otomeForge.setup.connectionsFailed")}
            onRetry={() => void connections.refetch()}
            retrying={connections.retrying}
          />
        ) : (
          <ImageControls
            value={form}
            connections={connections.image}
            lis={run.lis.length}
            onChange={(value) => setForm((current) => ({ ...current, ...value }))}
          />
        )}
        {form.connectionId && connections.image.length ? (
          <>
            <ConnectionSelect
              label={t("ui.otomeForge.settings.backgroundConnection")}
              hint={t("ui.otomeForge.settings.backgroundConnectionHint")}
              value={form.backgroundConnectionId}
              connections={connections.image}
              emptyLabel={t("ui.otomeForge.settings.sameImageConnection")}
              onChange={(backgroundConnectionId) => setForm((current) => ({ ...current, backgroundConnectionId }))}
            />
            <ConnectionSelect
              label={t("ui.otomeForge.settings.sceneConnection")}
              hint={t("ui.otomeForge.settings.sceneConnectionHint")}
              value={form.sceneConnectionId}
              connections={connections.image}
              emptyLabel={t("ui.otomeForge.settings.sameImageConnection")}
              onChange={(sceneConnectionId) => setForm((current) => ({ ...current, sceneConnectionId }))}
            />
            {explicitCgAllowed({ content: run.world.content, images: form }) ? (
              <ConnectionSelect
                label={t("ui.otomeForge.settings.explicitConnection")}
                hint={t("ui.otomeForge.settings.explicitConnectionHint")}
                value={form.explicitConnectionId}
                connections={connections.image}
                emptyLabel={t("ui.otomeForge.settings.sameSceneConnection")}
                onChange={(explicitConnectionId) => setForm((current) => ({ ...current, explicitConnectionId }))}
              />
            ) : null}
          </>
        ) : null}
        {form.connectionId ? (
          <Switch
            label={t("ui.otomeForge.settings.sideSprites")}
            hint={
              <>
                {t("ui.otomeForge.settings.sideSpritesHint")}
                <CostHint images={1} note={t("ui.otomeForge.settings.sideSpritesCostNote")} />
              </>
            }
            checked={form.sideSprites}
            onChange={(sideSprites) => setForm((current) => ({ ...current, sideSprites }))}
          />
        ) : null}
        {form.connectionId && form.sideSprites ? (
          <Switch
            label={t("ui.otomeForge.settings.nameKnownCharacters")}
            hint={t("ui.otomeForge.settings.nameKnownCharactersHint")}
            checked={form.nameKnownCharacters}
            onChange={(nameKnownCharacters) => setForm((current) => ({ ...current, nameKnownCharacters }))}
          />
        ) : null}
        <Switch
          label={t("ui.otomeForge.settings.libraryBackgrounds")}
          hint={t("ui.otomeForge.settings.libraryBackgroundsHint")}
          checked={form.library}
          onChange={(library) => setForm((current) => ({ ...current, library }))}
        />
      </Section>
      <ImageRatingControl
        rating={form.rating}
        gate={gate}
        onChange={(rating) => setForm((current) => ({ ...current, rating }))}
      />
      <p className="of-hint">{t("ui.otomeForge.settings.imagesGallery")}</p>
      <p className="of-hint">{t("ui.otomeForge.images.paintLater")}</p>
      <SaveBar
        changed={changed}
        busy={settings.busy}
        status={settings.status}
        onSave={() => void settings.save({ images: form }, t("ui.otomeForge.settings.saved"))}
      />
      {gate.dialog}
    </>
  );
}

export function ImagesSettings({ run }: { run: RunView | null }) {
  const settings = useSaveSettings(run?.runKey ?? null);
  return (
    <div className="of-step-body">
      {run ? <StoryImages key={storedKey(run.runKey, run.world.images)} run={run} settings={settings} /> : <NoStory />}
    </div>
  );
}
