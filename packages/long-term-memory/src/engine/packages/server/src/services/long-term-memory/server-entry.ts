import { configurePackageRuntime, logger, type CapabilityRuntimeHost } from "./package-runtime.js";
import { activateLongTermMemoryStorage, withLongTermMemoryVaultMutation } from "./runtime.js";
import { refreshLongTermMemoryIndexes } from "./recall/rebuild.js";
import { resumeLtmIndexRebuild, stopLtmIndexRebuild } from "./recall/rebuild-job.js";
import { resumeLtmAutoImport, stopLtmAutoImport } from "./sources/auto-import-job.js";
import {
  prepareGenerationLongTermMemory,
  recordGenerationLongTermMemoryDispatch,
} from "./recall/generation-injection.js";
import { hideBranchCopiesWhenBranched } from "./sources/interop.js";
import { createLongTermMemoryRoutes } from "./routes.js";
import { createLtmIntakeService } from "./services/intake.js";
import { createLtmRecallService } from "./services/recall.js";
import {
  adoptLegacyLongTermMemoryAgentConfig,
  adoptLegacyLongTermMemoryFolder,
  type LtmLegacyFolderFiles,
} from "./maintenance/legacy-adoption.js";
import { holdLtmEventLog } from "./persistence/retention.js";
import { correctLtmKeywordLabels } from "./maintenance/keyword-labels.js";
import { migrateLtmPackageAccess } from "./settings.js";
import { LTM_DIR_NAME } from "./persistence/paths.js";
import type { LtmWebRoute } from "./routes/router.js";

let active: Awaited<ReturnType<typeof activateLongTermMemoryStorage>> | null = null;

type Api = {
  runtime: CapabilityRuntimeHost;
  registerService(name: string, service: unknown, options?: { hostOnly?: boolean }): () => void;
  /** Capability API 1.866, which the manifest declares. */
  files?: LtmLegacyFolderFiles;
  registerRoutes?(routes: readonly LtmWebRoute[], options: { prefix: string }): Promise<() => void>;
};

export async function activate({ api }: { api: Api }) {
  const { files, registerRoutes } = api;
  if (!files || !registerRoutes)
    throw new Error(
      "Long-Term Memory needs a Marinara Engine with package files and web routes (Capability API 1.866).",
    );
  // The memory lives in the long-term-memory folder of the package's own folder (api.files).
  const releaseHost = configurePackageRuntime({ ...api.runtime, files, root: LTM_DIR_NAME });
  try {
    // Before anything reads the memory: copy it from the data folder's long-term-memory folder, once. A copy that
    // fails its check throws here, so the package does not start without the memory the old folder still holds.
    await adoptLegacyLongTermMemoryFolder(files);
    // The first use of the store runs cleanup, which would drop old events the label correction reads.
    holdLtmEventLog(LTM_DIR_NAME);
    active = await activateLongTermMemoryStorage(LTM_DIR_NAME);
    const activationRoot = active.root;
    // Before the index rebuild is resumed, which then covers the memories this changes.
    await correctLtmKeywordLabels(activationRoot);
    resumeLtmIndexRebuild(activationRoot);
    resumeLtmAutoImport(activationRoot);
    await adoptLegacyLongTermMemoryAgentConfig(active.root);
    await migrateLtmPackageAccess(active.root).catch((error: unknown) =>
      logger.warn("[ltm] Could not move sharing to per-Agent settings: %s", String(error)),
    );
    const releaseRoutes = await registerRoutes(createLongTermMemoryRoutes(active), {
      prefix: "/api/long-term-memory",
    });
    const releaseRecallService = api.registerService("long-term-memory:recall", createLtmRecallService(active.storage));
    const releaseIntakeService = api.registerService("long-term-memory:intake", createLtmIntakeService(active.storage));
    // Host-only from Capability API 1.388: only the Engine reads it. Older Engines ignore the option.
    const releaseRuntimeService = api.registerService(
      "long-term-memory:runtime",
      {
        refresh: async ({ signal }: { signal: AbortSignal }) => {
          await refreshLongTermMemoryIndexes(activationRoot, signal);
          return { status: "refreshed" as const };
        },
        recall: (input: {
          chatId: string;
          chatMode: string;
          characterIds: string[];
          messages: Array<{ role: string; content: string }>;
          signal?: AbortSignal;
          debugMode?: boolean;
        }) => prepareGenerationLongTermMemory({ ...input, root: active!.root }),
        recordPromptAccepted: (input: { chatId: string; receipt: unknown; messages: Array<{ content: string }> }) =>
          recordGenerationLongTermMemoryDispatch({ ...input, root: active!.root }),
        // Optional for the Engine: it awaits this once a branch is fully copied, before it returns the new chat.
        chatBranched: (input: { chatId: string; parentChatId: string }) =>
          hideBranchCopiesWhenBranched(activationRoot, input.chatId),
        withVaultMutation: <T>(operation: () => Promise<T>) =>
          withLongTermMemoryVaultMutation(activationRoot, operation),
      },
      { hostOnly: true },
    );
    return async () => {
      releaseRoutes();
      releaseRuntimeService();
      releaseRecallService();
      releaseIntakeService();
      // A background import must not write after deactivation; the next reply after activation arms it again. It stops
      // first, so a rebuild it requests on the way out is stopped below.
      await stopLtmAutoImport(activationRoot);
      // A scheduled rebuild must not publish after deactivation; the index stays dirty and the next recall rebuilds it.
      await stopLtmIndexRebuild(activationRoot);
      await active?.cleanup();
      active = null;
      releaseHost();
    };
  } catch (error) {
    active = null;
    releaseHost();
    throw error;
  }
}

export async function selfCheck() {
  if (!active) throw new Error("Long-Term Memory storage did not initialize");
  await active.selfCheck();
}
