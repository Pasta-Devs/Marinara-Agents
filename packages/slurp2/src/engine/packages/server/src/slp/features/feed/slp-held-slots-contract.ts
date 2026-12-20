// Holding a Creator's slot at an exact hour (teased drops and collab drops). Its own small
// contract: the feed contract pulls in the generation service, which reaches back into projects.
export { bookSlurpHeldSlot, readSlurpSlotTimes } from "./slp-post-purpose-service.js";
