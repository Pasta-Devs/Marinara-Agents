import type { DB } from "../../../db/connection.js";
import type { SlpAccount } from "../../../../../shared/src/slp/slp-social.types.js";
import { slpWardrobeLookFits, type SlpWardrobeLook } from "../../../../../shared/src/slp/slp-wardrobe.js";
import { loadSlpEngineWardrobe, slpWardrobeImageSelection } from "../../data/creators/slp-engine-wardrobe.js";
import { ensureSlurpCreatorWardrobe } from "../creators/slp-creators-contract.js";
import { slurpPostCloset, slurpWardrobePrompt } from "../../modules/feed/slp-wardrobe-selection.js";
import { slurpConditionCloset } from "../../modules/storylines/slp-story-state.js";
import { SlpGuidedLookUnavailable, type SlpCreatorPostGenerationInput } from "./slp-generation-contract.js";

export async function loadSlpPostWardrobe(
  db: DB,
  input: SlpCreatorPostGenerationInput,
  source: SlpAccount | null,
  sourceText: string | null | undefined,
) {
  const { account } = input;
  const owner = (account.settings.privacy.identityDisclosure ?? "open") === "open" ? source : null;
  const engine = await loadSlpEngineWardrobe(db, account.id, owner);
  const local = await ensureSlurpCreatorWardrobe(db, {
    accountId: account.id,
    displayName: account.displayName,
    connection: input.connection,
    sourceText,
    hasEngineOutfits: engine.looks.length > 0,
  });
  return { owner, engine, looks: [...local, ...engine.looks] };
}

export function planSlpPostWardrobe(
  { owner, engine, looks }: Awaited<ReturnType<typeof loadSlpPostWardrobe>>,
  post: Omit<Parameters<typeof slurpPostCloset>[1], "scene"> & {
    postImages: boolean;
    askModelForScene: boolean;
    directed: boolean;
    shoot: { wardrobeImage: unknown } | null | undefined;
    stageFacts: SlpAccount["settings"]["stage"];
    lookId?: string;
  },
  condition: Parameters<typeof slurpConditionCloset>[1],
) {
  const { lookId, postImages, shoot } = post;
  const { looks: wearable, bare } = slurpPostCloset(slurpConditionCloset(looks, condition), {
    ...post,
    scene: postImages,
  });
  const eligible = wearable.filter((look) => slpWardrobeLookFits(look, post.access));
  const explicitLook = lookId ? (postImages ? eligible : looks).find((look) => look.id === lookId) : undefined;
  if (lookId && postImages && shoot) {
    throw new SlpGuidedLookUnavailable(
      "This post continues an existing shoot. Clear your wardrobe choice or pick a new shoot.",
    );
  }
  if (lookId && !explicitLook) throw new SlpGuidedLookUnavailable();
  const chatLook = !engine.outfitOff ? eligible.find((look) => look.id === engine.activeId) : undefined;
  const fixedLook = !shoot && postImages ? (explicitLook ?? chatLook) : undefined;
  const allowDirectionOverride = post.directed && Boolean(fixedLook) && !explicitLook;
  const rotation = !shoot && !engine.outfitOff && post.askModelForScene ? wearable : [];
  const form = postImages && !shoot ? engine.form : null;
  return {
    bare,
    allowDirectionOverride,
    fixedLook: (override?: true) => (allowDirectionOverride && override ? undefined : fixedLook),
    looks: rotation,
    stageFacts: engine.outfitOff ? { ...post.stageFacts, wardrobe: "" } : post.stageFacts,
    prompt(recentIds: string[], creatorName: string) {
      return (
        [
          fixedLook
            ? [
                `For this photo, wear ${fixedLook.description}. Keep the caption consistent with that outfit.`,
                allowDirectionOverride
                  ? "If the player's direction explicitly asks for different clothing, follow it and return wardrobeOverride: true in the JSON."
                  : "",
              ]
                .filter(Boolean)
                .join(" ")
            : slurpWardrobePrompt(rotation, post.access, recentIds, creatorName),
          form?.description ? `The subject's current appearance is ${form.description}.` : "",
        ]
          .filter(Boolean)
          .join("\n") || null
      );
    },
    image(selected: SlpWardrobeLook | null) {
      if (!owner || !postImages) return undefined;
      if (shoot) {
        const saved = slpWardrobeImageSelection(shoot.wardrobeImage, owner.entityId);
        return bare && saved ? { ...saved, outfit: undefined } : saved;
      }
      const outfit = selected ? engine.items.get(selected.id) : undefined;
      return outfit || form
        ? {
            ownerId: owner.entityId,
            outfit: outfit?.id,
            form: form?.id,
            formDescription: form?.description.slice(0, 2000),
          }
        : undefined;
    },
  };
}
