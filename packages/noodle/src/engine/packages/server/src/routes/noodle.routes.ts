import { z } from "zod";
import type { DB } from "../db/connection.js";
import {
  hostFeatureErrorBody,
  isHostFeatureUnavailableError,
  type HostResponseRoute,
  type HostWebRoute,
} from "../lib/host-runtime.js";
import { createNoodleStorage } from "../services/storage/noodle.storage.js";
import { createCharactersStorage } from "../lib/host-characters-storage.js";
import { createConnectionsStorage } from "../services/storage/connections.storage.js";
import { createPublicNoodleGenerationService } from "../services/noodle/noodle-public-generation.service.js";
import { createPublicNoodleImagesService } from "../services/noodle/noodle-public-images.service.js";
import { resolveImageCaptioningRuntime } from "../services/generation/image-captioning-runtime.js";
import { normalizePromptTimeZone } from "../services/conversation/timezone.js";
import {
  bootstrapVisibleNoodle,
  characterAvatarCrop,
  characterNameFromRow,
  ensurePersonaAccounts,
  getErrorMessage,
  interactionDigestVerb,
  mentionedAccountMetadata,
  mentionedCharacterAccounts,
  noodleDigestAccountLabel,
  parseNestedRecord,
  resolvePersonaAccount,
} from "../services/noodle/noodle-public-support.js";
import { isDirectlyInvitedNoodleCharacter } from "../services/noodle/noodle-invited-post-draft-access.js";
import {
  canManageNoodleReply,
  createNoodlePoll,
  noodleCreateInteractionSchema,
  noodleCreatePostSchema,
  noodleInteractionOwnerSchema,
  noodleInteractionUpdateSchema,
  noodlePostUpdateSchema,
  noodleRemoveInteractionSchema,
  readNoodlePollFromMetadata,
} from "@marinara-engine/shared";
import { isConnectionAdmissionFailure, admissionModeForRequest } from "../services/generation/connection-admission.js";
import { tryNoodleOperation } from "../services/noodle/noodle-operation-lock.js";
import { getNoodleMemoryStatus } from "../services/noodle/noodle-ltm-recall.js";

const accountQuery = z.object({ accountId: z.string().trim().min(1) });
const noodleImagePromptConfirmationSchema = z.object({
  prompts: z
    .array(
      z.object({
        id: z.string().min(1),
        prompt: z.string().trim().min(1).max(20_000),
        negativePrompt: z.string().trim().max(20_000).optional(),
      }),
    )
    .max(20),
  debugMode: z.boolean().optional(),
});
const noodleGenerationRequestSchema = z.object({
  mode: z.literal("public"),
  personaId: z.string().min(1).optional(),
  connectionId: z.string().min(1).optional(),
  timeZone: z.string().min(1).optional(),
  debugMode: z.boolean().optional(),
  reviewImagePromptsBeforeSend: z.boolean().optional(),
});
const noodleRescheduleRefreshSchema = z.object({
  scheduledTime: z.string().datetime(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, "Use a 24-hour time in HH:mm format."),
});

/** A request as the handlers read it: the body parsed as JSON, and the query, path parameters and headers as records. */
type NoodleRequest = {
  body: unknown;
  query: Record<string, string>;
  params: Record<string, string>;
  headers: Record<string, string>;
};

/** An error answer. A handler returns it; any other value a handler returns is sent as JSON. */
const fail = (status: number, body: unknown) => Response.json(body, { status });

/**
 * The body as Fastify gave it to the handlers: JSON parsed, other text as it is, nothing as undefined. A JSON body that
 * does not parse is a 400, as Fastify answered before the handler ran.
 */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    const isJson = /^application\/(?:[\w.-]+\+)?json\b/iu.test(request.headers.get("content-type") ?? "");
    return isJson ? fail(400, { error: "Invalid JSON body" }) : text;
  }
}

/** Whether a body is a JSON object, as the settings routes need. */
const isObjectBody = (body: unknown): body is Record<string, unknown> =>
  typeof body === "object" && body !== null && !Array.isArray(body);

/**
 * Collects routes for api.registerRoutes (Capability API 1.866). Every handler answers with a Response, so the refresh
 * scheduler can call one. A missing host member answers HTTP 501, as the Fastify routes did.
 */
function createRouter() {
  const routes: HostResponseRoute[] = [];
  const add =
    (method: HostWebRoute["method"]) => (path: string, handler: (request: NoodleRequest) => Promise<unknown>) => {
      routes.push({
        method,
        path,
        async handler(request, { params }) {
          try {
            const body = await readBody(request);
            if (body instanceof Response) return body;
            const answer = await handler({
              body,
              query: Object.fromEntries(new URL(request.url).searchParams),
              params,
              headers: Object.fromEntries(request.headers),
            });
            if (answer instanceof Response) return answer;
            // Fastify answered undefined with an empty 200.
            return answer === undefined ? new Response(null) : Response.json(answer);
          } catch (error) {
            if (isHostFeatureUnavailableError(error)) return fail(501, hostFeatureErrorBody(error));
            throw error;
          }
        },
      });
    };
  return { routes, get: add("GET"), post: add("POST"), put: add("PUT"), patch: add("PATCH"), delete: add("DELETE") };
}

/** Noodle's routes, which the server entry registers under /api/noodle. */
export function noodleRoutes(db: DB): HostResponseRoute[] {
  const router = createRouter();
  const noodle = createNoodleStorage(db);
  const characters = createCharactersStorage(db);
  const connections = createConnectionsStorage(db);
  const publicGeneration = createPublicNoodleGenerationService(db);
  const publicImages = createPublicNoodleImagesService(db);

  router.get("/", async () => bootstrapVisibleNoodle(noodle, characters));
  router.get("/refresh-indicator", async () => {
    const [latest] = await noodle.listRefreshRuns({ status: "completed", limit: 1 });
    return { marker: latest ? `${latest.id}:${latest.updatedAt}` : null };
  });
  router.get("/memory-status", async () => ({ status: getNoodleMemoryStatus() }));
  router.put("/settings", async (request) =>
    isObjectBody(request.body) ? noodle.updateSettings(request.body) : fail(400, { error: "Expected a JSON object" }),
  );
  router.post("/data/cleanup-unused", async () => {
    const [charactersList, personas] = await Promise.all([characters.list(), characters.listPersonas()]);
    return noodle.cleanupUnusedData({
      characterIds: new Set(charactersList.map((character) => character.id)),
      personaIds: new Set(personas.map((persona) => persona.id)),
    });
  });
  router.delete("/data", async (request) => {
    const parsed = z.object({ confirmation: z.literal("DELETE") }).safeParse(request.query);
    if (!parsed.success) return fail(400, { error: "Type DELETE to confirm removal of all Noodle data." });
    return noodle.deleteAllData();
  });
  router.post("/ambient-profiles/reroll", async (request) => {
    const { rerollAmbientNoodleProfiles } =
      await import("../services/noodle/noodle-ambient-profile-generation.service.js");
    const { createConnectionsStorage } = await import("../services/storage/connections.storage.js");
    const settings = await noodle.getSettings();
    const connectionId = String((settings as { generationConnectionId?: unknown }).generationConnectionId ?? "");
    const connection = connectionId ? await createConnectionsStorage(db).getWithKey(connectionId) : null;
    if (!connection) return fail(400, { error: "Select a Noodle generation connection first." });
    const accountIds = (request.body as { accountIds?: string[] }).accountIds ?? [];
    const accounts = (await Promise.all(accountIds.map((id) => noodle.getAccountById(id)))).filter(
      (account): account is NonNullable<typeof account> => Boolean(account),
    );
    return rerollAmbientNoodleProfiles({
      db,
      noodle,
      accounts,
      connection,
      debugMode: Boolean((request.body as { debugMode?: boolean }).debugMode),
    });
  });
  router.put("/refresh-schedule", async (request) => {
    const parsed = noodleRescheduleRefreshSchema.safeParse(request.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    try {
      return await noodle.rescheduleRefreshSchedule(parsed.data);
    } catch (error) {
      return fail(400, { error: getErrorMessage(error) });
    }
  });
  router.get("/accounts", async () => noodle.listAccounts());
  router.get("/accounts/:id", async (request) => {
    const account = await noodle.getAccountById(request.params.id);
    return account ?? fail(404, { error: "Noodle account not found" });
  });
  router.get("/viewer", async (request) => {
    const parsed = accountQuery.safeParse(request.query);
    if (!parsed.success) return fail(400, { error: "accountId is required" });
    const account = await noodle.getAccountById(parsed.data.accountId);
    return account ?? fail(404, { error: "Noodle account not found" });
  });
  router.get("/posts", async (request) => noodle.listPosts(request.query as { limit?: number; since?: string }));
  router.get("/feed", async (request) =>
    noodle.listPostPage(
      request.query as {
        limit?: number;
        cursorAt?: string;
        cursorId?: string;
        authorAccountId?: string;
        likedByAccountId?: string;
      },
    ),
  );
  router.get("/posts/:id", async (request) => {
    const post = await noodle.getPostById(request.params.id);
    if (!post) return fail(404, { error: "Noodle post not found" });
    return { post, interactions: await noodle.listInteractions([post.id]) };
  });
  router.get("/notifications", async (request) =>
    noodle.listNotificationData((request.query as { handle?: string }).handle),
  );
  router.post("/posts", async (req) => {
    if (req.body && typeof req.body === "object" && "title" in req.body) {
      return fail(400, { error: "Public Noodle posts do not support titles." });
    }
    const parsed = noodleCreatePostSchema.safeParse(req.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    let account = await noodle.getAccountByEntity(parsed.data.authorKind, parsed.data.authorEntityId);
    if (!account && parsed.data.authorKind === "persona") {
      account = await resolvePersonaAccount(noodle, characters, parsed.data.authorEntityId);
    }
    if (!account) return fail(404, { error: "Noodle account not found" });
    if (parsed.data.authorKind === "character" && !isDirectlyInvitedNoodleCharacter(account))
      return fail(403, { error: "Only directly invited characters can post publicly." });
    const mentionedAccounts = mentionedCharacterAccounts(await noodle.listAccounts(), parsed.data.content);
    const poll = parsed.data.poll ? createNoodlePoll(parsed.data.poll) : null;
    const post = await noodle.createPost({
      authorAccountId: account.id,
      content: parsed.data.content,
      imageUrl: parsed.data.imageUrl ?? null,
      imagePrompt: parsed.data.imagePrompt ?? null,
      parentPostId: parsed.data.parentPostId ?? null,
      quotePostId: parsed.data.quotePostId ?? null,
      source: "manual",
      metadata: {
        ...mentionedAccountMetadata(mentionedAccounts),
        ...(poll ? { poll } : {}),
        ...(parsed.data.imageCrop ? { imageCrop: parsed.data.imageCrop } : {}),
      },
    });
    if (!post) return fail(404, { error: "Noodle author not found" });
    const digest = await noodle.createDigest({
      accountIds: [account.id, ...mentionedAccounts.map((mentioned) => mentioned.id)],
      content: `${noodleDigestAccountLabel(account)} posted on Noodle: ${post.content}`,
      sourcePostId: post.id,
    });
    return (await noodle.updatePostMedia(post.id, { metadata: { activityDigestId: digest.id } })) ?? post;
  });
  router.patch("/posts/:id", async (req) => {
    const { id } = req.params;
    if (req.body && typeof req.body === "object" && "title" in req.body) {
      return fail(400, { error: "Public Noodle posts do not support titles." });
    }
    const parsed = noodlePostUpdateSchema.safeParse(req.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    const existing = await noodle.getPostById(id);
    if (!existing) return fail(404, { error: "Noodle post not found" });
    const nextContent = parsed.data.content === undefined ? existing.content : parsed.data.content;
    const nextPoll =
      parsed.data.poll === undefined
        ? readNoodlePollFromMetadata(existing.metadata)
        : parsed.data.poll
          ? createNoodlePoll(parsed.data.poll)
          : null;
    if (!nextContent.trim() && !nextPoll) {
      return fail(400, { error: "Posts need a body or poll." });
    }
    let post = await noodle.updatePost(id, parsed.data);
    if (!post) return fail(404, { error: "Noodle post not found" });
    if (parsed.data.content !== undefined || parsed.data.poll !== undefined) {
      const mentionedAccounts = mentionedCharacterAccounts(await noodle.listAccounts(), post.content);
      post = (await noodle.updatePostMedia(post.id, { metadata: mentionedAccountMetadata(mentionedAccounts) })) ?? post;
      const digestId = post.metadata.activityDigestId;
      const author = await noodle.getAccountById(post.authorAccountId);
      const poll = readNoodlePollFromMetadata(post.metadata);
      const digestContent = post.content.trim() || poll?.question || "Shared a poll.";
      if (typeof digestId === "string" && digestId && author) {
        await noodle.updateDigest(digestId, {
          accountIds: [author.id, ...mentionedAccounts.map((mentioned) => mentioned.id)],
          content: `${noodleDigestAccountLabel(author)} posted on Noodle: ${digestContent}`,
        });
      }
    }
    return post;
  });
  router.delete("/posts/:id", async (req) => {
    const deleted = await noodle.deletePost(req.params.id);
    if (!deleted) return fail(404, { error: "Noodle post not found" });
    return deleted;
  });
  router.post("/posts/:id/interactions", async (req) => {
    const { id } = req.params;
    const parsed = noodleCreateInteractionSchema.safeParse(req.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    let actor = await noodle.getAccountByEntity(parsed.data.actorKind, parsed.data.actorEntityId);
    if (!actor && parsed.data.actorKind === "persona") {
      actor = await resolvePersonaAccount(noodle, characters, parsed.data.actorEntityId);
    }
    if (!actor) return fail(404, { error: "Noodle actor not found" });
    const post = await noodle.getPostById(id);
    if (!post) return fail(404, { error: "Noodle post not found" });
    if (parsed.data.type === "vote") {
      const poll = readNoodlePollFromMetadata(post.metadata);
      if (!poll || !poll.options.some((option) => option.id === parsed.data.content?.trim())) {
        return fail(400, { error: "Choose a valid option from this poll." });
      }
    }
    const interaction = await noodle.createInteraction(id, {
      actorAccountId: actor.id,
      type: parsed.data.type,
      content: parsed.data.type === "vote" ? (parsed.data.content?.trim() ?? null) : (parsed.data.content ?? null),
      imageUrl: parsed.data.imageUrl ?? null,
      parentInteractionId: parsed.data.parentInteractionId ?? null,
    });
    if (!interaction) return fail(400, { error: "Could not add that Noodle interaction." });
    if (parsed.data.type !== "like") {
      const directReplyTarget = parsed.data.parentInteractionId
        ? await noodle.getInteractionById(parsed.data.parentInteractionId)
        : null;
      const poll = readNoodlePollFromMetadata(post.metadata);
      const selectedPollOption =
        parsed.data.type === "vote"
          ? poll?.options.find((option) => option.id === interaction.content)?.label
          : undefined;
      const interactionSummary =
        parsed.data.type === "vote" && poll && selectedPollOption
          ? `${poll.question}: ${selectedPollOption}`
          : interaction.content || (interaction.imageUrl ? "shared an image" : post.content);
      await noodle.createDigest({
        accountIds: Array.from(
          new Set([actor.id, post.authorAccountId, directReplyTarget?.actorAccountId].filter(Boolean) as string[]),
        ),
        content: `${noodleDigestAccountLabel(actor)} ${interactionDigestVerb(parsed.data.type)} a Noodle post: ${interactionSummary}`,
        sourcePostId: post.id,
        sourceInteractionId: interaction.id,
      });
    }
    return interaction;
  });
  router.delete("/posts/:id/interactions", async (req) => {
    const { id } = req.params;
    const parsed = noodleRemoveInteractionSchema.safeParse(req.query);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    let actor = await noodle.getAccountByEntity(parsed.data.actorKind, parsed.data.actorEntityId);
    if (!actor && parsed.data.actorKind === "persona") {
      actor = await resolvePersonaAccount(noodle, characters, parsed.data.actorEntityId);
    }
    if (!actor) return fail(404, { error: "Noodle actor not found" });
    const interaction = await noodle.deleteInteraction(id, {
      actorAccountId: actor.id,
      type: parsed.data.type,
      parentInteractionId: parsed.data.parentInteractionId ?? null,
    });
    if (!interaction) return fail(404, { error: "Noodle interaction not found" });
    return interaction;
  });
  router.patch("/posts/:postId/interactions/:interactionId", async (req) => {
    const { postId, interactionId } = req.params;
    const parsed = noodleInteractionUpdateSchema.safeParse(req.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    const interaction = await noodle.getInteractionById(interactionId);
    if (!interaction || interaction.postId !== postId) {
      return fail(404, { error: "Noodle comment not found" });
    }
    await ensurePersonaAccounts(noodle, characters);
    const persona = await noodle.getAccountByEntity("persona", parsed.data.personaId);
    if (!persona) return fail(404, { error: "Noodle persona not found" });
    const interactionActor = await noodle.getAccountById(interaction.actorAccountId);
    const actorKind = interactionActor?.kind ?? interaction.actorSnapshot?.kind;
    if (
      interaction.type !== "reply" ||
      !canManageNoodleReply({ actorKind, actorAccountId: interaction.actorAccountId, personaAccountId: persona.id })
    ) {
      return fail(403, { error: "You can only edit comments from this persona or a character." });
    }
    const content = parsed.data.content === undefined ? interaction.content : parsed.data.content?.trim() || null;
    const imageUrl = parsed.data.imageUrl === undefined ? interaction.imageUrl : parsed.data.imageUrl?.trim() || null;
    if (!content && !imageUrl) return fail(400, { error: "Comments need text or an image." });
    const updated = await noodle.updateInteraction(interactionId, { content, imageUrl });
    if (!updated) return fail(404, { error: "Noodle comment not found" });
    const [post, accounts] = await Promise.all([noodle.getPostById(postId), noodle.listAccounts()]);
    if (post && interactionActor) {
      const directReplyTarget = updated.parentInteractionId
        ? await noodle.getInteractionById(updated.parentInteractionId)
        : null;
      const mentionedAccounts = mentionedCharacterAccounts(accounts, updated.content ?? "");
      await noodle.createDigest({
        accountIds: Array.from(
          new Set(
            [
              interactionActor.id,
              post.authorAccountId,
              directReplyTarget?.actorAccountId,
              ...mentionedAccounts.map((account) => account.id),
            ].filter(Boolean) as string[],
          ),
        ),
        content: `${noodleDigestAccountLabel(interactionActor)} replied to a Noodle post: ${
          updated.content || (updated.imageUrl ? "shared an image" : post.content)
        }`,
        sourcePostId: post.id,
        sourceInteractionId: updated.id,
      });
    }
    return updated;
  });
  router.delete("/posts/:postId/interactions/:interactionId", async (req) => {
    const { postId, interactionId } = req.params;
    const parsed = noodleInteractionOwnerSchema.safeParse(req.query);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    const interaction = await noodle.getInteractionById(interactionId);
    if (!interaction || interaction.postId !== postId) {
      return fail(404, { error: "Noodle comment not found" });
    }
    await ensurePersonaAccounts(noodle, characters);
    const persona = await noodle.getAccountByEntity("persona", parsed.data.personaId);
    if (!persona) return fail(404, { error: "Noodle persona not found" });
    const interactionActor = await noodle.getAccountById(interaction.actorAccountId);
    const actorKind = interactionActor?.kind ?? interaction.actorSnapshot?.kind;
    if (
      interaction.type !== "reply" ||
      !canManageNoodleReply({ actorKind, actorAccountId: interaction.actorAccountId, personaAccountId: persona.id })
    ) {
      return fail(403, { error: "You can only delete comments from this persona or a character." });
    }
    const deleted = await noodle.deleteInteractionById(interactionId);
    if (deleted.length === 0) return fail(404, { error: "Noodle comment not found" });
    return deleted;
  });
  router.patch("/accounts/:id/follows/:targetAccountId", async (request) =>
    noodle.updateAccountFollow(
      request.params.id,
      request.params.targetAccountId,
      request.body as Parameters<typeof noodle.updateAccountFollow>[2],
    ),
  );
  router.put("/accounts/:id/profile", async (request) => {
    const account = await noodle.getAccountById(request.params.id);
    if (!account) return fail(404, { error: "Noodle account not found" });
    if (!isObjectBody(request.body)) return fail(400, { error: "Noodle profile body must be an object" });
    const body = request.body;
    // A person editing identity here outranks the card: mark the profile so the bootstrap
    // identity sync stops writing the character card's name and avatar back over it.
    const editsIdentity = ["avatarUrl", "displayName", "bio", "handle"].some((field) => field in body);
    return noodle.updateAccountProfile(request.params.id, {
      ...body,
      ...(editsIdentity && {
        profile: { ...((body.profile as Record<string, unknown>) ?? {}), profileManuallyEdited: true },
      }),
    });
  });
  router.patch("/accounts/:id/settings", async (request) => {
    const account = await noodle.getAccountById(request.params.id);
    if (!account) return fail(404, { error: "Noodle account not found" });
    if (!isObjectBody(request.body)) return fail(400, { error: "Expected a JSON object" });
    return noodle.patchAccountSettings(request.params.id, request.body);
  });
  router.post("/invites", async (request) => {
    const characterId = String((request.body as { characterId?: unknown }).characterId ?? "");
    const character = await characters.getById(characterId);
    if (!character) return fail(404, { error: "Character not found" });
    return noodle.upsertAccountFromProfile({
      kind: "character",
      entityId: character.id,
      displayName: characterNameFromRow(character),
      avatarUrl: character.avatarPath ?? null,
      avatarCrop: characterAvatarCrop(character),
      bio: String(parseNestedRecord(character.data).description ?? ""),
      invited: true,
    });
  });
  router.post("/invites/bulk", async (request) => {
    const ids = (request.body as { characterIds?: string[] }).characterIds ?? [];
    return Promise.all(
      (await Promise.all(ids.map((id) => characters.getById(id)))).filter(Boolean).map((character) => {
        return noodle.upsertAccountFromProfile({
          kind: "character",
          entityId: character!.id,
          displayName: characterNameFromRow(character!),
          avatarUrl: character!.avatarPath ?? null,
          avatarCrop: characterAvatarCrop(character!),
          bio: String(parseNestedRecord(character!.data).description ?? ""),
          invited: true,
        });
      }),
    );
  });
  router.delete("/invites", async () => {
    await Promise.all(
      (await noodle.listAccounts())
        .filter((account) => account.kind === "character")
        .map((account) => noodle.updateAccountProfile(account.id, { invited: false })),
    );
    return bootstrapVisibleNoodle(noodle, characters);
  });
  router.delete("/invites/:characterId", async (request) => {
    const account = await noodle.getAccountByEntity("character", request.params.characterId);
    if (!account) return fail(404, { error: "Noodle character account not found" });
    return noodle.updateAccountProfile(account.id, { invited: false });
  });
  router.delete("/timeline", async () => {
    await noodle.resetTimeline();
    return bootstrapVisibleNoodle(noodle, characters);
  });
  router.post("/refresh/images", async (request) => {
    const parsed = noodleImagePromptConfirmationSchema.safeParse(request.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    const result = await publicImages.generateReviewedImages({
      prompts: parsed.data.prompts,
      debugMode: parsed.data.debugMode === true,
    });
    if (!result.ok) return fail(400, { error: result.message });
    return result.bootstrap;
  });
  router.post("/refresh", async (request) => {
    const parsed = noodleGenerationRequestSchema.safeParse(request.body);
    if (!parsed.success) return fail(400, { error: parsed.error.flatten() });
    const operation = await tryNoodleOperation("public-refresh", async () => {
      try {
        const settings = await noodle.getSettings();
        const connectionId = parsed.data.connectionId ?? String(settings.generationConnectionId ?? "");
        if (!connectionId) return fail(400, { error: "Select a Noodle generation connection first." });
        const connection = await connections.getWithKey(connectionId);
        if (!connection) return fail(404, { error: "Noodle generation connection not found" });
        const imageCaptioning = await resolveImageCaptioningRuntime({
          chatMeta: settings.imageCaptioningUseConnectionDefault
            ? {}
            : {
                imageCaptioningEnabled: settings.imageCaptioningEnabled,
                imageCaptioningConnectionId: settings.imageCaptioningConnectionId,
              },
          fallbackConnectionId: connectionId,
          connections,
          admissionMode: admissionModeForRequest(request.headers),
        });
        const imageConnection = settings.enableImagePrompts
          ? settings.imageGenerationConnectionId
            ? await connections.getWithKey(settings.imageGenerationConnectionId)
            : await connections.getDefaultForImageGeneration()
          : null;
        if (settings.enableImagePrompts && !imageConnection) {
          return fail(400, { error: "Select a Noodle image generation connection first." });
        }
        const generated = await publicGeneration.generate({
          connection,
          imageConnection,
          imageCaptioning,
          settings,
          personaId: parsed.data.personaId,
          timeZone: normalizePromptTimeZone(parsed.data.timeZone),
          debugMode: parsed.data.debugMode === true,
          reviewImagePromptsBeforeSend: parsed.data.reviewImagePromptsBeforeSend === true,
          admissionMode: admissionModeForRequest(request.headers),
        });
        if (!generated.ok) return fail(400, { error: generated.error });
        return generated.result;
      } catch (error) {
        if (isConnectionAdmissionFailure(error)) return fail(409, { error: getErrorMessage(error) });
        return fail(500, { error: getErrorMessage(error) });
      }
    });
    if (!operation.acquired) {
      return fail(409, { error: "A Noodle timeline refresh is already running. Please wait for it to finish." });
    }
    return operation.value;
  });
  return router.routes;
}
