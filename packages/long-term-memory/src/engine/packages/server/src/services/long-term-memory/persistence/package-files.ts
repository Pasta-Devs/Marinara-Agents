// Long-Term Memory keeps its files in the Engine's package file store (api.files, Capability API 1.866), in the
// long-term-memory folder of data-folder/package-data/long-term-memory. The package still builds its paths from its
// root with node:path; these helpers hand them to the store with "/" between names, and keep the answers the rest of
// the package handles: a file that is not there is an ENOENT error, and a folder is the files below it.
import { getPackageFiles } from "../package-runtime.js";

export type LtmFileInfo = { path: string; kind: "file" | "folder"; size: number; lastModified: number };

/** The members of api.files the package uses. */
export type LtmPackageFiles = {
  read(path: string): Promise<Uint8Array | null>;
  readText(path: string): Promise<string | null>;
  write(path: string, data: Uint8Array | string): Promise<void>;
  append(path: string, data: Uint8Array | string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(path: string): Promise<boolean>;
  list(prefix?: string): Promise<LtmFileInfo[]>;
  stat(path: string): Promise<LtmFileInfo | null>;
};

export type LtmFolderEntry = { name: string; isFile(): boolean; isDirectory(): boolean };

const storePath = (path: string) => path.replaceAll("\\", "/");
const folderPrefix = (folder: string) => `${storePath(folder).replace(/\/+$/u, "")}/`;

export function missingFile(path: string) {
  return Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: "ENOENT" });
}

/** The file as text; ENOENT when there is none. */
export async function readText(path: string) {
  const text = await getPackageFiles().readText(storePath(path));
  if (text === null) throw missingFile(path);
  return text;
}

/** The file as it is stored; null when there is none. */
export function readBytes(path: string) {
  return getPackageFiles().read(storePath(path));
}

/** The file's lines, without the line breaks; null when there is no file. */
export async function readLines(path: string) {
  // ponytail: reads the whole file at once, which the event and debug logs (pruned daily) stay well inside. A ranged
  // read in api.files would let a log that outgrows memory be read in pieces.
  const text = await getPackageFiles().readText(storePath(path));
  return text === null ? null : text.split(/\r?\n/u);
}

/** Replaces the whole file in one step, creating its folders. */
export function writeText(path: string, text: string | Uint8Array) {
  return getPackageFiles().write(storePath(path), text);
}

export function appendText(path: string, text: string) {
  return getPackageFiles().append(storePath(path), text);
}

/** Renames a file or folder, replacing a file at `to`; ENOENT when there is nothing at `from`. */
export async function movePath(from: string, to: string) {
  const files = getPackageFiles();
  if (!(await files.stat(storePath(from)))) throw missingFile(from);
  await files.move(storePath(from), storePath(to));
}

/** Deletes a file or a whole folder; false when there was nothing there. */
export function removePath(path: string) {
  return getPackageFiles().remove(storePath(path));
}

export function statPath(path: string) {
  return getPackageFiles().stat(storePath(path));
}

/** The files and folders directly in `folder`; none when it does not exist. A folder holds at least one file. */
export async function readFolder(folder: string): Promise<LtmFolderEntry[]> {
  const prefix = folderPrefix(folder);
  const folders = new Map<string, boolean>();
  for (const file of await getPackageFiles().list(prefix)) {
    const [name, ...below] = file.path.slice(prefix.length).split("/");
    if (name) folders.set(name, folders.get(name) === true || below.length > 0);
  }
  return [...folders].map(([name, isFolder]) => ({ name, isFile: () => !isFolder, isDirectory: () => isFolder }));
}

/** Copies every file below `from` to the same place below `to`. */
export async function copyFolder(from: string, to: string) {
  const files = getPackageFiles();
  const source = folderPrefix(from);
  const target = folderPrefix(to);
  for (const file of await files.list(source)) {
    const data = await files.read(file.path);
    if (data) await files.write(`${target}${file.path.slice(source.length)}`, data);
  }
}
