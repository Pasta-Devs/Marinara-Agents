import type {
  SlpDeepDetailsImageRun,
  SlpDeepDetailsRecord,
  SlpDeepDetailsResponse,
} from "../../../../../shared/src/slp/slp-deep-details.js";
import { formatFullTime } from "../../base/ui/slp-date-time";
import type { SlpDeepRow } from "./slp-deep-details-story";
import {
  clip,
  join,
  notRecorded,
  slpSay as say,
  slpWord as word,
  str,
  type SlpLabel,
  type SlpLocalize,
} from "./slp-deep-details-text";

/*
 * The story rows after "What happens": who the Creator was that day, the player's steering, the
 * spice, who it was made with, the picture, the writing, the cost and what happened since.
 */

const DETAIL_NOTE: Record<string, SlpLabel> = {
  people: ["ui.slurp.deepDetails.story.detailNote.people", "someone in their life"],
  places: ["ui.slurp.deepDetails.story.detailNote.places", "a place they often are"],
  work: ["ui.slurp.deepDetails.story.detailNote.work", "part of their work"],
  objects: ["ui.slurp.deepDetails.story.detailNote.objects", "something of theirs"],
  habit: ["ui.slurp.deepDetails.story.detailNote.habit", "a habit"],
  jokes: ["ui.slurp.deepDetails.story.detailNote.jokes", "a running joke"],
  voice: ["ui.slurp.deepDetails.story.detailNote.voice", "how they talk"],
  never: ["ui.slurp.deepDetails.story.detailNote.never", "something they never do"],
  life: ["ui.slurp.deepDetails.story.detailNote.life", "from their card"],
  lately: ["ui.slurp.deepDetails.story.detailNote.lately", "what your other Agents noticed"],
};

const DAY_WORDS: Record<string, SlpLabel> = {
  flat: ["ui.slurp.deepDetails.story.day.flat", "One of those flat days: shorter and plainer was fine."],
  good: ["ui.slurp.deepDetails.story.day.good", "A good day, and it could show a little."],
  small: ["ui.slurp.deepDetails.story.day.small", "Something small and real from their own day could slip in."],
};

export function voiceRow(t: SlpLocalize, data: SlpDeepDetailsResponse, name: string): SlpDeepRow | null {
  const flavour = data.details?.flavour;
  if (!flavour) return null;
  const sentences = [
    flavour.opener
      ? flavour.opener.allowed
        ? say(
            t,
            "ui.slurp.deepDetails.story.voice.openerAllowed",
            "“{{phrase}}” is a thing {{name}} says, so it was fine once in a while.",
            { phrase: flavour.opener.phrase, name },
          )
        : say(
            t,
            "ui.slurp.deepDetails.story.voice.openerAvoided",
            "{{name}} had opened with “{{phrase}}” a lot, so this one had to open differently.",
            { phrase: flavour.opener.phrase, name },
          )
      : null,
    flavour.day ? word(t, DAY_WORDS[flavour.day], null) : null,
    flavour.relationship
      ? say(
          t,
          "ui.slurp.deepDetails.story.voice.relationship",
          "About their love life, Slurp told {{name}}: “{{relationship}}”",
          {
            name,
            relationship: flavour.relationship,
          },
        )
      : null,
  ].filter((value): value is string => Boolean(value));
  const firstDetail = flavour.details[0]?.text;
  return {
    id: "voice",
    title: say(t, "ui.slurp.deepDetails.story.voice.title", "Who {{name}} was today", { name }),
    line:
      join([
        firstDetail && clip(firstDetail, 50),
        flavour.details.length > 1 && t("ui.slurp.deepDetails.story.voice.more", { count: flavour.details.length - 1 }),
        flavour.voice && say(t, "ui.slurp.deepDetails.story.voice.ownVoice", "their own voice"),
      ]) || say(t, "ui.slurp.deepDetails.story.voice.cardAsIs", "Their card, as it is now"),
    items: flavour.details.map((detail) => ({ text: detail.text, note: word(t, DETAIL_NOTE[detail.kind], null) })),
    quote: flavour.voice
      ? {
          label: say(t, "ui.slurp.deepDetails.story.voice.quoteLabel", "How they sound, from a line of theirs"),
          text: flavour.voice,
        }
      : null,
    sentences,
  };
}

const MOOD_WORDS: Record<string, SlpLabel> = {
  bright: ["ui.slurp.deepDetails.story.mood.bright", "bright and bubbly"],
  cozy: ["ui.slurp.deepDetails.story.mood.cozy", "soft and cozy"],
  restless: ["ui.slurp.deepDetails.story.mood.restless", "restless"],
  low: ["ui.slurp.deepDetails.story.mood.low", "a bit low"],
  flirty: ["ui.slurp.deepDetails.story.mood.flirty", "flirty and bold"],
  stressed: ["ui.slurp.deepDetails.story.mood.stressed", "busy and stretched thin"],
};

export function steeringRow(t: SlpLocalize, data: SlpDeepDetailsResponse): SlpDeepRow | null {
  const details = data.details;
  const steering = details?.flavour?.steering;
  const beat = details?.planner?.beat;
  const idea = beat?.nudgeId ? beat.anchor : null;
  // A Story poll's answer rides the same beat kind, but fans picked it, not the player.
  const steered =
    beat?.anchorKind === "steer" && !beat.nudgeId && !beat.sharedId?.startsWith("poll:") ? beat.anchor : null;
  if (!steering && !idea && !steered) return null;
  const facts: [string, string | null][] = [
    [say(t, "ui.slurp.deepDetails.story.steering.yourIdea", "Your idea"), idea],
    [say(t, "ui.slurp.deepDetails.story.steering.becameMoment", "Became the moment"), steered],
    [
      say(t, "ui.slurp.deepDetails.story.steering.mood", "Mood lately"),
      steering?.mood ? word(t, MOOD_WORDS[steering.mood], steering.mood) : null,
    ],
    [say(t, "ui.slurp.deepDetails.story.steering.life", "Life right now"), steering?.life ?? null],
    [say(t, "ui.slurp.deepDetails.story.steering.focus", "Into lately"), steering?.focus ?? null],
    [say(t, "ui.slurp.deepDetails.story.steering.topic", "Brought up this time"), steering?.topic ?? null],
    [
      say(t, "ui.slurp.deepDetails.story.steering.leftOut", "Left out"),
      steering?.leftOut.length ? steering.leftOut.join(", ") : null,
    ],
  ];
  const shown = facts.filter(([, value]) => value);
  return {
    id: "steering",
    title: say(t, "ui.slurp.deepDetails.story.steering.title", "Your steering"),
    line: idea
      ? say(t, "ui.slurp.deepDetails.story.steering.ideaLine", "Your idea: {{idea}}", { idea: clip(idea, 60) })
      : join(shown.slice(0, 2).map(([, value]) => clip(value, 40))) ||
        say(t, "ui.slurp.deepDetails.story.steering.applied", "Applied"),
    sentences: [
      say(
        t,
        "ui.slurp.deepDetails.story.steering.sentence",
        "You pick what happens. They decide how, in their own way.",
      ),
    ],
    facts,
  };
}

/** The picture levels as the player knows them. */
const LEVEL_WORDS: Record<string, SlpLabel> = {
  none: ["ui.slurp.deepDetails.story.level.none", "Not spicy"],
  suggestive: ["ui.slurp.deepDetails.story.level.suggestive", "Flirty"],
  nudity: ["ui.slurp.deepDetails.story.level.nudity", "Suggestive"],
  explicit: ["ui.slurp.deepDetails.story.level.explicit", "Explicit"],
};

const SPICE_KIND: Record<string, SlpLabel> = {
  lingerie: ["ui.slurp.deepDetails.story.spiceKind.lingerie", "a lingerie shoot"],
  tease: ["ui.slurp.deepDetails.story.spiceKind.tease", "a slow tease"],
  nudes: ["ui.slurp.deepDetails.story.spiceKind.nudes", "nudes"],
  shower: ["ui.slurp.deepDetails.story.spiceKind.shower", "a shower scene"],
  toys: ["ui.slurp.deepDetails.story.spiceKind.toys", "toys"],
  solo: ["ui.slurp.deepDetails.story.spiceKind.solo", "solo play"],
  partnered: ["ui.slurp.deepDetails.story.spiceKind.partnered", "a partner scene"],
};

export function spiceRow(t: SlpLocalize, data: SlpDeepDetailsResponse, name: string): SlpDeepRow | null {
  const heat = data.details?.planner?.heat;
  const raw = data.post.metadata.slurpSpice;
  const spice = raw && typeof raw === "object" ? (raw as { kind?: unknown; taste?: unknown }) : null;
  const kind = str(spice?.kind);
  const taste = str(spice?.taste);
  if (!kind && (!heat || heat.planned === "none")) return null;
  const level = heat ? word(t, LEVEL_WORDS[heat.planned], heat.planned) : null;
  const kindWords = kind ? word(t, SPICE_KIND[kind], kind) : null;
  const tease = data.post.access !== "locked";
  const partner = kind === "partnered" ? (data.details?.planner?.beat?.cast[0] ?? null) : null;
  return {
    id: "spice",
    title: say(t, "ui.slurp.deepDetails.story.spice.title", "Spice"),
    line: join([
      level,
      kindWords,
      taste && say(t, "ui.slurp.deepDetails.story.spice.nod", "a nod to {{taste}}", { taste }),
    ]),
    sentences: [
      heat && level
        ? heat.dial === heat.planned
          ? say(t, "ui.slurp.deepDetails.story.spice.plannedMax", "Planned at {{level}}, as far as {{name}} goes.", {
              level,
              name,
            })
          : say(
              t,
              "ui.slurp.deepDetails.story.spice.plannedDial",
              "Planned at {{level}}. {{name}} goes up to {{dial}}.",
              {
                level,
                name,
                dial: word(t, LEVEL_WORDS[heat.dial], heat.dial),
              },
            )
        : null,
      kindWords
        ? tease
          ? say(
              t,
              "ui.slurp.deepDetails.story.spice.teaseHint",
              "A free post only hints at {{kind}}; the rest sits behind the lock.",
              { kind: kindWords },
            )
          : partner
            ? say(
                t,
                "ui.slurp.deepDetails.story.spice.thisOneWith",
                "This one is {{kind}} with {{partner}}, the way {{name}} does it.",
                { kind: kindWords, partner, name },
              )
            : say(t, "ui.slurp.deepDetails.story.spice.thisOne", "This one is {{kind}}, the way {{name}} does it.", {
                kind: kindWords,
                name,
              })
        : null,
      taste
        ? say(
            t,
            "ui.slurp.deepDetails.story.spice.taste",
            "Your fans have been into {{taste}} lately, so it was worked in.",
            {
              taste,
            },
          )
        : null,
    ].filter((value): value is string => Boolean(value)),
  };
}

const COUPLE_MOMENT: Record<string, SlpLabel> = {
  flirt: ["ui.slurp.deepDetails.story.coupleMoment.flirt", "a flirt"],
  date: ["ui.slurp.deepDetails.story.coupleMoment.date", "a date"],
  launch: ["ui.slurp.deepDetails.story.coupleMoment.launch", "going public as a couple"],
  anniversary: ["ui.slurp.deepDetails.story.coupleMoment.anniversary", "an anniversary"],
  jealous: ["ui.slurp.deepDetails.story.coupleMoment.jealous", "a jealous moment"],
  fight: ["ui.slurp.deepDetails.story.coupleMoment.fight", "a fight"],
  makeup: ["ui.slurp.deepDetails.story.coupleMoment.makeup", "making up"],
  breakup: ["ui.slurp.deepDetails.story.coupleMoment.breakup", "the breakup"],
  reunion: ["ui.slurp.deepDetails.story.coupleMoment.reunion", "getting back together"],
  pageOpen: ["ui.slurp.deepDetails.story.coupleMoment.pageOpen", "opening their shared page"],
  pageClose: ["ui.slurp.deepDetails.story.coupleMoment.pageClose", "closing their shared page"],
  movingOn: ["ui.slurp.deepDetails.story.coupleMoment.movingOn", "moving on"],
  cameo: ["ui.slurp.deepDetails.story.coupleMoment.cameo", "a cameo by their partner"],
};

export function togetherRow(t: SlpLocalize, data: SlpDeepDetailsResponse, name: string): SlpDeepRow | null {
  const tie: Tie | null = data.details?.planner?.beat?.tie ?? readTie(data.post.metadata);
  if (!tie) return null;
  const who = (id: string | undefined) => {
    const person = id ? data.people?.[id] : undefined;
    return person
      ? `@${person.handle}`
      : say(t, "ui.slurp.deepDetails.story.together.anotherCreator", "another Creator");
  };
  const partner = who(tie.partnerId);
  const stamp = readTie(data.post.metadata) ?? tie;
  const share = typeof tie.hostShare === "number" ? tie.hostShare : null;
  const sentences: string[] = [];
  let line: string;
  if (tie.kind === "collab") {
    line = stamp.announce
      ? say(t, "ui.slurp.deepDetails.story.together.collabAnnounce", "Announces a collab with {{partner}}", { partner })
      : stamp.echo
        ? say(t, "ui.slurp.deepDetails.story.together.collabEcho", "Their side of a collab with {{partner}}", {
            partner,
          })
        : say(t, "ui.slurp.deepDetails.story.together.collab", "A collab with {{partner}}", { partner });
    if (stamp.announce) {
      sentences.push(
        say(
          t,
          "ui.slurp.deepDetails.story.together.announceHype",
          "It builds hype; the joint post goes up on both pages later.",
        ),
      );
    } else if (stamp.echo) {
      sentences.push(
        say(
          t,
          "ui.slurp.deepDetails.story.together.echoNoSplit",
          "Their own post about it, not the joint one: no split.",
        ),
      );
    } else if (share !== null) {
      sentences.push(
        say(
          t,
          "ui.slurp.deepDetails.story.together.split",
          "Up on both pages. {{name}} keeps {{share}} %, {{partner}} gets {{rest}} %.",
          { name, share, partner, rest: 100 - share },
        ),
      );
    }
    if (stamp.shoot) {
      sentences.push(
        say(t, "ui.slurp.deepDetails.story.together.shoot", "A spicy shoot the two planned in their DMs."),
      );
    }
  } else if (tie.kind === "sponsor") {
    const brand = tie.brand ?? say(t, "ui.slurp.deepDetails.story.together.aBrand", "a brand");
    line = stamp.declined
      ? say(t, "ui.slurp.deepDetails.story.together.declinedLine", "Turned down {{brand}}", { brand })
      : say(t, "ui.slurp.deepDetails.story.together.sponsorLine", "Paid partnership with {{brand}}", { brand });
    sentences.push(
      stamp.declined
        ? say(
            t,
            "ui.slurp.deepDetails.story.together.declined",
            "{{brand}} offered a paid post; {{name}} said no and says why.",
            { brand, name },
          )
        : say(t, "ui.slurp.deepDetails.story.together.ad", "Marked as an ad (#ad)."),
    );
  } else if (tie.kind === "rival") {
    line = say(t, "ui.slurp.deepDetails.story.together.rivalLine", "Rivalry with {{partner}}", { partner });
    sentences.push(say(t, "ui.slurp.deepDetails.story.together.rival", "A post in their running rivalry."));
  } else {
    const moment = tie.moment ? word(t, COUPLE_MOMENT[tie.moment], tie.moment) : null;
    line = join([
      say(t, "ui.slurp.deepDetails.story.together.coupleLine", "Couple with {{partner}}", { partner }),
      moment,
    ]);
    sentences.push(
      stamp.pageId
        ? say(
            t,
            "ui.slurp.deepDetails.story.together.couplePage",
            "Posted on the page they share with {{partner}}; it splits what it earns 50/50.",
            { partner },
          )
        : stamp.joint
          ? say(
              t,
              "ui.slurp.deepDetails.story.together.coupleJoint",
              "An older joint couple post: on both pages, split like a collab.",
            )
          : say(
              t,
              "ui.slurp.deepDetails.story.together.coupleOwn",
              "{{name}}'s own post about their life: no collab tag, no split.",
              { name },
            ),
    );
  }
  return {
    id: "together",
    title: say(t, "ui.slurp.deepDetails.story.together.title", "Made with"),
    line,
    sentences,
  };
}

type Tie = {
  kind: string;
  partnerId?: string;
  brand?: string;
  hostShare?: number;
  moment?: string;
  announce?: boolean;
  echo?: boolean;
  shoot?: boolean;
  declined?: boolean;
  joint?: boolean;
  pageId?: string;
};

export function readTie(metadata: Record<string, unknown>): Tie | null {
  const raw = metadata.slurpTie;
  return raw && typeof raw === "object" && typeof (raw as { kind?: unknown }).kind === "string" ? (raw as Tie) : null;
}

const FAMILY_WORDS: Record<string, SlpLabel> = {
  tags: ["ui.slurp.deepDetails.story.viewpoint.tags", "in tag words, for a tag model"],
  e621: ["ui.slurp.deepDetails.story.viewpoint.e621", "in e621 tags, for a drawn furry"],
  natural: ["ui.slurp.deepDetails.story.viewpoint.natural", "in plain words"],
};

/** Comma or line parts of a prompt, lowercased, for a readable before/after. */
const parts = (text: string | null | undefined) =>
  new Set(
    (text ?? "")
      .toLocaleLowerCase()
      .split(/[,\n.;]+/u)
      .map((part) => part.trim())
      .filter((part) => part.length > 1),
  );

/** What the enhance step added and dropped, in prompt parts. Null when it did not run or was not used. */
export function slpEnhanceChanges(run: SlpDeepDetailsImageRun, max = 6): { added: string[]; dropped: string[] } | null {
  if (run.rewrite.status !== "accepted" || !run.rewrite.input || !run.rewrite.output) return null;
  const before = parts(run.rewrite.input);
  const after = parts(run.rewrite.output);
  return {
    added: [...after].filter((part) => !before.has(part)).slice(0, max),
    dropped: [...before].filter((part) => !after.has(part)).slice(0, max),
  };
}

const ENHANCE_WORDS: Record<SlpDeepDetailsImageRun["rewrite"]["status"], SlpLabel> = {
  skipped: ["ui.slurp.deepDetails.story.enhance.skipped", "Not enhanced"],
  accepted: ["ui.slurp.deepDetails.story.enhance.accepted", "Enhanced"],
  rejected: ["ui.slurp.deepDetails.story.enhance.rejected", "Enhance discarded"],
  failed: ["ui.slurp.deepDetails.story.enhance.failed", "Enhance had no answer"],
};

const PICTURE_PROMPT: SlpLabel = ["ui.slurp.deepDetails.story.picture.prompt", "Prompt the picture was drawn from"];

export function pictureRow(t: SlpLocalize, data: SlpDeepDetailsResponse, locale: string): SlpDeepRow {
  const details = data.details;
  const runs = details?.imageRuns ?? [];
  const run = runs.at(-1) ?? null;
  const meta = data.post.metadata;
  const failed = run ? run.result.status === "failed" : meta.imageGenerationFailed === true;
  const title = say(t, "ui.slurp.deepDetails.story.picture.title", "The picture");
  if (!run) {
    const prompt = details?.providerPrompt ?? data.post.imagePrompt;
    return {
      id: "picture",
      title,
      line: data.post.imageUrl
        ? join([str(meta.imageModel), say(t, "ui.slurp.deepDetails.imageRun.status.saved", "saved")])
        : failed
          ? say(t, "ui.slurp.deepDetails.story.picture.failedLine", "No picture: it failed")
          : details?.plan.delivery === "text_only"
            ? say(t, "ui.slurp.deepDetails.story.picture.wordsOnly", "Words only")
            : say(t, "ui.slurp.deepDetails.value.noPicture", "No picture"),
      status: failed ? "failed" : undefined,
      sentences: details?.plan.reusedFromPostId
        ? [say(t, "ui.slurp.deepDetails.story.picture.reused", "A picture from an earlier post, posted again.")]
        : [],
      facts: [
        [
          say(t, "ui.slurp.deepDetails.story.picture.whyFailed", "Why it failed"),
          failed ? (str(meta.imageGenerationError) ?? notRecorded(t)) : null,
        ],
      ],
      blocks: prompt ? [{ label: say(t, ...PICTURE_PROMPT), text: prompt }] : [],
    };
  }
  const failures = runs.flatMap((entry) => entry.attempts).filter((attempt) => !attempt.ok).length;
  const servedBy = run.attempts.find((attempt) => attempt.servedBy)?.servedBy;
  const redraws = runs.filter((entry) => entry.trigger === "retry").length;
  const seconds = run.attempts.reduce((sum, attempt) => sum + attempt.durationMs, 0) / 1000;
  const changes = slpEnhanceChanges(run);
  const sentences = [
    run.viewpoint
      ? say(
          t,
          "ui.slurp.deepDetails.story.picture.seenAs",
          "Seen as: “{{phrase}}”, {{family}}. The enhance step had to keep it word for word.",
          {
            phrase: run.viewpoint.phrase,
            family:
              word(t, FAMILY_WORDS[run.viewpoint.family], null) ??
              say(t, "ui.slurp.deepDetails.story.viewpoint.other", "for this model"),
          },
        )
      : null,
    run.styleProfile.name
      ? run.styleProfile.chosenBy === "creator"
        ? say(t, "ui.slurp.deepDetails.story.picture.styleKeptOwn", "Style kept: {{name}}, the Creator's own.", {
            name: run.styleProfile.name,
          })
        : say(t, "ui.slurp.deepDetails.story.picture.styleKept", "Style kept: {{name}}.", {
            name: run.styleProfile.name,
          })
      : null,
    run.rewrite.status === "rejected"
      ? say(
          t,
          "ui.slurp.deepDetails.story.picture.rewriteRejected",
          "The enhanced prompt was thrown away ({{reason}}), so the plain one went out.",
          {
            reason: run.rewrite.reason ?? say(t, "ui.slurp.deepDetails.story.picture.brokeBrief", "it broke the brief"),
          },
        )
      : run.rewrite.status === "failed"
        ? say(
            t,
            "ui.slurp.deepDetails.story.picture.rewriteFailed",
            "The enhance step gave no answer, so the plain prompt went out.",
          )
        : run.rewrite.status === "skipped"
          ? say(t, "ui.slurp.deepDetails.story.picture.rewriteSkipped", "Not enhanced: the plain prompt went out.")
          : null,
    failures ? t("ui.slurp.deepDetails.story.picture.failedTries", { count: failures }) : null,
    servedBy
      ? say(t, "ui.slurp.deepDetails.story.picture.backup", "The backup connection drew it ({{connection}}).", {
          connection: servedBy.model ?? servedBy.name,
        })
      : null,
    redraws ? t("ui.slurp.deepDetails.story.picture.redraws", { count: redraws }) : null,
    run.result.status === "failed"
      ? say(t, "ui.slurp.deepDetails.story.picture.noPicture", "No picture: {{error}}.", {
          error:
            run.result.error ??
            say(t, "ui.slurp.deepDetails.story.picture.connectionFailed", "the image connection failed"),
        })
      : null,
  ].filter((value): value is string => Boolean(value));
  return {
    id: "picture",
    title,
    // The status chip says "Retried"; the line keeps what fits beside it.
    line: join([
      word(t, ENHANCE_WORDS[run.rewrite.status], null),
      run.result.status === "failed"
        ? say(t, "ui.slurp.deepDetails.imageRun.status.failed", "failed")
        : run.result.status === "preview"
          ? say(t, "ui.slurp.deepDetails.story.picture.waitsForReview", "waits for your review")
          : null,
      run.connection.model,
    ]),
    status: run.result.status === "failed" ? "failed" : failures || servedBy ? "retried" : undefined,
    sentences,
    changes,
    facts: [
      [say(t, "ui.slurp.deepDetails.row.imageModel", "Image model"), run.connection.model],
      [say(t, "ui.slurp.deepDetails.row.connection", "Connection"), run.connection.name ?? run.connection.id],
      [
        say(t, "ui.slurp.deepDetails.row.size", "Size"),
        run.size.width && run.size.height ? `${run.size.width} × ${run.size.height}` : null,
      ],
      [
        say(t, "ui.slurp.deepDetails.story.picture.drawingTook", "Drawing took"),
        seconds > 0 ? say(t, "ui.slurp.deepDetails.seconds", "{{seconds}} s", { seconds: seconds.toFixed(1) }) : null,
      ],
      [say(t, "ui.slurp.deepDetails.story.picture.drawn", "Drawn"), formatFullTime(run.startedAt, locale) || null],
    ],
    blocks: [
      ...(run.finalPrompt ? [{ label: say(t, ...PICTURE_PROMPT), text: run.finalPrompt }] : []),
      ...(run.negativePrompt
        ? [
            {
              label: say(t, "ui.slurp.deepDetails.story.picture.leftOut", "What it had to leave out"),
              text: run.negativePrompt,
            },
          ]
        : []),
    ],
  };
}

export function writingRow(t: SlpLocalize, data: SlpDeepDetailsResponse, locale: string): SlpDeepRow {
  const details = data.details;
  const title = say(t, "ui.slurp.deepDetails.story.writing.title", "The writing");
  if (!details) return { id: "writing", title, line: null };
  const revised = details.planner?.claimCheck?.revised;
  return {
    id: "writing",
    title,
    line: join([
      details.model.model || details.model.provider,
      details.attempts > 1 && t("ui.slurp.deepDetails.story.tries", { count: details.attempts }),
    ]),
    status: details.attempts > 1 ? "retried" : undefined,
    sentences: [
      details.attempts > 1
        ? revised
          ? say(t, "ui.slurp.deepDetails.story.writing.sentBack", "The first draft was sent back once to fix a fact.")
          : say(
              t,
              "ui.slurp.deepDetails.story.writing.broken",
              "The first answer came back broken, so Slurp asked once more.",
            )
        : null,
    ].filter((value): value is string => Boolean(value)),
    facts: [
      [say(t, "ui.slurp.deepDetails.row.model", "Model"), details.model.model],
      [
        say(t, "ui.slurp.deepDetails.row.connection", "Connection"),
        details.model.connectionName ?? details.model.provider,
      ],
      [say(t, "ui.slurp.deepDetails.row.written", "Written"), formatFullTime(details.generatedAt, locale) || null],
      [say(t, "ui.slurp.deepDetails.row.temperature", "Temperature"), details.model.temperature?.toString() ?? null],
      [say(t, "ui.slurp.deepDetails.row.maxTokens", "Max tokens"), details.model.maxTokens?.toString() ?? null],
    ],
    blocks: [
      {
        label: say(t, "ui.slurp.deepDetails.section.writingPrompt", "Writing prompt"),
        text: details.messages.map((message) => `# ${message.role}\n${message.content}`).join("\n\n"),
      },
      { label: say(t, "ui.slurp.deepDetails.row.rawAnswer", "Raw answer"), text: details.rawResponse },
    ],
  };
}

/** Every model call this post took: writing tries, enhance calls, picture tries. */
export function slpDeepDetailsCost(details: SlpDeepDetailsRecord | null) {
  if (!details) return null;
  const runs = details.imageRuns ?? [];
  const writing = details.attempts;
  const enhance = runs.filter((run) => run.rewrite.status !== "skipped").length;
  const pictures = runs.reduce((sum, run) => sum + run.attempts.length, 0);
  return { writing, enhance, pictures, total: writing + enhance + pictures };
}

export function costRow(t: SlpLocalize, data: SlpDeepDetailsResponse): SlpDeepRow | null {
  const cost = slpDeepDetailsCost(data.details);
  if (!cost) return null;
  const calls = (count: number) => t("ui.slurp.deepDetails.story.cost.calls", { count });
  return {
    id: "cost",
    title: say(t, "ui.slurp.deepDetails.story.cost.title", "What it cost"),
    line: join([
      t("ui.slurp.deepDetails.aiCalls", { count: cost.total }),
      cost.pictures > 0 && t("ui.slurp.deepDetails.story.cost.pictureTries", { count: cost.pictures }),
    ]),
    facts: [
      [say(t, "ui.slurp.deepDetails.story.cost.writing", "Writing"), calls(cost.writing)],
      [
        say(t, "ui.slurp.deepDetails.story.cost.enhancing", "Enhancing the picture prompt"),
        cost.enhance ? calls(cost.enhance) : null,
      ],
      [
        say(t, "ui.slurp.deepDetails.story.cost.drawing", "Drawing"),
        cost.pictures ? t("ui.slurp.deepDetails.story.tries", { count: cost.pictures }) : null,
      ],
    ],
    sentences: [
      say(t, "ui.slurp.deepDetails.story.cost.sentence", "Calls to your own AI connections, counted as they ran."),
    ],
  };
}

export function sinceRow(t: SlpLocalize, data: SlpDeepDetailsResponse, locale: string): SlpDeepRow {
  const { likes, replies, unlocks } = data.stats;
  return {
    id: "since",
    title: say(t, "ui.slurp.deepDetails.section.sinceItWentUp", "Since it went up"),
    line: join([
      t("ui.slurp.deepDetails.story.since.likes", { count: likes }),
      t("ui.slurp.deepDetails.story.since.replies", { count: replies }),
      unlocks > 0 && t("ui.slurp.deepDetails.story.since.unlocks", { count: unlocks }),
    ]),
    facts: [
      [say(t, "ui.slurp.deepDetails.row.likes", "Likes"), String(likes)],
      [say(t, "ui.slurp.deepDetails.row.replies", "Replies"), String(replies)],
      [say(t, "ui.slurp.deepDetails.row.unlocks", "Unlocks"), String(unlocks)],
      [
        say(t, "ui.slurp.deepDetails.row.lastEdited", "Last edited"),
        data.post.updatedAt !== data.post.createdAt ? formatFullTime(data.post.updatedAt, locale) || null : null,
      ],
    ],
  };
}
