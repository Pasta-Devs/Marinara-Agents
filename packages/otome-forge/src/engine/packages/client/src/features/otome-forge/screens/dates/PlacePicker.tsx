// Otome Hearth: Date Night's places. A radio group of cards, each in its scene's gradient (no image needed), plus
// "Let {name} choose". The planner adapts the place to the world and names it in the world's language. After them come
// the places the story has painted (world.places with ready art), each over its own picture: the date goes there
// under the name the story gave it. The Photo Shoot (#2087) offers only those (`storyOnly`). A date she plans (#2933)
// has no "Let {name} choose" (`partnerChoice` false).
// #3117: a story can have 400 places, so its places come newest first, the ones of one location behind one card
// (shared/places.ts placeLocations) that opens them in the list's place, and PAGE_SIZE cards at a time.
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Check,
  ChevronLeft,
  Coffee,
  FerrisWheel,
  Fish,
  Flower2,
  Lamp,
  Layers,
  MapPin,
  Sparkles,
  Sunset,
  Telescope,
  type LucideIcon,
} from "lucide-react";
import { readyUrl } from "../../lib/reader-state";
import type { WorldView } from "../../shared/api-types";
import {
  DATE_PLACES,
  DATE_PLACE_MOODS,
  PARTNER_CHOICE,
  PULLED_PLACE,
  STORY_PLACE,
  type DatePlace,
} from "../../shared/dates";
import { onePerRoom, placeLocations } from "../../shared/places";

export const PLACE_NAME_KEYS: Record<DatePlace, string> = {
  aquarium: "ui.otomeForge.dateNight.placeAquarium",
  rooftop: "ui.otomeForge.dateNight.placeRooftop",
  bookshop: "ui.otomeForge.dateNight.placeBookshop",
  "night-market": "ui.otomeForge.dateNight.placeNightMarket",
  observatory: "ui.otomeForge.dateNight.placeObservatory",
  seaside: "ui.otomeForge.dateNight.placeSeaside",
  cafe: "ui.otomeForge.dateNight.placeCafe",
  fairground: "ui.otomeForge.dateNight.placeFairground",
  [PARTNER_CHOICE]: "ui.otomeForge.dateNight.placePartnerChoice",
  [STORY_PLACE]: "ui.otomeForge.dateNight.placeStory",
  [PULLED_PLACE]: "ui.otomeForge.dateNight.placeStory",
};

const PLACE_TEXT_KEYS: Record<DatePlace, string> = {
  aquarium: "ui.otomeForge.dateNight.placeAquariumText",
  rooftop: "ui.otomeForge.dateNight.placeRooftopText",
  bookshop: "ui.otomeForge.dateNight.placeBookshopText",
  "night-market": "ui.otomeForge.dateNight.placeNightMarketText",
  observatory: "ui.otomeForge.dateNight.placeObservatoryText",
  seaside: "ui.otomeForge.dateNight.placeSeasideText",
  cafe: "ui.otomeForge.dateNight.placeCafeText",
  fairground: "ui.otomeForge.dateNight.placeFairgroundText",
  [PARTNER_CHOICE]: "ui.otomeForge.dateNight.placePartnerChoiceText",
  [STORY_PLACE]: "ui.otomeForge.dateNight.placeStoryText",
  [PULLED_PLACE]: "ui.otomeForge.dateNight.placeStoryText",
};

export const PLACE_ICONS: Record<DatePlace, LucideIcon> = {
  aquarium: Fish,
  rooftop: Flower2,
  bookshop: BookOpen,
  "night-market": Lamp,
  observatory: Telescope,
  seaside: Sunset,
  cafe: Coffee,
  fairground: FerrisWheel,
  [PARTNER_CHOICE]: Sparkles,
  [STORY_PLACE]: MapPin,
  [PULLED_PLACE]: MapPin,
};

/** What the player picked: one of the picker's places, or a painted place of the story (its key and name). */
export interface PlacePick {
  place: DatePlace;
  storyPlace?: { key: string; name: string };
}

interface PaintedPlace {
  key: string;
  name: string;
  url: string;
}

/** The story's painted places (world.places with ready art), the ones it found last first. */
export function paintedPlaces(world: Pick<WorldView, "places">): PaintedPlace[] {
  return Object.entries(world.places ?? {})
    .flatMap(([key, entry]) => {
      const url = readyUrl(entry?.art);
      return url && entry.name?.trim() ? [{ key, name: entry.name.trim(), url }] : [];
    })
    .reverse();
}

/** How many story cards show at first, and how many each Show more adds. */
const PAGE_SIZE = 40;

/** The focus name of the button that leaves a location. The slash keeps it apart from every story card's key. */
const BACK = "/back";

/**
 * The Engine's smaller copy of a picture (its CHAT_IMAGE_PREVIEW_WIDTH, a box the picture fits in). Its 320 one leaves
 * a portrait painting 183 pixels wide, which blurs on a phone's card.
 */
const previewOf = (url: string) => `${url}${url.includes("?") ? "&" : "?"}w=1024`;

interface PlacePickerProps {
  /** The love interest the date is with (names "Let {name} choose"). */
  partnerName: string;
  /** The story's world: its painted places (paintedPlaces) are offered after the picker's own. */
  world: Pick<WorldView, "places">;
  value: PlacePick | null;
  onChange: (pick: PlacePick) => void;
  /** Only the story's painted places: no built-in places, no "Let {name} choose" and no eyebrow (the Photo Shoot). */
  storyOnly?: boolean;
  /** The radio group's name for screen readers; Date Night's by default. */
  legend?: string;
  /** #2933: false leaves out "Let {name} choose" (a date she plans goes where she picks). */
  partnerChoice?: boolean;
}

export function PlacePicker({
  partnerName,
  world,
  value,
  onChange,
  storyOnly = false,
  legend,
  partnerChoice = true,
}: PlacePickerProps) {
  const { t } = useTranslation();
  const name = useId();
  const locationId = useId();
  // The open list keeps the places it opened with. One the story paints meanwhile would move the cards under the
  // player's finger, and could take the chosen or the focused one off the screen.
  // #3123: an older story can have one room under several spellings. A date or a Hangout shows it once, and the Photo
  // Shoot every picture of it.
  const [startKey] = useState(value?.storyPlace?.key);
  const [locations] = useState(() => {
    const painted = paintedPlaces(world);
    return placeLocations(storyOnly ? painted : onePerRoom(painted, (entry) => entry.key === startKey));
  });
  const [opened, setOpened] = useState<string | null>(null);
  // With a single location there is nothing to choose between, so its places show at once.
  const only = locations.length === 1 ? locations[0]! : null;
  const location = only ?? locations.find((entry) => entry.key === opened && entry.places.length > 1) ?? null;
  const cards = location
    ? location.places.map((entry) => ({ key: ` ${entry.key}`, name: entry.name, places: [entry] }))
    : locations;
  // How far each list has been opened with Show more, by location. A list starts far enough to show the place that was
  // chosen when the picker opened (a plan tried again).
  const [shown, setShown] = useState<ReadonlyMap<string, number>>(new Map());
  const list = location?.key ?? "";
  const startAt = cards.findIndex((card) => card.places.some((entry) => entry.key === startKey));
  const limit = shown.get(list) ?? (Math.floor(Math.max(startAt, 0) / PAGE_SIZE) + 1) * PAGE_SIZE;
  // The control a tap removed takes the focus with it: it goes to the one named here as soon as that is on screen.
  const focusNext = useRef<string | null>(null);
  const focusable = (key: string) => (node: HTMLElement | null) => {
    if (!node || focusNext.current !== key) return;
    focusNext.current = null;
    node.focus();
  };
  const chosenKey = value?.place === STORY_PLACE ? value.storyPlace?.key : undefined;

  const face = (
    place: DatePlace,
    checked: boolean,
    title: string,
    text: string,
    art?: string,
    Icon = PLACE_ICONS[place],
  ) => (
    <>
      <span className="of-mood" data-mood={DATE_PLACE_MOODS[place]} data-on="true" aria-hidden="true" />
      {art ? <img className="of-date-place-art" src={previewOf(art)} alt="" loading="lazy" decoding="async" /> : null}
      <span className="of-place-sheen" aria-hidden="true" />
      <span className="of-place-icon of-glass" aria-hidden="true">
        <Icon size={20} strokeWidth={1.7} />
      </span>
      <span className="of-place-name">{title}</span>
      <span className="of-place-text">{text}</span>
      {checked ? (
        <span className="of-place-check" aria-hidden="true">
          <Check size={14} strokeWidth={3} />
        </span>
      ) : null}
    </>
  );
  const card = (key: string, pick: PlacePick, checked: boolean, title: string, art?: string) => (
    <label
      key={key}
      className="of-date-place"
      data-place={pick.place}
      data-checked={checked}
      data-partner={pick.place === PARTNER_CHOICE}
    >
      <input
        type="radio"
        ref={focusable(key)}
        className="of-visually-hidden"
        name={name}
        value={key}
        checked={checked}
        onChange={() => onChange(pick)}
      />
      {face(pick.place, checked, title, t(PLACE_TEXT_KEYS[pick.place], { name: partnerName }), art)}
    </label>
  );
  const storyCard = ({ key, name: title, places }: (typeof cards)[number]) => {
    const [first] = places;
    const chosen = places.find((entry) => entry.key === chosenKey);
    if (places.length === 1) {
      return card(
        key,
        { place: STORY_PLACE, storyPlace: { key: first!.key, name: first!.name } },
        !!chosen,
        first!.name,
        first!.url,
      );
    }
    return (
      <button
        key={key}
        type="button"
        ref={focusable(key)}
        className="of-date-place"
        data-place={STORY_PLACE}
        data-checked={!!chosen}
        onClick={() => {
          focusNext.current = BACK;
          setOpened(key);
        }}
      >
        {face(
          STORY_PLACE,
          !!chosen,
          title,
          chosen
            ? t("ui.otomeForge.dateNight.placeChosen", { place: chosen.name })
            : t("ui.otomeForge.dateNight.placeCount", { count: places.length }),
          (chosen ?? first!).url,
          Layers,
        )}
      </button>
    );
  };

  return (
    <fieldset className="of-places">
      <legend className="of-visually-hidden">
        {legend ?? t("ui.otomeForge.dateNight.placeLegend", { name: partnerName })}
      </legend>
      {location && !only ? (
        <div className="of-places-head">
          <button
            type="button"
            ref={focusable(BACK)}
            className="of-button of-button--quiet of-glass"
            aria-describedby={locationId}
            onClick={() => {
              focusNext.current = location.key;
              setOpened(null);
            }}
          >
            <ChevronLeft className="of-back-icon" size={18} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.dateNight.placesAll")}
          </button>
          <p id={locationId} className="of-section-title">
            {location.name}
          </p>
        </div>
      ) : storyOnly ? null : (
        <>
          {DATE_PLACES.filter((place) => partnerChoice || place !== PARTNER_CHOICE).map((place) =>
            card(`/${place}`, { place }, value?.place === place, t(PLACE_NAME_KEYS[place], { name: partnerName })),
          )}
          {cards.length ? (
            <p className="of-eyebrow of-places-story" aria-hidden="true">
              {t("ui.otomeForge.dateNight.storyPlaces")}
            </p>
          ) : null}
        </>
      )}
      {cards.slice(0, limit).map(storyCard)}
      {cards.length > limit ? (
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-places-more"
          onClick={() => {
            focusNext.current = cards[limit]!.key;
            setShown(new Map(shown).set(list, limit + PAGE_SIZE));
          }}
        >
          {t("ui.otomeForge.dateNight.placesMore")}
        </button>
      ) : null}
    </fieldset>
  );
}
