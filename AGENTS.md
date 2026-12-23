# AGENTS.md

This file is a thin maintainer note for contributors using coding agents. Canonical workflow and validation guidance lives in `CONTRIBUTING.md`.

## Agent Workflow Overlay

- Follow `.github/agents/chai-workflow.md` as the repository's additive AI-agent workflow overlay for proof discipline, issue ownership, feature sizing, PR gates, and risky package work.
- The overlay does not replace this file, `CONTRIBUTING.md`, package manifests, or the maintainer's latest request.

## Ponytail Implementation Discipline

- Apply [Ponytail](https://github.com/DietrichGebert/ponytail) as an additive minimalism overlay after understanding the task and tracing the affected flow. It never overrides repository rules, validation requirements, or the maintainer's latest request.
- Before adding code, stop at the first option that works: skip unnecessary work, reuse an existing helper or pattern, use the standard library, use a native platform capability, use an already-installed dependency, choose a clear inline solution, then write the minimum new code.
- Prefer shared root-cause fixes after checking every caller, deletion over addition, boring over clever, and the fewest files. Avoid speculative abstractions, dependencies, and boilerplate.
- Never trade away trust-boundary validation, data-loss prevention, security, accessibility, real-hardware calibration, or explicitly requested behavior.
- Non-trivial logic must leave behind the smallest runnable regression proof. Trivial one-line and instruction-only changes do not need a dedicated test.
- Mark a deliberate shortcut with a `ponytail:` comment that names its known ceiling and the upgrade path.

## Preferred Workflow

- Start from `staging` and open an issue before implementation.
- Open a draft PR when issue work begins so ownership is visible, then mark it ready only after validation and self-review are complete.
- Run `npm run check` for the maintained-source Prettier and ESLint gates.
- Run `node scripts/test-catalog-lanes.mjs`, `node scripts/validate-package-locales.mjs`, `node scripts/validate-catalog.mjs`, and `node scripts/tests/catalog-release-notes.regression.mjs` as the baseline validation commands.
- A minor or major package version bump needs a `packages/<id>/CHANGELOG.md` entry for the new version; the build rejects one without it. See `CONTRIBUTING.md` § Release notes.
- Rebuild the affected package and catalog entry whenever source payloads, manifests, Engine snapshots, or generated bundles change.
- Treat each manifest's `engine.min` / `engine.maxExclusive` range as the catalog-lane source of truth. The builders route packages into `catalog/v*/catalog.json`; do not hand-place or copy entries between lanes.

## Repository-Specific Cautions

- Keep edits non-destructive and preserve unrelated work in dirty worktrees.
- Treat `packages/**/client.js`, `packages/**/server.mjs`, `packages/**/phone-server.js`, `artifacts/*.zip`, `catalog/catalog.json`, `catalog/v*/catalog.json`, file hashes, checksums, and catalog sizes as generated outputs. Change their source or build scripts, then rebuild them; do not hand-edit generated bundles, catalogs, or hashes.
- Every downloadable package must be listed in the README's official catalog, have a compatible manifest, and pass archive/hash validation.
- Follow [CONTRIBUTING.md § Package user documentation](CONTRIBUTING.md#package-user-documentation) for package READMEs, topic guides and screenshots. New packages need a user-facing README; behavior changes need matching guidance. Adopt the convention gradually for existing packages and verify instructions against the implemented user flow.
- About Me is a core Conversation feature and must never be published as an Agent package.
- Keep compatibility metadata aligned with the current minimum Marinara Engine version.
- Changes to package permissions, archive handling, install/update behavior, executable client/server code, or Engine snapshots are security-sensitive and require explicit validation notes.

## AI-Generated Pull Requests

- Never auto-check validation or test-plan checkboxes. They are a human verification list, not proof.
- Explain why the package or repository change is needed, not only which files changed.
- Before you post prose you wrote for people to read (PR and issue bodies, commit messages, review replies, package `CHANGELOG.md` entries, READMEs), give it the plain-prose pass in `.agents/skills/declauding/SKILL.md` (from oaustegard/claude-skills `declauding-v0.13.0`, MIT, the same copy as Marinara Engine's):
  - Check the draft against `references/register.md` and `references/exceptions.md`.
  - Run `python3 .agents/skills/declauding/scripts/declaude_lint.py <file>`, and `python3 .agents/skills/declauding/scripts/declaude_diff.py <source> <rewrite>` when you rewrite an existing text. Only those two scripts are vendored, so skip steps 2a and 2b, and do step 4a's newcomer read yourself unless delegation is already authorized.
  - Repository rules win where they disagree. Keep the PR template's headings, checkbox text, `Closes #` lines, trailers and the attribution line, and never drop a required section. A release entry, in `CHANGELOG.md` or a README's Changelog section, keeps the form its package's earlier entries use, and the pass never rewrites a published one.
  - Never give the pass to model-facing text (prompt builders and templates in package source, default agent prompts, image and music briefs), story or user-authored content, quoted text, UI copy and locale files, generated bundles and catalogs, or text someone else wrote.
- Link the issue, target `staging`, let CodeRabbit's automatic review start when the PR is marked ready, and address actionable review feedback before merge. Dottore reviews in its place while CodeRabbit is rate limited. If no review starts, comment `@coderabbitai review` or `/dottore` as described in `CONTRIBUTING.md`.
- Required checks and the Dottore Review status, set by CodeRabbit's review or Dottore's, must pass before every `staging` merge, with every review thread resolved.
- Pull requests into `main` get no review. Put `@coderabbitai ignore` in the description when you open a promotion PR, because CodeRabbit starts on it within seconds. PRs from active Pasta-Devs organization members and owners do not require another human approval; outside and first-time contributors require an approving review from `SpicyMarinara`. Organization members with repository merge permission may merge internal PRs after those gates pass.
- Only `SpicyMarinara` may promote this repository's `staging` branch into `main`.
