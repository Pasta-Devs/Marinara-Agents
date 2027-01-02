import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const maintainedSourceFiles = [
  "packages/**/src/**/*.{js,mjs,ts,tsx}",
  "sources/*-overlay/**/*.{mjs,ts,tsx}",
  "sources/forge-kit/**/*.mjs",
  "sources/helper-kit/**/*.{js,ts}",
  "sources/social-kit/**/*.ts",
  "scripts/**/*.{js,mjs}",
  "tests/**/*.{js,mjs,ts,tsx}",
  "eslint.config.mjs",
];

// Where each file runs. A package's client code ends up in client.js, which runs in the Engine's page, and its server
// code in server.mjs, which runs in the Engine's Node process. Code that goes into both bundles, and any package file
// not listed here, may use only the globals both have. Scripts and tests run in Node.
const clientFiles = [
  "packages/*/src/engine/packages/client/**",
  "sources/host-client-overlay/**",
  // scripts/build-{beholder,pixelforge,quartermaster}-package.mjs concatenate these into client.js.
  "packages/{beholder,pixelforge,quartermaster}/src/**",
  // scripts/build-{beholder,quartermaster}-package.mjs put this first in client.js.
  "sources/helper-kit/host-controls.js",
  // scripts/build-procedural-music-package.mjs concatenates these into client.js.
  "packages/procedural-music/src/**",
  // Gacha Forge's bundle-patches.json pastes these into its client.js; Otome Hearth's client imports the kit one too.
  "packages/gacha-forge/src/{*-client,*-en,audio-story,browser-presentation,home-presentation,material-navigation,story-entry,unit-notifications}.mjs",
  "sources/forge-kit/voice-picking.mjs",
];
// scripts/check-node-imports.mjs reads this list too, to tell the files that may import Node built-ins from the rest.
export const serverFiles = [
  "packages/*/src/engine/packages/server/**",
  "sources/host-runtime-overlay/**",
  // A bundle-patches.json pastes these into server.mjs, or only package servers import them.
  "packages/gacha-forge/src/{*-server,*-adapter,achievement-progress,formation-combat-legacy,story-memory-shared,weapon-eligibility}.mjs",
  "sources/forge-kit/{*-server,audio-prompts,character-card-context,engine-local-auth,image-avatar-references,shared-token-estimator,story-memory,story-memory-integration}.mjs",
];
// no-undef is off for TypeScript, so package TypeScript names the other runtime's globals instead.
const nodeOnlyGlobals = Object.keys(globals.node)
  .filter((name) => !Object.hasOwn(globals.browser, name))
  .map((name) => ({ name, message: "Client code runs in the browser, which has no such global." }));
const browserOnlyGlobals = Object.keys(globals.browser)
  .filter((name) => !Object.hasOwn(globals.node, name))
  .map((name) => ({ name, message: "Server code runs in Node, which has no such global." }));

export default tseslint.config(
  {
    ignores: [
      "artifacts/**",
      "catalog/**",
      "node_modules/**",
      "packages/*/client.js",
      "packages/*/server.mjs",
      "packages/*/phone-server.js",
      "sources/engine/**",
    ],
  },
  {
    files: maintainedSourceFiles,
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals["shared-node-browser"],
    },
  },
  { files: clientFiles, languageOptions: { globals: globals.browser } },
  {
    files: [...serverFiles, "scripts/**", "tests/**", "eslint.config.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // Playwright runs these files' page.evaluate callbacks in a browser page.
    files: ["scripts/build-store.mjs", "tests/gacha-forge-story-portrait-dom.regression.mjs"],
    languageOptions: { globals: globals.browser },
  },
  {
    // Shared code may use neither runtime's own globals; the next two let client and server code use their own.
    files: [
      "packages/*/src/**/*.{ts,tsx}",
      "sources/*-overlay/**/*.{ts,tsx}",
      "sources/helper-kit/**/*.ts",
      "sources/social-kit/**/*.ts",
    ],
    rules: { "no-restricted-globals": ["error", ...nodeOnlyGlobals, ...browserOnlyGlobals] },
  },
  {
    files: clientFiles,
    ignores: ["**/*.{js,mjs}"],
    rules: { "no-restricted-globals": ["error", ...nodeOnlyGlobals] },
  },
  {
    files: serverFiles,
    ignores: ["**/*.{js,mjs}"],
    rules: { "no-restricted-globals": ["error", ...browserOnlyGlobals] },
  },
  {
    files: ["**/*.{js,mjs}"],
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "no-undef": "off",
      "no-unused-vars": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["**/*.tsx"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/rules-of-hooks": "error",
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    // Gacha Forge pastes the forge kit into its bundles as text (packages/gacha-forge/bundle-patches.json), so a kit
    // module can import nothing those bundles would not already have: only Node built-ins.
    files: ["sources/forge-kit/**/*.mjs"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ regex: "^(?!node:)", message: "Forge kit modules may import only node: built-ins." }] },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "ImportExpression", message: "Forge kit modules may not use dynamic import()." },
      ],
    },
  },
  {
    // A package declaration named like a sources/helper-kit/readers.ts export is a copy of that reader. It only warns:
    // packages move to the kit in their next release, and their copies keep building until then.
    files: ["packages/*/src/**", "sources/*-overlay/**"],
    rules: {
      "no-restricted-syntax": [
        "warn",
        ...["FunctionDeclaration", "VariableDeclarator[init.type=/FunctionExpression$/]"].map((declaration) => ({
          selector: `${declaration}[id.name=/^(isRecord|parseJson|parseRecord|parseStringArray|readNumber|readString)$/]`,
          message: "Import this reader from @helper-kit/readers (sources/helper-kit/readers.ts) instead of a copy.",
        })),
      ],
    },
  },
  {
    // Procedural Music's client modules are concatenated into one IIFE by
    // scripts/build-procedural-music-package.mjs, so they share a namespace
    // that per-file linting cannot see.
    files: ["packages/procedural-music/src/**/*.js"],
    languageOptions: {
      globals: {
        PM: "readonly",
      },
    },
  },
  {
    files: ["packages/pixelforge/src/**/*.js"],
    languageOptions: {
      globals: {
        PF: "readonly",
      },
    },
    rules: {
      "no-control-regex": "off",
    },
  },
  {
    // Beholder's client modules are concatenated into one IIFE by
    // scripts/build-beholder-package.mjs, so they share a scope that per-file
    // linting cannot see. BH_STYLE_CSS, BH_FA_CSS, BH_LOCALES and BH_LOGO are
    // emitted by that builder; the rest are defined in a sibling module.
    files: ["packages/beholder/src/**/*.js"],
    languageOptions: {
      globals: {
        BH: "readonly",
        BH_HAND_SLOTS: "readonly",
        BH_FIVE_PASS_ID: "readonly",
        BH_FA_CSS: "readonly",
        BH_HOST_CSS: "readonly",
        BH_LOCALES: "readonly",
        BH_LOGO: "readonly",
        BH_STYLE_CSS: "readonly",
        BH_GARMENT_WORDS: "readonly",
        BH_PACKAGE_VERSION: "readonly",
        BH_SLOT_LABELS: "readonly",
        GARMENT_CANON: "readonly",
        OFF_BODY_SLOTS: "readonly",
        familyOf: "readonly",
        canonicalGarment: "readonly",
        normalizeColor: "readonly",
        renderDollPanel: "readonly",
        setDollLayout: "readonly",
        withDependentMissing: "readonly",
        // sources/helper-kit/host-controls.js, which the builder puts first.
        hostControlFor: "readonly",
        hostConfirm: "readonly",
      },
    },
  },
  {
    // A concatenating builder puts this file before its package's modules, which call the functions it declares.
    files: ["sources/helper-kit/host-controls.js"],
    languageOptions: { sourceType: "script" },
  },
  {
    // Quartermaster's client modules are concatenated into one IIFE by
    // scripts/build-quartermaster-package.mjs, so they share a scope that
    // per-file linting cannot see. QM is defined in 00-api.js; the
    // QM_*/QM_COLOR_* constants are defined in 05-state.js and used by
    // sibling modules; QM_ICON_SVG is defined in 90-element.js and reused by
    // 15-panel.js for the tracker-panel header's icon slot.
    files: ["packages/quartermaster/src/**/*.js"],
    languageOptions: {
      globals: {
        QM: "readonly",
        QM_OWNER_ID: "readonly",
        QM_EQUIP_SLOTS: "readonly",
        QM_DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE: "readonly",
        QM_DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE: "readonly",
        QM_SLOT_GROUPS: "readonly",
        QM_SLOT_LABELS: "readonly",
        QM_PORTRAIT_LAYOUT: "readonly",
        QM_APPEARANCE_FEED_OPTIONS: "readonly",
        QM_COLOR_DANGER: "readonly",
        QM_COLOR_DANGER_FG: "readonly",
        QM_COLOR_SUCCESS: "readonly",
        QM_COLOR_SUCCESS_FG: "readonly",
        QM_COLOR_WARNING: "readonly",
        QM_ICON_SVG: "readonly",
        QM_OVERLAY_TOP_SLOTS: "readonly",
        QM_OVERLAY_BOTTOM_SLOTS: "readonly",
        QM_OVERLAY_SLOT_PAIRS: "readonly",
        QM_OVERLAY_SLOT_LAYERS: "readonly",
        QM_OVERLAY_EXTRA_SLOTS: "readonly",
        QM_OVERLAY_SLOT_LABELS: "readonly",
        QM_OVERLAY_SLOT_LABEL_LINES: "readonly",
        qmLocationLabel: "readonly",
        QM_HIDDEN_ITEM_ACCESS_OPTIONS: "readonly",
        qmAccessModeShows: "readonly",
        // 13-pending.js's review card, also used by 10-dock.js's Pending
        // Item Changes section.
        qmBuildPendingEntry: "readonly",
        // 05-state.js, also used by 10-dock.js's closers.
        qmInEngineLayer: "readonly",
        // 05-state.js and 12-image-gen.js, also used by 14-missing-images.js.
        qmShowToast: "readonly",
        QM_IMAGE_GEN_ERROR_MESSAGES: "readonly",
        // 00-api.js, also used by 17-kits.js.
        qmRequest: "readonly",
        // sources/helper-kit/host-controls.js, which the builder puts first.
        mountHostControl: "readonly",
        openHostModal: "readonly",
        hostConfirm: "readonly",
      },
    },
  },
  {
    files: ["scripts/validate-pr-triage.mjs"],
    rules: {
      "no-regex-spaces": "off",
    },
  },
);
