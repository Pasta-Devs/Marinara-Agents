export type CallUpload = {
  buffer: Buffer;
  filename: string;
  mimetype: string;
  /** Text fields, read as `fields.name?.value`. */
  fields: Record<string, { value: string } | undefined>;
};

/**
 * Reads a whole upload: the first file and every text field, in whatever order the browser sent them (the Calls client
 * sends its fields after the file). Only the first file is used.
 */
export async function readCallUpload(form: FormData): Promise<CallUpload | null> {
  const fields: CallUpload["fields"] = Object.create(null);
  let file: File | null = null;
  for (const [name, value] of form) {
    if (typeof value === "string") fields[name] = { value };
    else file ??= value;
  }
  if (!file) return null;
  return { buffer: Buffer.from(await file.arrayBuffer()), filename: file.name, mimetype: file.type, fields };
}
