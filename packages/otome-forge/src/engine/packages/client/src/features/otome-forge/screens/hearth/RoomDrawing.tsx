// ──────────────────────────────────────────────
// Otome Hearth: the drawn room (#2542). Her home as inline SVG, from the built-in shapes of what is placed: the room
// with images off, before its first paint, and whenever the painting no longer shows the room. Also a piece's swatch
// (the Shop's shelf, Decorate), and a piece's name in the player's language.
// ──────────────────────────────────────────────
// Every piece is drawn in its own two colours (SH/hearth.ts HomePiece.colors), in the Shop gifts' style: flat fills,
// the plush ink outline, a soft white shine. The room brings its own wall, baseboard and floor, so it reads the same in
// both looks whatever colours a piece has. A wallpaper is a pattern in its two colours; a furniture piece stands in
// its spot (SPOTS, one box each in the room's 400 × 500 view), scaled whole and set on the floor (a wall piece hangs
// centred). Everything here is decorative (aria-hidden): the screen that shows it lists what is placed in words.
// Nothing here asks the server for anything.
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PLUSH_INK } from "../../shared/claw";
import {
  DEFAULT_SHAPES,
  HEARTH_SPOTS,
  isFurnitureShape,
  isWallpaperPattern,
  type FurnitureShape,
  type HearthDesign,
  type HearthSpot,
  type HomePiece,
  type WallpaperPattern,
} from "../../shared/hearth";

const INK = PLUSH_INK;
const LINE = { stroke: INK, strokeWidth: 1.5, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const SHINE = { fill: "#fff", opacity: 0.32 } as const;

// ── Names: a starter piece's are the client's own (literal keys, so the locale validator sees each one) ──

const STARTER_TEXT: Record<string, { name: string; line: string }> = {
  "starter-wallpaper": {
    name: "ui.otomeForge.hearth.starterWallpaper",
    line: "ui.otomeForge.hearth.starterWallpaperLine",
  },
  "starter-sofa": { name: "ui.otomeForge.hearth.starterSofa", line: "ui.otomeForge.hearth.starterSofaLine" },
  "starter-table": { name: "ui.otomeForge.hearth.starterTable", line: "ui.otomeForge.hearth.starterTableLine" },
  "starter-lamp": { name: "ui.otomeForge.hearth.starterLamp", line: "ui.otomeForge.hearth.starterLampLine" },
};

export const SPOT_KEYS: Record<HearthSpot, string> = {
  wallLeft: "ui.otomeForge.hearth.spotWallLeft",
  wallRight: "ui.otomeForge.hearth.spotWallRight",
  tallLeft: "ui.otomeForge.hearth.spotTallLeft",
  tallRight: "ui.otomeForge.hearth.spotTallRight",
  seat: "ui.otomeForge.hearth.spotSeat",
  surface: "ui.otomeForge.hearth.spotSurface",
  floor: "ui.otomeForge.hearth.spotFloor",
};

/** A piece's name and line as the player reads them: a starter piece's in their language, a banner's as written. */
export function usePieceText() {
  const { t } = useTranslation();
  return (piece: Pick<HomePiece, "id" | "name" | "line">) => {
    const starter = STARTER_TEXT[piece.id];
    return starter ? { name: t(starter.name), line: t(starter.line) } : { name: piece.name, line: piece.line };
  };
}

// ── Wallpapers ──

const STAR = Array.from({ length: 10 }, (_, index) => {
  const radius = index % 2 ? 4.4 : 10.5;
  const angle = (Math.PI / 5) * index - Math.PI / 2;
  return `${(20 + radius * Math.cos(angle)).toFixed(2)},${(20 + radius * Math.sin(angle)).toFixed(2)}`;
}).join(" ");
const PETALS = Array.from({ length: 5 }, (_, index) => {
  const angle = ((Math.PI * 2) / 5) * index - Math.PI / 2;
  return [20 + 6.4 * Math.cos(angle), 20 + 6.4 * Math.sin(angle)] as const;
});

/** One 40 × 40 tile of a pattern, in the wallpaper's second colour over its first. */
function tileOf(pattern: Exclude<WallpaperPattern, "plain">, accent: string): ReactNode {
  switch (pattern) {
    case "stripes":
      return <rect width={20} height={40} fill={accent} />;
    case "dots":
      return (
        <g fill={accent}>
          <circle cx={10} cy={10} r={5} />
          <circle cx={30} cy={30} r={5} />
        </g>
      );
    case "checks":
      return (
        <g fill={accent}>
          <rect width={20} height={20} />
          <rect x={20} y={20} width={20} height={20} />
        </g>
      );
    case "diamonds":
      return <polygon points="20,3 37,20 20,37 3,20" fill={accent} />;
    case "florals":
      return (
        <g fill={accent}>
          {PETALS.map(([cx, cy]) => (
            <circle key={`${cx}`} cx={cx} cy={cy} r={4.6} />
          ))}
          <circle cx={20} cy={20} r={3} fill="#fff" opacity={0.75} />
        </g>
      );
    case "stars":
      return <polygon points={STAR} fill={accent} />;
    case "waves":
      return (
        <g fill="none" stroke={accent} strokeWidth={4} strokeLinecap="round">
          <path d="M-2 12 Q8 2 18 12 T38 12 T58 12" />
          <path d="M-2 32 Q8 22 18 32 T38 32 T58 32" />
        </g>
      );
  }
}

/** A wallpaper as a paint server named `id`: plain is its two colours shading into each other, any other a pattern. */
function WallpaperPaint({
  id,
  pattern,
  colors: [base, accent],
  tile,
}: {
  id: string;
  pattern: WallpaperPattern;
  colors: readonly [string, string];
  tile: number;
}) {
  if (pattern === "plain") {
    return (
      <linearGradient id={id} x1={0} y1={0} x2={0} y2={1}>
        <stop offset="0" stopColor={base} />
        <stop offset="1" stopColor={accent} />
      </linearGradient>
    );
  }
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={tile} height={tile} viewBox="0 0 40 40">
      <rect width={40} height={40} fill={base} />
      {tileOf(pattern, accent)}
    </pattern>
  );
}

const patternOf = (piece: Pick<HomePiece, "shape"> | undefined): WallpaperPattern =>
  piece && isWallpaperPattern(piece.shape) ? piece.shape : (DEFAULT_SHAPES.wallpaper as WallpaperPattern);
const shapeOf = (piece: Pick<HomePiece, "shape">): FurnitureShape =>
  isFurnitureShape(piece.shape) ? piece.shape : (DEFAULT_SHAPES.furniture as FurnitureShape);

// ── Furniture: each shape in a box of its own size, its feet on the box's floor ──

const SHAPE_BOX: Record<FurnitureShape, readonly [width: number, height: number]> = {
  sofa: [120, 80],
  armchair: [80, 80],
  bed: [130, 80],
  table: [100, 60],
  desk: [110, 70],
  bookshelf: [60, 120],
  cabinet: [70, 110],
  lamp: [44, 120],
  plant: [56, 110],
  rug: [140, 50],
  mirror: [50, 80],
  picture: [70, 60],
};

/** The books on one shelf of the bookshelf: [x, width, height], standing on the shelf's floor. */
const BOOKS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [
    [12, 5, 16],
    [18, 6, 18],
    [25, 4, 14],
    [38, 8, 12],
  ],
  [
    [13, 7, 17],
    [21, 5, 15],
    [34, 5, 18],
    [40, 6, 16],
  ],
  [
    [12, 6, 15],
    [19, 4, 18],
    [24, 6, 16],
    [41, 6, 13],
  ],
  [
    [14, 8, 13],
    [30, 5, 17],
    [36, 5, 18],
    [42, 5, 15],
  ],
];

function FurnitureArt({ shape, colors: [main, second] }: { shape: FurnitureShape; colors: readonly [string, string] }) {
  switch (shape) {
    case "sofa":
      return (
        <g>
          <path d="M18 70 v8 M102 70 v8" fill="none" {...LINE} strokeWidth={4} />
          <rect x={12} y={8} width={96} height={48} rx={14} fill={main} {...LINE} />
          <rect x={16} y={40} width={88} height={26} rx={8} fill={second} {...LINE} />
          <path d="M60 41 v24" fill="none" {...LINE} opacity={0.5} />
          <rect x={2} y={28} width={20} height={44} rx={10} fill={main} {...LINE} />
          <rect x={98} y={28} width={20} height={44} rx={10} fill={main} {...LINE} />
          <ellipse cx={42} cy={20} rx={15} ry={4} {...SHINE} />
        </g>
      );
    case "armchair":
      return (
        <g>
          <path d="M16 70 v8 M64 70 v8" fill="none" {...LINE} strokeWidth={4} />
          <rect x={13} y={4} width={54} height={52} rx={17} fill={main} {...LINE} />
          <rect x={16} y={40} width={48} height={26} rx={8} fill={second} {...LINE} />
          <rect x={2} y={30} width={18} height={42} rx={9} fill={main} {...LINE} />
          <rect x={60} y={30} width={18} height={42} rx={9} fill={main} {...LINE} />
          <ellipse cx={34} cy={16} rx={10} ry={3.5} {...SHINE} />
        </g>
      );
    case "bed":
      return (
        <g>
          <path d="M11 70 v8 M121 70 v8" fill="none" {...LINE} strokeWidth={4} />
          <rect x={4} y={6} width={14} height={66} rx={5} fill={second} {...LINE} />
          <rect x={117} y={34} width={9} height={38} rx={3} fill={second} {...LINE} />
          <rect x={14} y={40} width={106} height={28} rx={8} fill={main} {...LINE} />
          <rect x={22} y={27} width={32} height={17} rx={8} fill="#fff" {...LINE} />
          <path d="M60 40 H112 Q120 40 120 48 V60 Q120 68 112 68 H60 Z" fill={second} {...LINE} />
          <ellipse cx={86} cy={47} rx={18} ry={3} {...SHINE} />
        </g>
      );
    case "table":
      return (
        <g>
          <rect x={14} y={14} width={9} height={45} rx={2} fill={second} {...LINE} />
          <rect x={77} y={14} width={9} height={45} rx={2} fill={second} {...LINE} />
          <rect x={4} y={5} width={92} height={11} rx={4} fill={main} {...LINE} />
          <path d="M14 9 H52" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" opacity={0.4} />
        </g>
      );
    case "desk":
      return (
        <g>
          <rect x={8} y={16} width={8} height={53} rx={2} fill={second} {...LINE} />
          <rect x={68} y={16} width={36} height={50} rx={3} fill={second} {...LINE} />
          <path d="M68 33 h36 M68 49 h36" fill="none" {...LINE} opacity={0.6} />
          <g fill={INK}>
            <circle cx={86} cy={25} r={1.9} />
            <circle cx={86} cy={41} r={1.9} />
            <circle cx={86} cy={57.5} r={1.9} />
          </g>
          <path d="M72 66 v3 M100 66 v3" fill="none" {...LINE} strokeWidth={3} />
          <rect x={2} y={7} width={106} height={11} rx={3} fill={main} {...LINE} />
          <path d="M12 11 H56" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" opacity={0.4} />
        </g>
      );
    case "bookshelf":
      return (
        <g>
          <rect x={4} y={4} width={52} height={114} rx={4} fill={main} {...LINE} />
          {BOOKS.map((row, shelf) => {
            const floor = 31 + shelf * 27;
            return (
              <g key={floor}>
                <rect x={10} y={floor - 21} width={40} height={21} rx={2} fill={INK} opacity={0.3} />
                {row.map(([x, width, height], index) => (
                  <rect
                    key={x}
                    x={x}
                    y={floor - height}
                    width={width}
                    height={height}
                    rx={1}
                    fill={index % 2 ? "#fff" : second}
                    opacity={index % 2 ? 0.8 : 1}
                    stroke={INK}
                    strokeWidth={1}
                  />
                ))}
              </g>
            );
          })}
        </g>
      );
    case "cabinet":
      return (
        <g>
          <path d="M13 103 v6 M57 103 v6" fill="none" {...LINE} strokeWidth={4} />
          <rect x={6} y={14} width={58} height={90} rx={5} fill={main} {...LINE} />
          <path d="M35 18 v84" fill="none" {...LINE} opacity={0.6} />
          <rect x={11} y={24} width={19} height={72} rx={3} fill="none" {...LINE} opacity={0.45} />
          <rect x={40} y={24} width={19} height={72} rx={3} fill="none" {...LINE} opacity={0.45} />
          <circle cx={31} cy={60} r={2.3} fill={second} stroke={INK} strokeWidth={1} />
          <circle cx={39} cy={60} r={2.3} fill={second} stroke={INK} strokeWidth={1} />
          <rect x={2} y={7} width={66} height={10} rx={3} fill={second} {...LINE} />
        </g>
      );
    case "lamp":
      return (
        <g>
          <rect x={20.5} y={32} width={3} height={80} fill={second} {...LINE} />
          <ellipse cx={22} cy={113.5} rx={14} ry={4.5} fill={second} {...LINE} />
          <path d="M8 34 L15 6 H29 L36 34 Z" fill={main} {...LINE} />
          <path d="M17 12 L14 28" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" opacity={0.45} />
        </g>
      );
    case "plant":
      return (
        <g>
          <path d="M28 74 C8 62 4 34 13 14 C26 28 31 52 28 74 Z" fill={main} {...LINE} />
          <path d="M28 74 C48 62 52 34 43 14 C30 28 25 52 28 74 Z" fill={main} {...LINE} />
          <path d="M28 74 C19 52 21 22 28 4 C35 22 37 52 28 74 Z" fill={main} {...LINE} />
          <path d="M28 70 V20" fill="none" {...LINE} opacity={0.35} />
          <path d="M15 76 H41 L37 107 H19 Z" fill={second} {...LINE} />
          <rect x={12} y={69} width={32} height={9} rx={3} fill={second} {...LINE} />
          <path d="M19 84 v16" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" opacity={0.35} />
        </g>
      );
    case "rug":
      return (
        <g>
          <ellipse cx={70} cy={25} rx={68} ry={23} fill={main} {...LINE} />
          <ellipse cx={70} cy={25} rx={55} ry={16.5} fill="none" stroke={second} strokeWidth={3.2} />
          <ellipse cx={70} cy={25} rx={34} ry={9} fill={second} opacity={0.75} />
        </g>
      );
    case "mirror":
      return (
        <g>
          <ellipse cx={25} cy={40} rx={22} ry={37} fill={second} {...LINE} />
          <ellipse cx={25} cy={40} rx={16.5} ry={31} fill={main} {...LINE} />
          <path
            d="M15 34 L27 17 M19 44 L24 37"
            fill="none"
            stroke="#fff"
            strokeWidth={3}
            strokeLinecap="round"
            opacity={0.55}
          />
        </g>
      );
    case "picture":
      return (
        <g>
          <rect x={3} y={3} width={64} height={54} rx={3} fill={second} {...LINE} />
          <rect x={10} y={10} width={50} height={40} fill={main} {...LINE} />
          <path d="M11 49 L26 30 L35 41 L45 26 L59 49 Z" fill={second} opacity={0.75} />
          <circle cx={48} cy={19} r={4.2} {...SHINE} opacity={0.75} />
        </g>
      );
  }
}

// ── The room ──

/**
 * Each spot's box in the room's 400 × 500 view: [x, y, width, height]. A piece is scaled whole into it. A corner's
 * box starts where the wall's ends (y 180), so the tallest corner piece, the lamp, stands under what hangs above it.
 */
const SPOTS: Record<HearthSpot, readonly [number, number, number, number]> = {
  wallLeft: [38, 56, 112, 124],
  wallRight: [250, 56, 112, 124],
  tallLeft: [4, 180, 96, 192],
  tallRight: [300, 180, 96, 192],
  seat: [95, 232, 210, 150],
  surface: [130, 374, 140, 84],
  floor: [50, 392, 300, 98],
};
/** Back to front: the rug lies under everything, the table stands before the seat. */
const DRAW_ORDER: readonly HearthSpot[] = [
  "floor",
  "wallLeft",
  "wallRight",
  "tallLeft",
  "tallRight",
  "seat",
  "surface",
];
const HANGS: ReadonlySet<HearthSpot> = new Set<HearthSpot>(["wallLeft", "wallRight", "floor"]);
const WALL_HEIGHT = 330;
const FLOOR = "#b98d62";
const BASEBOARD = "#f6efe6";

interface RoomDrawingProps {
  design: HearthDesign;
  /** The pieces the design may name (the ones she owns); one it names and they lack is simply not drawn. */
  pieces: readonly HomePiece[];
  className?: string;
}

/** Her room as it is decorated (see the header). It fills its box, cropped rather than stretched. */
export function RoomDrawing({ design, pieces, className }: RoomDrawingProps) {
  // React's ids hold colons, which a url(#…) reference does not take everywhere.
  const id = useId().replace(/:/g, "");
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const wallpaper = byId.get(design.wallpaper);
  return (
    <svg
      className={className}
      viewBox="0 0 400 500"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <WallpaperPaint
          id={`${id}-wall`}
          pattern={patternOf(wallpaper)}
          colors={wallpaper?.colors ?? ["#f1e7d6", "#e2d3ba"]}
          tile={44}
        />
        <linearGradient id={`${id}-light`} x1={0} y1={0} x2={1} y2={1}>
          <stop offset="0" stopColor="#fff" stopOpacity={0.2} />
          <stop offset="0.55" stopColor="#fff" stopOpacity={0} />
          <stop offset="1" stopColor={INK} stopOpacity={0.16} />
        </linearGradient>
      </defs>
      <rect width={400} height={WALL_HEIGHT} fill={`url(#${id}-wall)`} />
      <rect width={400} height={WALL_HEIGHT} fill={`url(#${id}-light)`} />
      <rect y={WALL_HEIGHT} width={400} height={500 - WALL_HEIGHT} fill={FLOOR} />
      <path
        d="M0 376 H400 M0 426 H400 M0 478 H400 M70 344 V376 M210 344 V376 M330 344 V376 M140 376 V426 M290 376 V426 M40 426 V478 M230 426 V478 M360 426 V478"
        fill="none"
        stroke={INK}
        strokeWidth={1.2}
        opacity={0.2}
      />
      <rect x={-2} y={WALL_HEIGHT - 12} width={404} height={14} fill={BASEBOARD} {...LINE} />
      {DRAW_ORDER.map((spot) => {
        const piece = byId.get(design.placed[spot] ?? "");
        if (!piece || piece.kind !== "furniture") return null;
        const shape = shapeOf(piece);
        const [x, y, width, height] = SPOTS[spot];
        const [boxWidth, boxHeight] = SHAPE_BOX[shape];
        const hangs = HANGS.has(spot);
        return (
          <g key={spot}>
            {hangs ? null : (
              <ellipse cx={x + width / 2} cy={y + height - 1} rx={width * 0.42} ry={6} fill={INK} opacity={0.2} />
            )}
            <svg
              x={x}
              y={y}
              width={width}
              height={height}
              viewBox={`0 0 ${boxWidth} ${boxHeight}`}
              preserveAspectRatio={hangs ? "xMidYMid meet" : "xMidYMax meet"}
              overflow="visible"
            >
              <FurnitureArt shape={shape} colors={piece.colors} />
            </svg>
          </g>
        );
      })}
    </svg>
  );
}

/** A piece on its own, for a shelf or a list: a furniture piece's shape, or a square of a wallpaper. */
export function PieceSwatch({
  piece,
  className,
}: {
  piece: Pick<HomePiece, "kind" | "shape" | "colors">;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (piece.kind === "wallpaper") {
    return (
      <svg className={className} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <defs>
          <WallpaperPaint id={`${id}-swatch`} pattern={patternOf(piece)} colors={piece.colors} tile={20} />
        </defs>
        <rect x={5} y={5} width={54} height={54} rx={9} fill={`url(#${id}-swatch)`} {...LINE} />
        <path d="M13 13 H30" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.4} />
      </svg>
    );
  }
  const shape = shapeOf(piece);
  const [width, height] = SHAPE_BOX[shape];
  return (
    <svg
      className={className}
      viewBox={`-2 -2 ${width + 4} ${height + 4}`}
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      focusable="false"
    >
      <FurnitureArt shape={shape} colors={piece.colors} />
    </svg>
  );
}

/** What is placed, in the order the room is told: each spot that holds a piece, with that piece. */
export function placedPieces(design: HearthDesign, pieces: readonly HomePiece[]) {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  return HEARTH_SPOTS.flatMap((spot) => {
    const piece = byId.get(design.placed[spot] ?? "");
    return piece ? [{ spot, piece }] : [];
  });
}
