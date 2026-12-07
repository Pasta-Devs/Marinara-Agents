import type { Root } from "react-dom/client";
import type { MemoryNagSettings, MemoryNagVault } from "../../../../shared/src/features/agents/memory-nag/schema.js";

export type {
  MemoryNagMemory,
  MemoryNagParticipant,
} from "../../../../shared/src/features/agents/memory-nag/schema.js";

export type MemoryNagLocalizationContext = {
  locale?: string;
  direction?: "ltr" | "rtl";
};

export type MemoryNagConnection = {
  id: string;
  name: string;
  model?: string;
  provider?: string;
};

export type MemoryNagConnectionPickerOptions = {
  kind?: "chat" | "image" | "video" | "audio" | "decision" | "all";
  value?: string | null;
  title?: string;
  defaultLabel?: string;
  includeDefault?: boolean;
  includeLocalSidecar?: boolean;
};

export type MemoryNagConnectionPickerResult = { status: "selected"; value: string | null } | { status: "cancelled" };

export type MemoryNagClientUi = {
  pickConnection?: (options?: MemoryNagConnectionPickerOptions) => Promise<MemoryNagConnectionPickerResult>;
};

export type CapabilityProps = {
  package?: { name?: string; version?: string };
  localization?: MemoryNagLocalizationContext;
  ui?: MemoryNagClientUi;
  chatId?: string | null;
  chatMode?: "conversation" | "roleplay" | "game" | null;
  mobileCompact?: boolean;
  toolbarButtonClass?: string;
  onRerunTracker?: () => void;
  trackerRetryBusy?: boolean;
  lockMode?: boolean;
  onToggleLockMode?: () => void;
  detached?: boolean;
  connections?: MemoryNagConnection[];
  onDirtyChange?: (dirty: boolean) => void;
  confirmAction?: (options: {
    title: string;
    message: string;
    confirmLabel?: string;
    tone?: "destructive" | "default";
  }) => boolean | Promise<boolean>;
};

export type CapabilityElement = HTMLElement & {
  capabilityProps?: CapabilityProps;
  capabilityRuntimeError?: string | null;
  __root?: Root | null;
};

export type MemoryNagScanProgress = {
  processed: number;
  total: number;
  created: number;
  resolved: number;
  done: boolean;
  checkpointMessageId: string | null;
};

export type MemoryNagSettingsResponse = MemoryNagVault & { settings: MemoryNagSettings };
