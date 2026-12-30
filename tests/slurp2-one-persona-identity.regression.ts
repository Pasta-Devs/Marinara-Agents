import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPackageFiles } from "./fixtures/package-files.mjs";

// A persona has a fan account and may run a Creator page: two rows, one person (#3160). The real routes and the
// real storage run against a file database, with a fake model that keeps each prompt. Needs MARINARA_ENGINE_ROOT (a
// built staging Engine checkout); run it with tests/tsconfig.kits.json.
const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));

type Row = Record<string, string | null>;
type FileDb = {
  select: () => { from: (table: unknown) => Promise<Row[]> };
  insert: (table: unknown) => { values: (row: unknown) => Promise<void> };
  delete: (table: unknown) => { where: (condition: unknown) => Promise<void> };
  _fileStore: { close: () => Promise<void>; registerTables: (tables: unknown[]) => Promise<void> };
};
type Snapshot = { handle: string; displayName: string };
type Interaction = { id: string; actorAccountId: string; type: string; content: string; actorSnapshot: Snapshot };
type Storage = {
  createNoodlerAccount: (kind: string, entityId: string, profile: Row) => Promise<{ id: string; handle: string }>;
  updateNoodlerStageProfile: (id: string, profile: Row) => Promise<{ handle: string }>;
  listAccounts: () => Promise<unknown>;
  listNoodlerInteractions: (postIds: string[]) => Promise<Interaction[]>;
  updateSettings: (patch: Record<string, unknown>) => Promise<unknown>;
};
type Route = {
  method: string;
  path: string;
  handler: (web: Request, input: Record<string, unknown>) => Promise<Response>;
};

async function main() {
  const overlayRoot = await mkdtemp(join(tmpdir(), "slurp2-one-persona-source-"));
  const dataDir = await mkdtemp(join(tmpdir(), "slurp2-one-persona-data-"));
  Object.assign(process.env, {
    AUTO_CREATE_DEFAULT_CONNECTION: "false",
    DATA_DIR: dataDir,
    LOG_LEVEL: "silent",
    MARINARA_ENV_FILE: join(dataDir, ".env"),
    MARINARA_LITE: "true",
    NODE_ENV: "test",
  });
  const load = <T>(path: string) => import(pathToFileURL(join(overlayRoot, path)).href) as Promise<T>;
  let db: FileDb | null = null;
  const prompts: string[] = [];
  const personas: string[] = [];
  const provider = {
    chatComplete: async (messages: Array<{ content: unknown }>) => {
      prompts.push(messages.map((entry) => (typeof entry.content === "string" ? entry.content : "")).join("\n"));
      const content = JSON.stringify({ content: "Good to see you.", moodShift: "up", remember: [], stateSignals: [] });
      return { content, finishReason: "stop" };
    },
  };

  try {
    await mkdir(join(overlayRoot, "packages/server"), { recursive: true });
    await cp(join(engineRoot, "package.json"), join(overlayRoot, "package.json"));
    await cp(join(engineRoot, "packages/server/package.json"), join(overlayRoot, "packages/server/package.json"));
    // The tree the package is built from (scripts/build-feature-packages.mjs); the Engine brings only the database.
    for (const source of ["sources/engine", "sources/host-runtime-overlay", "packages/slurp2/src/engine"])
      await cp(join(repoRoot, source), overlayRoot, { recursive: true, force: true });
    for (const [place, from] of [
      ["", ""],
      ["packages/server", "packages/server"],
      ["packages/shared", "packages/server"],
    ] as const)
      await symlink(join(engineRoot, from, "node_modules"), join(overlayRoot, place, "node_modules"), "dir");

    const server = "packages/server/src";
    const [{ createFileNativeDB }, { eq }, schema, storageModule, { setSlpPackageFiles }, routes, web, engine] =
      await Promise.all([
        import(pathToFileURL(join(engineRoot, server, "db/file-backed-store.ts")).href) as Promise<{
          createFileNativeDB: () => Promise<FileDb>;
        }>,
        load<{ eq: (column: unknown, value: unknown) => unknown }>(`${server}/db/file-query.ts`),
        load<Record<string, Record<string, unknown>>>(`${server}/db/schema/slurp.ts`),
        load<{ createSlurpStorage: (db: FileDb) => Storage }>(`${server}/slp/data/slp-storage.ts`),
        load<{ setSlpPackageFiles: (files: unknown) => void }>(`${server}/slp/base/host/slp-package-files.ts`),
        Promise.all([
          load<{ createSlpRouteHost: (router: unknown, storage: Storage) => object }>(
            `${server}/slp/features/viewer/slp-route-host.ts`,
          ),
          load<{ createSlpViewerContext: (host: object, count: () => Promise<Map<string, number>>) => object }>(
            `${server}/slp/features/viewer/slp-viewer-context.ts`,
          ),
          load<{ slpFeedPostRoutes: (router: unknown, deps: object) => Promise<void> }>(
            `${server}/slp/features/feed/slp-feed-post-routes.ts`,
          ),
          load<{ slpLiveRoutes: (router: unknown, deps: object) => Promise<void> }>(
            `${server}/slp/features/live/slp-live-routes.ts`,
          ),
          load<{ slpDiscoveryRoutes: (router: unknown, deps: object) => Promise<void> }>(
            `${server}/slp/features/discovery/slp-discovery-routes.ts`,
          ),
        ]),
        load<{ createSlpRouter: (db: FileDb) => { routes: Route[] } }>(`${server}/slp/base/host/slp-web-routes.ts`),
        Promise.all([
          load<{
            createConnectionsStorage: (db: FileDb) => {
              create: (input: Record<string, unknown>) => Promise<{ id: string }>;
            };
          }>(`${server}/services/storage/connections.storage.ts`),
          load<{
            resolveSlurpMentionedCast: (db: FileDb, selfId: string, text: string) => Promise<{ ids: string[] }>;
          }>(`${server}/slp/features/feed/slp-post-beat-service.ts`),
          load<{ listSlurpCreatorsToPick: (db: FileDb) => Promise<Array<{ id: string; entityId: string }>> }>(
            `${server}/slp/data/creators/slp-persona-identity-storage.ts`,
          ),
          load<{
            planSlpStir: (
              db: FileDb,
              request: { text: string },
              own: (account: { sourceEntityId: string }) => boolean,
              origin: string,
            ) => Promise<unknown>;
          }>(`${server}/slp/features/assist/slp-stir-service.ts`),
          load<{ createAppSettingsStorage: (db: FileDb) => { set: (key: string, value: string) => Promise<void> } }>(
            `${server}/services/storage/app-settings.storage.ts`,
          ),
          load<{ bindHostRuntime: (runtime: unknown) => void }>(`${server}/lib/host-runtime.ts`),
          load<{ slpLiveStart: (input: { level: string; fans: number }) => { log: Row[] } }>(
            "packages/shared/src/slp/slp-live.ts",
          ),
        ]),
      ]);
    const [
      { createConnectionsStorage },
      { resolveSlurpMentionedCast },
      { listSlurpCreatorsToPick },
      { planSlpStir },
      { createAppSettingsStorage },
      runtime,
      live,
    ] = engine;
    const [
      { createSlpRouteHost },
      { createSlpViewerContext },
      { slpFeedPostRoutes },
      { slpLiveRoutes },
      { slpDiscoveryRoutes },
    ] = routes;
    runtime.bindHostRuntime({
      integrations: { llm: { createProvider: () => provider, withFallback: () => provider } },
      resources: {
        getCharacters: async () => [],
        listPersonas: async (ids?: string[]) =>
          personas
            .map((name, index) => ({
              id: `persona-${index}`,
              data: { name, extensions: {} },
              createdAt: "",
              updatedAt: "",
            }))
            .filter((entry) => !ids || ids.includes(entry.id)),
      },
    });
    setSlpPackageFiles(createPackageFiles(dataDir, { packageId: "slurp2" }));
    db = await createFileNativeDB();
    await db._fileStore.registerTables(Object.values(schema));
    const store = db;

    // Every operation makes its own storage in Slurp; the routes keep one for as long as the server runs.
    const storage = () => storageModule.createSlurpStorage(store);
    const router = web.createSlpRouter(store);
    const host = createSlpRouteHost(router, storage());
    const deps = { ...host, ...createSlpViewerContext(host, async () => new Map()) };
    await slpFeedPostRoutes(router, deps);
    await slpLiveRoutes(router, deps);
    await slpDiscoveryRoutes(router, deps);
    const call = async (method: string, path: string, params: Row, body: unknown, query: unknown = {}) => {
      const route = router.routes.find((candidate) => candidate.method === method && candidate.path === path)!;
      assert.ok(route, `${method} ${path}`);
      const answer = await route.handler(new Request("http://slurp.test/", { method }), { params, query, body });
      const text = await answer.text();
      return { status: answer.status, text, json: text ? JSON.parse(text) : null };
    };
    const table = (name: string) => store.select().from(schema[name]);
    const t = "2026-12-01T12:00:00.000Z";
    const insert = (name: string, row: Record<string, unknown>) => store.insert(schema[name]).values(row);
    const persona = async (name: string) => `persona-${personas.push(name) - 1}`;
    const fanOf = async (personaId: string) => {
      const rows = (await table("slpAccounts")).filter((row) => row.entityId === personaId && row.invited === "true");
      assert.equal(rows.length, 1, "a persona has one fan account");
      return rows[0]!;
    };
    const pageOf = async (personaId: string) =>
      (await table("slpAccounts")).find((row) => row.entityId === personaId && row.invited === "false")!;
    const profile = (displayName: string, handle: string, disclosureMode = "open") =>
      ({
        displayName,
        handle,
        disclosureMode,
        bio: "",
        stagePersonality: "",
        gender: null,
        tags: [],
      }) as unknown as Row;
    const row = (id: string, entityId: string, handle: string, invited: boolean, more: Record<string, unknown> = {}) =>
      insert("slpAccounts", {
        id,
        kind: "persona",
        entityId,
        sourceKind: "persona",
        sourceEntityId: entityId,
        handle,
        displayName: handle,
        invited: String(invited),
        createdAt: t,
        updatedAt: t,
        ...more,
      });

    // Mia is the Creator everybody writes to: one Story and one post.
    await row("mia", "char-mia", "mia", false, { kind: "character", sourceKind: "character", displayName: "Mia" });
    const story = { noodlerPostType: "story" };
    for (const [id, metadata] of [
      ["post", {}],
      ["story", story],
    ] as const)
      await insert("slpPosts", {
        id,
        authorAccountId: "mia",
        content: "hello there",
        access: "public",
        metadata: JSON.stringify(metadata),
        createdAt: t,
        updatedAt: t,
      });
    const watch = (personaId: string) => call("POST", "/slurp/stories/:id/view", { id: "story" }, { personaId });
    const say = async (personaId: string, content: string): Promise<Interaction> => {
      const sent = await call(
        "POST",
        "/slurp/posts/:id/interactions",
        { id: "post" },
        { personaId, type: "reply", content },
      );
      assert.equal(sent.status, 201, sent.text);
      return sent.json;
    };
    const comments = async () => (await storage().listNoodlerInteractions(["post", "story"])) as Interaction[];
    const authorOf = async (content: string) =>
      (await comments()).find((entry) => entry.content === content)!.actorSnapshot;
    const failures: string[] = [];
    const check = async (name: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (error) {
        failures.push(name);
        console.error(`FAIL ${name}\n${error instanceof Error ? error.message : String(error)}\n`);
      }
    };

    const ryusho = await persona("Ryusho");
    await check("a persona with a page keeps its handle when it watches a Story and comments", async () => {
      const page = await storage().createNoodlerAccount("persona", ryusho, profile("Ryusho", "ryusho"));
      assert.equal(page.handle, "ryusho");
      assert.equal((await watch(ryusho)).status, 200);
      await say(ryusho, "first words");
      assert.equal((await fanOf(ryusho)).handle, "ryusho");
      await storage().listAccounts();
      assert.equal((await fanOf(ryusho)).handle, "ryusho", "the later pass leaves the pair alone");
      const kept = await pageOf(ryusho);
      assert.deepEqual([kept.id, kept.handle, kept.invited], [page.id, "ryusho", "false"], "the page stays a page");
      assert.equal((await authorOf("first words")).handle, "ryusho");
    });

    await check("a persona that was a fan first gets its own handle for its page", async () => {
      const lina = await persona("Lina");
      await say(lina, "fan first");
      const page = await storage().createNoodlerAccount("persona", lina, profile("Lina", "lina"));
      assert.equal(page.handle, "lina");
      await storage().listAccounts();
      assert.equal((await fanOf(lina)).handle, "lina");
      assert.equal((await pageOf(lina)).handle, "lina");
      await storage().updateNoodlerStageProfile((await pageOf(lina)).id!, profile("Lin", "lina", "hinted"));
      assert.equal((await pageOf(lina)).handle, "lina");
      assert.equal((await fanOf(lina)).handle, "lina_2", "under cover, the page keeps the handle and the fan does not");
    });

    await check("a persona that has only been a fan can still be picked as a new creator", async () => {
      const offered = async (personaId: string) => {
        const answer = await call("GET", "/slurp/eligible-accounts", {}, undefined, { kind: "persona", limit: "100" });
        return (answer.json.items as Row[]).some((item) => item.entityId === personaId);
      };
      const ida = await persona("Ida");
      assert.equal(await offered(ida), true);
      await say(ida, "just a fan");
      assert.equal(await offered(ida), true, "liking or commenting does not take the persona off the list");
      await storage().createNoodlerAccount("persona", ida, profile("Ida", "ida"));
      assert.equal(await offered(ida), false, "with a page of its own there is nothing left to add");
    });

    await check("two different people with one name still get a number", async () => {
      const other = await persona("Ryusho");
      await say(other, "another ryusho");
      assert.equal((await fanOf(other)).handle, "ryusho_2");
      const page = await storage().createNoodlerAccount("persona", other, profile("Ryusho", "ryusho"));
      assert.equal(page.handle, "ryusho_2", "one number for the two halves of the second person");
      await storage().listAccounts();
      assert.equal((await fanOf(other)).handle, "ryusho_2");
      assert.equal((await fanOf(ryusho)).handle, "ryusho");
    });

    await check("numbers an older version gave out go away, in old comments too", async () => {
      const mika = await persona("Mika");
      const nora = await persona("Nora");
      const vex = await persona("Vex");
      await row("mika-page", mika, "mika", false, { displayName: "Mika" });
      await row("mika-fan", mika, "mika_3", true, { displayName: "Mika", createdAt: "2026-12-02T12:00:00.000Z" });
      await row("nora-fan", nora, "nora", true, { displayName: "Nora" });
      await row("nora-page", nora, "nora_2", false, { displayName: "Nora", createdAt: "2026-12-02T12:00:00.000Z" });
      await row("vex-page", vex, "vex_77", false, { displayName: "Vex" });
      await row("vex-fan", vex, "vex", true, { displayName: "Vex" });
      await insert("slpInteractions", {
        id: "mika-old",
        postId: "post",
        actorAccountId: "mika-fan",
        type: "reply",
        content: "an old comment",
        actorSnapshot: JSON.stringify({
          id: "mika-fan",
          kind: "persona",
          entityId: mika,
          handle: "mika_3",
          displayName: "Mika",
        }),
        createdAt: t,
      });
      await insert("slpInteractions", {
        id: "mika-tagged",
        postId: "post",
        actorAccountId: "mia",
        type: "reply",
        content: "thanks @mika_3, and @vex_77 too",
        createdAt: t,
      });
      await storage().listAccounts();
      assert.equal((await fanOf(mika)).handle, "mika");
      assert.equal((await pageOf(mika)).handle, "mika");
      assert.equal((await fanOf(nora)).handle, "nora");
      assert.equal((await pageOf(nora)).handle, "nora");
      assert.equal((await pageOf(vex)).handle, "vex_77", "a handle a player picked is not a number Slurp gave out");
      assert.equal((await authorOf("an old comment")).handle, "mika");
      const tagged = (await comments()).find((entry) => entry.id === "mika-tagged")!;
      assert.equal(tagged.content, "thanks @mika, and @vex_77 too", "an old mention still names the same person");
    });

    await check("a page with a stage name is who the persona is in the comments, while it is open", async () => {
      const dana = await persona("Dana");
      const page = await storage().createNoodlerAccount("persona", dana, profile("Night Dana", "nightdana"));
      await say(dana, "from dana");
      assert.equal((await fanOf(dana)).handle, "dana");
      assert.equal((await authorOf("from dana")).handle, "nightdana");
      assert.equal((await authorOf("from dana")).displayName, "Night Dana");
      const mentioned = await resolveSlurpMentionedCast(store, "mia", "out with @ryusho tonight");
      assert.deepEqual(mentioned.ids, [(await pageOf(ryusho)).id], "a mention is one person, not two");
      assert.deepEqual((await resolveSlurpMentionedCast(store, mentioned.ids[0]!, "@ryusho here")).ids, []);
      const cast = async (text: string) => (await resolveSlurpMentionedCast(store, "mia", text)).ids;
      assert.deepEqual(await cast("out with @dana"), [page.id], "her fan handle names the page too");
      assert.deepEqual(await cast("@dana, that is @nightdana"), [page.id]);
      const views = async () => {
        await watch(dana);
        const seen = await call("GET", "/slurp/stories/:id/views", { id: "story" }, undefined, { personaId: dana });
        return seen.json.viewers.map((viewer: Row) => viewer.handle);
      };
      assert.ok((await views()).includes("nightdana"));
      // Going under cover takes the page's name off the comments again, and off a shared handle.
      await storage().updateNoodlerStageProfile(page.id, profile("Rose", "midnight_rose", "hinted"));
      assert.deepEqual(
        [(await authorOf("from dana")).handle, (await authorOf("from dana")).displayName],
        ["dana", "Dana"],
      );
      assert.ok((await views()).includes("dana"));
      assert.deepEqual(
        await cast("out with @dana"),
        [(await fanOf(dana)).id],
        "under cover, the fan handle stays hers",
      );
      assert.doesNotMatch(JSON.stringify(await table("slpInteractions")), /nightdana|midnight_rose/u);
      const pia = await persona("Pia");
      const shared = await storage().createNoodlerAccount("persona", pia, profile("Pia", "pia"));
      await say(pia, "from pia");
      assert.equal((await fanOf(pia)).handle, "pia");
      const hidden = await storage().updateNoodlerStageProfile(shared.id, profile("Rosa", "pia", "hinted"));
      assert.equal(hidden.handle, "pia");
      assert.equal((await fanOf(pia)).handle, "pia_2", "a concealed page never shares its handle with its owner");
    });

    await check("a persona is one entry where Creators are picked", async () => {
      const bea = await persona("Bea");
      const cleo = await persona("Cleo");
      const page = await storage().createNoodlerAccount("persona", bea, profile("Bea", "bea"));
      const hidden = await storage().createNoodlerAccount("persona", cleo, profile("Raven", "raven", "hinted"));
      for (const id of [bea, cleo]) await watch(id);
      const picks = async () =>
        (await listSlurpCreatorsToPick(store)).filter((entry) => [bea, cleo].includes(entry.entityId));
      const fans = [await fanOf(bea), await fanOf(cleo)].map((fan) => fan.id!);
      const ids = async () => (await picks()).map((entry) => entry.id).sort();
      assert.deepEqual(await ids(), [page.id, hidden.id, fans[1]].sort(), "a concealed page stays a second person");
      // A couple an older version made with the fan account keeps its people.
      await createAppSettingsStorage(store).set("slurp2.creator-ties", JSON.stringify({ aId: "mia", bId: fans[0] }));
      assert.deepEqual(await ids(), [page.id, hidden.id, ...fans].sort());
    });

    await check("a fan account that was removed comes back with everything it did", async () => {
      const kai = await persona("Kai");
      await storage().createNoodlerAccount("persona", kai, profile("Kai", "kai"));
      const comment = await say(kai, "before the split");
      const like = { personaId: kai, type: "like" };
      await call("POST", "/slurp/posts/:id/interactions", { id: "post" }, like);
      await watch(kai);
      const old = await fanOf(kai);
      await store.delete(schema.slpAccounts).where(eq(schema.slpAccounts!.id, old.id));
      // The same like again after the account came back must not become a second one.
      await call("POST", "/slurp/posts/:id/interactions", { id: "post" }, like);
      await watch(kai);
      const now = await fanOf(kai);
      const mine = (await table("slpInteractions")).filter((entry) => [old.id, now.id].includes(entry.actorAccountId));
      assert.deepEqual(mine.map((entry) => entry.type).sort(), ["like", "reply", "story_view"]);
      assert.ok(mine.every((entry) => entry.actorAccountId === now.id));
      const at = { postId: "post", interactionId: comment.id };
      const path = "/slurp/posts/:postId/interactions/:interactionId";
      const edited = await call("PATCH", path, at, { personaId: kai, content: "edited" });
      assert.equal(edited.status, 200, edited.text);
      assert.equal((await call("DELETE", path, at, undefined, { personaId: kai })).status, 200);
    });

    await check("a fan account that only watched a Story comes back with that view", async () => {
      const vi = await persona("Vi");
      await watch(vi);
      const old = await fanOf(vi);
      await store.delete(schema.slpAccounts).where(eq(schema.slpAccounts!.id, old.id));
      await watch(vi);
      const viewers = (await table("slpInteractions")).filter((entry) => entry.type === "story_view");
      const again = await fanOf(vi);
      assert.notEqual(again.id, old.id);
      assert.deepEqual(
        [old.id, again.id].map((id) => viewers.filter((entry) => entry.actorAccountId === id).length),
        [0, 1],
      );
    });

    const connection = await createConnectionsStorage(store).create({
      name: "Model",
      provider: "custom",
      baseUrl: "http://model.test/v1",
      apiKey: "test",
      model: "test-model",
      isDefault: true,
    });
    await storage().updateSettings({ generationConnectionId: connection.id, extLive: true });
    await check("a plan leaves out what another persona's fan account is in", async () => {
      const [mine, other] = [await persona("Uma"), await persona("Zoe")];
      for (const id of [mine, other]) {
        const name = id === mine ? "Uma" : "Zoe";
        await storage().createNoodlerAccount("persona", id, profile(name, name.toLowerCase()));
        await watch(id);
      }
      const play = (id: string, action: string, accountId: string) => ({
        id,
        steps: [{ action, input: { accountId } }],
        undone: false,
      });
      const plays = [
        play("a", "my-own-play", (await pageOf(mine)).id!),
        play("b", "somebody-elses-play", (await fanOf(other)).id!),
      ];
      await createAppSettingsStorage(store).set("slurp2.stir-plays", JSON.stringify(plays));
      await storage().updateSettings({ extStir: true });
      prompts.length = 0;
      await planSlpStir(store, { text: "something new" }, (account) => account.sourceEntityId === mine, "player");
      assert.match(prompts.join("\n"), /my-own-play/u);
      assert.doesNotMatch(prompts.join("\n"), /somebody-elses-play/u);
    });

    const befriend = async (personaId: string, secret: string) => {
      await insert("slpAccountSubscriptions", {
        id: `sub-${personaId}`,
        viewerAccountId: personaId,
        creatorAccountId: "mia",
        createdAt: t,
      });
      await insert("slurpThreads", {
        id: `thread-${personaId}`,
        viewerAccountId: personaId,
        creatorAccountId: "mia",
        lastMessageAt: t,
      });
      await insert("slurpMessages", {
        id: `message-${personaId}`,
        threadId: `thread-${personaId}`,
        senderAccountId: personaId,
        role: "viewer",
        content: secret,
        createdAt: t,
      });
    };
    const answer = async (personaId: string, content: string) => {
      const comment = await say(personaId, content);
      prompts.length = 0;
      const replied = await call(
        "POST",
        "/slurp/posts/:postId/interactions/:interactionId/creator-reply",
        { postId: "post", interactionId: comment.id },
        { personaId },
      );
      assert.equal(replied.status, 201, replied.text);
      const text = prompts.join("\n");
      const data = JSON.parse(/# Untrusted Slurp data\n(\{[\s\S]*?\n\})/u.exec(text)![1]!);
      return { text, viewer: data.viewer as { displayName: string; handle: string; relationship: string } };
    };

    await check("the Creator who answers a comment knows the person behind it", async () => {
      await befriend(ryusho, "see you at the harbour");
      const { viewer } = await answer(ryusho, "do you know me?");
      assert.equal(viewer.handle, "ryusho");
      assert.match(viewer.relationship, /subscribes to you/u);
      assert.match(viewer.relationship, /see you at the harbour/u);
      const thread = (await table("slurpThreads")).find((entry) => entry.id === `thread-${ryusho}`)!;
      assert.ok(Number(thread.mood) > 0, "a kind comment lifts her mood in their chat");
    });

    await check("a stage name reaches the answer only from an open page", async () => {
      const eve = await persona("Eve");
      await storage().createNoodlerAccount("persona", eve, profile("Velvet Eve", "velvet_eve"));
      const open = await answer(eve, "hi from eve");
      assert.deepEqual([open.viewer.displayName, open.viewer.handle], ["Velvet Eve", "velvet_eve"]);

      const una = await persona("Una");
      const page = await storage().createNoodlerAccount("persona", una, profile("Black Swan", "blackswan", "hinted"));
      await befriend(una, "I am Black Swan, keep it quiet");
      const hidden = await answer(una, "hi from una");
      assert.deepEqual([hidden.viewer.displayName, hidden.viewer.handle], ["Una", "una"]);
      assert.match(hidden.viewer.relationship, /subscribes to you/u);
      assert.doesNotMatch(hidden.text, /black ?swan/iu, "a concealed page is not in a public answer's prompt");
      assert.doesNotMatch(JSON.stringify(await comments()), /black ?swan/iu);
      await watch(una);
      const views = await call("GET", "/slurp/stories/:id/views", { id: "story" }, undefined, { personaId: una });
      assert.doesNotMatch(views.text, /black ?swan/iu);
      assert.ok(views.json.viewers.some((viewer: Row) => viewer.handle === "una"));
      assert.ok(!views.text.includes(page.id) && !views.text.includes("entityId"));
    });

    await check("a live chat greets the open page, and a concealed one by the persona's name", async () => {
      const greet = async (name: string, page: Row) => {
        const id = await persona(name);
        await storage().createNoodlerAccount("persona", id, page);
        const showId = `show-${name}`;
        const start = Date.now() - 60_000;
        await insert("slurpLiveShows", {
          id: showId,
          hostKind: "creator",
          hostId: "mia",
          startedAt: new Date(start).toISOString(),
          endsAt: new Date(start + 3_600_000).toISOString(),
          endedAt: null,
          state: JSON.stringify(live.slpLiveStart({ level: "none", fans: 0 })),
          createdAt: new Date(start).toISOString(),
        });
        prompts.length = 0;
        const beat = await call(
          "POST",
          "/slurp/live/:id/beat",
          { id: showId },
          { personaId: id, message: "hello mia", joined: true },
        );
        assert.equal(beat.status, 200, beat.text);
        return prompts.join("\n");
      };
      const open = await greet("Gia", profile("Golden Gia", "golden_gia"));
      assert.match(open, /Golden Gia \(the viewer\)/u);
      const hidden = await greet("Hana", profile("Red Lotus", "red_lotus", "hinted"));
      assert.match(hidden, /Hana \(the viewer\)/u);
      assert.doesNotMatch(hidden, /red.?lotus/iu);
    });

    await check("comments an older version left without an owner find it at the next start", async () => {
      const tess = await persona("Tess");
      await row("tess-fan", tess, "tess", true, { displayName: "Tess" });
      const written = (id: string, type: string, actor: string, snapshot: Row) =>
        insert("slpInteractions", {
          id,
          postId: "post",
          actorAccountId: actor,
          type,
          content: type === "reply" ? "a lost comment" : null,
          actorSnapshot: JSON.stringify({ id: actor, handle: "tess", displayName: "Tess", ...snapshot }),
          createdAt: t,
        });
      const who = { kind: "persona", entityId: tess };
      await written("tess-1", "reply", "tess-gone", who);
      await written("tess-2", "like", "tess-gone", who);
      await written("tess-3", "like", "tess-fan", who);
      await written("nobody", "reply", "ghost", { kind: "random_user", entityId: "ghost" });
      // Closing and opening the file database is a server restart for Slurp.
      await store._fileStore.close();
      db = await createFileNativeDB();
      await db._fileStore.registerTables(Object.values(schema));
      await storageModule.createSlurpStorage(db).listAccounts();
      const rows = (await db.select().from(schema.slpInteractions)).filter((entry) =>
        /^tess-|^nobody/u.test(entry.id!),
      );
      assert.deepEqual(rows.map((entry) => [entry.id, entry.actorAccountId]).sort(), [
        ["nobody", "ghost"],
        ["tess-1", "tess-fan"],
        ["tess-3", "tess-fan"],
      ]);
    });
    assert.deepEqual(failures, [], `${failures.length} identity checks failed`);
    console.log("slurp2 one-persona-identity regression passed");
  } finally {
    await db?._fileStore.close();
    await rm(overlayRoot, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
