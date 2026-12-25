/** The part of the Engine's UI store World Maps uses to open its own settings page (`__MARINARA_HOST__.stores.ui`). */
type HostPages = {
  openAgentDetail: (agentId: string) => void;
  openSpatialMapDetail: (chatId: string) => void;
};

function hostPages(): HostPages | null {
  const host = (
    globalThis as { __MARINARA_HOST__?: { version?: unknown; stores?: { ui?: { getState?: () => unknown } } } }
  ).__MARINARA_HOST__;
  const state = host?.version === 1 ? (host.stores?.ui?.getState?.() as Partial<HostPages> | undefined) : undefined;
  return typeof state?.openAgentDetail === "function" && typeof state.openSpatialMapDetail === "function"
    ? (state as HostPages)
    : null;
}

/** An Engine without the namespace cannot open the page from here, so the button stays away. */
export function canOpenWorldMapsSettings(): boolean {
  return hostPages() !== null;
}

/** Opens the settings page on top of the chat's map editor, so Back there returns to the map. */
export function openWorldMapsSettings(chatId: string): void {
  const pages = hostPages();
  pages?.openSpatialMapDetail(chatId);
  pages?.openAgentDetail("hierarchical-maps");
}
