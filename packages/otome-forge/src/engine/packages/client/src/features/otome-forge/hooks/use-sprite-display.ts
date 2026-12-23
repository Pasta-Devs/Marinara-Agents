import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api-client";
import { usableCutout } from "../shared/cutout";
import { speakerHasCutoutAlpha } from "../lib/speaker-sprites";

const DISPLAY_KEY = ["otome-forge", "speaker-display"] as const;
const DISPLAY_CACHE_MAX = 8;
const CACHE_MS = 30_000;

/** Images stay offstage until decoded; changing speakers aborts obsolete loads without retaining old pixels. */
function imageOf(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const finish = (error?: unknown) => {
      signal.removeEventListener("abort", abort);
      image.onload = null;
      image.onerror = null;
      if (error) reject(error);
      else resolve(image);
    };
    const abort = () => {
      finish(new DOMException("Sprite load cancelled", "AbortError"));
      image.src = "";
    };
    image.onload = () => finish();
    image.onerror = () => finish(new Error("Speaker sprite could not load"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else image.src = url;
  });
}

/** Classify alpha without changing supplied pixels. */
function rasterOf(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !canvas.width || !canvas.height) throw new Error("Speaker sprite could not be decoded");
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return {
    transparent: speakerHasCutoutAlpha(pixels, canvas.width, canvas.height),
    raster: { width: canvas.width, height: canvas.height, rgba: pixels },
    canvas,
  };
}

/**
 * A look whose cleanup fails or stays opaque shows as it is, with its backdrop, as Home shows a look whose cut-out
 * failed. A speaker's Engine sprite (`uncut` false) shows nothing then, and the scene header's description stands in.
 * A picture that does not load shows nothing either way, and a cancelled load still rejects.
 */
async function displaySprite(url: string, signal: AbortSignal, uncut: boolean): Promise<string> {
  const image = await imageOf(url, signal);
  try {
    const source = rasterOf(image);
    if (source.transparent) return url;
    return await cleanedSprite(source, signal);
  } catch (error) {
    if (signal.aborted || !uncut) throw error;
    return url;
  }
}

async function cleanedSprite(source: ReturnType<typeof rasterOf>, signal: AbortSignal): Promise<string> {
  const status = await api
    .get<{ cleanupRevision?: number }>("/sprites/cleanup/status", { signal })
    .catch((error: unknown) => {
      if (signal.aborted) throw error;
      return null;
    });
  const cleaned = await api.post<{ cells?: Array<{ base64?: string }> }>(
    "/sprites/cleanup",
    {
      cells: [{ expression: "full_neutral", base64: source.canvas.toDataURL("image/png") }],
      cleanupStrength: 35,
      engine: status?.cleanupRevision !== undefined && status.cleanupRevision >= 2 ? "builtin" : "auto",
    },
    { signal },
  );
  const bytes = cleaned?.cells?.[0]?.base64;
  if (!bytes || !/^(?:data:image\/png;base64,)?[a-z0-9+/]+={0,2}$/iu.test(bytes))
    throw new Error("Sprite cleanup returned no PNG");
  const cutout = bytes.startsWith("data:") ? bytes : `data:image/png;base64,${bytes}`;
  const result = rasterOf(await imageOf(cutout, signal));
  if (!result.transparent || !usableCutout(result.raster, source.raster))
    throw new Error("Sprite cleanup returned an unusable cut-out");
  return cutout;
}

/**
 * Free display derivative only: originals and gallery records are never changed. Scene art opts out. `uncut` false (a
 * speaker's Engine sprite) shows nothing when its cleanup fails, where a look shows as it is.
 */
export function useSpriteDisplay(source: string | null, enabled = true, uncut = true): string | null {
  const queryClient = useQueryClient();
  const key = enabled ? source : null;
  const display = useQuery({
    // A speaker's display is cached apart from a look's: the two answer a failed cleanup differently.
    queryKey: uncut ? [...DISPLAY_KEY, key] : [...DISPLAY_KEY, "speaker", key],
    queryFn: ({ signal }) => displaySprite(source!, signal, uncut),
    enabled: enabled && !!source,
    staleTime: CACHE_MS,
    gcTime: CACHE_MS,
    retry: false,
  });
  useEffect(() => {
    const idle = queryClient
      .getQueryCache()
      .findAll({ queryKey: DISPLAY_KEY })
      .filter((query) => query.queryKey.at(-1) !== null && !query.isActive() && query.state.fetchStatus === "idle")
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
    for (const query of idle.slice(DISPLAY_CACHE_MAX - 1))
      queryClient.removeQueries({ queryKey: query.queryKey, exact: true });
  }, [display.data, queryClient]);
  // The key owns this source: retain its validated pixels on refresh, never another source or a terminal error.
  return enabled ? (source && display.isSuccess ? display.data : null) : source;
}
