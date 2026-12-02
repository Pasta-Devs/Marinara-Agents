// ──────────────────────────────────────────────
// Otome Hearth: the Shop's costumes, drawn by hand in SVG (#2583), and every costume's name
// ──────────────────────────────────────────────
// The four costumes the Shop sells (SH/costumes.ts), in the gifts' style (C/components/GiftArt.tsx): a 64 × 64 box,
// flat fills, the plush ink outline and a soft white shine. A maid costume with its apron and headband, a latex bunny
// suit with its ears, collar, cuffs and tail, a striped swimsuit under a sun, and a laced kink suit on a harness under
// a studded collar. Each is the garment alone, since it is bought for anyone, and decorative: its name is the parent's
// to say. Underwear is never sold, so it has a name (the Wardrobe names a costume whose look is not written yet) and
// no drawing.
import { PLUSH_INK } from "../shared/claw";
import type { CostumeId, ShopCostumeId } from "../shared/costumes";

/** Each costume's name (literal keys, so the locale validator sees them). */
export const COSTUME_NAME_KEYS: Record<CostumeId, string> = {
  maid: "ui.otomeForge.costumes.maid",
  bunny: "ui.otomeForge.costumes.bunny",
  swimsuit: "ui.otomeForge.costumes.swimsuit",
  kink: "ui.otomeForge.costumes.kink",
  underwear: "ui.otomeForge.costumes.underwear",
};

const INK = PLUSH_INK;
const LINE = { stroke: INK, strokeWidth: 1.5, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const THIN = { stroke: INK, strokeWidth: 1.2, strokeLinejoin: "round" } as const;
const PLUM = "#4b3b63";
const ROSE = "#e0668b";
const WINE = "#b23a5e";
const GOLD = "#f1d18c";
/** A strapless bodysuit: the bunny suit's and the kink suit's. */
const BODYSUIT =
  "M21.5 33 C25 29.6 29 30 32 33.4 C35 30 39 29.6 42.5 33 L43.6 44 C43.6 49 39.6 52.4 36.4 59 L27.6 59 C24.4 52.4 20.4 49 20.4 44 Z";
const HEADBAND = "M21 24 C25 18.6 39 18.6 43 24";
const HARNESS = "M32 21.6 V32 M32 23.6 L22.4 32 M32 23.6 L41.6 32";

function CostumeShape({ costume }: { costume: ShopCostumeId }) {
  switch (costume) {
    case "maid":
      return (
        <g>
          <path
            d="M21 14 C21 9.5 25 8.5 26.6 10.6 C28 7 32 6.4 32 9.6 C32 6.4 36 7 37.4 10.6 C39 8.5 43 9.5 43 14 Z"
            fill="#fff"
            {...LINE}
          />
          <path d="M22 14 H42" stroke={PLUM} strokeWidth={2.4} strokeLinecap="round" />
          <circle cx={21.5} cy={23} r={4.6} fill={PLUM} {...LINE} />
          <circle cx={42.5} cy={23} r={4.6} fill={PLUM} {...LINE} />
          <path d="M25 19 L39 19 L41 31 L52 53 C44 57 20 57 12 53 L23 31 Z" fill={PLUM} {...LINE} />
          <path
            d="M12 53 C20 57 44 57 52 53 l-1.6 4.4 q-3.2 2.6 -5.6 -0.6 q-2.6 3.4 -6 0.6 q-3.2 3.2 -6.8 0.4 q-3.6 2.8 -6.8 -0.4 q-3.4 2.8 -6 -0.6 q-2.4 3.2 -5.6 0.6 Z"
            fill="#fff"
            {...LINE}
          />
          <path d="M28 20 h8 v11 h-8 Z" fill="#fff" {...THIN} />
          <path d="M24.4 31 h15.2 l4.4 17 c-7.6 3.4 -16.4 3.4 -24 0 Z" fill="#fff" {...THIN} />
          <path d="M23 31 H41" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />
          <path d="M32 19.6 l-5 -2.8 v5.6 Z M32 19.6 l5 -2.8 v5.6 Z" fill={ROSE} {...THIN} />
          <circle cx={32} cy={19.6} r={1.7} fill={GOLD} stroke={INK} strokeWidth={1} />
          <ellipse cx={18.5} cy={45} rx={2} ry={5} fill="#fff" opacity={0.3} transform="rotate(24 18.5 45)" />
        </g>
      );
    case "bunny":
      return (
        <g>
          <path d="M25 20 C19 12 19.5 3.5 23.5 3.5 C27.5 3.5 29.5 12 29 20 Z" fill={ROSE} {...LINE} />
          <path d="M25.6 17 C22.6 12 22.6 7.4 24 7.4 C25.6 7.4 26.8 12 26.6 17 Z" fill="#f7d6e0" />
          <path d="M35 20 C34.5 12 36.5 3.5 40.5 3.5 C44.5 3.5 45 12 39 20 Z" fill={ROSE} {...LINE} />
          <path d="M37.4 17 C37.2 12 38.4 7.4 40 7.4 C41.4 7.4 41.4 12 38.4 17 Z" fill="#f7d6e0" />
          <path d={HEADBAND} fill="none" stroke={INK} strokeWidth={4.4} strokeLinecap="round" />
          <path d={HEADBAND} fill="none" stroke={WINE} strokeWidth={2} strokeLinecap="round" />
          <circle cx={46.5} cy={47} r={5.2} fill="#fff" {...LINE} />
          <path d={BODYSUIT} fill={ROSE} {...LINE} />
          <path
            d="M24.4 35.4 C23.6 39 23.8 43 25.2 47"
            fill="none"
            stroke="#fff"
            strokeWidth={2.2}
            strokeLinecap="round"
            opacity={0.55}
          />
          <circle cx={27.4} cy={34} r={1.1} fill="#fff" opacity={0.7} />
          <rect x={25.5} y={25.6} width={13} height={3.6} rx={1.4} fill="#fff" {...LINE} />
          <path d="M32 27.4 l-3.8 -2.2 v4.4 Z M32 27.4 l3.8 -2.2 v4.4 Z" fill={WINE} {...THIN} />
          <circle cx={32} cy={27.4} r={1.3} fill={GOLD} stroke={INK} strokeWidth={1} />
          <rect x={9.5} y={38} width={7.5} height={5} rx={1.6} fill="#fff" {...LINE} />
          <circle cx={13.2} cy={40.5} r={1} fill="#e7b93e" />
          <rect x={47} y={33} width={7.5} height={5} rx={1.6} fill="#fff" {...LINE} />
          <circle cx={50.8} cy={35.5} r={1} fill="#e7b93e" />
        </g>
      );
    case "swimsuit":
      return (
        <g>
          <circle cx={50} cy={13} r={5.4} fill="#f1c95a" {...LINE} />
          <path
            d="M50 4.2 v1.8 M57 6 l-1.3 1.3 M58.8 13 h-1.8 M43 6 l1.3 1.3 M57 20 l-1.3 -1.3"
            fill="none"
            stroke="#e7b93e"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <path
            d="M23 7 L23 17 C23 21 20 23 20 27 L20 43 C20 48.6 25 52 28 58 L36 58 C39 52 44 48.6 44 43 L44 27 C44 23 41 21 41 17 L41 7 L37.4 7 L37.4 15.6 C37.4 21 26.6 21 26.6 15.6 L26.6 7 Z"
            fill="#6cc7d6"
            {...LINE}
          />
          <path d="M20.8 32 H43.2 M20.8 39 H43.2" fill="none" stroke="#fff" strokeWidth={3} opacity={0.9} />
          <path
            d="M22.4 47.4 C26 50 38 50 41.6 47.4"
            fill="none"
            stroke="#3f9fb0"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
          <path
            d="M32 23.4 l-3.4 -1.9 v3.8 Z M32 23.4 l3.4 -1.9 v3.8 Z"
            fill="#f28baa"
            stroke={INK}
            strokeWidth={1}
            strokeLinejoin="round"
          />
          <ellipse cx={24} cy={28} rx={1.4} ry={2.4} fill="#fff" opacity={0.45} />
          <path d="M11 44 l1 2.6 2.6 1 -2.6 1 -1 2.6 -1 -2.6 -2.6 -1 2.6 -1 Z" fill="#fff" opacity={0.8} />
        </g>
      );
    case "kink":
      return (
        <g>
          <path d={HARNESS} fill="none" stroke={INK} strokeWidth={4.2} strokeLinecap="round" />
          <path d={HARNESS} fill="none" stroke={WINE} strokeWidth={2} strokeLinecap="round" />
          <rect x={21.5} y={8} width={21} height={7.4} rx={2.4} fill={WINE} {...LINE} />
          <circle cx={26.2} cy={11.7} r={1.2} fill={GOLD} />
          <circle cx={37.8} cy={11.7} r={1.2} fill={GOLD} />
          <rect x={30} y={9.4} width={4} height={4.6} rx={0.8} fill={GOLD} stroke={INK} strokeWidth={1} />
          <circle cx={32} cy={19} r={3} fill="none" stroke={INK} strokeWidth={3.6} />
          <circle cx={32} cy={19} r={3} fill="none" stroke={GOLD} strokeWidth={1.6} />
          <path d={BODYSUIT} fill={PLUM} {...LINE} />
          <path
            d="M28.6 36.6 L35.4 40 M35.4 36.6 L28.6 40 M28.6 47 L35.4 50.4 M35.4 47 L28.6 50.4 M29.6 52.6 L34.4 55.2 M34.4 52.6 L29.6 55.2"
            fill="none"
            stroke="#f28baa"
            strokeWidth={1.3}
            strokeLinecap="round"
          />
          <path d="M20.6 43.4 H43.4" fill="none" stroke={INK} strokeWidth={4.4} />
          <path d="M21.4 43.4 H42.6" fill="none" stroke={WINE} strokeWidth={2.2} />
          <rect x={29.4} y={41} width={5.2} height={4.8} rx={1} fill={GOLD} stroke={INK} strokeWidth={1} />
          <ellipse cx={24.4} cy={37.4} rx={1.4} ry={2.8} fill="#fff" opacity={0.35} />
        </g>
      );
  }
}

/** One of the Shop's costumes, decorative (its name is the parent's to say). */
export function CostumeArt({ costume, className }: { costume: ShopCostumeId; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <CostumeShape costume={costume} />
    </svg>
  );
}
