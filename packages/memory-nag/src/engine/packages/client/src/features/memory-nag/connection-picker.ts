import type { MemoryNagClientUi } from "./types";

export async function runScanConnectionPicker(args: {
  ui?: MemoryNagClientUi;
  chatId: string;
  currentValue: string | null;
  title: string;
  defaultLabel: string;
  isCurrentPanel: () => boolean;
  onOpen: (chatId: string) => void;
  onClose: (chatId: string) => void;
  onSelect: (value: string | null) => void;
  onError: (message: string) => void;
}): Promise<void> {
  const { ui, chatId, currentValue, title, defaultLabel, isCurrentPanel, onOpen, onClose, onSelect, onError } = args;
  if (!ui || typeof ui.pickConnection !== "function") return;
  onOpen(chatId);
  try {
    const result = await ui.pickConnection({
      kind: "chat",
      value: currentValue,
      title,
      defaultLabel,
      includeDefault: true,
    });
    if (!isCurrentPanel()) return;
    if (result.status === "selected") {
      onSelect(result.value || null);
    }
  } catch (error) {
    if (!isCurrentPanel()) return;
    onError(error instanceof Error ? error.message : String(error));
  } finally {
    onClose(chatId);
  }
}
