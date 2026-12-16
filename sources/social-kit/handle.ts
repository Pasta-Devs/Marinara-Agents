// Account handles as Noodle and Slurp compare them, and the free handle a generated ambient account gets.

export function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/u, "").toLowerCase();
}

export function normalizedPublicHandle(handle: string): string {
  return (
    normalizeHandle(handle)
      .replace(/[^a-z0-9_]+/gu, "_")
      .replace(/^_+|_+$/gu, "")
      .slice(0, 36) || "ambient_user"
  );
}

export function nextAvailableAmbientHandle(handle: string, reserved: Set<string>): string {
  const base = normalizedPublicHandle(handle);
  let candidate = base;
  let suffix = 2;
  while (reserved.has(candidate)) {
    const suffixText = `_${suffix++}`;
    candidate = `${base.slice(0, Math.max(1, 36 - suffixText.length))}${suffixText}`;
  }
  reserved.add(candidate);
  return candidate;
}
