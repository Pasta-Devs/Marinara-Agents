import type { DB } from "../../../db/connection.js";
import { loadImageGenerationUserSettings } from "../../../services/image/image-generation-settings.js";
import { withSlurpImageStyleProfiles } from "./slp-image-style-profiles.js";

/** The Engine's image settings with Slurp's own image styles. Every Slurp style list and picture reads them here. */
export async function loadSlurpImageSettings(db: DB) {
  return withSlurpImageStyleProfiles(await loadImageGenerationUserSettings(db));
}
