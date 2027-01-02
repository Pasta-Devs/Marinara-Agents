import { SLURP2_LEGACY_RELEASES } from "./slp-release-archive";

// The splash screen needs the shipped version and its public notes inside the client bundle.
export const SLURP2_VERSION = "0.7.11";

export interface Slurp2ReleaseEntry {
  version: string;
  date: string;
  notes: string[];
}

/**
 * The public release history shown in the "What's new" sheet. Newest first; at most 3 player-facing,
 * in-universe bullets per release (technical detail lives in CHANGELOG.md).
 */
export const SLURP2_RELEASES: Slurp2ReleaseEntry[] = [
  {
    version: "0.7.11",
    date: "2027-01-02",
    notes: [
      "New posts and comments no longer send the feed back to the top. The posts you have loaded, your place in the feed and the comment you were writing stay where they are, and new posts wait behind the New posts button.",
    ],
  },
  {
    version: "0.7.10",
    date: "2027-01-01",
    notes: [
      "On a newer Marinara Engine, Slurp keeps its data in fewer files, so a large world opens faster. After that Marinara update you cannot go back to an older version with the same data.",
    ],
  },
  {
    version: "0.7.9",
    date: "2027-01-01",
    notes: ["Your posts, comments and likes now carry the date of the Slurp world."],
  },
  {
    version: "0.7.8",
    date: "2026-12-31",
    notes: [
      "Waiting posts that are not due yet are no longer dropped when you restore a checkpoint and switch the posting schedule on.",
    ],
  },
  {
    version: "0.7.7",
    date: "2026-12-31",
    notes: ["Slurp starts and restores backups faster when you have many messages and chats."],
  },
  {
    version: "0.7.6",
    date: "2026-12-31",
    notes: ["Slurp now clears out old behind-the-scenes records on its own, so there is less to load at startup."],
  },
  {
    version: "0.7.5",
    date: "2026-12-30",
    notes: [
      "You and your own creator page now share one handle. No second account with a number after its name appears any more.",
      "Creators recognize you under their posts and in live chat, and you can edit and delete your older comments again.",
      "A page that hides who runs it still never gives you away.",
    ],
  },
  {
    version: "0.7.4",
    date: "2026-12-30",
    notes: [
      "Creators now read long cards, messages, lorebooks and your own ideas to the end. Longer texts make each AI request bigger.",
    ],
  },
  {
    version: "0.7.3",
    date: "2026-12-29",
    notes: [
      "A creator's Life details can hold more than six people, places or habits. Backstage › Basic › How busy sets how many, up to 30 per list.",
    ],
  },
  {
    version: "0.7.2",
    date: "2026-12-29",
    notes: ["Buttons and titles use fewer capitals now, like the rest of Marinara."],
  },
  {
    version: "0.7.1",
    date: "2026-12-18",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.7.0",
    date: "2026-12-18",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.6.0",
    date: "2026-12-17",
    notes: [
      "Slurp now keeps its pictures, checkpoints and backups in a folder of its own. It copies them there once, and nothing is lost.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-17",
    notes: ["The tabs on a Creator's profile now look and work like Marinara's own."],
  },
  {
    version: "0.4.47",
    date: "2026-12-17",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.46",
    date: "2026-12-16",
    notes: [
      "Two new image styles for Pony models, Pony and Pony (AutismMix), put the score tags these models expect first.",
    ],
  },
  {
    version: "0.4.45",
    date: "2026-12-16",
    notes: [
      "Stir's tabs, the Creator settings sections and Slurp's search fields now look and work like Marinara's own.",
    ],
  },
  {
    version: "0.4.44",
    date: "2026-12-16",
    notes: [
      "A conversation's overview, the Creator workshop's proposals and more error messages can now be translated.",
    ],
  },
  {
    version: "0.4.43",
    date: "2026-12-16",
    notes: ["A post's Deep details can now be translated in its Summary, Flowchart and Canvas views."],
  },
  {
    version: "0.4.42",
    date: "2026-12-16",
    notes: [
      "More of Slurp can now be translated, from Story Packs and Deep details to the Creator workshop and picture tools.",
    ],
  },
  {
    version: "0.4.41",
    date: "2026-12-16",
    notes: ["Most of Slurp's dropdowns now look and work like Marinara's own. Your settings stay as they are."],
  },
  {
    version: "0.4.40",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.39",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.38",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.37",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.36",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.35",
    date: "2026-12-16",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.34",
    date: "2026-12-15",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.33",
    date: "2026-12-03",
    notes: ["Slurp can use outfits from linked Marinara cards and follow the wardrobe of a chat you choose."],
  },
  {
    version: "0.4.32",
    date: "2026-12-01",
    notes: ["Set up to five daily ranges for automatic text and image generation under Publishing."],
  },
  {
    version: "0.4.31",
    date: "2026-12-01",
    notes: [
      "Creators made from your personas keep their profile and look after the next Marinara Engine update. Please update Slurp before it.",
    ],
  },
  {
    version: "0.4.30",
    date: "2026-11-28",
    notes: ["Matching lorebook entries can lend their reference pictures to Slurp when Lorebook context is on."],
  },
  {
    version: "0.4.29",
    date: "2026-11-23",
    notes: [
      "While you roleplay with a Creator in a Marinara chat that carries Slurp activity, they no longer text you first on Slurp or remark on texts you left unanswered.",
      "New switch: Backstage > Messaging > Pause Creator DMs. While it is on, no Creator writes to you first.",
    ],
  },
  {
    version: "0.4.28",
    date: "2026-11-19",
    notes: ["Search boxes in Backstage now work like the ones in Marinara Engine. Needs the latest Marinara Engine."],
  },
  {
    version: "0.4.27",
    date: "2026-11-17",
    notes: ["A tidy-up behind the scenes. Nothing changes in how Slurp plays."],
  },
  {
    version: "0.4.26",
    date: "2026-11-17",
    notes: [
      "Switches, checkboxes and loading rings now look and work like the ones in Marinara Engine, and delete prompts open Marinara's own dialog. Needs the latest Marinara Engine.",
    ],
  },
  {
    version: "0.4.25",
    date: "2026-11-16",
    notes: [
      "A ponytail or braid stays in the picture, even when the card says the hair is worn that way.",
      "Pictures can show the Creator alone: Images › One person per picture. With Storylines off, no collab partner joins a post.",
      "Creators › Refresh looks from cards drafts the looks you tick again from their cards.",
    ],
  },
  {
    version: "0.4.24",
    date: "2026-11-16",
    notes: [
      "Cut-off posts and broken character cards now return clear errors. A denied relationship no longer erases a different bond on the same card line.",
    ],
  },
  {
    version: "0.4.23",
    date: "2026-11-16",
    notes: [
      "Posts no longer stop in the middle of a sentence.",
      "Two Creators whose card says they are not friends stay strangers.",
      "Deleting a Creator now sits under its own label: Creator settings > Tools & delete.",
    ],
  },
  {
    version: "0.4.22",
    date: "2026-11-13",
    notes: [
      'Pictures of a collab or couple post now show every partner. Nude pictures no longer put on clothes from the Creator\'s card or a saved look, and "completely naked" counts as no clothes.',
      "Collab partners are drawn in only at a clothed level. Your image connection's own style instructions now come first.",
    ],
  },
  {
    version: "0.4.21",
    date: "2026-11-12",
    notes: [
      "Slurp has its own date now. In Backstage > World clock you can move it forward by whole days. The days you skip stay empty, and a checkpoint is saved first. To go back, restore a checkpoint.",
    ],
  },
  {
    version: "0.4.20",
    date: "2026-11-11",
    notes: [
      "Slurp now reads your characters through Marinara Engine, so they keep their names, profiles and pictures when a later Engine update changes how characters are stored.",
    ],
  },
  {
    version: "0.4.19",
    date: "2026-11-10",
    notes: [
      "Your personas keep their names, profiles and looks in Slurp after the next Marinara Engine update, which stores personas in a new way.",
    ],
  },
  {
    version: "0.4.18",
    date: "2026-11-05",
    notes: [
      "Live shows can have your own tip goals: set an amount and what happens for any Creator, or make every room's goals smaller or bigger, in Backstage > Live shows.",
    ],
  },
  {
    version: "0.4.17",
    date: "2026-11-02",
    notes: [
      "Refreshing a Creator's schedule also reads the card's scenario and backstory, so a card you split into fields in the Engine still gets a fitting week.",
    ],
  },
  {
    version: "0.4.16",
    date: "2026-11-02",
    notes: [
      "Pulse no longer shows a Creator's first post as still running after it is out, and a second Creator in a picture brings their own picture along.",
      "Professor Mari no longer asks for attention when the Engine updates her card.",
    ],
  },
  {
    version: "0.4.15",
    date: "2026-11-01",
    notes: [
      "Slurp can tell Long-Term Memory about your Creators, so your chats know them too. A new switch in Backstage turns it on.",
    ],
  },
  {
    version: "0.4.14",
    date: "2026-10-31",
    notes: ["Nude and explicit pictures no longer dress your Creator in everyday clothes from the wardrobe."],
  },
  {
    version: "0.4.13",
    date: "2026-10-31",
    notes: [
      "Wardrobes export and import as JSON, for the whole wardrobe or one look, with no AI needed.",
      "Rewritten commission requests are no longer cut off mid-word, and long photo scene notes no longer fail a collab post.",
    ],
  },
  {
    version: "0.4.12",
    date: "2026-10-30",
    notes: [
      "Wardrobe import finds looks again, also from pasted text.",
      "People from your chats no longer turn up as surprise collabs when Creators remember things.",
    ],
  },
  {
    version: "0.4.11",
    date: "2026-10-29",
    notes: [
      "Backstage no longer says Long-Term Memory isn't sharing once you have turned its sharing on, however you turned it on.",
    ],
  },
  {
    version: "0.4.10",
    date: "2026-10-29",
    notes: [
      'Turning on "What your other Agents know" now offers to turn on Long-Term Memory\'s sharing too, if it is off, so Creators can use your memories right away.',
    ],
  },
  {
    version: "0.4.9",
    date: "2026-10-29",
    notes: [
      "Creators remember what Long-Term Memory knows about them in their posts and DMs. Pick whole memories or only the parts that fit, under Backstage › Engine link.",
      "Backstage tells you when Long-Term Memory is missing or is not sharing its memories.",
    ],
  },
  {
    version: "0.4.8",
    date: "2026-10-28",
    notes: [
      "Creators from other worlds stay in their world: an elf posts through a scrying mirror and gets paid in crowns, a starship pilot in credits. Pictures stay photos, with no phones in them.",
      'Holidays turn into each world\'s own festivals, and fans react to the culture shock ("is that sword real??").',
      "Fix a wrong world on the Creator's card in Backstage, next to the other card facts.",
    ],
  },
  {
    version: "0.4.7",
    date: "2026-10-28",
    notes: [
      "Fans talk about the post: they quote its title, ask where it was taken or when the next drop is, and no fan repeats a line already under the post.",
      "A fan's question can come back: a Creator may answer it in a later post.",
      "Five new story arcs in Stir: sale week, burnout and comeback, new gear, a leak scare, and the page anniversary.",
    ],
  },
  {
    version: "0.4.6",
    date: "2026-10-28",
    notes: [
      "Every Creator page has a niche now: the gym Creator posts workout sets, the artist shows finished pieces, the streamer shows the setup.",
      "Posts come in many kinds: try-on hauls, outfit polls, fan requests, behind the scenes, teasers. A Creator never posts the same kind three times in a row.",
    ],
  },
  {
    version: "0.4.5",
    date: "2026-10-28",
    notes: [
      "Creators change their outfits: each Creator now gets a wardrobe from their card, so posts stop looking the same.",
      "Halloween costume contest in October: three Creators show their costumes and you pick the winner, who posts a reward set. Switch Drama on in Backstage › Stir to start it.",
      "Shorter captions under pictures, live recaps that tell what happened in the show, and a world that moves on to new themes each day.",
    ],
  },
  {
    version: "0.4.4",
    date: "2026-10-26",
    notes: [
      "Live shows: Creators stream cam shows with a busy chat, tips and goals. The cam is told in words, with live pictures when you make pictures. Talk to them, tip, or buy a private show.",
      "Go live yourself from your own page or from Stir: the room reacts to you and suggests your next move.",
      "Backstage has a Live shows page for how often, how long and how lively the shows are.",
    ],
  },
  {
    version: "0.4.3",
    date: "2026-10-26",
    notes: ["Slurp starts on the latest Marinara again; 0.4.2 still stopped at load on some installs."],
  },
  {
    version: "0.4.2",
    date: "2026-10-26",
    notes: ["Slurp opens again after the latest Marinara update instead of failing to start."],
  },
  {
    version: "0.4.1",
    date: "2026-10-24",
    notes: ["Stories respond to taps again: close, Creator profiles, menus and navigation all work."],
  },
  {
    version: "0.4.0",
    date: "2026-10-23",
    notes: [
      "Spicy packs: Lingerie, Cosplay, Feet, Dom/sub, Exhibition and a Family pack, each off until you switch it on, and every fan you grow closer to opens more in your chats.",
      "Sexting sessions: buy 20 minutes in a Creator's chat; it heats up from warm-up to a finish, with a picture of the moment, and ends with a tip ask.",
      "Storylines run on one engine and Story Packs import the new format, Stir slides up over the page you are on, and a long list of fixes.",
    ],
  },
  ...SLURP2_LEGACY_RELEASES,
];

/** Everything newer than the acknowledged version. */
export function getSlurp2UnseenReleases(seenVersion: string | null): Slurp2ReleaseEntry[] {
  const seenIndex = seenVersion === null ? -1 : SLURP2_RELEASES.findIndex((release) => release.version === seenVersion);
  return seenIndex === -1 ? SLURP2_RELEASES : SLURP2_RELEASES.slice(0, seenIndex);
}

/** Which splash is due: consent on a fresh install, "What's new" after an update, none when up to date. */
export function slurp2SplashKind(seenVersion: string | null): "welcome" | "whats-new" | null {
  if (seenVersion === SLURP2_VERSION) return null;
  return seenVersion === null ? "welcome" : "whats-new";
}
