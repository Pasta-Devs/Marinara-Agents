import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { createPackageFiles, packageFilesRoot } from "./fixtures/package-files.mjs";

// A Slurp backup is untrusted input (#1476). Its pictures come back only as PNG, JPEG, WebP, GIF or
// AVIF files whose extension names the type their bytes show, and every route that sends a stored
// picture sends it as the type its bytes show, with nosniff, never as a type taken from the file name.
// Since 0.6.0 the pictures live in Slurp's own folder (api.files, tests/fixtures/package-files.mjs stands in for it):
// activation copies the old data-folder folders in once, keeps them as they were, and refuses to start when a copy
// fails its check.
// Needs MARINARA_ENGINE_ROOT (an Engine checkout with node_modules); run it without
// tests/tsconfig.regressions.json, like slurp2-engine-avatar-variant.
const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));
const serverSource = join(repoRoot, "packages/slurp2/src/engine/packages/server/src");

type Reply = { header: (name: string, value: string) => Reply };
type Media = {
  restoreCreatorMediaFile: (archivePath: string, data: Buffer) => Promise<boolean>;
  sendSlurpImageFile: (reply: Reply, path: string) => unknown;
  unlinkCreatorMedia: (path: string) => Promise<boolean>;
  creatorMediaExists: (path: string) => Promise<boolean>;
  listCreatorMediaFiles: () => Promise<Array<{ relativePath: string; path: string }>>;
};
type Files = ReturnType<typeof createPackageFiles>;
type PackageFiles = {
  setSlpPackageFiles: (files: Files | undefined) => void;
  adoptSlurpLegacyFolders: (files: Files) => Promise<void>;
};

const bytes = (head: number[] | string, size = 96) => {
  const start = typeof head === "string" ? Buffer.from(head, "latin1") : Buffer.from(head);
  return Buffer.concat([start, Buffer.alloc(Math.max(0, size - start.length), 7)]);
};
const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0]);
const gif = bytes("GIF89a");
const webp = bytes("RIFF\x40\x00\x00\x00WEBPVP8 ");
const avif = bytes("\x00\x00\x00\x1cftypavif\x00\x00\x00\x00avifmif1miaf");
const bmp = bytes("BM");
const text = Buffer.from("plain notes, not a picture");

// Every Slurp route that sends a stored file goes through the verified sender, which answers with api.files' serve.
function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
}
const callers = sourceFiles(serverSource).filter((path) => readFileSync(path, "utf8").includes(".sendFile("));
assert.deepEqual(
  callers.map((path) => path.slice(serverSource.length + 1)),
  [],
  "no Slurp file sends a file from the data folder",
);
for (const route of [
  "slp/features/feed/slp-feed-post-routes.ts",
  "slp/features/messages/slp-messages-media-routes.ts",
  "slp/features/media/slp-media-routes.ts",
  "slp/features/ads/slp-ads-routes.ts",
]) {
  assert.match(
    readFileSync(join(serverSource, route), "utf8"),
    /sendSlurpImageFile\(\s*reply\b/u,
    `${route} sends media`,
  );
}

async function main() {
  const overlayRoot = await mkdtemp(join(tmpdir(), "slurp2-restore-media-source-"));
  const dataDir = await mkdtemp(join(tmpdir(), "slurp2-restore-media-data-"));
  Object.assign(process.env, {
    DATA_DIR: dataDir,
    LOG_LEVEL: "silent",
    MARINARA_ENV_FILE: join(dataDir, ".env"),
    MARINARA_LITE: "true",
    NODE_ENV: "test",
  });
  let app: { close: () => Promise<unknown> } | null = null;
  try {
    await mkdir(join(overlayRoot, "packages/server"), { recursive: true });
    await cp(join(engineRoot, "package.json"), join(overlayRoot, "package.json"));
    await cp(join(engineRoot, "packages/server/package.json"), join(overlayRoot, "packages/server/package.json"));
    await cp(join(engineRoot, "packages/server/src"), join(overlayRoot, "packages/server/src"), { recursive: true });
    await cp(join(engineRoot, "packages/shared"), join(overlayRoot, "packages/shared"), { recursive: true });
    await cp(join(repoRoot, "packages/slurp2/src/engine/packages"), join(overlayRoot, "packages"), {
      recursive: true,
      force: true,
    });
    // Slurp2's schema takes the host's `slurp.ts` name; the host's legacy schema stays in its barrel.
    const schemaRoot = join(overlayRoot, "packages/server/src/db/schema");
    await cp(join(engineRoot, "packages/server/src/db/schema/slurp.ts"), join(schemaRoot, "host-slurp.ts"));
    const hostSchema = await readFile(join(schemaRoot, "index.ts"), "utf8");
    await writeFile(
      join(schemaRoot, "index.ts"),
      hostSchema.replace('export * from "./slurp.js";', 'export * from "./host-slurp.js";'),
    );
    await symlink(join(engineRoot, "node_modules"), join(overlayRoot, "node_modules"), "dir");
    await symlink(
      join(engineRoot, "packages/server/node_modules"),
      join(overlayRoot, "packages/server/node_modules"),
      "dir",
    );
    const slurpFiles = (root: string, options: { failCheck?: boolean } = {}) =>
      createPackageFiles(root, { packageId: "slurp2", ...options });
    // Every file under `folder`, relative to it with "/", sorted.
    const filesUnder = async (folder: string) =>
      (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []))
        .filter((entry) => entry.isFile())
        .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"))
        .sort();
    const load = <T>(path: string) =>
      import(pathToFileURL(join(overlayRoot, "packages/server/src/slp", path)).href) as Promise<T>;
    const media = await load<Media>("base/media/slp-media.ts");
    const packageFiles = await load<PackageFiles>("base/host/slp-package-files.ts");

    // ── Migration: the old folders are copied into Slurp's own folder once and kept as they were ──
    const oldMedia = join(dataDir, "gallery/slurp2-media");
    const oldCheckpoints = join(dataDir, "slurp2-checkpoints");
    await mkdir(join(oldMedia, "a1"), { recursive: true });
    await mkdir(oldCheckpoints, { recursive: true });
    await writeFile(join(oldMedia, "a1/old-post.png"), png);
    await writeFile(join(oldMedia, "a1/old-post.png.w320.webp"), webp);
    await writeFile(join(oldCheckpoints, "cp-1.zip"), "zip bytes");
    await writeFile(join(oldCheckpoints, "cp-1.json"), '{"id":"cp-1"}');
    const snapshot = async () =>
      Promise.all(
        [oldMedia, oldCheckpoints].map(async (folder) =>
          Promise.all(
            (await filesUnder(folder)).map(async (path) => [
              path,
              (await readFile(join(folder, path))).toString("hex"),
            ]),
          ),
        ),
      );
    const before = await snapshot();
    const store = slurpFiles(dataDir);
    const adoptions: string[] = [];
    const files: Files = {
      ...store,
      adoptLegacyFolder(folder: string, options: { into?: string }) {
        adoptions.push(`${folder} -> ${options.into}`);
        return store.adoptLegacyFolder(folder, options);
      },
    };
    await packageFiles.adoptSlurpLegacyFolders(files);
    const ownRoot = packageFilesRoot(dataDir, "slurp2");
    assert.deepEqual(
      await filesUnder(ownRoot),
      [
        ".marinara/legacy-folders.json",
        "slurp2-checkpoints/cp-1.json",
        "slurp2-checkpoints/cp-1.zip",
        "slurp2-media/a1/old-post.png",
        "slurp2-media/a1/old-post.png.w320.webp",
      ],
      "both old folders are copied under the names stored rows use",
    );
    assert.ok(readFileSync(join(ownRoot, "slurp2-media/a1/old-post.png")).equals(png), "a copy keeps its bytes");
    assert.deepEqual(await snapshot(), before, "the old folders stay as they were");
    // A later start copies nothing again, even when the old folder changed meanwhile.
    await writeFile(join(oldMedia, "a1/later.png"), png);
    await packageFiles.adoptSlurpLegacyFolders(files);
    assert.equal(existsSync(join(ownRoot, "slurp2-media/a1/later.png")), false, "a folder is copied once");
    assert.deepEqual(adoptions, [
      "slurp2-checkpoints -> slurp2-checkpoints",
      "gallery/slurp2-media -> slurp2-media",
      "slurp2-checkpoints -> slurp2-checkpoints",
      "gallery/slurp2-media -> slurp2-media",
    ]);

    // ── A copy that fails its check: Slurp refuses to start instead of starting without its files ──
    const failedDir = await mkdtemp(join(tmpdir(), "slurp2-restore-media-failed-"));
    try {
      // No checkpoints there, so the pictures are the folder whose copy fails.
      await cp(oldMedia, join(failedDir, "gallery/slurp2-media"), { recursive: true });
      const failing = slurpFiles(failedDir, { failCheck: true });
      await assert.rejects(
        packageFiles.adoptSlurpLegacyFolders(failing),
        (error: Error) =>
          error.message.startsWith(
            "[slurp2] Slurp could not copy its files from data/gallery/slurp2-media into its own folder, so it did " +
              "not start. Nothing was removed: the files are still in data/gallery/slurp2-media.",
          ) && /does not match the original/u.test(error.message),
        "a failed copy throws a clear error",
      );
      await assert.rejects(
        media.creatorMediaExists("slurp2-media/a1/old-post.png"),
        /files are not ready/u,
        "nothing reads an empty folder in its place",
      );
      assert.deepEqual(
        await filesUnder(join(failedDir, "gallery/slurp2-media")),
        ["a1/later.png", "a1/old-post.png", "a1/old-post.png.w320.webp"],
        "the old folder keeps every file",
      );
      const failedRoot = packageFilesRoot(failedDir, "slurp2");
      assert.deepEqual(await filesUnder(join(failedRoot, "slurp2-media")), [], "no half copy is left");
      // The next start tries the pictures again.
      await packageFiles.adoptSlurpLegacyFolders(slurpFiles(failedDir));
      assert.deepEqual(
        await filesUnder(join(failedRoot, "slurp2-media")),
        ["a1/later.png", "a1/old-post.png", "a1/old-post.png.w320.webp"],
        "a later start copies the pictures",
      );
    } finally {
      await rm(failedDir, { recursive: true, force: true });
    }
    // Activation copies before anything reads the files and before a route exists; a throw there ends it, and the
    // activation lifecycle undoes what was set up before.
    const entry = readFileSync(join(serverSource, "slp/slp-server-entry.ts"), "utf8");
    const adoptAt = entry.indexOf("await adoptSlurpLegacyFolders(files);");
    assert.ok(adoptAt > entry.indexOf("await registerTables("), "the copy runs at activation");
    for (const later of [
      "setSlpPackageFiles(files);",
      "setSlpEngineMedia(media);",
      "recoverPendingPayments()",
      "migrateSlurpSupportThreads(app.db)",
      "registerRoutes(router.routes",
      "startSlpAutoPostScheduler(",
    ]) {
      assert.ok(entry.indexOf(later) > adoptAt, `${later} waits for the copy`);
    }

    packageFiles.setSlpPackageFiles(files);
    assert.equal(await media.creatorMediaExists("slurp2-media/a1/old-post.png"), true, "a copied picture is found");
    const mediaDir = join(ownRoot, "slurp2-media");
    const stored = (path: string) => join(mediaDir, path);

    // ── Restore: a picture whose extension names the type its bytes show ──
    const accepted: Array<[string, Buffer]> = [
      ["media/a1/post.png", png],
      ["media/a1/photo.jpg", jpeg],
      ["media/a1/photo-long.jpeg", jpeg],
      ["media/a1/LOUD.PNG", png],
      ["media/a1/loop.gif", gif],
      ["media/a1/small.webp", webp],
      ["media/a1/modern.avif", avif],
      ["media/messages/m1.png", png],
    ];
    for (const [name, data] of accepted) {
      assert.equal(await media.restoreCreatorMediaFile(name, data), true, `${name} is restored`);
      assert.ok(readFileSync(stored(name.slice("media/".length))).equals(data), `${name} keeps its bytes`);
    }
    const refused: Array<[string, Buffer, string]> = [
      ["media/a1/page.html", png, "a page name, even with picture bytes"],
      ["media/a1/page.htm", png, "a page name"],
      ["media/a1/drawing.svg", png, "a vector name"],
      ["media/a1/script.js", gif, "a script name"],
      ["media/a1/style.css", jpeg, "a style sheet name"],
      ["media/a1/data.json", png, "a data name"],
      ["media/a1/no-extension", png, "no extension"],
      ["media/a1/trailing.png.", png, "an empty extension"],
      ["media/a1/swapped.png", jpeg, "a JPEG named as a PNG"],
      ["media/a1/swapped.gif", png, "a PNG named as a GIF"],
      ["media/a1/swapped.avif", webp, "a WebP named as an AVIF"],
      ["media/a1/swapped.webp", avif, "an AVIF named as a WebP"],
      ["media/a1/notes.png", text, "a text file named as a picture"],
      ["media/a1/old.bmp", bmp, "a BMP, which a backup never carries"],
      ["media/../outside.png", png, "a path out of the namespace"],
      ["data/a1/post.png", png, "a name outside media/"],
    ];
    for (const [name, data, why] of refused) {
      assert.equal(await media.restoreCreatorMediaFile(name, data), false, `${name} is refused: ${why}`);
    }
    assert.deepEqual(
      readdirSync(join(mediaDir, "a1")).sort(),
      [
        "LOUD.PNG",
        "loop.gif",
        "modern.avif",
        "old-post.png",
        "old-post.png.w320.webp",
        "photo-long.jpeg",
        "photo.jpg",
        "post.png",
        "small.webp",
      ],
      "nothing refused reaches the media folder",
    );
    assert.equal(existsSync(join(dataDir, "gallery/outside.png")), false);

    // ── Serving: the type comes from the bytes, never from the name ──
    // Files already on disk from an older restore were written under any name, so the sender checks too.
    await writeFile(stored("a1/older-page.html"), png);
    await writeFile(stored("a1/older-label.png"), jpeg);
    await writeFile(stored("a1/older-notes.png"), text);
    await writeFile(stored("a1/generated.bmp"), bmp);
    await writeFile(stored("a1/empty.png"), Buffer.alloc(0));

    const engineRequire = createRequire(join(engineRoot, "packages/server/package.json"));
    const fastify = (await import(pathToFileURL(engineRequire.resolve("fastify")).href)).default;
    const server = fastify();
    app = server;
    // Routes set their picture headers on the reply before handing it over, as the feed route does.
    server.get("/media/*", (req: { params: Record<string, string> }, reply: Reply) =>
      media.sendSlurpImageFile(
        reply
          .header("Cache-Control", "private, max-age=300")
          .header("Content-Disposition", 'inline; filename="slurp-x"'),
        `slurp2-media/${req.params["*"]}`,
      ),
    );
    // The feed route names a saved post picture after the stored file's extension.
    server.get("/named/*", (req: { params: Record<string, string> }, reply: Reply) =>
      media.sendSlurpImageFile(
        reply.header("Content-Disposition", `inline; filename="slurp-x${extname(req.params["*"]).toLowerCase()}"`),
        `slurp2-media/${req.params["*"]}`,
      ),
    );
    const get = (path: string) => server.inject({ method: "GET", url: `/media/${path}` });

    const served: Array<[string, string, Buffer]> = [
      ["a1/post.png", "image/png", png],
      ["a1/photo.jpg", "image/jpeg", jpeg],
      ["a1/photo-long.jpeg", "image/jpeg", jpeg],
      ["a1/LOUD.PNG", "image/png", png],
      ["a1/loop.gif", "image/gif", gif],
      ["a1/small.webp", "image/webp", webp],
      ["a1/modern.avif", "image/avif", avif],
      ["a1/older-page.html", "image/png", png],
      ["a1/older-label.png", "image/jpeg", jpeg],
      ["a1/generated.bmp", "image/bmp", bmp],
    ];
    for (const [path, type, data] of served) {
      const response = await get(path);
      assert.equal(response.statusCode, 200, `${path} is served`);
      assert.equal(response.headers["content-type"], type, `${path} is sent as ${type}`);
      assert.equal(response.headers["x-content-type-options"], "nosniff", `${path} is sent with nosniff`);
      assert.equal(
        response.headers["content-disposition"],
        'inline; filename="slurp-x"',
        `${path} keeps its caller's headers`,
      );
      assert.ok(response.rawPayload.equals(data), `${path} sends its bytes unchanged`);
    }
    for (const path of ["a1/older-notes.png", "a1/empty.png", "a1/missing.png"]) {
      const response = await get(path);
      assert.equal(response.statusCode, 404, `${path} is not a picture and is not sent`);
      assert.equal(response.headers["content-disposition"], undefined, `${path}: a 404 is not named as a picture`);
      assert.equal(response.headers["cache-control"], "no-store", `${path}: a 404 is not cached as a picture`);
      assert.match(String(response.headers["content-type"]), /^application\/json/u, `${path} answers in JSON`);
    }

    // ── Saved name: its extension comes from the bytes, like the type ──
    const named: Array<[string, string, string]> = [
      ["a1/post.png", "image/png", "slurp-x.png"],
      ["a1/photo-long.jpeg", "image/jpeg", "slurp-x.jpg"],
      ["a1/modern.avif", "image/avif", "slurp-x.avif"],
      ["a1/older-page.html", "image/png", "slurp-x.png"],
      ["a1/older-label.png", "image/jpeg", "slurp-x.jpg"],
      ["a1/generated.bmp", "image/bmp", "slurp-x.bmp"],
    ];
    for (const [path, type, fileName] of named) {
      const response = await server.inject({ method: "GET", url: `/named/${path}` });
      assert.equal(response.statusCode, 200, `${path} is served by name`);
      assert.equal(response.headers["content-type"], type, `${path} is sent as ${type}`);
      assert.equal(
        response.headers["content-disposition"],
        `inline; filename="${fileName}"`,
        `${path} is saved as ${fileName}`,
      );
    }
    for (const path of ["a1/older-notes.png", "a1/missing.png"]) {
      const response = await server.inject({ method: "GET", url: `/named/${path}` });
      assert.equal(response.statusCode, 404, `${path} is not sent by name`);
      assert.equal(response.headers["content-disposition"], undefined, `${path}: a 404 is not named`);
    }

    // ── Removal takes the cached teaser and width variants; backups carry only originals ──
    assert.deepEqual(
      (await media.listCreatorMediaFiles())
        .map((file) => file.relativePath)
        .filter((path) => path.includes("old-post")),
      ["media/a1/old-post.png"],
      "a width variant stays out of backups",
    );
    await writeFile(stored("a1/old-post.png.teaser-v4.jpg"), jpeg);
    assert.equal(await media.unlinkCreatorMedia("slurp2-media/a1/old-post.png"), true);
    assert.deepEqual(
      readdirSync(join(mediaDir, "a1")).filter((name) => name.startsWith("old-post")),
      [],
      "the original, its teaser and its width variant are gone",
    );
    assert.ok(existsSync(join(oldMedia, "a1/old-post.png")), "removing Slurp's copy leaves the old folder alone");

    // ── The hourly archive sweep leaves an export it finds half written alone ──
    // An export appends its archive in pieces and names it on the job only once it is whole. A sweep that removed the
    // half-written file let the next piece start a new one, and the job handed out the end of an archive.
    type BackupJob = { state: string; detail: string; filePath: string | null; terminalAt: number | null };
    // The whole feed module needs the build's host overlay; the backup jobs only pause its two schedulers. Characters
    // storage comes from that overlay too, and the Engine's own stands in, as in slurp2-reset-activity.
    await writeFile(
      join(overlayRoot, "packages/server/src/slp/features/feed/slp-feed-contract.ts"),
      "export const pauseNoodleAutoPost = async () => () => {};\nexport const pauseSlpRefreshScheduler = pauseNoodleAutoPost;\n",
    );
    await writeFile(
      join(overlayRoot, "packages/server/src/lib/host-characters-storage.ts"),
      'export { createCharactersStorage } from "../services/storage/characters.storage.js";\n',
    );
    const backupJobs = await load<{
      createSlpBackupJobs: (app: unknown, deps: unknown) => { createBackupJob: () => Promise<BackupJob> };
    }>("features/maintenance/slp-backup-jobs.ts");
    const { readStoredZip } = await load<{ readStoredZip: (archive: Buffer) => Array<{ name: string }> }>(
      "modules/maintenance/slp-backup.ts",
    );
    const realSetInterval = globalThis.setInterval;
    let sweep = () => undefined as unknown;
    globalThis.setInterval = ((callback: () => unknown) => {
      sweep = callback;
      return realSetInterval(() => undefined, 2 ** 30);
    }) as typeof setInterval;
    let listed: (() => void) | null = null;
    let halfWritten: (() => void) | null = null;
    let resume = () => undefined as unknown;
    const removals: Array<Promise<unknown>> = [];
    packageFiles.setSlpPackageFiles({
      ...files,
      async list(prefix?: string) {
        const listing = await files.list(prefix);
        // After the sweep's own turns, so a removal it starts from this listing has started.
        if (prefix === "backups/" && listed) setImmediate(listed);
        return listing;
      },
      remove(path: string) {
        const removal = files.remove(path);
        removals.push(removal);
        return removal;
      },
      async append(path: string, data: Uint8Array) {
        await files.append(path, data);
        if (!halfWritten) return;
        halfWritten();
        halfWritten = null;
        await new Promise((resolve) => (resume = resolve));
      },
    } as Files);
    const sweepNow = async (start: () => unknown) => {
      await new Promise<void>((resolve) => {
        listed = resolve;
        start();
      });
      await Promise.all(removals);
    };
    try {
      const noodle = {
        exportSlurpBackup: async () => ({ settings: {}, tables: { accounts: [], posts: [], interactions: [] } }),
      };
      let jobs!: ReturnType<typeof backupJobs.createSlpBackupJobs>;
      // Creating the jobs runs one sweep straight away.
      await sweepNow(() => (jobs = backupJobs.createSlpBackupJobs({}, { noodle })));
      const firstPiece = new Promise<void>((resolve) => (halfWritten = resolve));
      const job = await jobs.createBackupJob();
      await firstPiece;
      await sweepNow(sweep);
      resume();
      while (job.terminalAt === null) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(job.state, "completed", job.detail);
      assert.equal(
        readStoredZip(readFileSync(join(ownRoot, job.filePath!)))[0]?.name,
        "manifest.json",
        "the export the sweep found half written is whole",
      );
    } finally {
      globalThis.setInterval = realSetInterval;
      clearInterval(
        (globalThis as { __slurp2BackupSweepTimer?: ReturnType<typeof setInterval> }).__slurp2BackupSweepTimer,
      );
    }

    // ── A commission picture written before the charge goes when the accept or the delivery throws ──
    // The picture is written first so a paid commission never lacks it; when the write that names it throws, nothing
    // names it any more. The drawing stands in for the image connection and stages through Slurp's own media code.
    packageFiles.setSlpPackageFiles(files);
    await writeFile(
      join(overlayRoot, "packages/server/src/slp/features/messages/commissions/slp-commission-image-operation.ts"),
      [
        'import { stageSlurpMedia } from "../../../base/media/slp-media.js";',
        "export async function generateSlurpCommissionImage() {",
        `  const staged = stageSlurpMedia("slurp2-media/maker", "${png.toString("base64")}", "png");`,
        "  return { mediaPath: staged.filePath, promote: () => staged.promote(), compensate: () => staged.compensate() };",
        "}",
        "export const generateSlurpViewerPhoto = generateSlurpCommissionImage;",
        "",
      ].join("\n"),
    );
    // The thanks and the scheduled delivery come after a successful accept, and they need the whole feed module.
    await writeFile(
      join(overlayRoot, "packages/server/src/slp/features/economy/slp-economy-contract.ts"),
      "export const reactToSlurpPayment = async () => undefined;\n",
    );
    await writeFile(
      join(overlayRoot, "packages/server/src/slp/features/messages/commissions/slp-commission-delivery-service.ts"),
      "export const deliverAutomaticSlurpCommission = async () => undefined;\n",
    );
    const { slpCommissionsRoutes } = await load<{
      slpCommissionsRoutes: (app: unknown, messaging: unknown) => Promise<void>;
    }>("features/messages/commissions/slp-commissions-routes.ts");
    const makerFolder = join(ownRoot, "slurp2-media/maker");
    const picturesWhileWriting: number[] = [];
    const failingWrite = (step: string) => async () => {
      picturesWhileWriting.push((await filesUnder(makerFolder)).length);
      throw new Error(`${step} failed`);
    };
    const commission = { id: "c1", viewerAccountId: "fan", creatorAccountId: "maker", price: 10, brief: "A harbour." };
    let commissionState = "quoted";
    const commissionsApp = fastify();
    try {
      commissionsApp.decorate("db", {});
      await slpCommissionsRoutes(commissionsApp, {
        messages: {
          getCommission: async () => ({ ...commission, state: commissionState }),
          acceptCommission: failingWrite("accept"),
          deliverCommission: failingWrite("delivery"),
        },
        slurp: {
          getNoodlerAccountById: async () => ({ id: "maker", sourceKind: "character" }),
          getSettings: async () => ({ walletEnabled: false }),
        },
        ownsCreator: async () => true,
        requireViewer: async () => ({ id: "fan" }),
      });
      const accept = await commissionsApp.inject({
        method: "POST",
        url: "/messages/commissions/c1/accept",
        payload: { personaId: "fan" },
      });
      assert.equal(accept.statusCode, 500, accept.body);
      assert.deepEqual(await filesUnder(makerFolder), [], "the picture goes when the accept throws");
      commissionState = "accepted";
      const deliver = await commissionsApp.inject({
        method: "POST",
        url: "/messages/commissions/c1/deliver",
        payload: { personaId: "maker", content: "Here it is.", generateImage: true },
      });
      assert.equal(deliver.statusCode, 500, deliver.body);
      assert.deepEqual(await filesUnder(makerFolder), [], "the picture goes when the delivery throws");
      assert.deepEqual(picturesWhileWriting, [1, 1], "each picture was written before its accept or delivery ran");
    } finally {
      await commissionsApp.close();
    }
  } finally {
    await app?.close();
    await rm(overlayRoot, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
  console.log("slurp2 restore media regression passed");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
