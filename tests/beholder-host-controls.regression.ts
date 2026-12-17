// Beholder on the Engine's controls (#2961).
//
// The slot editor closes on a press outside it and on Escape. The Engine's pickers and its confirm dialog open on the
// page body, outside Beholder's panel, so without a guard a pick or Escape in a Select's picker read as a press outside
// the editor and closed it, taking the picker and the unsaved edit with it. This loads the real modules against a small
// fake page and checks that presses and Escape in an Engine picker or dialog leave the editor open while everywhere else
// they still close it, that every select in the slot editor names its picker, and that building from history asks
// through the Engine's confirm dialog before it runs anything.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import vm from "node:vm";

const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const srcDir = join(repoRoot, "packages/beholder/src");

class FakeNode {
  readonly classes: Set<string>;
  readonly attributes: Map<string, string>;
  isConnected = true;

  constructor(
    className = "",
    attributes: Record<string, string> = {},
    readonly parent: FakeNode | null = null,
  ) {
    this.classes = new Set(className.split(/\s+/u).filter(Boolean));
    this.attributes = new Map(Object.entries(attributes));
  }

  /** Class and attribute selectors, and comma lists of them: all the closers ask for. */
  matches(selector: string): boolean {
    return selector.split(",").some((compound) => {
      const parts = compound.trim().match(/\.[\w-]+|\[[^\]]+\]/gu) ?? [];
      assert.equal(parts.join(""), compound.trim(), `the fake page does not understand "${compound}"`);
      return parts.every((part) => {
        if (part.startsWith(".")) return this.classes.has(part.slice(1));
        const [name, value] = part.slice(1, -1).split("=");
        return this.attributes.has(name) && (value === undefined || this.attributes.get(name) === value.slice(1, -1));
      });
    });
  }

  closest(selector: string): FakeNode | null {
    return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
  }
}

const listeners = new Map<string, (event: unknown) => void>();
const confirms: unknown[] = [];
const answers: boolean[] = [];
const context = vm.createContext({
  console,
  document: {
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    removeEventListener() {},
  },
  setTimeout: (callback: () => void) => callback(),
  hostConfirm: async (options: unknown) => (confirms.push(options), answers.shift() ?? false),
});
vm.runInContext(
  [
    ...["00-prelude.js", "40-ui.js", "50-editor.js", "70-backfill.js"].map((name) =>
      readFileSync(join(srcDir, name), "utf8"),
    ),
    "this.BH = BH;",
  ].join("\n"),
  context,
);
const BH = context.BH;

test("a press or Escape in the Engine's pickers and dialogs leaves the slot editor open", () => {
  const body = new FakeNode();
  const panel = new FakeNode("beholder-panel", { "data-chat-floating-panel": "" }, body);
  const editor = new FakeNode("bh-editor", { role: "dialog" }, panel);
  let closes = 0;
  BH.editor.close = () => (closes += 1);
  BH.editor.wireDismiss(editor);
  const press = (target: FakeNode) => listeners.get("click")!({ target });
  const escape = (target: FakeNode) => {
    let stopped = 0;
    listeners.get("keydown")!({ key: "Escape", target, stopPropagation: () => (stopped += 1) });
    return stopped;
  };

  // The desktop picker window, and the phone sheet and confirm dialog, which are Modals.
  const pickerWindow = new FakeNode("", { "data-chat-floating-panel": "", role: "dialog", "aria-modal": "true" }, body);
  const modal = new FakeNode("mari-modal", { "data-component": "Modal" }, body);
  for (const [where, layer] of [
    ["the picker window", pickerWindow],
    ["a Modal", modal],
  ] as const) {
    const row = new FakeNode("", {}, layer);
    press(row);
    assert.equal(closes, 0, `a press in ${where} leaves the editor open`);
    assert.equal(escape(row), 0, `Escape in ${where} is left to it`);
    assert.equal(closes, 0, `Escape in ${where} leaves the editor open`);
  }

  press(new FakeNode("bh-input", {}, editor));
  assert.equal(closes, 0, "a press inside the editor leaves it open");

  // Beholder's own floating surfaces are marked for the Engine's shortcut window, but they are not the Engine's layer.
  const note = new FakeNode("beholder-onboard", { role: "dialog", "data-chat-floating-panel": "" }, body);
  for (const target of [new FakeNode("bh-slot-grid", {}, panel), new FakeNode("", {}, note), body]) {
    const before = closes;
    press(target);
    assert.equal(closes, before + 1, "a press elsewhere still closes the editor");
  }
  assert.equal(escape(new FakeNode("bh-input", {}, editor)), 1, "Escape in the editor is the editor's");
  assert.equal(closes, 4, "and closes it");
});

test("every select in the slot editor names the Engine's picker", () => {
  const form = BH.editorFormHtml(
    { worn: [{ item: "cloak" }], wounds: [{ text: "cut" }], holding: { item: "lantern" } },
    true,
  );
  const selects = form.match(/<select[^>]*>/gu) ?? [];
  assert.equal(selects.length, 5, "worn damage and color, wound severity, held damage and color");
  for (const select of selects) assert.match(select, /aria-label="[^"]+"/u, `${select} names its picker`);
});

test("building from history asks in the Engine's confirm dialog before it runs", async () => {
  const ran: string[] = [];
  let cleared = 0;
  BH.toast = () => {};
  BH.dock = { chatId: "chat-1", refresh() {} };
  Object.assign(BH.backfill, {
    messages: async () => [{ id: "m1" }, { id: "m2" }],
    lastProcessed: async () => null,
    clearState: async () => (cleared += 1),
    runOne: async (_chatId: string, messageId: string) => ran.push(messageId),
  });

  answers.push(false);
  await BH.backfill.run("rebuild");
  // Spread into this realm: the options object comes from the modules' context.
  const asked = () => confirms.splice(0).map((options) => ({ ...(options as object) }));
  assert.deepEqual(asked(), [{ message: "Rebuild from scratch: extract from 2 messages?", tone: "destructive" }]);
  assert.equal(cleared, 0, "a declined rebuild keeps the tracked state");
  assert.deepEqual(ran, [], "and runs nothing");
  assert.equal(BH.backfill.running, false, "and can be started again");

  answers.push(true);
  await BH.backfill.run("build");
  assert.deepEqual(asked(), [{ message: "Build from history: extract from 2 messages?" }]);
  assert.deepEqual(ran, ["m1", "m2"], "a confirmed build walks every message");
});
