// The 2e Remaster (ORC) package's own sheet arithmetic, restated so the regression can check the numbers
// a character really gets. It computes what the Engine computes for the ops this sheet uses, and refuses
// anything else rather than guessing, the way scripts/ruleset-5e-sheet.mjs does for 5e.

function fail(message) {
  throw new Error(message);
}

/**
 * The checks and derived values of one character. `build` is
 * `{ level, abilities: { str..cha: modifier }, ranks: { skillOrSaveId: tierId }, fields, items? }`, `items` the
 * stacks the character holds as the Engine's sheet reads them (`{ item, quantity, worn }`, `item` a catalog entry's
 * item block); without them an `itemStat` reads its default, as in the sheet editor.
 * Returns `{ checks: Map<id, number>, derived: Map<id, number> }`, `checks` holding every skill and save.
 */
export function evaluateSheet(definition, build) {
  const { sheet, resolution } = definition;
  if (resolution.abilityModifier?.op !== "identity") {
    fail(`the evaluator cannot compute the ability modifier "${resolution.abilityModifier?.op}"`);
  }
  const abilityMod = (id) => build.abilities?.[id] ?? sheet.abilities.find((each) => each.id === id)?.default ?? 0;
  const fieldValue = (id) => {
    if (id === "level" && build.level !== undefined) return build.level;
    const field = sheet.fields.find((each) => each.id === id);
    return build.fields?.[id] ?? field?.default;
  };
  const derived = new Map();

  function value(ref) {
    if (ref.const !== undefined) return ref.const;
    if (ref.field !== undefined) {
      const number = fieldValue(ref.field);
      return typeof number === "number" ? number : 0;
    }
    if (ref.derived !== undefined) return derived.get(ref.derived) ?? 0;
    if (ref.abilityMod !== undefined) return abilityMod(ref.abilityMod);
    if (ref.abilityModFromField !== undefined) {
      const chosen = fieldValue(ref.abilityModFromField);
      return sheet.abilities.some((ability) => ability.id === chosen) ? abilityMod(chosen) : 0;
    }
    if (ref.skillMod !== undefined) {
      const skill = sheet.skills.find((each) => each.id === ref.skillMod);
      return skill ? check(skill) : 0;
    }
    if (ref.listSum?.count && ref.listSum.where) {
      // rows of a list whose column holds a value, counted (the Engine's sumListColumn); the builder's rows hold
      // the list on each row, a stored sheet's lists keep them by list
      const { list, where } = ref.listSum;
      const rows = build.rows
        ? build.rows.filter((row) => row.list === list).map((row) => row.values)
        : (build.lists?.[list] ?? []);
      return rows.filter((row) => row?.[where.column] === where.equals).length;
    }
    if (ref.itemStat !== undefined) return itemStat(build.items, ref.itemStat);
    return fail(`the evaluator cannot compute the sheet value ${JSON.stringify(ref)}`);
  }

  const tiers = new Map(resolution.proficiencyTiers.map((tier) => [tier.id, tier]));
  const check = (entry) => {
    if (entry.cap !== undefined || (entry.untrained !== undefined && entry.untrained.add === undefined)) {
      fail(`the evaluator cannot compute the cap or untrained rule on "${entry.id}"`);
    }
    const tier = tiers.get(build.ranks?.[entry.id]) ?? resolution.proficiencyTiers[0];
    // Untrained, the rule may add a value off the sheet (Untrained Improvisation), floored as the Engine does.
    const untrainedAdd =
      entry.untrained && tier.id === resolution.proficiencyTiers[0].id ? Math.floor(value(entry.untrained.add)) : 0;
    const multiplier = tier.multiplier ?? 0;
    if (!Number.isInteger(multiplier)) fail(`the evaluator cannot compute the proficiency tier "${tier.id}"`);
    const bonus = multiplier === 0 ? 0 : multiplier * value(resolution.proficiency.bonus);
    return (entry.ability ? abilityMod(entry.ability) : 0) + bonus + (tier.flat ?? 0) + untrainedAdd;
  };

  for (const entry of sheet.derived) {
    if (entry.op === "sum")
      derived.set(
        entry.id,
        entry.of.reduce((total, ref) => total + value(ref), 0),
      );
    else if (entry.op === "multiply")
      derived.set(
        entry.id,
        entry.of.reduce((product, ref) => product * value(ref), 1),
      );
    else if (entry.op === "max") derived.set(entry.id, Math.max(...entry.of.map(value)));
    else if (entry.op === "min") derived.set(entry.id, Math.min(...entry.of.map(value)));
    else if (entry.op === "enumTable" && entry.from.field !== undefined) {
      derived.set(entry.id, entry.table[fieldValue(entry.from.field)] ?? entry.default ?? 0);
    } else if (entry.op === "stepTable") {
      // The value of the highest threshold at or below the input; below the first, the first value.
      const at = value(entry.from);
      let stepped = entry.table[0][1];
      for (const [threshold, step] of entry.table) if (at >= threshold) stepped = step;
      derived.set(entry.id, stepped);
    } else if (entry.op === "scale" && ["down", "up"].includes(entry.round ?? "down")) {
      const scaled = value(entry.of) * entry.multiplier;
      derived.set(entry.id, entry.round === "up" ? Math.ceil(scaled) : Math.floor(scaled));
    } else if (entry.op === "wordsTable") {
      // The first word or phrase of the table the field names, whole words ignoring case, as the Engine reads it.
      const text = fieldValue(entry.from.field);
      const names = (phrase) =>
        new RegExp(
          `(^|[^\\p{L}])${phrase
            .trim()
            .replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
            .replace(/\s+/gu, "\\s+")}($|[^\\p{L}])`,
          "iu",
        ).test(text);
      const key = typeof text === "string" ? Object.keys(entry.table).find(names) : undefined;
      derived.set(entry.id, key !== undefined ? entry.table[key] : (entry.default ?? 0));
    } else fail(`the evaluator cannot compute the derived value "${entry.op}"`);
  }

  const checks = new Map();
  for (const entry of [...sheet.skills, ...(sheet.saves ?? [])]) checks.set(entry.id, check(entry));
  return { checks, derived };
}

/** A stat over the items held (`itemStat`), as the Engine's sheet-math.ts readItemStat reads it: the items picked
 *  by where they are, slot, category and tag; sum, max and min of a number stat, or a count; the default when none
 *  gives the stat. */
function itemStat(items, spec) {
  const held = (items ?? []).filter(
    ({ item, worn }) =>
      (spec.from === "all" || (spec.from === "worn") === worn) &&
      (spec.slot === undefined || (item.slots?.[spec.slot] ?? 0) > 0) &&
      (spec.category === undefined || item.category === spec.category) &&
      (spec.tag === undefined || (item.tags ?? []).includes(spec.tag)),
  );
  if (spec.pick === "count") {
    const counted =
      spec.stat === undefined
        ? held
        : held.filter(({ item }) => ![undefined, false, ""].includes(item.stats?.[spec.stat]));
    return counted.length ? counted.reduce((total, each) => total + each.quantity, 0) : (spec.default ?? 0);
  }
  const numbers = held.filter(({ item }) => Number.isFinite(item.stats?.[spec.stat]));
  if (!numbers.length) return spec.default ?? 0;
  if (spec.pick === "sum")
    return numbers.reduce((total, { item, quantity }) => total + item.stats[spec.stat] * quantity, 0);
  if (spec.pick === "max" || spec.pick === "min")
    return Math[spec.pick](...numbers.map(({ item }) => item.stats[spec.stat]));
  return fail(`the evaluator cannot compute the item pick "${spec.pick}"`);
}

/**
 * What the guided builder makes of a set of choices, restated for the parts of the Engine's builder this
 * package uses (docs/extending/ruleset-character-builder.md): catalog steps with `within`, `upTo`, `when`,
 * `countFrom`, `quotas`, a plain `stamp`, entries' `offeredWhen`, `takesAll` and one pick per `exclusive` group, grants' `add`, `sets`,
 * outright training and rows, entries of another catalog added outright (rows only), and
 * choices of attributes (`from`, `except`, `excludeChoices`, `upTo`, `partialFrom`) and of skills (`tier`,
 * `held`, `countFrom`, `onDuplicate: "replace"`), `exclusiveDefault`, `mark` steps (`where` and `countFrom`), and a `startingGear` step's offer (the gear whose
 * `fits` reads true, plus gear without `fits`, when the step is `strict`; every gear otherwise). Choices are keyed `step/entry/choiceId` as the Engine keys them; a trained step's
 * own choices `step//choiceId`. Anything else it refuses.
 *
 * `state` is `{ fields, picks: { stepId: [entryId] }, abilityChoices, trainedChoices, marks: { stepId: [catalogRef] } }`. Returns
 * `{ build: { level, abilities, ranks, fields, rows }, abilitySlots, trainedSlots, offers, visible, known }`.
 */
export function applyBuilder(definition, catalogs, state) {
  const { sheet, resolution } = definition;
  const steps = sheet.builder?.steps ?? fail("the sheet has no guided builder");
  const known = new Set(["catalog", "fields", "abilities", "trained", "startingGear", "mark"]);
  for (const step of steps) if (!known.has(step.kind)) fail(`the builder restatement cannot run a "${step.kind}" step`);
  const rank = (tier) => resolution.proficiencyTiers.findIndex((each) => each.id === tier);
  const skillIds = new Set([...sheet.skills, ...(sheet.saves ?? [])].map((each) => each.id));
  const typed = { ...state.fields };

  // The sheet each pass reads: the last pass's answer, worked out again until it settles. A chain of
  // prerequisites settles one link a pass (six Skill Training copies take seven), so the cap is generous,
  // and a build that never settles is an error here, never a partial answer.
  let made = { level: typed.level ?? 1, abilities: {}, ranks: {}, fields: { ...typed }, rows: [] };
  let held = new Map();
  for (let pass = 0; pass < 40; pass += 1) {
    const result = onePass(made, held);
    if (JSON.stringify(result.build) === JSON.stringify(made)) return result;
    made = result.build;
    held = result.held;
  }
  return fail(`the builder never settles on ${JSON.stringify(state.picks)}`);

  function onePass(current, held) {
    const derived = evaluateSheet(definition, current).derived;
    const read = (ref) => {
      if (ref.const !== undefined) return ref.const;
      if (ref.field !== undefined) {
        const value = current.fields[ref.field] ?? sheet.fields.find((each) => each.id === ref.field)?.default;
        return typeof value === "number" ? value : 0;
      }
      if (ref.derived !== undefined) return derived.get(ref.derived) ?? 0;
      if (ref.abilityMod !== undefined) return current.abilities[ref.abilityMod] ?? 0;
      // rows counted by a column's value (a feat held, read by its Features row), on the sheet as it stands
      if (ref.listSum?.count && ref.listSum.where) {
        const { list, where } = ref.listSum;
        return current.rows.filter((row) => row.list === list && row.values?.[where.column] === where.equals).length;
      }
      return fail(`the builder restatement cannot read ${JSON.stringify(ref)}`);
    };
    const visible = steps.filter((step) => !step.when || read(step.when) > 0).map((step) => step.id);
    const picks = new Map();
    const offers = {};
    for (const step of steps) {
      if (step.kind === "startingGear") {
        // offered gear only: taking it happens in a game, from the inventory
        const fits = (gear) => !step.strict || !gear.fits || read(gear.fits.value) >= gear.fits.atLeast;
        offers[step.id] = (definition.items?.startingGear ?? []).filter(fits).map((gear) => gear.id);
        continue;
      }
      if (step.kind !== "catalog") continue;
      if (!visible.includes(step.id)) {
        picks.set(step.id, []);
        continue;
      }
      const limit = step.upTo ? read(step.upTo.value) : null;
      const parents = step.within ? (picks.get(step.within.step) ?? []).map((entry) => entry.id) : null;
      const offered = (catalogs[step.catalog] ?? []).filter((entry) => {
        // a variant is used through its parent's row, never picked on its own
        if (entry.variantOf !== undefined) return false;
        for (const [id, value] of Object.entries(step.filters ?? {})) {
          if (![value].flat().some((one) => [entry.filters?.[id]].flat().includes(one))) return false;
        }
        const at = step.upTo ? entry.filters?.[step.upTo.filter] : undefined;
        if (typeof at === "number" && at > limit) return false;
        if (parents && ![entry.filters?.[step.within.filter]].flat().some((id) => parents.includes(id))) return false;
        // Offered only while the sheet as it stands reads above 0.
        if (entry.offeredWhen && !(read(entry.offeredWhen) > 0)) return false;
        return true;
      });
      offers[step.id] = offered.map((entry) => entry.id);
      const stored = state.picks?.[step.id] ?? [];
      if (step.takesAll) {
        const chosen = new Map();
        for (const id of stored) {
          const entry = offered.find((each) => each.id === id);
          if (entry?.exclusive) chosen.set(entry.exclusive, id);
        }
        // A group not yet picked takes its default (exclusiveDefault).
        for (const entry of offered)
          if (entry.exclusiveDefault && !chosen.has(entry.exclusive)) chosen.set(entry.exclusive, entry.id);
        picks.set(
          step.id,
          offered.filter((entry) => !entry.exclusive || chosen.get(entry.exclusive) === entry.id),
        );
      } else {
        // One pick of an exclusive group counts: the latest, as the Engine keeps it.
        const picked = stored.map((id) => offered.find((each) => each.id === id)).filter(Boolean);
        const last = new Map(picked.filter((entry) => entry.exclusive).map((entry) => [entry.exclusive, entry]));
        const grouped = picked.filter((entry) => !entry.exclusive || last.get(entry.exclusive) === entry);
        // A step's quotas: of the entries a filter value marks, only the first `max` picks count. One pass, and
        // only a pick kept counts toward a quota, as the Engine's limitedEntries walks them.
        const marks = (entry, quota) => [entry.filters?.[quota.filter]].flat().includes(quota.value);
        const kept = [];
        for (const entry of grouped)
          if (
            !(step.quotas ?? []).some(
              (quota) => marks(entry, quota) && kept.filter((other) => marks(other, quota)).length >= quota.max,
            )
          )
            kept.push(entry);
        // A pick the sheet already holds keeps its slot before one offered only because of it: the Engine
        // settles [Dwarf Follow, Dwarf One] in one slot on Dwarf One, not on a swap each pass.
        const had = held.get(step.id) ?? new Set();
        const taken = [...kept.filter((entry) => had.has(entry.id)), ...kept.filter((entry) => !had.has(entry.id))];
        const count = step.countFrom
          ? Math.min(Math.max(Math.floor(read(step.countFrom)), 0), step.max ?? 1)
          : (step.max ?? 1);
        picks.set(step.id, taken.slice(0, count));
      }
    }
    // An entry picked at two steps of one catalog grants once, as the Engine's builder counts it.
    const seen = new Set();
    const granting = steps
      .flatMap((step) => (picks.get(step.id) ?? []).map((entry) => ({ step, entry })))
      .filter(({ step, entry }) => !seen.has(`${step.catalog}/${entry.id}`) && seen.add(`${step.catalog}/${entry.id}`));

    const build = { level: 1, abilities: {}, ranks: {}, fields: {}, rows: [] };
    const bump = (id, by) => (build.abilities[id] = (build.abilities[id] ?? 0) + by);
    const train = (id, tier) => {
      if (!skillIds.has(id)) fail(`the builder trains unknown "${id}"`);
      if (rank(tier) >= rank(build.ranks[id] ?? resolution.proficiencyTiers[0].id)) build.ranks[id] = tier;
    };
    const tierOf = (grants) => grants?.trained?.tier ?? sheet.builder.tier;
    for (const { step, entry } of granting) {
      const grants = entry.grants ?? {};
      for (const [id, by] of Object.entries(grants.abilities?.add ?? {})) bump(id, by);
      for (const id of [...(grants.trained?.skills ?? []), ...(grants.trained?.saves ?? [])]) train(id, tierOf(grants));
      Object.assign(build.fields, grants.sets ?? {});
      // a step's stamp replaces those columns' values on every row it adds
      const stamp = step.stamp ?? {};
      if (Object.values(stamp).some((value) => typeof value === "object"))
        fail(`the builder restatement cannot stamp from a parent (${step.id})`);
      build.rows.push(
        ...(entry.rows ?? []).map((row) => ({
          ...row,
          ...(step.stamp ? { values: { ...row.values, ...stamp } } : {}),
          _catalog: `${step.catalog}/${entry.id}`,
        })),
      );
    }
    // Entries of another catalog a pick grants outright (`entries.add`): their rows go on the sheet once, and
    // nothing else of theirs does (no `sets`, `grants` or later steps), as the Engine writes them.
    const written = new Set(granting.map(({ step, entry }) => `${step.catalog}/${entry.id}`));
    for (const { entry } of granting)
      for (const given of entry.grants?.entries?.add ?? [])
        for (const id of given.ids) {
          const added = (catalogs[given.catalog] ?? []).find((each) => each.id === id);
          if (!added || written.has(`${given.catalog}/${id}`)) continue;
          written.add(`${given.catalog}/${id}`);
          build.rows.push(...(added.rows ?? []).map((row) => ({ ...row, _catalog: `${given.catalog}/${id}` })));
        }
    const outright = { ...build.ranks };
    Object.assign(build.fields, typed);
    build.level = build.fields.level ?? 1;

    // Attribute choices, in step order: whole increases at once, capped and partial ones after them.
    const abilityIds = sheet.abilities.map((each) => each.id);
    const earlier = new Map();
    const abilitySlots = [];
    const capped = [];
    for (const { step, entry } of granting) {
      for (const choice of entry.grants?.abilities?.choose ?? []) {
        if (choice.repeat) fail("the builder restatement cannot repeat an attribute choice");
        const key = `${step.id}/${entry.id}/${choice.id}`;
        const excluded = (choice.excludeChoices ?? []).flatMap((id) => earlier.get(id) ?? []);
        const from = abilityIds.filter(
          (id) => (!choice.from || choice.from.includes(id)) && !choice.except?.includes(id) && !excluded.includes(id),
        );
        const chosen = [...new Set(state.abilityChoices?.[key] ?? [])]
          .filter((id) => from.includes(id))
          .slice(0, choice.count);
        earlier.set(`${step.id}/${choice.id}`, chosen);
        abilitySlots.push({ key, count: choice.count, chosen });
        for (const id of chosen) {
          if (choice.upTo !== undefined || choice.partialFrom !== undefined) capped.push({ ...choice, id });
          else bump(id, choice.amount);
        }
      }
    }
    for (const id of abilityIds) {
      let score = build.abilities[id] ?? 0;
      let half = false;
      for (const each of capped) {
        if (each.id !== id) continue;
        if (each.partialFrom !== undefined && score >= each.partialFrom) {
          half = !half;
          if (half) continue;
        }
        score += Math.max(0, Math.min(each.amount, (each.upTo ?? Infinity) - score));
      }
      if (score !== 0 || build.abilities[id] !== undefined) build.abilities[id] = score;
    }

    // Skill and save choices, in step order, the trained step's own after the grants before it.
    const trainedSlots = [];
    const choices = [];
    for (const step of steps) {
      if (!visible.includes(step.id)) continue;
      for (const { entry } of granting.filter((each) => each.step === step)) {
        for (const choice of entry.grants?.trained?.choose ?? [])
          choices.push({
            key: `${step.id}/${entry.id}/${choice.id}`,
            choice,
            tier: choice.tier ?? tierOf(entry.grants),
          });
      }
      if (step.kind === "trained")
        for (const choice of step.choose ?? [])
          choices.push({ key: `${step.id}//${choice.id}`, choice, tier: choice.tier ?? sheet.builder.tier });
    }
    // The Engine counts a lower pick toward a choice's `held` rank wherever that pick sits on the sheet, so
    // a choice that needs a rank held is weighed after every choice that could give it (a stable sort).
    choices.sort((a, b) => rank(a.choice.held ?? "untrained") - rank(b.choice.held ?? "untrained"));
    const atRank = { ...outright };
    for (const { key, choice, tier } of choices) {
      const count = choice.countFrom
        ? Math.min(Math.max(Math.floor(read(choice.countFrom)), 0), choice.max)
        : choice.count;
      const pool = choice.what === "saves" ? sheet.saves : sheet.skills;
      const replace = choice.onDuplicate === "replace";
      const from = pool
        .map((each) => each.id)
        .filter(
          (id) =>
            (!choice.from || choice.from.includes(id)) &&
            (replace || rank(atRank[id] ?? "untrained") < rank(tier)) &&
            (choice.held === undefined || rank(atRank[id] ?? "untrained") >= rank(choice.held)),
        );
      const chosen = [...new Set(state.trainedChoices?.[key] ?? [])].filter((id) => from.includes(id)).slice(0, count);
      // A skill already trained, picked where duplicates are replaced, opens a choice of an untrained one.
      const duplicates = replace ? chosen.filter((id) => rank(atRank[id] ?? "untrained") > 0) : [];
      for (const id of chosen) {
        if (duplicates.includes(id)) continue;
        atRank[id] = tier;
        train(id, tier);
      }
      trainedSlots.push({ key, count, chosen });
      if (duplicates.length) {
        const options = (choice.replacementFrom ?? pool.map((each) => each.id)).filter(
          (id) => rank(atRank[id] ?? "untrained") === 0,
        );
        const replacement = [...new Set(state.trainedChoices?.[`${key}/replacement`] ?? [])]
          .filter((id) => options.includes(id))
          .slice(0, duplicates.length);
        for (const id of replacement) {
          atRank[id] = tier;
          train(id, tier);
        }
        trainedSlots.push({ key: `${key}/replacement`, count: duplicates.length, chosen: replacement });
      }
    }
    // Mark steps: a row a catalog wrote on the step's list, matching its `where`, is offered by its ref; the marks
    // stored for the step that are offered, the earliest first and no more than its count, tick the column.
    for (const step of steps) {
      if (step.kind !== "mark" || !visible.includes(step.id)) continue;
      const matches = (row) =>
        Object.entries(step.where ?? {}).every(([id, want]) =>
          typeof want === "object" ? row.values[id] >= want.atLeast : row.values[id] === want,
        );
      const rows = build.rows.filter((row) => row.list === step.list && row._catalog && matches(row));
      offers[step.id] = [...new Set(rows.map((row) => row._catalog))];
      const count = step.countFrom ? Math.max(0, Math.floor(read(step.countFrom))) : step.max;
      const marked = [...new Set(state.marks?.[step.id] ?? [])].filter((ref) => offers[step.id].includes(ref));
      for (const ref of marked.slice(0, count))
        for (const row of rows) if (row._catalog === ref) row.values = { ...row.values, [step.column]: true };
    }
    const heldNow = new Map([...picks].map(([id, entries]) => [id, new Set(entries.map((entry) => entry.id))]));
    // What each step offers as already known: an entry whose rows are on the sheet by its own mark (a spell a
    // school grants), as the Engine's rulesetBuilderEntryHeld reads it.
    const known = Object.fromEntries(
      Object.entries(offers).flatMap(([stepId, ids]) => {
        const { catalog } = steps.find((step) => step.id === stepId);
        if (!catalog) return [];
        return [[stepId, ids.filter((id) => build.rows.some((row) => row._catalog === `${catalog}/${id}`))]];
      }),
    );
    return { build, abilitySlots, trainedSlots, offers, visible, known, held: heldNow };
  }
}
