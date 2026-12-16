import { isConnectionAdmissionFailure } from "../generation/connection-admission.js";
import {
  IMAGE_GENERATION_MAX_ATTEMPTS as NOODLE_IMAGE_GENERATION_MAX_ATTEMPTS,
  IMAGE_GENERATION_RETRY_DELAY_MS as NOODLE_IMAGE_GENERATION_RETRY_DELAY_MS,
} from "@social-kit/image-generation";

export async function generateNoodleImageWithRetry<T>(
  generate: (attempt: number) => Promise<T>,
  onAttemptFailure?: (error: unknown, attempt: number, maxAttempts: number) => void | Promise<void>,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= NOODLE_IMAGE_GENERATION_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await generate(attempt);
    } catch (error) {
      // A busy connection is not a transient provider fault: retrying cannot admit us any
      // sooner, and the caller needs the rejection now so the run defers instead of degrading.
      if (isConnectionAdmissionFailure(error)) throw error;
      lastError = error;
      await onAttemptFailure?.(error, attempt, NOODLE_IMAGE_GENERATION_MAX_ATTEMPTS);
      if (error && typeof error === "object" && "retryable" in error && error.retryable === false) throw error;
      if (attempt < NOODLE_IMAGE_GENERATION_MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, NOODLE_IMAGE_GENERATION_RETRY_DELAY_MS * attempt));
      }
    }
  }

  throw lastError;
}
