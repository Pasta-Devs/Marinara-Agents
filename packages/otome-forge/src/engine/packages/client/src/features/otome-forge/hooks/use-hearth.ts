// ──────────────────────────────────────────────
// Otome Hearth: the Hearth's view (#2542), GET /runs/:run/hearth → HearthView (S/routes/hearth.ts)
// ──────────────────────────────────────────────
// Read again on every visit, as Home is: the story changes who is a guest, a letter waits from the local day's start,
// and a home scene read to its end leaves the list. The read calls no model and paints nothing. While a cut-out of the
// guest at home, the room's paint or a drawing's is on its way, it is read again every few seconds (the server never
// waits for one). The Shop reads it again after a piece is bought, so Decorate offers the piece at once.
import { useQuery } from "@tanstack/react-query";
import { useOtomeApi } from "../api";
import type { HearthView } from "../shared/hearth";
import { runPath } from "./use-reader";

export const hearthQueryKey = (runKey: string) => ["otome-forge", "hearth", runKey] as const;

const POLL_MS = 4_000;

/** Something the Hearth shows is still on its way without a tap. */
const working = (view: HearthView | undefined) =>
  !!view &&
  (view.look?.cutoutState === "pending" ||
    Object.values(view.faces).some((face) => face?.cutoutState === "pending") ||
    view.art?.state === "pending" ||
    view.letters.kept.some((letter) => letter.drawing?.art?.state === "pending"));

export function useHearth(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: hearthQueryKey(runKey),
    queryFn: () => otome.get<HearthView>(`${runPath(runKey)}/hearth`),
    refetchOnMount: "always",
    refetchInterval: (query) => (working(query.state.data) ? POLL_MS : false),
  });
}

/**
 * Brings `element` to the top of the page that scrolls it (a little under its edge), moving that page alone:
 * scrollIntoView would also shift the stage, or the Engine's own page, wherever either can scroll.
 */
export function scrollPageTo(element: HTMLElement | null, margin = 8): void {
  const page = element?.closest<HTMLElement>(".of-page");
  if (!element || !page) return;
  page.scrollTop += element.getBoundingClientRect().top - page.getBoundingClientRect().top - margin;
}
