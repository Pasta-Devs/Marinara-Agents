# Contributing to Marinara Agents

Thank you for helping improve the official downloadable packages for [Marinara Engine](https://github.com/Pasta-Devs/Marinara-Engine). All participants are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before You Start

1. Open an issue or check the [issue tracker](https://github.com/Pasta-Devs/Marinara-Agents/issues) before implementing a new package or material behavior change. This lets maintainers agree on scope and prevents duplicate work.
2. Check for an issue-linked branch, open or draft PR, and visible owner before beginning work.
3. Base changes on `staging`, the protected testing branch consumed by Marinara Engine staging users.

## Branches

| Branch    | Role                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| `staging` | Active development and Agent testing. This is the only target for package, catalog, documentation, and CI pull requests. |
| `main`    | Stable published catalog. Only `SpicyMarinara` may promote tested work from `staging`.                                   |

Create a focused feature branch from current staging:

```bash
git checkout staging
git pull
git checkout -b feature/short-description
```

Open a draft PR against `staging` as soon as implementation starts, then mark it **Ready for review** after validation and self-review. Draft PRs cannot merge, and automatic review waits until they are ready. Every ready PR must pass the catalog check, the **Otome Hearth browser** check, CodeQL security analysis, native Code Quality analysis, and the Dottore Review status. The Otome Hearth browser check (`.github/workflows/otome-forge-browser.yml`) reports on every PR into `staging`. Its browser shards run only when the PR changes Otome Hearth or the browser harness it shares; otherwise they are skipped and the check passes. Dependency changes must also pass the low-severity dependency audit. PRs from active Pasta-Devs organization members and owners do not require a separate human approval; organization members with repository merge permission may merge internal PRs into `staging` after those gates pass. Outside and first-time contributors require an approving review from repository owner `SpicyMarinara`. Approval from another Pasta-Devs member does not satisfy this gate. Only `SpicyMarinara` may promote this repository's `staging` branch into `main`.

CodeRabbit is this repository's automated reviewer. It reviews each ready PR into `staging`, then each push to it, and its finished review sets the required **Dottore Review** status (`.github/workflows/coderabbit-review-gate.yml`). While CodeRabbit is rate limited, Dottore reviews the PR in its place, and his review sets the status. Dottore's wrapper pins shared Marinara-Engine tooling and uses this repository's model variables, API-key secrets, and base-branch review rules. If no review sets the status, comment `@coderabbitai review`; an owner, organization member, or collaborator can also comment `/dottore`, or `/dottore full` for a full examination. Before merging, resolve every review thread. See [CodeRabbit and Dottore](https://github.com/Pasta-Devs/Marinara-Engine/blob/staging/.github/dottore-review/README.md#coderabbit-and-dottore) in the shared Dottore guide for the commands, configuration, and trust boundaries. CodeRabbit's automatic chat replies are disabled here.

The staging wrapper checks live PR readiness before starting the shared reviewer, including requests from the existing Ready trigger and manual commands. Examination starts without waiting for CI; required checks and the current-head viable review remain merge gates. The automatic dispatcher follows `DOTTORE_AUTO_REVIEW`; marking a PR Ready does not override that setting. Event dispatchers run from GitHub's default branch, so changes to their event subscriptions activate only after a normal `main` release. A staging wrapper update does not change the `main` wrapper.

Marinara Engine automatically follows the matching Agent channel: Engine `staging` reads this repository's `staging` catalog and artifacts, while stable Engine builds read `main`. Test package installs and updates from an Engine staging checkout before promotion.

## Requirements and Setup

- Node.js 24+
- Git
- `zip` and `unzip`
- A neighboring Marinara Engine checkout when rebuilding Engine-derived feature packages

Typical layout:

```text
Developer/
├── Marinara-Engine/
└── Marinara-Agents/
```

Set `MARINARA_ENGINE_ROOT` when the Engine checkout is elsewhere.

Run `node scripts/validate-vendored-engine.mjs --baseline-ref origin/staging` with `MARINARA_ENGINE_ROOT` pointing to an Engine `staging` checkout to inspect every file in `sources/engine/`. A file also tracked by Engine is current or drifted; a vendored-only file is orphaned. Untracked output in the host checkout cannot make an orphan look current. The tracked compiled snapshot under `sources/engine/packages/shared/dist/` remains in scope because `sources/package-shared.ts` imports it as a package build input. Package-owned overlays outside `sources/engine/` are not traversed. The check skips with a notice when no Engine path is supplied. CI runs it in the Noodle browser job that already checks out Engine. `scripts/vendored-engine-baseline.json` records the existing divergent copies by status and both source/host hashes; later PRs may only remove entries. New drift, a changed vendored copy, and a baseline entry that no longer matches fail the gate when the PR changed that copy. A copy the PR left as it was at the base ref, whose drift comes from Engine alone (a changed or removed host file, or a host file that matches it again), is reported as a warning and does not fail the gate. When a copy matches Engine or is removed in a PR, remove its baseline entry too. A file absent from Engine may still be package-owned runtime code: trace its package imports before deleting it. Host-service migration is tracked in Marinara-Engine#6385.

After a fresh checkout, and whenever `package.json` or `package-lock.json` changes, install this repository's pinned build dependencies:

```bash
npm ci
```

The root `package.json` pins libraries that feature sources import but that the Engine no longer provides (currently `chess.js` for the Chess package). Because captured sources build from `sources/engine/` inside this repository, esbuild's standard upward module resolution finds those libraries in this repository's `node_modules`. When `MARINARA_ENGINE_SOURCE_ROOT` points at a source tree outside this repository, that upward walk does not reach this repository's `node_modules`, so the pinned libraries must be resolvable from the external tree instead.

## Repository Layout

- `packages/<id>/` — package manifest, package-owned source, and declared/generated payloads
- `artifacts/` — reproducible ZIP packages downloaded by Marinara Engine
- `catalog/v*/catalog.json` — generated Engine-major catalog lanes
- `catalog/catalog.json` — generated legacy alias of the Engine v2 lane
- `schemas/` — package schema documents
- `scripts/` — catalog builders and validation
- `sources/engine/` — captured generic Engine dependencies required to reproduce feature bundles
- `sources/host-client-overlay/` — stands in for the Engine stores, services and components the Engine hands package clients through `globalThis.__MARINARA_HOST__` (capability API 1.341): the UI, chat, agent, Local Model, dialog, gallery, encounter, game state and backfill stores, TTS, app dialogs, the API client, the emoji catalog and `Modal`. Every feature build stacks it over `sources/engine/`, so package code uses the Engine's live objects; `scripts/esbuild-host-plugins.mjs` takes React, React Query, zustand, sonner, zod, i18next, framer-motion, tailwind-merge and clsx from the host the same way. A package must never bundle a copy of these: the build's client gates (`scripts/client-host-gates.mjs`) refuse one, and `validate-catalog.mjs` refuses a client that writes the Engine's browser storage (`marinara-engine-ui`, the active chat, drafts, pending map moves, pinned gallery images) or opens its audio cache. It also carries the package copy of the Engine's character hooks (`hooks/use-characters.ts`), moved out of `sources/engine/` so its list query could drain the Engine's character pages (#2318).
- `sources/host-runtime-overlay/` — stands in for the stateful Engine server services Calls, Noodle and Slurp used to bundle: the Local Model, provider routing and fallback, connection admission, the command and service registries, image and video generation, and the logger. Each module calls the Engine through `api.runtime` (capability API 1.341), bound by the generated server entry in `activate()`; a missing host member answers HTTP 501 `host_feature_unavailable` instead of running a copy. The build's server gates (`scripts/server-host-gates.mjs`) refuse a bundled copy, and `scripts/server-engine-modules-baseline.json` lists the Engine storage modules that may stay bundled for reads, with a reason each; that list may only shrink
- `sources/forge-kit/` — modules shared by Gacha Forge and Otome Hearth. Plain `.mjs` that may import only `node:` modules, because Gacha Forge pastes them into its bundle as text. Hard-coded game values are options whose defaults are Gacha Forge's.
- `tests/` — integration proof for package behavior

`artifacts/` holds the package files that the catalogs on `staging` and `main` name, plus the current build of each package in `INCOMPLETE_PACKAGE_IDS`. An old zip goes once its version has left both catalogs. It stays in git history at `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/<commit>/artifacts/<name>`. A build deletes the files no catalog names any more, and `validate-catalog.mjs` fails when a branch adds one. Both read `main`'s catalogs from `origin/main`, so fetch it first.

The catalog contains Writer, Tracker, and Misc Agents. Feature packages such as Maps, Calls, and Conversation games are still represented by Agent definitions so installation and per-chat availability use one consistent lifecycle.

## Using the Engine's host

Since capability API 1.341, Marinara Engine hands every package the code it already runs, so a package never ships a second copy of it. A copy keeps its own state beside the Engine's: the bundled UI store reset Engine settings (#1478), a bundled chat store left game boards playable while a character replied, and bundled server services started a second llama-server or overwrote chat metadata. The Engine documents the contract in [Optional agent packages](https://github.com/Pasta-Devs/Marinara-Engine/blob/staging/docs/development/optional-agent-packages.md#host-client-namespace).

- **Client.** The Engine sets `globalThis.__MARINARA_HOST__ = { version: 1, ... }` before it loads any package client. `scripts/esbuild-host-plugins.mjs` resolves React, React DOM, React Query, zustand, sonner, zod, i18next, react-i18next, framer-motion, tailwind-merge and clsx to the Engine's own modules, and `marinara:host` to the namespace and its one `QueryClient`. `sources/host-client-overlay/` does the same for the Engine's stores, TTS, app dialogs, API client, emoji catalog and `Modal`. Render with the host `QueryClient` and toast through `sonner`'s `toast`; never render your own `<Toaster>`, dialog renderer or `QueryClient`, and keep your own i18next instance inside `<I18nextProvider>` (`initReactI18next` is withheld). Start a new package-owned query key with the package id.
- **Server.** Calls, Noodle and Slurp reach Engine services through `api.runtime` (`sources/host-runtime-overlay/`). Every server takes `zod`, `adm-zip`, `dotenv`, `nanoid`, `jsonrepair` and the Engine's other externals from the Engine's `packages/server` dependencies, so each must stay a direct dependency there.
- **Never fall back to a copy.** When the Engine lacks a member, report the feature unavailable ("needs a newer Marinara Engine"). Only the UI and chat store adapters keep a read-only copy, and it never writes.
- **Never write the Engine's browser storage.** `validate-catalog.mjs` refuses a client that writes `marinara-engine-ui`, the active chat, drafts, pending map moves or pinned gallery images, or opens the TTS audio cache.
- **Gate on the capability API, not `engine.min`.** A package built this way declares `schemaVersion: 2` and the capability API it needs, so an older Engine never installs it and keeps the version it has.
- **React majors.** Packages render with the Engine's React. Replacing a host slot with a new React major (or another library major) requires a capability API major, so a package built against one major never runs against another.
- **Motion slots.** The existing `framer-motion` host slot stays on Motion 13. The Engine may run Motion 14 itself,
  with the complete legacy namespace retained through its `framer-motion-v13` npm alias. Opt in to Motion 14 by
  importing `motion/react` and declaring capability API 1.377 or newer. Pass the package's declared `capabilityApi`
  to `hostModulesPlugin`; it rejects the new slot under an older declaration. Export inventories use
  `MARINARA_HOST_MODULE_IMPORTS` from the Engine contract, so legacy builds probe the alias, not the primary 14
  dependency. Engine-backed strict package typechecks apply the same mapping through TypeScript paths. Keep each animation tree on one slot: their presence, config and layout contexts are distinct.

## Building Packages

Rebuild ordinary agent-only packages with:

```bash
node scripts/build-agent-catalog.mjs
```

Rebuild Engine-derived feature packages with:

```bash
node scripts/build-feature-packages.mjs
```

Rebuild `ruleset` packages, which ship a data asset instead of an Agent, with:

```bash
node scripts/build-ruleset-packages.mjs
```

A ruleset may also ship **catalogs**: ready-made entries the Engine's sheet editor offers in a picker, declared in `ruleset.json` and shipped either inline or as `catalogs/<id>.json` assets beside it. They are ordinary declared assets, so the ruleset builder hash-pins and zips them like any other payload, and `validate-catalog.mjs` checks that each one parses, names its own catalog, stays inside the Engine's size and entry limits, and only writes rows the sheet's own lists could hold. Declaring a catalog asset requires Capability API 1.21.

A ruleset may also carry an optional `battle` block, which lends a fight the sheet's own hit point pool, spell slot pools and the catalog-marked rows that become combat skills, and writes the fight's cost back afterwards. It lives inside `ruleset.json`, so the manifest cannot show it; `validate-catalog.mjs` checks that every pool and column it names exists on the sheet beside it, and that a ruleset carrying one declares Capability API 1.22 or newer. It is not a combat adapter: the damage arithmetic stays the Engine's.

A ruleset may also carry an optional `combat` block, which says how a fight is **resolved** by its own rules rather than what a fight may borrow from the sheet: what is rolled and against what, the budgets a turn holds, which sheet lists are weapons and which are abilities, what its conditions do, concentration, what happens to a character at zero, its damage types and the threat scale an opponent is picked from. It ships inside `ruleset.json` like `battle`, so `validate-catalog.mjs` checks that every pool, field, derived value, column, budget, condition, save, track and tier it names exists beside it, and that a ruleset carrying one declares Capability API 1.26 or newer.

A catalog may finally declare `"holds": "creatures"` and carry a **bestiary**: opponents instead of sheet rows, each written in the names the combat block already declares. A bestiary feeds no sheet list and the sheet editor's picker never offers it. `validate-catalog.mjs` checks that every creature names a declared threat tier, budget, save, ability, condition and damage type, that a sequence names another action of the same block and never itself or another sequence, and that a ruleset carrying one declares Capability API 1.27 or newer.

A creature in a bestiary may instead carry a **sheet** in the ruleset's own terms (ability scores, skills, saves, bonuses, fields and list rows), which a fight builds exactly as it builds a party member, so a spellcaster casts from its own slots. The sheet then says the creature's health, defense, initiative, speed, abilities and saves, so none of those may also be given beside it. It needs no actions of its own, and may still carry printed ones, up to the usual 12. `validate-catalog.mjs` checks every id and value on it against the ruleset's own sheet, that a picked row names a catalog that feeds its list and an entry that catalog really holds, and that a ruleset carrying one declares Capability API 1.34 or newer. A catalog entry's `mechanics.reaction` may likewise name the moment it waits for (`{ "on": "aimed" | "hit" | "harmed" | "used", "at": "source" | "chosen", "cancels": true, "against": { "catalogs": [...] } }`, with `cancels` only on an aimed or used one), which needs Capability API 1.33 or newer, 1.44 for `used` or `against`, and 1.46 for `hit`.

The combat block may also declare **contests** and the `checks` they read (Capability API 1.43, with a plain creature's own `checks` beside them), conditions that change numbers through `modifiers`, the `own-checks-*` effects and `levels` of a plain track (1.45), and an applied condition may end after one use (`endsAfter`) or count down as turns begin (`duration.at`, also 1.45). A creature's own action may be a `reaction` and land on itself with `self: true` (1.46). `validate-catalog.mjs` restates the Engine's rules for each of these and refuses a package that uses one under an older declaration.

A catalog entry's row may finally carry an optional `scaled` map: up to four of that row's own number columns whose value the ruleset keeps up to date rather than the player, each one a value reference into the sheet with an optional step table. It can ride inline or inside a `catalogs/<id>.json` asset, so `validate-catalog.mjs` reads both and checks that every scaled column is a number column of the row's own list, that `values` still holds a starting number for it, that the row is its entry's only one for that list, and that a ruleset carrying one declares Capability API 1.23 or newer.

The `ruleset-5e-2014` catalogs are generated from Open5e's `srd-2014` fixtures, which are not committed here. Regenerate them with a local copy of that data:

```bash
node scripts/build-5e-srd-catalogs.mjs --source <fixtures dir>
```

It is deterministic and rewrites `packages/ruleset-5e-2014/ruleset.json` in place, so a rebuild that changes nothing leaves the tree byte-identical. Run the ruleset builder afterwards to re-derive the manifest hashes. Do not hand-edit the generated catalog files.

The first two builders accept package IDs for a focused rebuild; the ruleset builder always rebuilds every ruleset package. When a build changes an artifact, commit the package payload, manifest, ZIP, catalog entry, and captured Engine sources together. Do not hand-edit generated bundles, checksums, byte sizes, or ZIP contents.

The catalog `generatedAt` field is preserved across rebuilds rather than stamped with the current time. This keeps a no-op rebuild byte-identical and stops the timestamp from being a guaranteed merge conflict between concurrent package PRs. A rebuild that touches nothing substantive should leave `catalog/**/catalog.json` unchanged — if `git status` shows only a `generatedAt` diff, discard it. To intentionally refresh the timestamp (for example when promoting a release), run the builder with `MARINARA_CATALOG_STAMP_GENERATED_AT=1`.

### Release notes

A package documents its own releases in `packages/<id>/CHANGELOG.md`, newest first:

```markdown
## 1.3.0 — 2026-09-01

- Scene detection now handles flashbacks.
- Fixed the tracker losing state after a summary.

## 1.2.1 — 2026-08-20 [highlight]

- Fixed the agent silently failing on long chats.
```

The catalog build turns these into a `notes.json` published beside every `catalog.json` — the published lanes, the legacy alias, and the preview overlay. The Engine shows the newest entry in its update prompt and the whole list as a Version history in Download Agents.

Notes live in a sidecar, never on a catalog entry and never in a manifest. The Engine's catalog entry schema is strict and its parser drops entries carrying keys it does not know, so a new entry key would empty the Agents browser on every already-shipped Engine that predates it. A manifest key is worse: it rewrites every artifact and every checksum to publish a sentence.

Rules:

- **A minor or major bump needs an entry; a patch does not.** The build fails on a feature release with no matching changelog entry, including a package's first appearance. Optional notes rot, and a version history full of gaps reads as abandoned software.
- **The newest entry must be the version the catalog publishes.** Otherwise the notes describe a release nobody is installing.
- **The dot means "you will notice this", not "you should install this".** The Engine's prompt updates everything at once; the marker only decides what a user reads first. It defaults from the version bump — minor and major are notable, patch is not — so you rarely set it by hand. `[highlight]` is for a patch that repairs something badly broken; `[quiet]` is for a minor that only adds something invisible. Mark everything and the marker stops meaning anything.
- **English only.** Notes are not localized. The chrome around them is.
- **Plain text.** The Engine renders notes verbatim, never as Markdown or HTML, because an operator can point it at any catalog. Bullet characters survive; links and formatting do not.
- Caps: 1000 characters per entry and 20 entries per package, both enforced at build time. Older entries fall off the end; an over-long entry fails the build rather than being truncated in someone's update prompt.

`validate-catalog.mjs` re-derives every sidecar from the committed changelogs and rejects a mismatch, so a hand-edited `notes.json` cannot drift from the repository.

### Store data

The Engine's Agent Organizer reads a second sidecar, `store.json`, beside every `catalog.json`. Its source is `store/store.json`: for each package a `section` (`apps`, `games`, `writing`, `memory`, `trackers`, `adventure`, `media` or `alive`), a `tagline` of at most 60 characters and an optional `featured` position on the Home page. Images follow a fixed layout:

- `store/banners/<id>.webp` — the banner, 2400 × 900 WebP. Every package needs one.
- `store/icons/src/<id>.svg` — the icon source. Apps leave it out: the Organizer uses their Home tab icon.
- `store/previews/<id>-1.webp` to `-4.webp` — optional real screenshots, numbered without gaps.

Run `node scripts/build-store.mjs` after a change. It renders the 1200 px banners and 256 px WebP icons (the Engine accepts no SVG) and rewrites the sidecars. Their paths are relative to each sidecar (`../../store/...`), so a reader resolves them as URLs against the `store.json` URL it fetched, not through the portable-path checks that refuse `..`. `validate-catalog.mjs` fails when a published package has no store entry, banner or icon, or when a committed `store.json` does not match a rebuild. A new package therefore needs its store entry and banner before it can publish; a dev build with `MARINARA_CATALOG_INCLUDE_INCOMPLETE=1` leaves out a package that has none yet.

### Packages that are not ready for everyone

`scripts/catalog-incomplete.mjs` holds two sets, because "not finished" and "not promoted" are different states. Both keep the package building normally — payload, manifest, artifact, and locales stay committed so development and testing continue — and both are enforced at the single catalog chokepoint (`writeCatalogFamily`), so every builder inherits them and whichever builder runs next relocates or drops a stale committed entry for a newly-marked id.

| Set                        | Stable (`main`) users | Staging users           |
| -------------------------- | --------------------- | ----------------------- |
| `INCOMPLETE_PACKAGE_IDS`   | hidden                | hidden                  |
| `STAGING_ONLY_PACKAGE_IDS` | hidden                | visible and installable |

Use `INCOMPLETE_PACKAGE_IDS` while a package is still being built and is not ready for anyone. Use `STAGING_ONLY_PACKAGE_IDS` once it is ready for testers but not for the stable channel. A package graduates `INCOMPLETE_PACKAGE_IDS` → `STAGING_ONLY_PACKAGE_IDS` → neither; an id may not sit in both.

**Why the staging tier needs an overlay.** Promotion is a wholesale `staging` → `main` merge, so both branches end up with byte-identical catalogs. A package therefore cannot be shown on one branch and hidden on the other by catalog _content_ — only the Engine knows which channel it is on. So a staging-only package is cut from the published lanes (which stable users read, and which promotion copies verbatim) and written to a **preview overlay** under `catalog/preview/`, mirroring the normal lane layout. The overlay rides along on `main` inertly: a stable Engine never requests it. A staging Engine fetches it and merges it over the published lanes.

This is fail-hidden, never fail-leak: an Engine that predates preview-overlay support simply never sees a staging-only package, and no Engine can reveal one to stable users by being out of date.

When a package is ready to ship to everyone: delete its id from both sets, rebuild its package (which re-adds the catalog entry to the published lanes and removes the overlay), update the package-count assertion in `validate-catalog.mjs` and the README catalog tables, and land all of it in one PR.

`validate-catalog.mjs` enforces that each tier lands in exactly one place: an incomplete id in no catalog at all, a staging-only id in the overlay and never in the published lanes, no orphaned overlay entry or empty overlay directory. Activation guidance and README coverage may exist ahead of a listing.

For local testing against a development Engine, build with `MARINARA_CATALOG_INCLUDE_INCOMPLETE=1` to publish every held-back package into the normal lanes, and point the Engine's `MARINARA_AGENT_CATALOG_URL` override at it. Never commit a catalog generated that way — validation rejects it.

### Engine compatibility and catalog lanes

Each emitted package manifest is the source of truth for Engine compatibility. For ordinary Agent packages, edit the manifest range; for generated feature packages, edit the feature definition in `scripts/build-feature-packages.mjs`, which emits that range into the manifest. The builders automatically publish an entry into every Engine-major lane intersected by `engine.min` (inclusive) and `engine.maxExclusive` (exclusive). For example, `>=2.3.0 <3.0.0` publishes only to v2, `>=2.3.0 <4.0.0` publishes to v2 and v3, and `>=3.2.0 <3.3.0` publishes only to v3. `catalog/catalog.json` remains an exact v2 alias for Engine releases that predate lane selection.

When a feature is built from a neighboring Engine checkout, use the Engine branch that provides the APIs the package actually consumes. A package built from Engine `staging` must declare that staging Engine version (or a later compatible version) as its minimum. Do not lower the manifest range to make a package appear for stable users; run the builder and let the pipeline route it automatically. For manifest-v2 packages, validation also requires the exact `builtAgainst.engineVersion` to fall inside the declared range. Pull-request validation rejects inconsistent provenance and missing, stale, extra, or manually edited lane entries.

Feature implementations belong under `packages/<id>/src/`. Hierarchical Maps keeps its Engine-shaped source tree at `packages/hierarchical-maps/src/engine/` and builds from that package-owned tree without copying captured generic Engine dependencies into its build root. Do not move Maps implementation files back into `sources/engine/`.

Hierarchical Maps also owns `packages/hierarchical-maps/engine-boundary.json`. It records the capability API and exact Engine source baseline used for the package manifest. Its private-import inventory must remain empty: the feature builder and catalog validator reject any private Engine import. Update the paired Engine baseline only when the package intentionally depends on a newer public host contract.

## Validation

Every pull request must run:

```bash
npm run check
node scripts/test-catalog-lanes.mjs
node scripts/validate-package-locales.mjs
node scripts/validate-catalog.mjs
node scripts/tests/catalog-release-notes.regression.mjs
git diff --check
```

`npm run check` verifies Prettier formatting and ESLint rules for package-owned source, repository scripts, and tests. Use `npm run format` to apply Prettier. Generated bundles, artifacts, catalogs, and captured Engine snapshots are excluded; rebuild those through their owning scripts instead of formatting them by hand.

`npm run check` also runs `scripts/check-node-imports.mjs`, because the native Marinara Engine app may run package code without Node (#2740). Code that ends up in a package's `client.js`, or in both of its bundles, may not import Node's built-in modules. A package server file may import only the built-ins `scripts/server-node-imports.txt` lists for it. The checker and `serverFiles` in `eslint.config.mjs` say which files are server files. The list is meant to shrink: use a web-standard API or a helper in a listed file before you add a line, and give the reason in the pull request when you do. When a file stops importing a built-in, remove it from the list in the same pull request.

Catalog validation verifies every versioned lane and the legacy alias, package count and identity, Engine compatibility, categories, README coverage, package manifests, permissions, entrypoints, declared file hashes and sizes, ZIP checksums and contents, generated JavaScript syntax, runtime registration, and package-specific contracts.

### Localizing package metadata

Each downloadable package owns a canonical `packages/<id>/locales/en.json` catalog for its user-visible package metadata. It includes the package and installed-Agent names and descriptions plus names and descriptions for selectable prompt templates. Model prompt templates are behavior, not interface copy, and must not be translated.

The English catalogs are generated from `manifest.json` and `agents.json`. After changing those source strings, run:

```bash
node scripts/sync-package-locales.mjs
```

For a translation, copy the package's English catalog to a BCP 47 locale filename such as `ko.json` or `pt-BR.json`, update `_meta`, and translate only the fields you can maintain. Translated catalogs may be partial; missing fields fall back to English when Engine consumption is implemented. Keep Agent and prompt-template IDs unchanged, preserve the file structure, and run `node scripts/validate-package-locales.mjs` before opening a PR.

These package-adjacent metadata catalogs do not localize executable package interfaces by themselves. Package-owned interfaces keep their own UI catalogs, such as Long-Term Memory's `src/engine/.../locales/en.json`. Loading localized package metadata in **Agents → Download Agents** remains Engine-owned integration work; do not extend the strict Engine manifest or catalog schema from this repository alone.

Noodle and Memory Nag UI translations remain partial, but `scripts/package-ui-translation-baseline.json` records the keys already shipped in each translated catalog. Localization validation names any removed locale/key, including a removal disguised by adding another translation. Add newly reviewed translations to this baseline before release. An intentional key rename or removal must update its baseline in the same PR and explain why the translation is no longer needed; do not lower coverage merely to pass validation.

Also manually install or update affected packages through **Agents → Download Agents** in a compatible Marinara Engine checkout. Verify the supported chat modes, restart behavior, uninstall cleanup, and an offline restart when relevant. Describe exactly what was tested in the PR; do not tick checklist items that were not personally verified.

## Pull Request Expectations

- Link the issue with `Closes #<number>`, `Fixes #<number>`, or `Resolves #<number>`.
- Target `staging`; contributions to `main` are not accepted.
- Keep the PR focused and explain the user-facing reason for the change.
- Mark the PR ready for review only after local validation and self-review.
- Let CodeRabbit (or Dottore, while CodeRabbit is rate limited) review the ready PR, address confirmed findings, and check that the Dottore Review status passed on the final head.
- Outside and first-time contributors must obtain an approving review from `SpicyMarinara`. Approval from another Pasta-Devs member does not satisfy this gate. Active organization members and owners do not require separate owner approval; those with repository merge permission may merge internal PRs after the required automated gates pass.
- Update the README and linked Engine documentation when catalog membership, compatibility, setup, or user-visible behavior changes.
- Include the generated package and catalog outputs when payloads change.
- Never commit credentials, private user data, local model files, or unreviewed executable archives.

## Package user documentation

Keep the maintained user guide with its package. Someone browsing the catalog should be able to learn what a package does, what it needs and how to get a useful result without reading its source or release history. The same guidance will support the planned Engine reader and Professor Mari integration; those consumers are separate work and are not available through this convention alone.

### README and topic guides

Every new package needs `packages/<id>/README.md`. Start from the [package README template](.github/PACKAGE_README_TEMPLATE.md), then remove sections that do not apply. Explain:

- What the package does, when to use it and any important limitations.
- Supported modes and prerequisites, including any connection, model, external service or hardware users must configure. Keep compatibility claims consistent with the manifest.
- How to install, activate and open it. Distinguish a Home app from an agent added to a chat, and mention a restart only when required.
- A first useful task, with the actual UI labels and an observable result.
- How to change common settings, recover from likely problems and find further help. Explain data retention or deletion where it affects the user's choices.

A simple agent can fit its entire guide in the README. For a larger app, keep the README as a short entry page and link focused guides under `packages/<id>/docs/`, such as `getting-started.md`, `settings.md` or a named feature guide. Choose topics that match the package; do not create empty files to fill a standard list. Each topic should have a descriptive title, enough context to read on its own and a link back to the README. Use relative Markdown links and stable filenames so GitHub readers and future Engine consumers can follow them.

Use direct instructions and the labels users see. Keep UI labels in **bold** and identifiers in `code`. Describe the current workflow rather than the PR that added it. Keep the canonical guide in English; maintain translations only when someone can verify them. Do not translate model prompts or user-authored content as documentation.

### Development notes and release history

Keep architecture, build instructions, implementation plans and contributor-only notes in a clearly labeled development area, such as `docs/development/`. Link it separately from user help. Keep release entries in the package's `CHANGELOG.md`, following [Release notes](#release-notes). A README should explain how to use the current package without requiring users to reconstruct its behavior from past updates.

When reorganizing existing material, preserve useful content and inbound links. Check references before moving or removing a guide or an old plan. Do not delete historical notes or rewrite another package's manual just to make its folder match this example.

### Screenshots and catalog artwork

Use the existing [store layout](#store-data) for Organizer previews: `store/previews/<id>-1.webp` through `-4.webp`, numbered without gaps. Add real screenshots that help explain the package, with readable UI and demo content suitable for the public repository. Link relevant previews from guides with descriptive alt text. Screenshots supplement written steps; they should not be the only explanation of an action.

`store/` owns Organizer banners, icons and previews. The older square covers under `artwork/agent-covers/` still supply catalog `iconUrl` values, so do not remove them as abandoned assets. Follow the store rebuild instructions when changing store images; a guide-only change does not require repackaging executable payloads.

### Adoption and verification

Apply this convention to new packages and update the relevant guidance alongside material user-visible changes. Existing packages can adopt it incrementally; an unrelated fix does not require a complete manual migration. Missing READMEs are documentation work to track, not a reason to invent usage claims or block every existing package build.

Verify the instructions by following the user flow on a compatible Engine, or have someone familiar with the package check them. Source code and the original PR can establish behavior, but do not substitute for a first-use walkthrough. For a complex package, coordinate with its creator or a user who knows it before reorganizing the manual. Record what was checked and what still needs manual verification in the PR.

Keep package-specific usage here and Engine-wide setup in the linked Engine guides. Do not add documentation fields to strict catalog entries or manifests.

### Optional catalog documentation index

Add `packages/<id>/documentation.json` to select the user help that future Engine readers and Professor Mari can retrieve. Adoption is optional; existing `documentationUrl` links remain available. Engine consumption is separate work. This index can point to an existing Engine guide during migration, without copying its content.

```json
{
  "schemaVersion": 1,
  "overview": { "source": "package", "path": "README.md" },
  "guides": [
    { "id": "settings", "title": "Settings", "source": "package", "path": "docs/settings.md" },
    { "id": "connections", "title": "Engine connections", "source": "engine", "path": "connections/connecting-to-a-provider.md" }
  ]
}
```

The overview is required; `guides` defaults to an empty list. Package paths are relative to the package directory and must select `README.md` or Markdown under `docs/`, excluding `docs/development/`. Engine paths are relative to Engine's `docs/`, excluding `development/`. Check an Engine reference against the intended Engine branch; this repository cannot validate a file in another repository. Either source can include a `heading` with the visible heading text to select one section of a longer page. Paths must use forward slashes, with no traversal, URL encoding, query or fragment. Package directories, documentation indexes and selected Markdown paths must not use symlinks: repository URLs may serve the link itself instead of its target.

Use unique guide IDs containing lowercase letters, digits and hyphens, starting with a letter or digit; `overview` is reserved. Limits: 32 guides, 64 characters per ID, 120 per title, 200 per heading, 32 KiB for the index and 256 KiB per package Markdown file. Publish user help explicitly; do not list architecture notes, prompts or historical plans.

Run `node scripts/build-documentation.mjs` after changing the index or a selected package guide, then commit the generated `docs.json` sidecars. All package builders also use this writer. Each sidecar includes only packages visible in its catalog lane; empty sidecars are removed. Package references become paths relative to the sidecar, with a SHA-256 and byte count for the complete Markdown file. Engine references retain their docs-relative path and optional heading. The recorded package version identifies the catalog entry; it does not establish that current docs match an older installed version.

Run `node scripts/tests/catalog-documentation.regression.mjs` and the normal validation commands. `validate-catalog.mjs` rejects stale sidecars and selected package files that are missing, too large or outside the allowed directory. This metadata does not change executable archives, permissions or package versions.

## Adding a New Package

A new package must include:

1. A unique directory and `manifest.json` under `packages/`.
2. At least one Agent definition matching the package ID. A `ruleset` package is the exception: it ships a validated `ruleset.json` data asset instead of an Agent definition, declares `entrypoints: {}`, no permissions, and no restart, and is built by `node scripts/build-ruleset-packages.mjs`.
3. Correct category, modes, entrypoints, permissions, compatibility, and restart requirement.
4. Reproducible package payloads and a generated ZIP artifact.
5. A catalog entry with valid hashes, sizes, and documentation URL.
6. A row in the matching README store section and a package README following [Package user documentation](#package-user-documentation). Update linked Engine documentation when host setup or integration changes.
7. Validation and manual installation evidence in the PR.

Security-sensitive permissions and executable client/server entrypoints must be narrowly scoped and justified in the PR description.

Package hashes are integrity checks, not independent publisher signatures. A contributor who can change both an artifact and its catalog entry can also change the recorded hash. For that reason, paths map to `SpicyMarinara` in `.github/CODEOWNERS`. Maintainers must keep the required staging approval check fail-closed: it exempts active Pasta-Devs organization members and owners, while every outside contributor needs a current-head approval from `SpicyMarinara`. `main` must remain owner-only; see [SECURITY.md](SECURITY.md) for the full repository ruleset.

## AI Agent Workflow

Coding agents use `.github/agents/chai-workflow.md` as an additive proof and coordination layer. `CONTRIBUTING.md`, `AGENTS.md`, package contracts, and the maintainer's latest request take priority.
