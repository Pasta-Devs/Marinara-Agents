import { assertSlpGenerationHours } from "../model/slp-generation-hours.js";
import {
  SlurpWorldEpochChangedError,
  assertSlurpWorldEpoch,
  slurpWorldEpoch,
} from "../../../../../shared/src/slp/slp-world-clock.js";
import { assertSlurpNotPaused } from "../model/slp-pause.js";
import { slpIsAdmissionFailure } from "../../base/host/slp-admission.js";
import {
  IMAGE_GENERATION_MAX_ATTEMPTS as SLP_IMAGE_GENERATION_MAX_ATTEMPTS,
  IMAGE_GENERATION_RETRY_DELAY_MS as SLP_IMAGE_GENERATION_RETRY_DELAY_MS,
} from "@social-kit/image-generation";

/**
 * A post whose image failed still publishes — the text is the post — so the picture is retried on
 * a later poll instead of being lost. Bounded, because a misconfigured image connection must not
 * mean one provider call per post per poll for ever.
 */
export const SLP_CREATOR_POST_IMAGE_RETRY_LIMIT = 3;

/**
 * Post metadata is parsed from persisted JSON, so the counter is whatever was written last —
 * possibly a string, null, or absent. A NaN here would read as "under the limit" for ever and
 * write back null, so the retry budget would never advance and the loop this limit exists to
 * stop would run anyway.
 */
export function slpCreatorPostImageRetryAttempts(metadata: Record<string, unknown>): number {
  const attempts = Math.floor(Number(metadata.imageRetryAttempts));
  return Number.isFinite(attempts) && attempts > 0 ? attempts : 0;
}

/**
 * A rejected key or permission will fail the same way on every retry. A 401 was retried up to six
 * times per post; these errors now stop the attempt and spend the post's whole retry budget.
 */
export function slpImageAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /\((?:401|403)\)|\b(?:401|403)\b.*(?:unauthori[sz]ed|forbidden|api key)|invalid[_ ]api[_ ]key|invalid session/iu.test(
    message,
  );
}

/** Host errors cross package boundaries, so their explicit retry policy is structural. */
export function slpImageRetryable(error: unknown): boolean {
  return !(error && typeof error === "object" && "retryable" in error && error.retryable === false);
}

export async function generateSlpImageWithRetry<T>(
  generate: (attempt: number) => Promise<T>,
  onAttemptFailure?: (error: unknown, attempt: number, maxAttempts: number) => void | Promise<void>,
): Promise<T> {
  // "Pause all" (`slp-pause.ts`): not one image call while Slurp is paused.
  assertSlurpNotPaused();
  let lastError: unknown;

  // Read once for the whole run: a retry after a restore must not pass a fresh epoch check.
  const epoch = slurpWorldEpoch();
  for (let attempt = 1; attempt <= SLP_IMAGE_GENERATION_MAX_ATTEMPTS; attempt += 1) {
    try {
      assertSlpGenerationHours();
      const image = await generate(attempt);
      assertSlurpWorldEpoch(epoch);
      return image;
    } catch (error) {
      if (error instanceof SlurpWorldEpochChangedError) throw error;
      assertSlurpWorldEpoch(epoch);
      // A busy connection is not a transient provider fault: retrying cannot admit us any
      // sooner, and the caller needs the rejection now so the run defers instead of degrading.
      if (slpIsAdmissionFailure(error)) throw error;
      lastError = error;
      if (slpImageAuthFailure(error) || !slpImageRetryable(error)) {
        await onAttemptFailure?.(error, attempt, attempt);
        throw error;
      }
      await onAttemptFailure?.(error, attempt, SLP_IMAGE_GENERATION_MAX_ATTEMPTS);
      if (attempt < SLP_IMAGE_GENERATION_MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, SLP_IMAGE_GENERATION_RETRY_DELAY_MS * attempt));
      }
    }
  }

  throw lastError;
}
