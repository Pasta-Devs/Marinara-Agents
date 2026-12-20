import { AsyncLocalStorage } from "node:async_hooks";
import { slpGenerationHoursOpen, type SlpGenerationHours } from "../../../../../shared/src/slp/slp-generation-hours.js";

const automatic = new AsyncLocalStorage<boolean>();
let hours: SlpGenerationHours = { enabled: false, ranges: [] };

export function setSlpGenerationHours(value: SlpGenerationHours): void {
  hours = value;
}

export function withSlpAutomaticGeneration<T>(run: () => T): T {
  return automatic.run(true, run);
}

/** Use the real host clock, independently of Slurp's adjustable simulation clock. */
export function slpAutomaticGenerationAllowed(): boolean {
  return !automatic.getStore() || slpGenerationHoursOpen(hours, new Date());
}

export function slpIsGenerationHoursClosed(error: unknown): boolean {
  return error instanceof Error && error.name === "SlpGenerationHoursClosedError";
}

export function assertSlpGenerationHours(): void {
  if (slpAutomaticGenerationAllowed()) return;
  const error = new Error("Slurp automatic generation is outside its configured hours");
  error.name = "SlpGenerationHoursClosedError";
  throw error;
}
