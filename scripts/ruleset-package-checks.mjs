// Checks for the `ruleset` package kind that this repository owns.
//
// A ruleset package is the one package shape in this catalog that ships no Agent
// and no code: its entire payload is data assets, `ruleset.json` plus any
// `catalogs/<id>.json` it declares, that the Engine reads by reserved filename.
// Every other package here is agent-shaped, so the agent-definition assertions in
// validate-catalog.mjs cannot apply to it and these checks stand in their place.
//
// Scope note: the Engine's install gate is the contract for a ruleset package. It owns
// the `ruleset.json` schema, and it refuses a ruleset that uses anything newer than the
// Capability API its manifest declares. This repository does not restate either. It
// checks only what the catalog needs to publish the package honestly: the manifest and
// its declared assets, the translations and language packs, that a declared Capability
// API never goes down, and the names one document gives to entries of a catalog file,
// which the Engine does not always resolve when it installs a package.
//
// The functions are pure so they can be exercised directly by
// scripts/tests/ruleset-package.regression.mjs; validate-catalog.mjs does the file
// reading and calls them.

export const RULESET_ASSET_PATH = "ruleset.json";

// Mirrored from the Engine for the 5e catalog generator, so it writes what the Engine accepts:
// the cap on ruleset.json, the mark a picked row carries naming the entry it came from, how many
// actions and traits one creature may carry, and the dice a table really has (at least one die, of
// at least two sides, with no leading zeros).
export const RULESET_MAX_BYTES = 512 * 1024;
export const RULESET_CATALOG_ROW_KEY = "_catalog";
export const RULESET_CREATURE_MAX_ACTIONS = 16;
export const RULESET_CREATURE_MAX_TRAITS = 8;
export const RULESET_CATALOG_DICE_PATTERN = /^[1-9]\d{0,2}d(?:[2-9]|[1-9]\d{1,3})(?:[+-]\d{1,4})?$/u;

// `catalogs/<id>.json` is a reserved asset family: the file name is the
// catalog's own id, so the Engine finds the file from the ruleset alone and no
// catalog can name another one's file.
const RULESET_CATALOG_ASSET_PATTERN = /^catalogs\/[a-z][a-z0-9_]{0,39}\.json$/u;

export function isRulesetPackage(manifest) {
  return Array.isArray(manifest?.kind) && manifest.kind.includes("ruleset");
}

/** Whether a declared package asset path belongs to the catalog family. */
export function isRulesetCatalogAssetPath(path) {
  return typeof path === "string" && RULESET_CATALOG_ASSET_PATTERN.test(path);
}

/** A ruleset's translation into one language (Capability API 1.806): `locales/<lang>.json`, named by
 *  the language's code as the Engine's own language packs are ("ru", "pt-BR", "zh-Hans"). A file with no
 *  `ruleset` section (the package's own English listing, `locales/en.json`) translates nothing and is
 *  never shipped. */
export const RULESET_LOCALE_ASSET_PATTERN = /^locales\/([a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2})\.json$/u;
export const RULESET_LOCALE_MAX_BYTES = 8 * 1024 * 1024;
/** The Engine's caps on a language pack's store-card name and description (capabilityCatalogLocalePackSchema,
 *  counted in UTF-16 units as JavaScript counts them): over either, the Engine drops the whole catalog entry. */
export const RULESET_LANGUAGE_PACK_NAME_MAX = 120;
export const RULESET_LANGUAGE_PACK_DESCRIPTION_MAX = 2000;
export const RULESET_LOCALE_MAX_FILES = 40;
const RULESET_LOCALE_KEY_MAX = 8000;
const RULESET_LOCALE_VALUE_MAX = 16000;

/** The language a declared asset path translates into, or null for a path that is no translation. */
export function rulesetLocaleOfAssetPath(path) {
  return typeof path === "string" ? (RULESET_LOCALE_ASSET_PATTERN.exec(path)?.[1] ?? null) : null;
}

/** The translation asset paths a manifest declares, in declaration order. */
export function rulesetLocaleAssetPaths(manifest) {
  const paths = manifest?.contributions?.assets?.paths;
  return Array.isArray(paths) ? paths.filter((path) => rulesetLocaleOfAssetPath(path) !== null) : [];
}

/** Whether a locale file is a ruleset translation (it has a `ruleset` section) rather than only the
 *  package's own listing. */
export function isRulesetTranslationDocument(document) {
  return !!document && typeof document === "object" && !Array.isArray(document) && document.ruleset !== undefined;
}

/** One translation's text held to what the Engine reads (Capability API 1.806): JSON holding `$schema`,
 *  `_meta`, `package` and `ruleset` and nothing else, its `_meta.locale` the language it is named for,
 *  and every string text. `path` names it in the messages. */
export function assertRulesetTranslationText(id, path, locale, text) {
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw new Error(`${id} ${path} is not valid JSON`);
  }
  if (!document || typeof document !== "object" || Array.isArray(document))
    throw new Error(`${id} ${path} is not a JSON object`);
  const extra = Object.keys(document).filter((key) => !["$schema", "_meta", "package", "ruleset"].includes(key));
  if (extra.length) throw new Error(`${id} ${path} holds "${extra[0]}", which a translation does not have`);
  if (document.$schema !== undefined && (typeof document.$schema !== "string" || document.$schema.length > 300))
    throw new Error(`${id} ${path} $schema is not a short path`);
  if (document._meta?.locale !== locale)
    throw new Error(`${id} ${path} _meta.locale is not "${locale}", the language its name says`);
  if (document._meta.direction !== undefined && !["ltr", "rtl"].includes(document._meta.direction))
    throw new Error(`${id} ${path} _meta.direction is neither "ltr" nor "rtl"`);
  if (document.package !== undefined) {
    const own = document.package;
    if (
      !own ||
      typeof own !== "object" ||
      Array.isArray(own) ||
      Object.values(own).some((value) => typeof value !== "string" || value.length > 4000)
    )
      throw new Error(`${id} ${path} package is not a few lines of text`);
  }
  const section = document.ruleset;
  if (!section || typeof section !== "object" || Array.isArray(section))
    throw new Error(`${id} ${path} ruleset is not a section of strings`);
  for (const [english, translated] of Object.entries(section)) {
    if (typeof translated !== "string") throw new Error(`${id} ${path} ruleset "${english.slice(0, 60)}" is not text`);
    if (english.length > RULESET_LOCALE_KEY_MAX || translated.length > RULESET_LOCALE_VALUE_MAX)
      throw new Error(`${id} ${path} ruleset "${english.slice(0, 60)}" is longer than a ruleset string may be`);
  }
}

/**
 * Hold a ruleset's translations (Capability API 1.806) to what the Engine reads: each declared and in
 * `manifest.files`, at most 40 of 8 MB each, never English, holding `$schema`, `_meta`, `package` and
 * `ruleset` and nothing else, its `_meta.locale` the language its name says, and every string text.
 * `localeSources` maps each declared path to its text. Returns how many there are.
 */
export function assertRulesetLocales(manifest, localeSources) {
  const id = manifest?.id ?? "package";
  const paths = rulesetLocaleAssetPaths(manifest);
  const malformed = (manifest?.contributions?.assets?.paths ?? []).filter(
    (path) => typeof path === "string" && path.startsWith("locales/") && rulesetLocaleOfAssetPath(path) === null,
  );
  if (malformed.length)
    throw new Error(`${id} declares ${malformed[0]}, which is not a "locales/<language>.json" translation`);
  if (paths.length === 0) return 0;
  if (paths.length > RULESET_LOCALE_MAX_FILES)
    throw new Error(`${id} ships ${paths.length} translations, over ${RULESET_LOCALE_MAX_FILES}`);
  const declaredFiles = Array.isArray(manifest.files) ? manifest.files : [];
  for (const path of paths) {
    const locale = rulesetLocaleOfAssetPath(path);
    if (locale === "en") throw new Error(`${id} ships ${path}, but English is the ruleset's own text`);
    if (!declaredFiles.some((file) => file?.path === path))
      throw new Error(`${id} must declare ${path} in manifest.files with its sha256 and byte size`);
    const text = localeSources.get(path);
    if (typeof text !== "string") throw new Error(`${id} ${path} is missing`);
    if (Buffer.byteLength(text, "utf8") > RULESET_LOCALE_MAX_BYTES)
      throw new Error(`${id} ${path} is over the ${RULESET_LOCALE_MAX_BYTES}-byte limit`);
    assertRulesetTranslationText(id, path, locale, text);
  }
  return paths.length;
}

/** Translations shipped as language packs (Capability API 1.811): each its own download beside the
 *  ruleset file, `<id>-<version>.<language>.json`, holding what `locales/<language>.json` holds, listed
 *  in the catalog entry's `locales` and fetched only for the language the Engine is set to. */
export const RULESET_LANGUAGE_PACKS_MIN_CAPABILITY_API = Object.freeze({ major: 1, minor: 811 });
export const RULESET_LOCALE_CODE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/u;

/** Whether a manifest ships its translations as language packs. */
export function meetsRulesetLanguagePacks(manifest) {
  return meetsCapabilityApi(manifest, RULESET_LANGUAGE_PACKS_MIN_CAPABILITY_API);
}

/** The file a language pack ships as. */
export function rulesetLanguagePackName(id, version, locale) {
  return `${id}-${version}.${locale}.json`;
}

/**
 * Hold a ruleset's language packs (Capability API 1.811) to what the Engine reads: none left inside the
 * ruleset file, at most 40 of 8 MB each, never English, each a translation as `assertRulesetLocales`
 * holds one. A pack the Engine cannot read is not refused at install: the ruleset quietly reads in
 * English, so this is the only check a pack gets. `packs` maps each language to its text. Returns how
 * many there are.
 */
export function assertRulesetLanguagePacks(manifest, packs) {
  const id = manifest?.id ?? "package";
  if (packs.size === 0) return 0;
  const embedded = rulesetLocaleAssetPaths(manifest);
  if (embedded.length) throw new Error(`${id} ships ${embedded[0]} inside its ruleset file as well as language packs`);
  if (packs.size > RULESET_LOCALE_MAX_FILES)
    throw new Error(`${id} ships ${packs.size} language packs, over ${RULESET_LOCALE_MAX_FILES}`);
  for (const [locale, text] of packs) {
    const name = rulesetLanguagePackName(id, manifest.version, locale);
    if (!RULESET_LOCALE_CODE_PATTERN.test(locale))
      throw new Error(`${id} has a language pack for "${locale}", which is not a language code`);
    if (locale === "en") throw new Error(`${id} ships ${name}, but English is the ruleset's own text`);
    if (typeof text !== "string") throw new Error(`${id} ${name} is missing`);
    if (Buffer.byteLength(text, "utf8") > RULESET_LOCALE_MAX_BYTES)
      throw new Error(`${id} ${name} is over the ${RULESET_LOCALE_MAX_BYTES}-byte limit`);
    assertRulesetTranslationText(id, name, locale, text);
    const listing = JSON.parse(text).package ?? {};
    if (
      typeof listing.name !== "string" ||
      listing.name.length < 1 ||
      listing.name.length > RULESET_LANGUAGE_PACK_NAME_MAX
    )
      throw new Error(
        `${id} ${name} has a store-card name the Engine refuses (1 to ${RULESET_LANGUAGE_PACK_NAME_MAX} characters)`,
      );
    if (typeof listing.description !== "string" || listing.description.length > RULESET_LANGUAGE_PACK_DESCRIPTION_MAX)
      throw new Error(
        `${id} ${name} has a ${listing.description?.length}-character description, over the Engine's ${RULESET_LANGUAGE_PACK_DESCRIPTION_MAX}`,
      );
  }
  return packs.size;
}

/** The catalog asset paths a manifest declares, in declaration order. */
export function rulesetCatalogAssetPaths(manifest) {
  const paths = manifest?.contributions?.assets?.paths;
  return Array.isArray(paths) ? paths.filter(isRulesetCatalogAssetPath) : [];
}

/** Declared paths inside the reserved `catalogs/` family that do not have its shape. They would
 *  otherwise be hashed and zipped like any asset while slipping past every catalog check. */
export function malformedRulesetCatalogAssetPaths(manifest) {
  const paths = manifest?.contributions?.assets?.paths;
  if (!Array.isArray(paths)) return [];
  return paths.filter(
    (path) => typeof path === "string" && path.startsWith("catalogs/") && !isRulesetCatalogAssetPath(path),
  );
}

function meetsCapabilityApi(manifest, { major, minor }) {
  const declared = manifest?.capabilityApi;
  if (!Number.isInteger(declared?.major) || !Number.isInteger(declared?.minor)) return false;
  return declared.major > major || (declared.major === major && declared.minor >= minor);
}

/** Assert that a ruleset package declares at least the Capability API the catalog already ships it
 *  with. The Engine's install gate holds a ruleset's content to the Capability API it declares, so a
 *  lower one would refuse the package on Engines that install it today. `shipped` is the highest
 *  Capability API the staging and main catalogs list for this package, or undefined when they do not
 *  list it. */
export function assertRulesetCapabilityApiKept(manifest, shipped) {
  if (!shipped || meetsCapabilityApi(manifest, shipped)) return;
  const declared = manifest?.capabilityApi;
  throw new Error(
    `${manifest?.id ?? "package"} declares Capability API ${declared?.major}.${declared?.minor}, below the ${shipped.major}.${shipped.minor} the catalog already ships it with`,
  );
}

/** Assert the ruleset contract for one manifest, and report whether it is one.
 *
 *  Runs over EVERY catalogued package, not just ruleset ones, because the binding
 *  is an if-and-only-if: a package declaring the reserved asset must be kind
 *  `ruleset`, or the Engine would read rules out of something that never claimed
 *  to be a ruleset. Returns true for a ruleset package so the caller can skip the
 *  agent-definition block that does not apply to it. */
export function assertRulesetPackageContract(manifest) {
  const id = manifest?.id ?? "package";
  const assetPaths = manifest?.contributions?.assets?.paths;
  const listsRulesetAsset = Array.isArray(assetPaths) && assetPaths.includes(RULESET_ASSET_PATH);
  const declaresRulesetKind = isRulesetPackage(manifest);
  const catalogPaths = rulesetCatalogAssetPaths(manifest);
  const malformedCatalogPaths = malformedRulesetCatalogAssetPaths(manifest);
  if (malformedCatalogPaths.length > 0) {
    throw new Error(`${id} declares ${malformedCatalogPaths[0]}, which is not a "catalogs/<id>.json" asset`);
  }
  // A catalog only means anything to the ruleset that declares it, so the
  // binding is the same one the reserved ruleset asset has: the family and the
  // kind go together in both directions.
  if (catalogPaths.length > 0 && !declaresRulesetKind) {
    throw new Error(`${id} declares the reserved ${catalogPaths[0]} asset but is not kind "ruleset"`);
  }

  // Kinds compose elsewhere in this catalog (agent plus maps, agent plus turn-game). Not here: a
  // ruleset package takes the data-only branch of the validator and skips the Agent contract, so a
  // mixed kind would publish an Agent nobody checked. The rule is this catalog's, not the Engine's;
  // relax it by running BOTH contracts if a ruleset ever needs to ship an Agent alongside.
  if (declaresRulesetKind && manifest.kind.length !== 1) {
    throw new Error(`${id} must declare "ruleset" as its only kind, because a ruleset package ships only data`);
  }
  if (listsRulesetAsset && !declaresRulesetKind) {
    throw new Error(`${id} declares the reserved ${RULESET_ASSET_PATH} asset but is not kind "ruleset"`);
  }
  if (!declaresRulesetKind) return false;
  if (!listsRulesetAsset) {
    throw new Error(`${id} is kind "ruleset" but does not list ${RULESET_ASSET_PATH} in contributions.assets.paths`);
  }
  const declaredFiles = Array.isArray(manifest.files) ? manifest.files : [];
  if (!declaredFiles.some((file) => file?.path === RULESET_ASSET_PATH)) {
    throw new Error(`${id} must declare ${RULESET_ASSET_PATH} in manifest.files with its sha256 and byte size`);
  }
  for (const catalogPath of catalogPaths) {
    if (!declaredFiles.some((file) => file?.path === catalogPath)) {
      throw new Error(`${id} must declare ${catalogPath} in manifest.files with its sha256 and byte size`);
    }
  }
  for (const name of ["server", "client", "agents", "knowledge"]) {
    if (manifest.entrypoints?.[name]) {
      throw new Error(`${id} is kind "ruleset" and ships only data, so it must not declare the ${name} entrypoint`);
    }
  }
  if (!Array.isArray(manifest.permissions) || manifest.permissions.length > 0) {
    throw new Error(`${id} is kind "ruleset" and ships only data, so it must declare no permissions`);
  }
  if (manifest.restartRequired !== false) {
    throw new Error(`${id} is kind "ruleset" and ships only data, so restartRequired must be false`);
  }
  if (manifest.schemaVersion !== 2) {
    throw new Error(`${id} is kind "ruleset" and must use capability package manifest v2`);
  }
  return true;
}

/** Parse a package's ruleset.json payload. Whether the Engine can use it is the Engine's install gate's
 *  to say. Returns the parsed document. */
export function assertRulesetAssetDocument(raw, packageId) {
  let document;
  try {
    document = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${packageId} ${RULESET_ASSET_PATH} is not valid JSON`, { cause: error });
  }
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    throw new Error(`${packageId} ${RULESET_ASSET_PATH} must be a JSON object`);
  }
  return document;
}

/** Assert that a ruleset package's catalog files are the ones it declares, and report one summary per
 *  catalog.
 *
 *  Each catalog the ruleset ships as a file names `catalogs/<id>.json`, which the manifest declares
 *  and the package carries, which parses and names that catalog back; and every declared catalog file
 *  is one the ruleset names. `catalogSources` maps each declared `catalogs/<id>.json` path to its raw
 *  committed bytes, so this stays a pure function the regression test can drive with fixtures instead
 *  of a tree on disk. */
export function assertRulesetCatalogs(manifest, document, catalogSources = new Map()) {
  const id = manifest?.id ?? "package";
  const declaredPaths = rulesetCatalogAssetPaths(manifest);
  const catalogs = Array.isArray(document?.catalogs) ? document.catalogs : [];
  const namedPaths = new Set();
  const summaries = [];
  for (const catalog of catalogs) {
    if (catalog?.asset === undefined) {
      summaries.push({ id: catalog?.id, entryCount: catalog?.entries?.length ?? 0, bytes: null });
      continue;
    }
    const expected = `catalogs/${catalog.id}.json`;
    if (catalog.asset !== expected) {
      throw new Error(`${id} catalog "${catalog.id}" must name "${expected}", not ${JSON.stringify(catalog.asset)}`);
    }
    if (!declaredPaths.includes(expected)) {
      throw new Error(`${id} catalog "${catalog.id}" is not declared in contributions.assets.paths`);
    }
    namedPaths.add(expected);
    const raw = catalogSources.get(expected);
    if (typeof raw !== "string") throw new Error(`${id} is missing the ${expected} payload`);
    let file;
    try {
      file = JSON.parse(raw);
    } catch (error) {
      throw new Error(`${id} ${expected} is not valid JSON`, { cause: error });
    }
    if (file?.catalog !== catalog.id) {
      throw new Error(`${id} ${expected} names catalog ${JSON.stringify(file?.catalog)}, not "${catalog.id}"`);
    }
    summaries.push({ id: catalog.id, entryCount: file.entries?.length ?? 0, bytes: Buffer.byteLength(raw) });
  }
  // An asset nothing names would ship and be hashed but never be read, so it is
  // an orphan the package should not be publishing.
  for (const path of declaredPaths) {
    if (!namedPaths.has(path))
      throw new Error(`${id} declares ${path} but no catalog in ${RULESET_ASSET_PATH} names it`);
  }
  return summaries;
}

/** Every catalog's entries by catalog id, inline or read from its file; null for a catalog whose
 *  entries are not here (one borrowed from another ruleset, or a file that does not parse, which
 *  assertRulesetCatalogs reports). */
function catalogEntriesById(document, catalogSources) {
  const entries = new Map();
  for (const catalog of Array.isArray(document?.catalogs) ? document.catalogs : []) {
    let list = Array.isArray(catalog?.entries) ? catalog.entries : null;
    if (!list && typeof catalog?.asset === "string") {
      try {
        const file = JSON.parse(catalogSources.get(catalog.asset));
        if (Array.isArray(file?.entries)) list = file.entries;
      } catch {
        list = null;
      }
    }
    entries.set(catalog?.id, list ? new Map(list.map((entry) => [entry?.id, entry])) : null);
  }
  return entries;
}

// "<catalog>/<entry>", the way every document names an entry of a catalog.
const RULESET_ENTRY_REF_PATTERN = /^([a-z][a-z0-9_]{0,39})\/([a-z0-9]+(?:-[a-z0-9]+)*)$/u;

/** Assert that every name a ruleset gives to a catalog entry is an entry that catalog holds, and
 *  report how many names it read.
 *
 *  The Engine reads each catalog file against `ruleset.json` alone, so at install it does not resolve
 *  a name that `ruleset.json` or one catalog file gives to an entry of a catalog file (another one, or
 *  its own): starting gear, a grant's entries, a call's creature, a creature's inventory, a condition's
 *  actions. Such a package installs and then fails, or quietly does nothing, when the name is used.
 *  So every string of the form "<catalog>/<entry>" naming a catalog of this ruleset, and every
 *  `{ catalog, ids }`, is resolved here, in the ruleset file and in every catalog file. */
export function assertRulesetReferences(manifest, document, catalogSources = new Map()) {
  const id = manifest?.id ?? "package";
  const entries = catalogEntriesById(document, catalogSources);
  let count = 0;
  const resolve = (catalogId, entryId, where) => {
    count += 1;
    const held = entries.get(catalogId);
    if (held && !held.has(entryId))
      throw new Error(`${id} ${where} names "${catalogId}/${entryId}", which that catalog does not hold`);
  };
  const walk = (value, where) => {
    if (typeof value === "string") {
      const match = RULESET_ENTRY_REF_PATTERN.exec(value);
      if (match && entries.has(match[1])) resolve(match[1], match[2], where);
      return;
    }
    if (!value || typeof value !== "object") return;
    if (!Array.isArray(value) && entries.has(value.catalog) && Array.isArray(value.ids)) {
      for (const one of value.ids) resolve(value.catalog, one, `${where}.ids`);
    }
    for (const [key, child] of Object.entries(value)) walk(child, `${where}.${key}`);
  };
  walk(document, RULESET_ASSET_PATH);
  for (const [path, text] of catalogSources) {
    let file;
    try {
      file = JSON.parse(text);
    } catch {
      continue;
    }
    walk(file, path);
  }
  return count;
}

/** Starting gear names items for a character to carry: each one an entry of an item catalog, and
 *  never a service. The Engine checks this only for a catalog inside ruleset.json; one in its own
 *  file is checked when the gear is taken, so it is read from the catalog file here. Returns how many
 *  starting gear sets the ruleset offers. */
export function assertRulesetStartingGear(manifest, document, catalogSources = new Map()) {
  const id = manifest?.id ?? "package";
  const gear = document?.items?.startingGear;
  if (!Array.isArray(gear)) return 0;
  const catalogs = new Map((document.catalogs ?? []).map((catalog) => [catalog?.id, catalog]));
  const entries = catalogEntriesById(document, catalogSources);
  const checkItem = (ref, where) => {
    const [catalogId, entryId, ...rest] = typeof ref === "string" ? ref.split("/") : [];
    if (!entryId || rest.length > 0 || catalogs.get(catalogId)?.holds !== "items") {
      throw new Error(`${where} names ${JSON.stringify(ref)}, which is no item catalog's entry`);
    }
    const held = entries.get(catalogId);
    const entry = held?.get(entryId);
    if (held && !entry) throw new Error(`${where} names ${JSON.stringify(ref)}, which that catalog does not hold`);
    if (entry?.item?.service)
      throw new Error(`${where} names ${JSON.stringify(ref)}, a service, which is never carried`);
  };
  const checkLine = (line, where) => {
    if (line?.item !== undefined) checkItem(line.item, where);
    for (const ref of line?.oneOf ?? []) checkItem(ref, where);
  };
  gear.forEach((each, gearIndex) => {
    const where = `${id} starting gear "${each?.id ?? gearIndex}"`;
    (each?.lines ?? []).forEach((line, index) => checkLine(line, `${where} line ${index}`));
    (each?.choices ?? []).forEach((choice, choiceIndex) =>
      (choice?.options ?? []).forEach((option, optionIndex) =>
        (option?.lines ?? []).forEach((line, index) =>
          checkLine(line, `${where} choice ${choiceIndex} option ${optionIndex} line ${index}`),
        ),
      ),
    );
  });
  return gear.length;
}
