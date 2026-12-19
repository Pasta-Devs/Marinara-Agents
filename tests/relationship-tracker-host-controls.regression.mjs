// Relationship Tracker renders its views in the page (light DOM), so the Engine's Modal, Select, Checkbox and Spinner
// (through sources/helper-kit/host-controls.js) work in them, and it keeps its own controls on an Engine without
// them. The built client.js runs in a vm against a small DOM: a parser for the view's own markup, custom element
// callbacks, bubbling events and a React that records what it renders.
// Run: node --test tests/relationship-tracker-host-controls.regression.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const clientSource = await readFile(new URL("../packages/relationship-tracker/client.js", import.meta.url), "utf8");
const TAG = "marinara-capability-relationship-tracker";
const VOID_TAGS = new Set(["input", "br", "img", "hr", "meta", "link"]);
const ENTITIES = { lt: "<", gt: ">", quot: '"', amp: "&" };
const decode = (text) => text.replace(/&(lt|gt|quot|amp);/g, (_, name) => ENTITIES[name]);
// Objects the client made come from the vm's realm, which deepStrictEqual tells apart.
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setImmediate(resolve));
};

class Event {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.defaultPrevented = false;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }
}

// Selector lists of tags, classes and [attr] / [attr="value"] tests joined by descendant combinators.
function compileSelector(selector) {
  return selector.split(",").map((part) =>
    part
      .trim()
      .split(/\s+/)
      .map((compound) => {
        const tests = [...compound.matchAll(/^[a-z][\w-]*|\.[\w-]+|\[[^\]]+\]/g)].map(([token]) => {
          if (token.startsWith(".")) return (node) => node.classList.contains(token.slice(1));
          if (!token.startsWith("[")) return (node) => node.localName === token;
          const [, name, value] = token.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
          return (node) => (value === undefined ? node.hasAttribute(name) : node.getAttribute(name) === value);
        });
        return (node) => tests.every((check) => check(node));
      }),
  );
}

function createDom(host) {
  const registry = new Map();
  const observers = [];
  const renders = [];
  const unmounted = [];
  const requests = [];
  const server = { completedRevision: 0, panelStatus: 200 };
  const panel = {
    configured: true,
    settings: { injectionMode: "all", presenceLookbackMessages: 15 },
    characters: [
      { characterId: "c1", name: "Alice" },
      { characterId: "c2", name: "Bob" },
    ],
    relationships: [],
    persona: { id: "p1", name: "Mira" },
    personaPerceptions: [],
    showPersona: false,
  };

  class Text {
    nodeType = 3;
    parentNode = null;
    constructor(text) {
      this.textContent = text;
    }

    remove() {
      Element.prototype.remove.call(this);
    }
  }

  class Element {
    nodeType = 1;
    localName = "div";
    attributes = new Map();
    childNodes = [];
    parentNode = null;
    listeners = new Map();

    get tagName() {
      return this.localName.toUpperCase();
    }
    get children() {
      return this.childNodes.filter((node) => node.nodeType === 1);
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    get firstElementChild() {
      return this.children[0] ?? null;
    }
    get isConnected() {
      return document.documentElement.contains(this);
    }
    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    setAttribute(name, value) {
      const previous = this.getAttribute(name);
      this.attributes.set(name, String(value));
      this.attributeChanged(name, previous);
    }
    removeAttribute(name) {
      if (!this.attributes.has(name)) return;
      const previous = this.getAttribute(name);
      this.attributes.delete(name);
      this.attributeChanged(name, previous);
    }
    attributeChanged(name, previous) {
      if (this.constructor.observedAttributes?.includes(name)) {
        this.attributeChangedCallback?.(name, previous, this.getAttribute(name));
      }
      for (const { target, filter, callback } of observers) if (target === this && filter.includes(name)) callback();
    }
    get id() {
      return this.getAttribute("id") ?? "";
    }
    set id(value) {
      this.setAttribute("id", value);
    }
    get className() {
      return this.getAttribute("class") ?? "";
    }
    set className(value) {
      this.setAttribute("class", value);
    }
    get classList() {
      const names = () => this.className.split(/\s+/).filter(Boolean);
      return {
        contains: (name) => names().includes(name),
        toggle: (name, force = !names().includes(name)) => {
          this.className = [...names().filter((other) => other !== name), ...(force ? [name] : [])].join(" ");
          return force;
        },
      };
    }
    get dataset() {
      const attribute = (key) => `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
      return new Proxy(
        {},
        {
          get: (_, key) => this.getAttribute(attribute(key)) ?? undefined,
          set: (_, key, value) => (this.setAttribute(attribute(key), value), true),
        },
      );
    }
    get disabled() {
      return this.hasAttribute("disabled");
    }
    set disabled(value) {
      if (value) this.setAttribute("disabled", "");
      else this.removeAttribute("disabled");
    }
    get hidden() {
      return this.hasAttribute("hidden");
    }
    set hidden(value) {
      if (value) this.setAttribute("hidden", "");
      else this.removeAttribute("hidden");
    }
    get required() {
      return this.hasAttribute("required");
    }
    set required(value) {
      if (value) this.setAttribute("required", "");
      else this.removeAttribute("required");
    }
    get open() {
      return this.hasAttribute("open");
    }
    get type() {
      return this.getAttribute("type") ?? (this.localName === "input" ? "text" : "");
    }
    get checked() {
      return this.checkedState ?? this.hasAttribute("checked");
    }
    set checked(value) {
      this.checkedState = Boolean(value);
    }
    get options() {
      return this.querySelectorAll("option");
    }
    get value() {
      if (this.localName === "select") {
        const selected = this.options.filter((option) => option.selectedState ?? option.hasAttribute("selected"));
        return (selected.at(-1) ?? this.options.find((option) => !option.disabled))?.getAttribute("value") ?? "";
      }
      return this.valueState ?? (this.localName === "textarea" ? this.textContent : (this.getAttribute("value") ?? ""));
    }
    set value(next) {
      if (this.localName !== "select") this.valueState = String(next);
      else for (const option of this.options) option.selectedState = option.getAttribute("value") === String(next);
    }
    get textContent() {
      return this.childNodes.map((node) => node.textContent).join("");
    }
    set textContent(text) {
      this.replaceChildren(new Text(String(text)));
    }
    set innerHTML(html) {
      this.replaceChildren(...parse(html));
    }
    append(...nodes) {
      for (const node of nodes) this.insert(node, this.childNodes.length);
    }
    insert(node, index) {
      node.remove();
      node.parentNode = this;
      this.childNodes.splice(index, 0, node);
      if (this.isConnected) walk(node, (element) => element.connectedCallback?.());
    }
    remove() {
      const parent = this.parentNode;
      if (!parent) return;
      const connected = parent.isConnected;
      parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
      this.parentNode = null;
      if (connected) walk(this, (element) => element.disconnectedCallback?.());
    }
    replaceWith(node) {
      const parent = this.parentNode;
      const index = parent.childNodes.indexOf(this);
      this.remove();
      parent.insert(node, index);
    }
    replaceChildren(...nodes) {
      for (const node of [...this.childNodes]) node.remove();
      this.append(...nodes);
    }
    contains(node) {
      for (let current = node; current; current = current.parentNode) if (current === this) return true;
      return false;
    }
    matches(selector) {
      return compileSelector(selector).some((chain) => {
        if (!chain.at(-1)(this)) return false;
        let index = chain.length - 2;
        for (let node = this.parentNode; index >= 0 && node?.nodeType === 1; node = node.parentNode) {
          if (chain[index](node)) index--;
        }
        return index < 0;
      });
    }
    closest(selector) {
      if (this.matches(selector)) return this;
      return this.parentNode?.nodeType === 1 ? this.parentNode.closest(selector) : null;
    }
    querySelectorAll(selector) {
      const found = [];
      for (const child of this.children) walk(child, (element) => element.matches(selector) && found.push(element));
      return found;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    addEventListener(type, listener) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    removeEventListener(type, listener) {
      this.listeners.set(
        type,
        (this.listeners.get(type) ?? []).filter((other) => other !== listener),
      );
    }
    dispatchEvent(event) {
      event.target = this;
      this.deliver(event);
      return !event.defaultPrevented;
    }
    deliver(event) {
      for (const listener of this.listeners.get(event.type) ?? []) listener.call(this, event);
      if (event.bubbles) this.parentNode?.deliver(event);
    }
    click() {
      this.dispatchEvent(new Event("click", { bubbles: true }));
    }
    focus() {
      document.activeElement = this;
    }
    showModal() {
      this.setAttribute("open", "");
    }
    close() {
      if (!this.open) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    }
    scrollIntoView() {}
  }

  function walk(node, visit) {
    if (node.nodeType !== 1) return;
    visit(node);
    for (const child of [...node.children]) walk(child, visit);
  }

  function createElement(tag) {
    const element = new (registry.get(tag) ?? Element)();
    element.localName = tag;
    return element;
  }

  // The view's own markup: well-formed tags, double-quoted attributes and escaped text.
  function parse(html) {
    const container = new Element();
    let current = container;
    const pattern = /<\/[\w-]+\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/"]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g;
    for (const [token, tag, attributes, text] of html.matchAll(pattern)) {
      if (text !== undefined) current.append(new Text(decode(text)));
      else if (!tag) current = current.parentNode;
      else {
        const element = createElement(tag.toLowerCase());
        for (const [, name, value] of attributes.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) {
          element.attributes.set(name, decode(value ?? ""));
        }
        current.append(element);
        if (!VOID_TAGS.has(element.localName) && !token.endsWith("/>")) current = element;
      }
    }
    return [...container.childNodes];
  }

  const document = { createElement, activeElement: null };
  document.documentElement = createElement("html");
  document.head = createElement("head");
  document.body = createElement("body");
  document.documentElement.childNodes.push(document.head, document.body);
  document.head.parentNode = document.body.parentNode = document.documentElement;
  document.getElementById = (id) => document.documentElement.querySelector(`[id="${id}"]`);

  const respond = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const namespace = host && {
    version: 1,
    modules: {
      react: { createElement: (type, props) => ({ type, props }) },
      "react-dom/client": {
        createRoot: (container) => ({
          render: (element) => renders.push({ container, name: element.type.name, props: element.props }),
          unmount: () => unmounted.push(container),
        }),
      },
    },
    components: Object.fromEntries(
      ["Modal", "Select", "Checkbox", "Spinner"].map((name) => [name, { [name]: () => null }[name]]),
    ),
  };
  const context = vm.createContext({
    __MARINARA_HOST__: namespace,
    document,
    HTMLElement: Element,
    Node: { TEXT_NODE: 3 },
    Event,
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target, { attributeFilter }) {
        observers.push({ target, filter: attributeFilter, callback: this.callback });
      }
    },
    customElements: {
      get: (name) => registry.get(name),
      define: (name, constructor) => registry.set(name, constructor),
    },
    setTimeout: () => 0,
    clearTimeout() {},
    async fetch(url, init = {}) {
      requests.push({ url, method: init.method ?? "GET", body: init.body && JSON.parse(init.body) });
      if (url.endsWith("/panel")) return respond(await server.panelStatus, panel);
      if (url.endsWith("/relationships/manual")) return respond(200, panel);
      if (url.endsWith("/status"))
        return respond(200, { processing: false, completedRevision: server.completedRevision });
      return respond(404, {});
    },
  });
  vm.runInContext(clientSource, context);

  const view = (name, props) => {
    const element = createElement(TAG);
    element.setAttribute("view", name);
    element.capabilityProps = props;
    document.body.append(element);
    return element;
  };
  // The newest render of every React root still in the page, for one component.
  const live = (name) => {
    const latest = new Map();
    for (const render of renders) if (render.name === name) latest.set(render.container, render);
    return [...latest.values()].filter((render) => render.container.isConnected);
  };
  return { document, renders, unmounted, requests, view, live, server };
}

test("the tracker view renders in the page with one scoped stylesheet and its own ids", async () => {
  const dom = createDom(true);
  const first = dom.view("tracker", { chatId: "chat-a" });
  const second = dom.view("tracker", { chatId: "chat-a" });
  await settle();
  assert.equal(first.shadowRoot, undefined, "no shadow root");
  assert.ok(first.querySelector(".rt-root [data-relationship-editor]"), "the editor is in the element itself");
  const styles = dom.document.head.querySelectorAll("style");
  assert.equal(styles.length, 1, "one stylesheet for every view");
  assert.equal(styles[0].id, "marinara-capability-relationship-tracker-styles");
  assert.doesNotMatch(
    styles[0].textContent,
    /:host|@keyframes spin\b/,
    "nothing that needs a shadow root or names the Engine's",
  );
  const bodies = [first, second].map((element) => element.querySelector("[data-section-body]").id);
  assert.notEqual(bodies[0], bodies[1], "two views never share an id");
  assert.equal(first.querySelector("[data-section-toggle]").getAttribute("aria-controls"), bodies[0]);
});

test("selects and lock checkboxes use the Engine's, and a save sends what was picked", async () => {
  const dom = createDom(true);
  const tracker = dom.view("tracker", { chatId: "chat-a" });
  assert.deepEqual(
    dom.live("Spinner").map((render) => render.props.size),
    ["lg"],
    "the loading ring is the Engine's Spinner",
  );
  await settle();

  const selects = dom.live("Select");
  assert.deepEqual(
    selects.map((render) => render.props.label),
    ["Character A", "Character B", "State", "Color category", "Character", "State", "Color category"],
  );
  assert.equal(dom.live("Checkbox").length, 2, "both lock checkboxes");
  const [characterA, , state, color] = selects;
  assert.equal(characterA.props.value, "c1");
  assert.deepEqual(plain(characterA.props.options), [
    { value: "c1", label: "Alice" },
    { value: "c2", label: "Bob", disabledReason: "Character B" },
  ]);
  assert.equal(state.props.value, "undefined");
  assert.equal(color.props.disabled, true, "no color for an undefined relationship");
  for (const native of tracker.querySelectorAll("relationship-tracker-host-control select")) {
    assert.ok(native.closest("label"), "the native select stays in its label and keeps the value");
  }

  state.props.onChange("defined");
  const form = tracker.querySelector("[data-relationship-editor]");
  assert.equal(form.getAttribute("data-unsaved"), "true", "a pick marks unsaved changes, as a native pick does");
  const colorNow = dom.live("Select").find((render) => render.container === color.container);
  assert.equal(colorNow.props.disabled, false, "the State choice turns the color field on");
  colorNow.props.onChange("negative");
  tracker.querySelector("[data-editor-label]").value = "Rivals";
  tracker.querySelector("[data-editor-description]").value = "They compete for the same post.";
  dom.live("Checkbox")[0].props.onChange({ target: { checked: true } });

  form.dispatchEvent(new Event("submit"));
  await settle();
  const saved = dom.requests.find((request) => request.url.endsWith("/relationships/manual"));
  assert.deepEqual(saved.body, {
    characterAId: "c1",
    characterBId: "c2",
    state: "defined",
    label: "Rivals",
    description: "They compete for the same post.",
    colorCategory: "negative",
    manuallyLocked: true,
  });
  for (const render of selects) {
    assert.ok(dom.unmounted.includes(render.container), "the render after the save unmounts the old controls");
  }
});

test("without the Engine's controls the native ones stay", async () => {
  const dom = createDom(false);
  const tracker = dom.view("tracker", { chatId: "chat-a" });
  await settle();
  assert.equal(tracker.querySelectorAll("select").length, 7);
  assert.equal(tracker.querySelectorAll("relationship-tracker-host-control select").length, 0);
  assert.equal(tracker.querySelectorAll('input[type="checkbox"]').length, 2);
});

test("the phone sheet opens in the Engine's Modal and closes from it", async () => {
  const dom = createDom(true);
  const toolbar = dom.view("toolbar", { chatId: "chat-a", mobileCompact: true, toolbarButtonClass: "toolbar-button" });
  const launcher = toolbar.querySelector("[data-mobile-tracker]");
  launcher.click();
  const modals = dom.renders.filter((render) => render.name === "Modal");
  assert.equal(modals.length, 1);
  const [modal] = modals;
  assert.equal(modal.props.title, "Relationship Tracker");
  assert.equal(modal.props.open, true);
  assert.equal(modal.props.width, "max-w-2xl");
  assert.equal(launcher.getAttribute("aria-expanded"), "true");

  // React commits the Modal: its body box takes the sheet's content.
  const box = dom.document.createElement("div");
  dom.document.body.append(box);
  modal.props.children.props.ref(box);
  const sheet = box.querySelector(`${TAG}[view="tracker"]`);
  assert.ok(sheet?.closest(".rt-modal-body"), "the tracker view is in the Modal, which pads it");
  await settle();
  assert.ok(sheet.querySelector("[data-relationship-editor]"));
  assert.equal(sheet.querySelector("[data-section-toggle]"), null, "the Modal's title is the header");

  // Opening the keyboard makes the Engine send fresh toolbar props for the same chat.
  dom
    .live("Select")
    .find((control) => control.props.label === "State")
    .props.onChange("defined");
  const label = sheet.querySelector("[data-editor-label]");
  label.focus();
  toolbar.capabilityProps = { ...toolbar.capabilityProps };
  toolbar.dispatchEvent(new Event("marinara-capability-props"));
  assert.ok(label.isConnected, "the focused input must stay mounted before the first keystroke");
  assert.equal(dom.document.activeElement, label);

  modal.props.onClose();
  assert.equal(sheet.isConnected, false, "closing takes the view, and its status polling, out of the page");
  assert.ok(dom.unmounted.includes(modal.container));
  assert.equal(launcher.getAttribute("aria-expanded"), "false");
  assert.equal(dom.document.activeElement, launcher);
});

test("the tracker keeps a draft across host updates and clears it when switching chats", async () => {
  const dom = createDom(true);
  const tracker = dom.view("tracker", { chatId: "chat-a" });
  await settle();
  dom
    .live("Select")
    .find((control) => control.props.label === "State")
    .props.onChange("defined");
  const description = tracker.querySelector("[data-editor-description]");
  description.focus();
  description.value = "Old friends";
  description.dispatchEvent(new Event("input", { bubbles: true }));
  tracker.capabilityProps = { chatId: "chat-a", trackerRetryBusy: true };
  tracker.dispatchEvent(new Event("marinara-capability-props"));
  assert.ok(description.isConnected);
  assert.equal(tracker.querySelector("[data-editor-description]").value, "Old friends");

  tracker.capabilityProps = { chatId: "chat-b" };
  assert.equal(description.isConnected, false);
  await settle();
  assert.ok(dom.requests.some((request) => request.url.endsWith("/chats/chat-b/panel")));
  assert.notEqual(tracker.querySelector("[data-editor-description]").value, "Old friends");
});

for (const status of [200, 503]) {
  test(`a delayed panel response (${status}) waits for typing to finish and retries on the next poll`, async () => {
    const dom = createDom(true);
    const tracker = dom.view("tracker", { chatId: "chat-a" });
    await settle();
    const reads = () => dom.requests.filter((request) => request.url.endsWith("/panel")).length;
    const response = Promise.withResolvers();
    dom.server.completedRevision = 1;
    dom.server.panelStatus = response.promise;
    const refresh = tracker.pollProcessingStatus("chat-a");
    await settle();
    assert.equal(reads(), 2, "the background refresh has started");

    const count = tracker.querySelector("[data-history-count]");
    count.focus();
    count.value = "23";
    response.resolve(status);
    await refresh;
    assert.ok(count.isConnected, "the late response must not replace the input");
    assert.equal(count.value, "23");
    dom.server.panelStatus = 200;
    await tracker.pollProcessingStatus("chat-a");
    assert.equal(reads(), 2, "still editing");

    count.dispatchEvent(new Event("change"));
    dom.document.body.focus();
    await tracker.pollProcessingStatus("chat-a");
    assert.equal(reads(), 3, "the deferred refresh runs without a new revision");
    assert.equal(count.isConnected, false);
    assert.equal(tracker.querySelector("[data-history-count]").value, "23");
  });
}

test("without the Engine's Modal the phone sheet is the package's own dialog", async () => {
  const dom = createDom(false);
  const toolbar = dom.view("toolbar", { chatId: "chat-a", mobileCompact: true, toolbarButtonClass: "toolbar-button" });
  toolbar.querySelector("[data-mobile-tracker]").click();
  const dialog = toolbar.querySelector("dialog.rt-mobile-dialog");
  assert.equal(dialog.open, true);
  assert.ok(dialog.querySelector(`.rt-mobile-body ${TAG}[view="tracker"]`));
  dialog.querySelector(".rt-mobile-close").click();
  assert.equal(dialog.isConnected, false);
});
