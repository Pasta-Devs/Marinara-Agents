import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";

// Slurp's tab bars and search fields are the Engine's `Tabs` and `SearchInput` (#2898, decision 8 on #2740), taken from
// the host client overlay. Each control is read from its file's syntax tree: the import must reach the overlay's
// adapter, the accessible name (`label`) must be a Slurp locale key with English text, and `value` and `onChange` must
// be the state the old control used, so filtering and switching stay wired as before.

const engineRoot = "packages/slurp2/src/engine";
const clientRoot = `${engineRoot}/packages/client/src`;
const en = JSON.parse(readFileSync(`${clientRoot}/slp/locales/en.json`, "utf8")) as Record<string, string>;

type Props = Map<string, ts.Expression | true>;

function parse(file: string) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function elements(source: ts.SourceFile, name: string): Props[] {
  const found: Props[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === name) {
      const props: Props = new Map();
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const value = attribute.initializer;
        props.set(
          attribute.name.getText(),
          !value ? true : ts.isJsxExpression(value) ? (value.expression ?? true) : (value as ts.Expression),
        );
      }
      found.push(props);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const text = (value: ts.Expression | true | undefined) =>
  value === undefined || value === true ? "" : value.getText();

/** The locale key a label reads: a `t(...)` call, or a `const` in the same file that holds one. */
function labelKey(source: ts.SourceFile, value: ts.Expression | true | undefined): string | null {
  if (value === undefined || value === true) return null;
  if (ts.isIdentifier(value)) {
    let initializer: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.name.getText() === value.text) initializer = node.initializer;
      ts.forEachChild(node, visit);
    };
    visit(source);
    return initializer ? labelKey(source, initializer) : null;
  }
  if (ts.isCallExpression(value) && value.arguments[0] && ts.isStringLiteral(value.arguments[0])) {
    return value.arguments[0].text;
  }
  return null;
}

/** The component must come from the overlay's adapter; Slurp carries no copy that would shadow it. */
function assertHostImport(file: string, source: ts.SourceFile, name: string) {
  const declaration = source.statements.find(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) &&
      !!statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some((element) => element.name.text === name),
  );
  assert.ok(declaration, `${file}: imports ${name}`);
  const target = relative(
    engineRoot,
    resolve(dirname(file), (declaration.moduleSpecifier as ts.StringLiteral).text),
  ).replaceAll("\\", "/");
  assert.equal(target, `packages/client/src/components/ui/${name}`, `${file}: ${name} is the overlay's adapter`);
  assert.ok(existsSync(`sources/host-client-overlay/${target}.tsx`), `the overlay has ${name}`);
  assert.ok(!existsSync(`${engineRoot}/${target}.tsx`), `Slurp carries no ${name} of its own`);
}

const fields: Array<{
  file: string;
  key: string;
  value: string;
  onChange: string;
  also?: Record<string, string>;
}> = [
  {
    file: "slp/app/screens/SlpHomeFeedRail.tsx",
    key: "ui.noodle.noodlerhome.searchPostsOrCreators",
    value: "feedSearch",
    onChange: "setFeedSearch",
  },
  {
    file: "slp/app/screens/SlpHubDiscover.tsx",
    key: "ui.noodle.noodlerhome.searchPostsOrCreators",
    value: "search",
    onChange: "onSearchChange",
    also: { inputRef: "discoveryInputRef" },
  },
  {
    file: "slp/app/screens/SlpScreenCreateProfile.tsx",
    key: "ui.noodle.stageprofilesourcepicker.searchCharactersAndPersonas",
    value: "search",
    onChange: "onSearch",
  },
  {
    file: "slp/app/screens/SlpScreenMessages.tsx",
    key: "ui.slurp.inbox.searchLabel",
    value: "search",
    onChange: "setSearch",
  },
  {
    file: "slp/features/messages/SlpMessages.tsx",
    key: "ui.slurp.messages.searchLabel",
    value: "search",
    onChange: "setSearch",
  },
  {
    file: "slp/features/messages/SlpSharePostModal.tsx",
    key: "ui.slurp.post.shareSearch",
    value: "search",
    onChange: "setSearch",
  },
  {
    file: "slp/features/messages/SlpThreadHeader.tsx",
    key: "ui.slurp.messages.searchConversation",
    value: "messageSearch",
    onChange: "setMessageSearch",
    also: { inputRef: "messageSearchInputRef" },
  },
  {
    file: "slp/features/discovery/SlpTagsPanel.tsx",
    key: "ui.slurp.settings.tags.filter",
    value: "filter",
    onChange: "setFilter",
    also: { className: '"relative"' },
  },
  {
    file: "slp/features/discovery/SlpDiscoveryProfileEditor.tsx",
    key: "ui.slurp.discover.searchTags",
    value: "search",
    onChange: "setSearch",
    also: { disabled: "disabled" },
  },
  {
    file: "slp/features/backstage/SlpBackstageNavigation.tsx",
    key: "ui.slurp.settings.backstage.findSetting",
    value: "query",
    onChange: "setQuery",
    also: { inputRef: "inputRef", id: "inputId", role: '"combobox"', "aria-controls": "`${inputId}-results`" },
  },
  {
    file: "slp/modules/chrome/SlpCreatorChips.tsx",
    key: "ui.slurp.stir.findCreator",
    value: "query",
    onChange: "setQuery",
  },
];

for (const field of fields) {
  const file = `${clientRoot}/${field.file}`;
  const source = parse(file);
  assertHostImport(file, source, "SearchInput");
  const [props, extra] = elements(source, "SearchInput");
  assert.ok(props && !extra, `${field.file}: one SearchInput`);
  const key = labelKey(source, props.get("label"));
  assert.equal(key, field.key, `${field.file}: named by ${field.key}`);
  assert.ok(en[key]?.trim(), `${field.file}: ${key} has English text`);
  assert.equal(text(props.get("value")), field.value, `${field.file}: value`);
  assert.equal(text(props.get("onChange")), field.onChange, `${field.file}: onChange`);
  for (const [name, expected] of Object.entries(field.also ?? {})) {
    assert.equal(text(props.get(name)), expected, `${field.file}: ${name}`);
  }
}

// The thread search still closes on Escape, and the finder still walks and opens its results from the keyboard.
for (const [file, keys] of [
  ["slp/features/messages/SlpThreadHeader.tsx", ['"Escape"']],
  ["slp/features/backstage/SlpBackstageNavigation.tsx", ['"ArrowDown"', '"Enter"', '"Escape"']],
] as const) {
  const [props] = elements(parse(`${clientRoot}/${file}`), "SearchInput");
  for (const key of keys) assert.ok(text(props!.get("onKeyDown")).includes(key), `${file}: onKeyDown handles ${key}`);
}

// People search takes its name from the caller, who passes a locale string.
{
  const file = `${clientRoot}/slp/modules/creator/SlpPersonSearch.tsx`;
  const source = parse(file);
  assertHostImport(file, source, "SearchInput");
  const [props] = elements(source, "SearchInput");
  assert.deepEqual(
    ["label", "value", "onChange"].map((name) => text(props?.get(name))),
    ["label", "query", "setQuery"],
  );
}

const tabBars: Array<{
  file: string;
  key: string;
  value: string;
  onChange: string;
  idPrefix: string;
  also?: Record<string, string>;
}> = [
  {
    file: "slp/features/stir/SlpStirScreen.tsx",
    key: "ui.slurp.stir.start.title",
    value: "category",
    onChange: "setCategory",
    idPrefix: "slp-stir",
  },
  {
    file: "slp/features/creators/settings/SlpCreatorSettingsModal.tsx",
    key: "ui.slurp.settings.creators.tabsLabel",
    value: "activeSection?.id ?? tab",
    onChange: "setTab",
    idPrefix: "slp-creator-settings",
  },
  // The profile's bar sits below the fold on a phone. Only the underline Tabs of Capability API 1.865 scroll just
  // their own row (Pasta-Devs/Marinara-Engine#10997), so the manifest must ask for at least that.
  {
    file: "slp/features/creators/SlpProfileSurface.tsx",
    key: "ui.noodle.noodleprofilesurface.profileSections",
    value: "activeTab",
    onChange: "onTabChange",
    idPrefix: "slp-profile",
    also: { variant: '"underline"' },
  },
];
const manifest = JSON.parse(readFileSync("packages/slurp2/manifest.json", "utf8")) as {
  capabilityApi: { major: number; minor: number };
};
assert.ok(
  manifest.capabilityApi.major > 1 || manifest.capabilityApi.minor >= 865,
  "Slurp asks for the Engine whose Tabs scroll only their own row",
);

for (const bar of tabBars) {
  const file = `${clientRoot}/${bar.file}`;
  const source = parse(file);
  assertHostImport(file, source, "Tabs");
  const [props, extra] = elements(source, "Tabs");
  assert.ok(props && !extra, `${bar.file}: one Tabs`);
  const key = labelKey(source, props.get("label"));
  assert.equal(key, bar.key, `${bar.file}: named by ${bar.key}`);
  assert.ok(en[key]?.trim(), `${bar.file}: ${key} has English text`);
  assert.equal(text(props.get("value")), bar.value, `${bar.file}: value`);
  assert.equal(text(props.get("onChange")), bar.onChange, `${bar.file}: onChange`);
  assert.equal(text(props.get("idPrefix")), `"${bar.idPrefix}"`, `${bar.file}: idPrefix`);
  for (const [name, expected] of Object.entries(bar.also ?? {})) {
    assert.equal(text(props.get(name)), expected, `${bar.file}: ${name}`);
  }
  // The Engine's tabs point at `<idPrefix>-panel-<id>` and are `<idPrefix>-tab-<id>`, so the panel follows that.
  const panels = [...elements(source, "div"), ...elements(source, "ul")].filter(
    (element) => text(element.get("role")) === '"tabpanel"',
  );
  assert.equal(panels.length, 1, `${bar.file}: one tab panel`);
  assert.match(text(panels[0]!.get("id")), new RegExp(`^\`${bar.idPrefix}-panel-\\$\\{`, "u"));
  assert.match(text(panels[0]!.get("aria-labelledby")), new RegExp(`^\`${bar.idPrefix}-tab-\\$\\{`, "u"));
}

// No own search field or tab list is left.
const files: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(join(dir, entry.name));
    else if (entry.name.endsWith(".tsx")) files.push(join(dir, entry.name));
  }
};
walk(`${clientRoot}/slp`);
const tabLists: string[] = [];
for (const file of files) {
  const source = parse(file);
  for (const tag of ["input", "div", "nav", "ul"]) {
    for (const props of elements(source, tag)) {
      assert.notEqual(
        text(props.get("type")),
        '"search"',
        `${file}: a search field should be the Engine's SearchInput`,
      );
      if (text(props.get("role")) === '"tablist"') tabLists.push(relative(clientRoot, file).replaceAll("\\", "/"));
    }
  }
}
assert.deepEqual(tabLists, []);

console.log("slurp2 host tabs and search fields: ok");
