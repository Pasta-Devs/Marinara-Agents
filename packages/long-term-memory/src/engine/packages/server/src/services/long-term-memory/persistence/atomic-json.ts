import { isEnoent } from "../ltm-utils.js";
import { appendText, readText, writeText } from "./package-files.js";

/** The store replaces the whole file in one step, so a reader sees the old or the new JSON. */
export function writeJsonAtomic(path: string, value: unknown) {
  return writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}
export async function readJsonFile<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readText(path)) as T;
  } catch (error) {
    if (isEnoent(error)) return fallback;
    throw error;
  }
}
export function appendJsonLine(path: string, value: unknown) {
  return appendText(path, `${JSON.stringify(value)}\n`);
}
