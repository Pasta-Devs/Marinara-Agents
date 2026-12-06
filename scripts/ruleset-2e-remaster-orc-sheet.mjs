// The 2e Remaster (ORC) package's own sheet arithmetic, restated so the regression can check the numbers
// a character really gets. It computes what the Engine computes for the ops this sheet uses, and refuses
// anything else rather than guessing, the way scripts/ruleset-5e-sheet.mjs does for 5e.

function fail(message) {
  throw new Error(message);
}

/**
 * The checks and derived values of one character. `build` is
 * `{ level, abilities: { str..cha: modifier }, ranks: { skillOrSaveId: tierId }, fields }`.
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
    return fail(`the evaluator cannot compute the sheet value ${JSON.stringify(ref)}`);
  }

  const tiers = new Map(resolution.proficiencyTiers.map((tier) => [tier.id, tier]));
  const check = (entry) => {
    if (entry.cap !== undefined || entry.untrained !== undefined) {
      fail(`the evaluator cannot compute the cap or untrained rule on "${entry.id}"`);
    }
    const tier = tiers.get(build.ranks?.[entry.id]) ?? resolution.proficiencyTiers[0];
    const multiplier = tier.multiplier ?? 0;
    if (!Number.isInteger(multiplier)) fail(`the evaluator cannot compute the proficiency tier "${tier.id}"`);
    const bonus = multiplier === 0 ? 0 : multiplier * value(resolution.proficiency.bonus);
    return (entry.ability ? abilityMod(entry.ability) : 0) + bonus + (tier.flat ?? 0);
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
    } else fail(`the evaluator cannot compute the derived value "${entry.op}"`);
  }

  const checks = new Map();
  for (const entry of [...sheet.skills, ...(sheet.saves ?? [])]) checks.set(entry.id, check(entry));
  return { checks, derived };
}
