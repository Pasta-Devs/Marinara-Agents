import { z } from "zod";

export const SLP_MAX_GENERATION_RANGES = 5;
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const slpGenerationHoursSchema = z
  .object({
    enabled: z.boolean(),
    ranges: z
      .array(z.object({ start: time, end: time }).refine(({ start, end }) => start !== end))
      .max(SLP_MAX_GENERATION_RANGES),
  })
  .refine(({ enabled, ranges }) => !enabled || ranges.length > 0);

export type SlpGenerationHours = z.infer<typeof slpGenerationHoursSchema>;

export function slpGenerationHoursOpen(hours: SlpGenerationHours, at: Date): boolean {
  if (!hours.enabled) return true;
  const minute = at.getHours() * 60 + at.getMinutes();
  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return hours.ranges.some(({ start, end }) => {
    const from = toMinutes(start);
    const to = toMinutes(end);
    return from < to ? minute >= from && minute < to : minute >= from || minute < to;
  });
}
