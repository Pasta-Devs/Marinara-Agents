// Kept apart from localization.tsx so the Engine-free regressions can load it without React.
const pluralRulesByLocale = new Map<string, Intl.PluralRules>();

export function selectLtmPluralForm(locale: string, count: number) {
  let rules = pluralRulesByLocale.get(locale);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(locale);
    } catch {
      rules = new Intl.PluralRules("en");
    }
    pluralRulesByLocale.set(locale, rules);
  }
  return rules.select(count) === "one" ? ("one" as const) : ("other" as const);
}
