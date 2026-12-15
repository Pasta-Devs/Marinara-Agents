/**
 * Talkativeness: use generated schedule personality traits to shape reply behavior.
 *
 * Generated schedules (from slp-conversation-schedule-generation.ts) include:
 * - talkativeness (0-100): how chatty/verbose this Creator is
 * - inactivityThresholdMinutes (15-360): how long before they "wander off" from a conversation
 *
 * This module bridges the generated schedule data into the pacing and generation systems.
 */

export type TalkativenessProfile = {
  /** How chatty this Creator is, 0-100. Affects reply length, multi-bubble likelihood, typing speed. */
  talkativeness: number;
  /** Minutes of fan inactivity before Creator "loses interest" and goes back to schedule-based availability. */
  inactivityThresholdMinutes: number;
};

export const DEFAULT_TALKATIVENESS_PROFILE: TalkativenessProfile = {
  talkativeness: 50, // Medium chattiness
  inactivityThresholdMinutes: 120, // 2 hours
};

/**
 * Read talkativeness profile from generated schedule or character data.
 */
export function readTalkativenessProfile(data: unknown): TalkativenessProfile {
  const obj = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};

  const talkativeness =
    typeof obj.talkativeness === "number" && obj.talkativeness >= 0 && obj.talkativeness <= 100
      ? obj.talkativeness
      : DEFAULT_TALKATIVENESS_PROFILE.talkativeness;

  const inactivityThresholdMinutes =
    typeof obj.inactivityThresholdMinutes === "number" &&
    obj.inactivityThresholdMinutes >= 15 &&
    obj.inactivityThresholdMinutes <= 360
      ? obj.inactivityThresholdMinutes
      : DEFAULT_TALKATIVENESS_PROFILE.inactivityThresholdMinutes;

  return { talkativeness, inactivityThresholdMinutes };
}

/**
 * Should reply be split into multiple bubbles?
 *
 * Terse Creators (low talkativeness) send single messages.
 * Chatty Creators (high talkativeness) send multi-bubble bursts.
 */
export function allowMultiBubbleSplit(talkativeness: number, mood: number): boolean {
  // Low talkativeness = single messages
  if (talkativeness < 30) return false;

  // High talkativeness = always split (when content is long enough)
  if (talkativeness > 70) return true;

  // Medium talkativeness = split when mood is good
  return mood >= 0;
}
