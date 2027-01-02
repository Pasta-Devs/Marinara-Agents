import assert from "node:assert/strict";
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPackageFiles, packageFilesRoot } from "./fixtures/package-files.mjs";

// Rows nobody can see are removed, and writes that change nothing are not made, on a real file store.
// Needs MARINARA_ENGINE_ROOT (a built staging Engine checkout); run it with tests/tsconfig.kits.json.
const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

async function main() {
  const overlayRoot = await mkdtemp(join(tmpdir(), "slurp2-row-growth-source-"));
  const dataDir = await mkdtemp(join(tmpdir(), "slurp2-row-growth-data-"));
  Object.assign(process.env, {
    AUTO_CREATE_DEFAULT_CONNECTION: "false",
    DATA_DIR: dataDir,
    LOG_LEVEL: "silent",
    MARINARA_ENV_FILE: join(dataDir, ".env"),
    MARINARA_LITE: "true",
    NODE_ENV: "test",
  });
  const load = <T>(path: string) => import(pathToFileURL(join(overlayRoot, "packages", path)).href) as Promise<T>;
  let db: any = null;

  try {
    await mkdir(join(overlayRoot, "packages/server"), { recursive: true });
    await cp(join(engineRoot, "package.json"), join(overlayRoot, "package.json"));
    await cp(join(engineRoot, "packages/server/package.json"), join(overlayRoot, "packages/server/package.json"));
    await cp(join(engineRoot, "packages/server/src"), join(overlayRoot, "packages/server/src"), { recursive: true });
    await cp(join(engineRoot, "packages/shared"), join(overlayRoot, "packages/shared"), { recursive: true });
    // Slurp imports two names the live Engine no longer has: its prompt keys, taken from the captured sources,
    // and the header the host runtime overlay adds to automatic generation requests.
    const prompts = "packages/server/src/services/prompt-overrides";
    await cp(join(repoRoot, "sources/engine", prompts), join(overlayRoot, prompts), { recursive: true, force: true });
    await appendFile(
      join(overlayRoot, "packages/server/src/services/generation/connection-admission.ts"),
      '\nexport const AUTOMATIC_GENERATION_HEADER = "x-test";\n',
    );
    await cp(join(repoRoot, "packages/slurp2/src/engine/packages"), join(overlayRoot, "packages"), {
      recursive: true,
      force: true,
    });
    // Slurp2's schema takes the host's `slurp.ts` name; the host's legacy schema stays in its barrel.
    // Slurp builds on the host-runtime overlay, whose characters storage reads characters and personas through the
    // Engine (Marinara-Agents#2230, #2242). Here the live Engine source is the host, so its own storage stands in.
    await writeFile(
      join(overlayRoot, "packages/server/src/lib/host-characters-storage.ts"),
      'export { createCharactersStorage } from "../services/storage/characters.storage.js";\n',
    );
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

    const [
      { createFileNativeDB },
      schema,
      { createSlurpStorage },
      { setSlpPackageFiles },
      { createCharactersStorage },
      campaigns,
      { startSlurpAutopurgeScheduler },
      fanActivity,
      live,
      { createSlurpLiveStorage },
      { slpLiveRoutes },
      { slpLiveStart },
      { SLP_EXTENSION_KEYS },
      { eq },
      { claimSlurpBackup },
      { claimSlurpDataDeletion },
      { tryCreatorAccountOperation },
      { runSlurpAutopurge },
      { setSlurpWorldOffsetMs },
      { createSlurpFirstPostQueue, slpLatestPostSince },
    ] = await Promise.all(
      [
        "server/src/db/file-backed-store.ts",
        "server/src/db/schema/slurp.ts",
        "server/src/slp/data/slp-storage.ts",
        "server/src/slp/base/host/slp-package-files.ts",
        "server/src/services/storage/characters.storage.ts",
        "server/src/slp/data/feed/slp-campaign-storage.ts",
        "server/src/slp/features/maintenance/slp-autopurge-scheduler-service.ts",
        "server/src/slp/features/audience/slp-fan-activity-operation.ts",
        "server/src/slp/features/live/slp-live-service.ts",
        "server/src/slp/data/live/slp-live-storage.ts",
        "server/src/slp/features/live/slp-live-routes.ts",
        "shared/src/slp/slp-live.ts",
        "shared/src/slp/slp-extensions.ts",
        "server/src/db/file-query.ts",
        "server/src/slp/base/locking/slp-operation-lock.ts",
        "server/src/slp/base/locking/slp-data-deletion-state.ts",
        "server/src/slp/base/locking/slp-account-operation-lock.ts",
        "server/src/slp/features/maintenance/slp-autopurge.ts",
        "shared/src/slp/slp-world-clock.ts",
        "server/src/slp/features/onboarding/slp-first-post-queue-service.ts",
      ].map((path) => load<any>(path)),
    );

    const files = createPackageFiles(dataDir, { packageId: "slurp2" });
    setSlpPackageFiles(files);
    db = await createFileNativeDB();
    await db._fileStore.registerTables(Object.values(schema));
    const storage = createSlurpStorage(db);

    // Counts every write, inside transactions too.
    let writes = 0;
    const written: unknown[] = [];
    const counted = (target: any) => {
      for (const name of ["insert", "update", "delete"]) {
        const original = target[name].bind(target);
        target[name] = (...args: unknown[]) => {
          writes += 1;
          written.push(args[0]);
          return original(...args);
        };
      }
      return target;
    };
    counted(db);
    const transaction = db.transaction.bind(db);
    db.transaction = (run: (tx: any) => unknown) => transaction((tx: any) => run(tx === db ? tx : counted({ ...tx })));
    const writesDuring = async (run: () => Promise<unknown>) => {
      writes = 0;
      await run();
      return writes;
    };

    const now = new Date();
    const iso = (offset: number) => new Date(now.getTime() + offset).toISOString();
    const rows = async (table: any) => (await db.select().from(table)) as any[];
    const rowById = async (table: any, id: string) => (await rows(table)).find((row) => row.id === id);
    const picture = async (name: string) => {
      await files.write(`slurp2-media/${name}`, "x");
      return `slurp2-media/${name}`;
    };
    const exists = (path: string) => existsSync(join(packageFilesRoot(dataDir, "slurp2"), path));

    // Campaigns.
    const campaign = async (id: string, status: string, expiresAt: string) => {
      await db.insert(schema.slurpContentCampaigns).values({
        id,
        creatorAccountId: "c",
        status,
        createdAt: iso(0),
        expiresAt,
      });
      await db.insert(schema.slurpContentCampaignStages).values({
        id: `${id}-stage`,
        campaignId: id,
        creatorAccountId: "c",
        kind: "set",
        position: "0",
        access: "locked",
        status: "planned",
        opportunityId: null,
        postId: null,
        dueAt: iso(0),
        completedAt: null,
      });
    };
    const campaignIds = async () => (await rows(schema.slurpContentCampaigns)).map((row) => row.id).sort();
    const stageIds = async () => (await rows(schema.slurpContentCampaignStages)).map((row) => row.campaignId).sort();

    await campaign("open", "open", iso(DAY));
    await campaign("unreadable", "open", "soon");
    assert.equal(await writesDuring(() => campaigns.sweepSlurpCampaigns(db)), 0, "an idle sweep writes nothing");

    await campaign("closed", "closed", iso(DAY));
    await campaign("expired", "open", iso(-MINUTE));
    await campaign("unreadable-closed", "closed", "soon");
    assert.equal(await campaigns.sweepSlurpCampaigns(db, 2), 2, "one pass takes at most the limit");
    assert.equal((await campaignIds()).length, 3);
    await campaigns.sweepSlurpCampaigns(db);
    assert.deepEqual(await campaignIds(), ["open", "unreadable"]);
    assert.deepEqual(await stageIds(), ["open", "unreadable"]);
    // The planner's path: an unreadable expiry is neither offered nor deleted.
    const offered = await campaigns.listOpenSlurpCampaignStages(db, "c", now);
    assert.deepEqual(
      offered.map((stage: any) => stage.campaignId),
      ["open"],
    );
    assert.deepEqual(await campaignIds(), ["open", "unreadable"]);

    // The sweep waits for a backup or a data deletion, and does not get in a Creator's way.
    for (const claim of [claimSlurpBackup, claimSlurpDataDeletion]) {
      await campaign("held", "closed", iso(DAY));
      const release = claim();
      assert.equal(await campaigns.sweepSlurpCampaigns(db), 0);
      assert.ok((await campaignIds()).includes("held"), "nothing is deleted while the data is held");
      release();
      assert.equal(await campaigns.sweepSlurpCampaigns(db), 1);
    }
    await campaign("busy", "closed", iso(DAY));
    let accepted: boolean | null = null;
    const counting = db.transaction;
    db.transaction = async (run: (tx: any) => unknown) => {
      accepted = (await tryCreatorAccountOperation("c", async () => true)).acquired;
      return counting(run);
    };
    await campaigns.sweepSlurpCampaigns(db);
    db.transaction = counting;
    assert.equal(accepted, true, "a Creator operation is accepted during a sweep");

    const opened = await campaigns.openSlurpCampaign(db, { creatorAccountId: "c", opportunityId: "slot", at: now });
    for (const stage of await rows(schema.slurpContentCampaignStages))
      if (stage.campaignId === opened && stage.position !== "0")
        await db
          .update(schema.slurpContentCampaignStages)
          .set({ status: "skipped" })
          .where(eq(schema.slurpContentCampaignStages.id, stage.id));
    await campaigns.completeSlurpCampaignStageFor(db, "slot", { at: now, postId: "post" });
    assert.ok(!(await campaignIds()).includes(opened), "a finished campaign is deleted, not marked closed");
    assert.ok(!(await stageIds()).includes(opened));

    await campaign("later", "closed", iso(DAY));
    const teardowns: Array<() => Promise<void>> = [];
    await storage.updateSettings({ autopurgeEnabled: false });
    const scheduler = startSlurpAutopurgeScheduler({ db }, (stop: () => Promise<void>) => teardowns.push(stop));
    await scheduler.pollNow();
    assert.ok((await campaignIds()).includes("later"), "nothing is swept on the startup poll");
    await scheduler.pollNow();
    assert.ok(!(await campaignIds()).includes("later"), "the next poll sweeps with autopurge off");
    for (const stop of teardowns) await stop();

    // A Creator that can publish.
    await storage.updateSettings({ autoPostingScheduleEnabled: true, postsPerDay: 4 });
    const characters = createCharactersStorage(db);
    const creator = async (name: string, autoPosting: boolean) => {
      const character = await characters.create({ name, description: "d" });
      const account = await storage.upsertAccountFromProfile({
        kind: "character",
        entityId: character.id,
        displayName: name,
      });
      await db
        .update(schema.slpAccounts)
        .set({
          sourceKind: "character",
          sourceEntityId: character.id,
          settings: JSON.stringify({ scheduler: { autoPosting: { enabled: autoPosting } } }),
        })
        .where(eq(schema.slpAccounts.id, account.id));
      return { id: account.id as string, character };
    };
    const writer = (await creator("Writer", true)).id;
    const quiet = (await creator("Quiet", false)).id;

    const prepared = async (
      id: string,
      values: {
        state?: string;
        updatedAt?: string;
        publishAt?: string;
        creator?: string;
        payload?: unknown;
        postGone?: boolean;
      },
    ) => {
      // A published row has its post; without one the repair pass would treat the post as deleted.
      const postId = values.state === "published" && !values.postGone ? `post-of-${id}` : null;
      if (postId) await addPost(postId, { noodlerPreparedPostId: id });
      await db.insert(schema.slpCreatorPreparedPosts).values({
        id,
        creatorAccountId: values.creator ?? writer,
        generatedAt: iso(-DAY),
        publishAt: values.publishAt ?? iso(-MINUTE),
        payload: JSON.stringify(values.payload ?? {}),
        policyFingerprint: "",
        state: values.state ?? "prepared",
        publishedPostId: postId,
        imageState: "none",
        imageClaimToken: null,
        imageClaimLeaseUntil: null,
        updatedAt: values.updatedAt ?? iso(0),
      });
    };
    const addPost = (id: string, metadata: Record<string, unknown>) =>
      db.insert(schema.slpPosts).values({
        id,
        authorAccountId: "someone",
        content: "c",
        source: "generated",
        access: "public",
        metadata: JSON.stringify(metadata),
        authorSnapshot: "{}",
        createdAt: iso(-10 * DAY),
        updatedAt: iso(-10 * DAY),
      });
    const preparedRow = (id: string) => rowById(schema.slpCreatorPreparedPosts, id);
    const withPicture = (path: string, content = "Hello") => ({
      title: "t",
      content,
      access: "public",
      compiledPrompt: "long",
      metadata: { noodlerMediaPath: path },
    });
    const kept = (path: string) => JSON.stringify({ metadata: { noodlerMediaPath: path } });

    // Publishing empties the payload, and the post keeps the picture.
    const published = await picture("published.png");
    await prepared("publish", { payload: withPicture(published) });
    await storage.publishDueNoodlerPreparedPosts(now);
    assert.equal((await preparedRow("publish")).state, "published");
    assert.equal((await preparedRow("publish")).payload, "{}");
    assert.ok(exists(published));

    // These three discards keep only the picture path; pruning removes the picture, unless something else uses it.
    const discards = [
      ["missing", { creator: "nobody" }, "Hello"],
      ["off", { creator: quiet }, "Hello"],
      ["empty", {}, "  "],
    ] as const;
    // The writer just posted, so lift the spacing rule.
    await db.delete(schema.slpPosts).where(eq(schema.slpPosts.authorAccountId, writer));
    for (const [id, values, content] of discards) {
      const path = await picture(`${id}.png`);
      await prepared(id, { ...values, payload: withPicture(path, content) });
      await storage.publishDueNoodlerPreparedPosts(now);
      assert.equal((await preparedRow(id)).state, "discarded", id);
      assert.equal((await preparedRow(id)).payload, kept(path), id);
      assert.ok(exists(path), `${id}: picture left to pruning`);
    }
    await prepared("manual", { publishAt: iso(2 * DAY), payload: withPicture(await picture("manual.png")) });
    await storage.discardNoodlerPreparedPost("manual", now);
    assert.equal((await preparedRow("manual")).payload, kept("slurp2-media/manual.png"));

    // Pruning: two days of rest and a slot in the past, both.
    await db.delete(schema.slpCreatorPreparedPosts);
    const old = iso(-2 * DAY - MINUTE);
    await prepared("young", { state: "published", updatedAt: iso(-2 * DAY + MINUTE) });
    await prepared("old", { state: "published", updatedAt: old });
    await prepared("ahead", { state: "discarded", updatedAt: old, publishAt: iso(DAY) });
    await prepared("bad-publish", { state: "discarded", updatedAt: old, publishAt: "soon" });
    await prepared("bad-updated", { state: "discarded", updatedAt: "once" });
    await prepared("waiting", { state: "scheduled", updatedAt: old, publishAt: iso(DAY) });
    await prepared("ready", { updatedAt: old, publishAt: iso(DAY) });
    await prepared("overdue-slot", { state: "scheduled", updatedAt: old });
    await prepared("overdue-post", { updatedAt: old });
    const lonely = await picture("lonely.png");
    const onPost = await picture("on-post.png");
    const onMessage = await picture("on-message.png");
    const fromPublished = await picture("from-published.png");
    await prepared("lonely", { state: "discarded", updatedAt: old, payload: withPicture(lonely) });
    await prepared("on-post", { state: "discarded", updatedAt: old, payload: withPicture(onPost) });
    await prepared("on-message", { state: "discarded", updatedAt: old, payload: withPicture(onMessage) });
    await prepared("from-published", { state: "published", updatedAt: old, payload: withPicture(fromPublished) });
    await addPost("holder", { noodlerMediaPath: onPost });
    await db.insert(schema.slurpMessages).values({
      id: "message",
      threadId: "t",
      senderAccountId: "someone",
      content: "c",
      metadata: JSON.stringify({ noodlerMediaPath: onMessage }),
      createdAt: iso(0),
    });
    const stays = ["ahead", "bad-publish", "bad-updated", "overdue-post", "overdue-slot", "ready", "waiting", "young"];
    const preview = await storage.previewUnusedSlurpData();
    assert.equal(preview.preparedPosts, 5, "Delete unused data counts the same rows");
    await storage.reconcileNoodlerPreparedPosts(now);
    const left = (await rows(schema.slpCreatorPreparedPosts)).map((row) => row.id);
    for (const id of ["old", "lonely", "on-post", "on-message", "from-published"]) assert.ok(!left.includes(id), id);
    for (const id of stays) assert.ok(left.includes(id), id);
    assert.ok(!exists(lonely), "a picture only the pruned row named is removed");
    assert.ok(exists(onPost) && exists(onMessage), "a shared picture stays");
    assert.ok(exists(fromPublished), "a published row never removes a file");

    const button = await picture("button.png");
    await prepared("button", { state: "discarded", updatedAt: old, payload: withPicture(button) });
    await storage.deleteUnusedSlurpData();
    assert.equal(await preparedRow("button"), undefined);
    assert.ok(!exists(button));

    // Old discarded rows whose pictures are already gone cost no folder listing and no unlink.
    await db.delete(schema.slpCreatorPreparedPosts);
    const calls: string[] = [];
    const real = { list: files.list, remove: files.remove, stat: files.stat };
    const spy = () => {
      files.list = (...args: any[]) => (calls.push("list"), real.list.apply(files, args));
      files.remove = (...args: any[]) => (calls.push("remove"), real.remove.apply(files, args));
    };
    for (let i = 0; i < 20; i += 1)
      await prepared(`gone-${i}`, {
        state: "discarded",
        updatedAt: old,
        payload: withPicture(`slurp2-media/gone-${i}.png`),
      });
    spy();
    await storage.reconcileNoodlerPreparedPosts(now);
    Object.assign(files, real);
    assert.equal((await rows(schema.slpCreatorPreparedPosts)).length, 0);
    assert.deepEqual(calls, []);

    // One file written two ways, a file outside the folder, and pictures other rows share.
    await files.write("slurp2-media/acct/slash.png", "x");
    await files.write("other/foreign.png", "x");
    const onMedia = await picture("on-media.png");
    const onCommission = await picture("on-commission.png");
    const onPrepared = await picture("on-prepared.png");
    await addPost("slash-holder", { noodlerMediaPath: "slurp2-media/acct/slash.png" });
    await db.insert(schema.slpPostMedia).values({
      id: "attachment",
      postId: "slash-holder",
      position: 1,
      imageUrl: "/u",
      mediaPath: onMedia,
      createdAt: iso(0),
    });
    await db.insert(schema.slurpCommissions).values({
      id: "commission",
      threadId: "t",
      viewerAccountId: "v",
      creatorAccountId: writer,
      brief: "b",
      price: "1",
      state: "delivered",
      mediaPath: onCommission,
      createdAt: iso(0),
      updatedAt: iso(0),
    });
    await prepared("other-row", { publishAt: iso(DAY), payload: withPicture(onPrepared) });
    const shared = {
      backslash: "slurp2-media/acct\\slash.png",
      foreign: "other/foreign.png",
      media: onMedia,
      commissioned: onCommission,
      queued: onPrepared,
    };
    for (const [id, path] of Object.entries(shared))
      await prepared(id, { state: "discarded", updatedAt: old, payload: withPicture(path) });
    await storage.reconcileNoodlerPreparedPosts(now);
    assert.deepEqual(
      (await rows(schema.slpCreatorPreparedPosts)).map((row) => row.id),
      ["other-row"],
    );
    for (const path of ["slurp2-media/acct/slash.png", "other/foreign.png", onMedia, onCommission, onPrepared])
      assert.ok(exists(path), `${path} stays`);

    // A failed unlink keeps the row; a failed existence check counts as present.
    const locked = await picture("locked.png");
    const unsure = await picture("unsure.png");
    await prepared("locked", { state: "discarded", updatedAt: old, payload: withPicture(locked) });
    await prepared("unsure", { state: "discarded", updatedAt: old, payload: withPicture(unsure) });
    files.remove = (path: string) =>
      path === locked ? Promise.reject(new Error("locked")) : real.remove.call(files, path);
    files.stat = (path: string) =>
      path === unsure ? Promise.reject(new Error("unsure")) : real.stat.call(files, path);
    await storage.reconcileNoodlerPreparedPosts(now);
    Object.assign(files, real);
    assert.ok(await preparedRow("locked"), "a row whose file could not be removed stays");
    assert.equal(await preparedRow("unsure"), undefined);
    assert.ok(!exists(unsure));

    // Rows the schedule switch and autopurge touch are stamped in world time.
    await db.delete(schema.slpCreatorPreparedPosts);
    setSlurpWorldOffsetMs(5 * DAY);
    const stamped = async (id: string) => Date.parse((await preparedRow(id)).updatedAt) - now.getTime();
    await storage.updateSettings({ autoPostingScheduleEnabled: false });
    await prepared("switched", {});
    await storage.updateSettings({ autoPostingScheduleEnabled: true });
    assert.ok((await stamped("switched")) >= 5 * DAY, "schedule switch");
    // The switch drops only posts due in world time, which a restored checkpoint can set behind real time.
    for (const offset of [-5 * DAY, 5 * DAY]) {
      setSlurpWorldOffsetMs(offset);
      const [due, ahead] = [`due-${offset}`, `ahead-${offset}`];
      await storage.updateSettings({ autoPostingScheduleEnabled: false });
      await prepared(due, { publishAt: iso(offset - MINUTE) });
      const path = await picture(`${ahead}.png`);
      await prepared(ahead, { publishAt: iso(offset + DAY), payload: withPicture(path) });
      await storage.updateSettings({ autoPostingScheduleEnabled: true });
      assert.equal((await preparedRow(due)).state, "discarded", due);
      assert.equal((await preparedRow(ahead)).state, "prepared", ahead);
      assert.ok(exists(path), `${ahead}: picture kept`);
    }
    setSlurpWorldOffsetMs(5 * DAY);
    await addPost("purged", {});
    await db
      .update(schema.slpPosts)
      .set({ authorAccountId: writer, createdAt: iso(-90 * DAY) })
      .where(eq(schema.slpPosts.id, "purged"));
    await prepared("after-purge", { state: "published", postGone: true });
    await db
      .update(schema.slpCreatorPreparedPosts)
      .set({ publishedPostId: "purged" })
      .where(eq(schema.slpCreatorPreparedPosts.id, "after-purge"));
    await storage.updateSettings({ autopurgeEnabled: true, autopurgeKeepPosts: false });
    assert.equal((await runSlurpAutopurge(db)).status, "completed");
    assert.ok((await stamped("after-purge")) >= 5 * DAY, "autopurge");
    setSlurpWorldOffsetMs(0);
    await storage.updateSettings({ autopurgeEnabled: false });

    // Posts and comments carry the world date, like the queue and the marks they are compared with.
    await db.insert(schema.slurpPopulation).values({
      id: "commenter",
      seed: "commenter",
      handle: "commenter",
      displayName: "Commenter",
      archetype: "regular",
      joinedAt: iso(0),
      lastActiveAt: iso(0),
    });
    for (const offset of [-5 * DAY, 5 * DAY]) {
      setSlurpWorldOffsetMs(offset);
      await db.delete(schema.slpCreatorPreparedPosts);
      await db.delete(schema.slpPosts);
      const inWorld = (value: string, label: string) =>
        assert.ok(Math.abs(Date.parse(value) - Date.now() - offset) < MINUTE, `${label} at ${offset}: ${value}`);
      await createSlurpFirstPostQueue(db).enqueue(`first-${offset}`, [writer]);
      const manual = await storage.createNoodlerPost({ authorAccountId: writer, content: "Manual" });
      inWorld(manual.createdAt, "manual post");
      const job = (await rows(schema.slpCreatorFirstPostJobs)).find((row) => row.executionId === `first-${offset}`);
      assert.equal(await slpLatestPostSince(db, writer, job.createdAt), manual.id, "the first post is found");
      const activity = await storage.createPost({ authorAccountId: writer, content: "Activity" });
      inWorld(activity.createdAt, "activity post");
      const comment = await storage.createNoodlerWorldInteraction(manual.id, {
        creatorAccountId: writer,
        actorId: "commenter",
        type: "reply",
        content: "Hi",
      });
      inWorld(comment.interaction.createdAt, "comment");
      const created = await storage.upsertAccountFromProfile({
        kind: "character",
        entityId: `new-${offset}`,
        displayName: "New",
      });
      inWorld((await rowById(schema.slpAccounts, created.id)).createdAt, "account");
      await new Promise((done) => setTimeout(done, 5));
      await storage.updateNoodlerPost(manual.id, { content: "Edited" });
      const signal = await storage.getNoodlerViewerSignal([writer], [], null);
      assert.equal(signal.updatedPostId, manual.id, "an edit is the latest change");
      // The next post is a day later, so the spacing rule lets it through. A post an older version dated ahead does not count.
      await addPost(`ahead-of-world-${offset}`, {});
      await db
        .update(schema.slpPosts)
        .set({ authorAccountId: writer, createdAt: iso(offset + 3 * DAY) })
        .where(eq(schema.slpPosts.id, `ahead-of-world-${offset}`));
      const next = `next-${offset}`;
      await prepared(next, { publishAt: iso(offset + DAY), payload: { content: "Next", metadata: {} } });
      await storage.publishDueNoodlerPreparedPosts(new Date(now.getTime() + offset + DAY));
      assert.equal((await preparedRow(next)).state, "published", next);
    }
    // Far behind real time, a new post is not old for autopurge.
    setSlurpWorldOffsetMs(-90 * DAY);
    const fresh = await storage.createNoodlerPost({ authorAccountId: writer, content: "Fresh" });
    await storage.updateSettings({ autopurgeEnabled: true, autopurgeKeepPosts: false });
    assert.equal((await runSlurpAutopurge(db)).status, "completed");
    assert.ok(await rowById(schema.slpPosts, fresh.id), "autopurge keeps a new post");
    setSlurpWorldOffsetMs(0);
    await storage.updateSettings({ autopurgeEnabled: false });

    // A published row whose post is gone and whose slot is still ahead is prepared again, then discarded.
    await db.delete(schema.slpCreatorPreparedPosts);
    await db.delete(schema.slpPosts);
    await prepared("repair", { state: "published", publishAt: iso(MINUTE), postGone: true });
    await storage.reconcileNoodlerPreparedPosts(now);
    assert.equal((await preparedRow("repair")).state, "prepared");
    await storage.reconcileNoodlerPreparedPosts(now);
    await storage.publishDueNoodlerPreparedPosts(new Date(now.getTime() + 2 * MINUTE));
    assert.equal((await preparedRow("repair")).state, "discarded");
    assert.equal((await preparedRow("repair")).payload, "{}");
    assert.equal((await rows(schema.slpPosts)).length, 0);

    // Budget time: written after ten minutes or an unreadable value, always returned live.
    await db.delete(schema.slpCreatorReserveState);
    await storage.ensureNoodlerReserveState(now);
    const stored = async () => (await rows(schema.slpCreatorReserveState))[0].lastObservedBudgetTime;
    const at = (offset: number) => new Date(now.getTime() + offset);
    let state: any;
    assert.equal(await writesDuring(async () => (state = await storage.ensureNoodlerReserveState(at(9 * MINUTE)))), 0);
    assert.equal(state.lastObservedBudgetTime, iso(9 * MINUTE));
    await storage.claimNoodlerAutomaticAttempt("text", 100, at(9 * MINUTE));
    assert.equal(await stored(), iso(0));
    await storage.claimNoodlerAutomaticAttempt("text", 100, at(10 * MINUTE));
    assert.equal(await stored(), iso(10 * MINUTE));
    await storage.ensureNoodlerReserveState(at(20 * MINUTE));
    assert.equal(await stored(), iso(20 * MINUTE));
    await db.update(schema.slpCreatorReserveState).set({ lastObservedBudgetTime: "never" });
    await storage.ensureNoodlerReserveState(at(21 * MINUTE));
    assert.equal(await stored(), iso(21 * MINUTE));

    // Account upsert.
    const profile = {
      kind: "character" as const,
      entityId: "same",
      displayName: "Same",
      avatarUrl: "/a.png",
      avatarCrop: { x: 0, y: 0, width: 1, height: 1 },
      syncIdentity: true,
    };
    await storage.upsertAccountFromProfile(profile);
    await storage.upsertAccountFromProfile(profile);
    assert.equal(await writesDuring(() => storage.upsertAccountFromProfile(profile)), 0, "unchanged profile");
    assert.ok((await writesDuring(() => storage.upsertAccountFromProfile({ ...profile, displayName: "New" }))) > 0);

    // Fan plan: the same plan twice writes once.
    await storage.updateSettings({ fanActivityEnabled: true });
    await fanActivity.runCreatorFanActivity({ db, mode: "automatic", at: now });
    assert.equal((await rows(schema.slpCreatorFanActivityState)).length, 1);
    // The second pass marks the overdue runs skipped, a real change; after it the plan is settled.
    await fanActivity.runCreatorFanActivity({ db, mode: "automatic", at: now });
    assert.equal(await writesDuring(() => fanActivity.runCreatorFanActivity({ db, mode: "automatic", at: now })), 0);
    await db.update(schema.slpCreatorFanActivityState).set({ plan: "{}" });
    assert.ok((await writesDuring(() => fanActivity.runCreatorFanActivity({ db, mode: "automatic", at: now }))) > 0);

    // Live: an idle poll writes nothing; a new minute, a tip and a close still save.
    const liveStorage = createSlurpLiveStorage(db);
    const settings = await storage.getSettings();
    const show = {
      id: "show",
      hostKind: "player" as const,
      hostId: writer,
      startedAt: iso(0),
      endsAt: iso(30 * MINUTE),
      endedAt: null,
      state: slpLiveStart({ level: "none", fans: 0, priceScale: 1 }),
      watchedAt: null,
      createdAt: iso(0),
    };
    await liveStorage.create(show);
    const simulate = (offset: number) => live.simulateSlurpLiveShow(db, show, settings, at(offset));
    assert.ok((await writesDuring(() => simulate(MINUTE))) > 0, "a new minute saves");
    assert.equal(await writesDuring(() => simulate(MINUTE + 1000)), 0, "an idle pass saves nothing");

    let handler: any;
    await slpLiveRoutes(
      {
        db,
        get: (path: string, run: unknown) => path === "/slurp/live/:id" && (handler = run),
        post: () => undefined,
      },
      { noodle: { getSettings: async () => ({ ...settings, [SLP_EXTENSION_KEYS.live]: true }) } },
    );
    const poll = () => handler({ params: { id: "show" }, query: {} }, { code: () => ({ send: () => undefined }) });
    await poll();
    assert.equal(await writesDuring(poll), 0, "an idle poll writes nothing");

    for (let i = 0; i < 10; i += 1)
      await db.insert(schema.slurpPopulation).values({
        id: `fan-${i}`,
        seed: `seed-${i}`,
        handle: `fan${i}`,
        displayName: `Fan ${i}`,
        archetype: "regular",
        joinedAt: iso(0),
        lastActiveAt: iso(0),
      });
    // Fans tip around their active hour, 12 UTC by default, so the show cannot start at the time of the run.
    const noon = new Date(now).setUTCHours(12, 0, 0, 0);
    const fromNoon = (offset: number) => new Date(noon + offset);
    const tipped = {
      ...show,
      id: "tipped",
      startedAt: fromNoon(0).toISOString(),
      endsAt: fromNoon(120 * MINUTE).toISOString(),
    };
    await liveStorage.create(tipped);
    written.length = 0;
    const after = await live.simulateSlurpLiveShow(db, tipped, settings, fromNoon(100 * MINUTE));
    assert.ok(after.state.raised > 0, "the room tipped");
    const saves = written.filter((table) => table === schema.slurpLiveShows).length;
    assert.ok(saves > 1, "each minute with a tip saves at once, before the final save");

    const closed = await simulate(31 * MINUTE);
    assert.equal(closed.endedAt, iso(30 * MINUTE));
    assert.equal((await liveStorage.get("show")).endedAt, iso(30 * MINUTE));

    console.log("slurp2 row growth regression checks passed");
  } finally {
    await db?._fileStore.close();
    await rm(overlayRoot, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
