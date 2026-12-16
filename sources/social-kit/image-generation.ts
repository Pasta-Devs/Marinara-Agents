// How often Noodle and Slurp retry a post image, and how long a claim on a reviewed image lasts.

export const IMAGE_GENERATION_MAX_ATTEMPTS = 2;
export const IMAGE_GENERATION_RETRY_DELAY_MS = 500;

const REVIEWED_IMAGE_CLAIM_LEASE_MS = 2 * 60 * 1000;
export const REVIEWED_IMAGE_CLAIM_RENEW_MS = 30 * 1000;

export function imageClaimLeaseUntil() {
  return new Date(Date.now() + REVIEWED_IMAGE_CLAIM_LEASE_MS).toISOString();
}
