// Host overlay for services/image/gallery-file-lifecycle.ts (Pasta-Devs/Marinara-Agents#1487). Only the pure
// path helpers stay: the gallery file locks are the Engine's, and package code that writes gallery rows goes
// through api.runtime.integrations.images instead of taking a second set of locks.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { assertInsideDir } from "../../utils/security.js";

/** Decode one URL path segment while rejecting separators and traversal names. */
export function decodeSafePathSegment(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const decoded = decodeURIComponent(value);
    return decoded &&
      !decoded.includes("/") &&
      !decoded.includes("\\") &&
      !decoded.includes("\0") &&
      decoded !== "." &&
      decoded !== ".."
      ? decoded
      : null;
  } catch {
    return null;
  }
}

/** Prefer an owner-local gallery file while supporting canonical shared files referenced by owner-scoped URLs. */
export function resolveOwnedGalleryPath(galleryRoot: string, ownerRoot: string, filename: string): string {
  const ownedPath = assertInsideDir(ownerRoot, join(ownerRoot, filename));
  if (existsSync(ownedPath)) return ownedPath;
  const sharedRoot = assertInsideDir(galleryRoot, join(galleryRoot, "shared"));
  const sharedPath = assertInsideDir(sharedRoot, join(sharedRoot, filename));
  return existsSync(sharedPath) ? sharedPath : ownedPath;
}
