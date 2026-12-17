// Package clients take the Engine's API client from sources/host-client-overlay (`lib/api-client`), which only a
// feature build stacks in. Imported before the package module, this file answers for that import in a Node regression:
// every request goes to the global fetch the regression stubs, under the Engine's /api prefix, and its path is kept
// in `hostApiPaths`.
import { registerHooks } from "node:module";

export const hostApiPaths: string[] = [];

export const api = {
  raw(path: string, init?: RequestInit): Promise<Response> {
    hostApiPaths.push(path);
    return fetch(`/api${path}`, init);
  },
};

registerHooks({
  resolve: (specifier, context, next) =>
    /^(?:\.\.\/)+lib\/api-client$/u.test(specifier) && context.parentURL?.includes("/packages/")
      ? { url: import.meta.url, shortCircuit: true }
      : next(specifier, context),
});
