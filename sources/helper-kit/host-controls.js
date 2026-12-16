// The Engine's controls for plain-DOM package clients. A builder that joins a package's source files into one client.js
// with no bundler puts this file first, so the package renders the Engine's own components with the Engine's own React
// from `globalThis.__MARINARA_HOST__`, which the Engine sets before it loads any package client (Engine 2.5.1 and
// later, with the Modal component; the Select, Checkbox, Switch, Spinner and Popover components since 2.5.3). Each
// function says when the Engine lacks a member, so the package keeps its own control there and needs no newer Engine.
/* exported mountHostControl, openHostModal, hostConfirm */

const hostControlRoots = new WeakMap();

function marinaraHostNamespace() {
  const host = globalThis.__MARINARA_HOST__;
  return host?.version === 1 ? host : null;
}

/**
 * Renders the Engine's component `name` (`__MARINARA_HOST__.components[name]`, such as "Select") with `props` into
 * `element`, as a React root of its own. Calling it again for the same element renders the new props there. Returns a
 * function that unmounts it, or null when the Engine has no such component (or no React), so the caller keeps its own.
 */
function mountHostControl(element, name, props) {
  const host = marinaraHostNamespace();
  const react = host?.modules?.react;
  const reactDom = host?.modules?.["react-dom/client"];
  const component = host?.components?.[name];
  if (!react?.createElement || !reactDom?.createRoot || !component) return null;
  let root = hostControlRoots.get(element);
  if (!root) {
    root = reactDom.createRoot(element);
    hostControlRoots.set(element, root);
  }
  root.render(react.createElement(component, props));
  return () => {
    if (hostControlRoots.get(element) !== root) return;
    hostControlRoots.delete(element);
    root.unmount();
  };
}

/**
 * Opens the Engine's Modal with `props` (its `title`, `onClose`, `width` and so on) around `content`, a DOM node that
 * stays the caller's: React renders an empty box in the Modal's body and `content` moves into it. The Modal's close
 * button, Escape and a press outside it call `props.onClose`. Returns a function that closes it, or null when the Engine
 * has no Modal (or no React), so the caller draws its own dialog.
 */
function openHostModal(props, content) {
  const react = marinaraHostNamespace()?.modules?.react;
  if (!react?.createElement) return null;
  const body = react.createElement("div", {
    ref(box) {
      // Moving a node out and back in would drop its focus.
      if (box && box.firstChild !== content) box.replaceChildren(content);
    },
  });
  // The Modal portals itself to the page body, so its root needs no place in the page.
  const unmount = mountHostControl(document.createElement("div"), "Modal", { ...props, open: true, children: body });
  if (!unmount) return null;
  return () => {
    // Out of the page first: host controls inside `content` unmount as it leaves, not while React removes the Modal.
    content.remove();
    unmount();
  };
}

/**
 * Asks `options.message` in the Engine's confirm dialog (`services.dialogs.showConfirmDialog`, with its `title`,
 * `confirmLabel`, `cancelLabel` and `tone` options), or in the browser's on an Engine without it. Resolves true when
 * the user confirms.
 */
async function hostConfirm(options) {
  const showConfirmDialog = marinaraHostNamespace()?.services?.dialogs?.showConfirmDialog;
  if (typeof showConfirmDialog !== "function") return window.confirm(options.message);
  return (await showConfirmDialog(options)) === true;
}
