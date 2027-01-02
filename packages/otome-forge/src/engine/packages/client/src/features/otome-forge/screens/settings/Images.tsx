// Otome Hearth Settings → Images & videos: the story's image connection (or none: the game is fully playable without one), the
// backgrounds' and scene art's own connections (each the image connection unless chosen), its rating (above SFW needs
// the 18+ confirmation), its image style and image prompt style (the Engine profile), "Ask before painting",
// expressions and side character sprites, off by default, with what they cost, and whether a known
// side character's sprite prompt names them, on by default, and (#2712) "Use my backgrounds", off by default, which
// needs no image connection. #2923: under Explicit Heat with the Explicit rating only, the Explicit pictures connection
// (scene art's unless chosen) paints the pictures painted explicit (SH/content.ts paintsOnExplicitConnection); under any
// other setting it is not shown and what the story saved is kept.
// #3169: under the pictures, Animated scenes: the switch (it needs an image and a video connection), the video
// connection, their style, longest scene, End picture (#3218, on by default) and rating, and, under Explicit Heat with
// their own Explicit rating, the connection that makes the explicit ones.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAgeGate } from "../../components/AgeGateDialog";
import { CostHint } from "../../components/CostHint";
import { RetryNotice } from "../../components/RetryNotice";
import { useConnections, type ConnectionOption } from "../../hooks/use-engine-resources";
import { useSaveSettings, type SaveSettings } from "../../hooks/use-run";
import type { ImageSettings, RunView, VideoSettings } from "../../shared/api-types";
import {
  FILM_SECONDS_MAX,
  FILM_SECONDS_MIN,
  IMAGE_STYLE_MAX,
  defaultVideos,
  endPictureOn,
  explicitCgAllowed,
  explicitFilmAllowed,
} from "../../shared/content";
import { ImageControls } from "../setup/ConnectionsStep";
import { ImageRatingControl, type AgeGate } from "../setup/ContentStep";
import { wholeOf } from "../setup/draft";
import { ConnectionSelect, Section, Switch, TextField } from "../setup/parts";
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

/** #3169: the animated scenes' settings as the fields hold them. */
interface VideoForm {
  enabled: boolean;
  connectionId: string;
  /** "" for the video connection. */
  explicitConnectionId: string;
  rating: VideoSettings["rating"];
  /** As typed. */
  maxSeconds: string;
  style: string;
  endPicture: boolean;
}

const toVideoForm = (videos: VideoSettings = defaultVideos()): VideoForm => ({
  enabled: videos.enabled,
  connectionId: videos.connectionId ?? "",
  explicitConnectionId: videos.explicitConnectionId ?? "",
  rating: videos.rating,
  maxSeconds: String(videos.maxSeconds),
  style: videos.style ?? "",
  endPicture: endPictureOn({ videos }),
});

/** The seconds typed, or null while they are not a whole number the setting takes. */
const secondsOf = (text: string): number | null => {
  const seconds = wholeOf(text, FILM_SECONDS_MAX);
  return seconds !== null && seconds >= FILM_SECONDS_MIN ? seconds : null;
};

interface AnimatedScenesProps {
  value: VideoForm;
  onChange: (change: Partial<VideoForm>) => void;
  /** The pictures' connection as the form has it: each film is made from a painted picture. */
  imageConnection: boolean;
  /** Under Explicit Heat with the videos' Explicit rating. */
  explicit: boolean;
  connections: readonly ConnectionOption[];
  gate: AgeGate;
}

/** #3169: Animated scenes: the switch first, and, once it is on, what goes with it. */
function AnimatedScenes({ value, onChange, imageConnection, explicit, connections, gate }: AnimatedScenesProps) {
  const { t } = useTranslation();
  const missing = !imageConnection
    ? value.connectionId
      ? "ui.otomeForge.settings.filmsNeedImages"
      : "ui.otomeForge.settings.filmsNeedBoth"
    : value.connectionId
      ? null
      : "ui.otomeForge.settings.filmsNeedVideo";
  const on = value.enabled && !missing;
  const invalid = secondsOf(value.maxSeconds) === null;
  const range = { min: FILM_SECONDS_MIN, max: FILM_SECONDS_MAX };
  return (
    <Section title={t("ui.otomeForge.settings.films")}>
      <Switch
        label={t("ui.otomeForge.settings.filmsSwitch")}
        hint={
          <>
            {t(value.endPicture ? "ui.otomeForge.settings.filmsEndHint" : "ui.otomeForge.settings.filmsHint")}
            {missing ? <p className="of-film-missing">{t(missing)}</p> : null}
          </>
        }
        checked={on}
        disabled={!!missing}
        onChange={(enabled) => onChange({ enabled })}
      />
      <ConnectionSelect
        label={t("ui.otomeForge.settings.videoConnection")}
        hint={connections.length ? undefined : t("ui.otomeForge.settings.noVideoConnections")}
        value={value.connectionId}
        connections={connections}
        emptyLabel={t("ui.otomeForge.settings.noVideos")}
        onChange={(connectionId) => onChange({ connectionId })}
      />
      {on ? (
        <>
          <TextField
            label={t("ui.otomeForge.settings.videoStyle")}
            hint={t("ui.otomeForge.settings.videoStyleHint")}
            placeholder={t("ui.otomeForge.settings.videoStylePlaceholder")}
            value={value.style}
            max={IMAGE_STYLE_MAX}
            onChange={(style) => onChange({ style })}
          />
          <TextField
            label={t("ui.otomeForge.settings.filmSeconds")}
            type="number"
            min={FILM_SECONDS_MIN}
            max={FILM_SECONDS_MAX}
            value={value.maxSeconds}
            invalid={invalid}
            hint={t(
              invalid ? "ui.otomeForge.settings.filmSecondsInvalid" : "ui.otomeForge.settings.filmSecondsHint",
              range,
            )}
            onChange={(maxSeconds) => onChange({ maxSeconds })}
          />
          <Switch
            label={t("ui.otomeForge.settings.endPicture")}
            hint={t("ui.otomeForge.settings.endPictureHint")}
            checked={value.endPicture}
            onChange={(endPicture) => onChange({ endPicture })}
          />
          <ImageRatingControl videos rating={value.rating} gate={gate} onChange={(rating) => onChange({ rating })} />
          {explicit ? (
            <ConnectionSelect
              label={t("ui.otomeForge.settings.explicitVideoConnection")}
              hint={t("ui.otomeForge.settings.explicitVideoConnectionHint")}
              value={value.explicitConnectionId}
              connections={connections}
              emptyLabel={t("ui.otomeForge.settings.sameVideoConnection")}
              onChange={(explicitConnectionId) => onChange({ explicitConnectionId })}
            />
          ) : null}
        </>
      ) : null}
    </Section>
  );
}

function StoryImages({ run, settings }: { run: RunView; settings: SaveSettings }) {
  const { t } = useTranslation();
  const gate = useAgeGate();
  const connections = useConnections();
  const [form, setForm] = useState(() => toForm(run.world.images));
  const changed = JSON.stringify(form) !== JSON.stringify(toForm(run.world.images));
  const [videos, setVideos] = useState(() => toVideoForm(run.world.videos));
  const videosChanged = JSON.stringify(videos) !== JSON.stringify(toVideoForm(run.world.videos));
  // Without a picture or a video connection the switch reads off, and is saved so.
  const filmsOn = videos.enabled && !!videos.connectionId && !!form.connectionId;
  // Switched off, a number left half typed is out of sight and out of the way.
  const maxSeconds = secondsOf(videos.maxSeconds) ?? (filmsOn ? null : FILM_SECONDS_MAX);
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
      {connections.isLoading || (connections.isError && !connections.video.length) ? null : (
        <AnimatedScenes
          value={videos}
          onChange={(change) => setVideos((current) => ({ ...current, ...change }))}
          imageConnection={!!form.connectionId}
          explicit={explicitFilmAllowed({
            content: run.world.content,
            images: form,
            videos: { enabled: filmsOn, connectionId: videos.connectionId, rating: videos.rating },
          })}
          connections={connections.video}
          gate={gate}
        />
      )}
      <SaveBar
        changed={(changed || videosChanged) && maxSeconds !== null}
        busy={settings.busy}
        status={settings.status}
        onSave={() => {
          if (maxSeconds === null) return;
          // A story whose animated scenes were never touched keeps none stored.
          const films = { ...videos, enabled: filmsOn, connectionId: videos.connectionId || null, maxSeconds };
          const change = videosChanged || (run.world.videos?.enabled && !filmsOn);
          void settings.save({ images: form, ...(change ? { videos: films } : {}) }, t("ui.otomeForge.settings.saved"));
        }}
      />
      {gate.dialog}
    </>
  );
}

export function ImagesSettings({ run }: { run: RunView | null }) {
  const settings = useSaveSettings(run?.runKey ?? null);
  return (
    <div className="of-step-body">
      {run ? (
        <StoryImages
          key={storedKey(run.runKey, run.world.images, run.world.videos ?? null)}
          run={run}
          settings={settings}
        />
      ) : (
        <NoStory />
      )}
    </div>
  );
}
