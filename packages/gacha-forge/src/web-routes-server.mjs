// Gacha Forge's JSON routes were written for Fastify: a handler reads the parsed `body` (and the time zone or `light`
// from the `query`) off its request and returns an object, which is sent as JSON. Since Capability API 1.868 a web
// route gets that parsed `body` and `query` in its second argument and may return any value, which the Engine sends
// as JSON with status 200. So each handler moves as it is: it gets that context in place of the Fastify request.
// Collects the routes in `routes`, for one api.registerRoutes call.
export function forgeWebRouteCollector(routes) {
  const add = (method) => (path, handler) => {
    routes.push({ method, path, handler: (_request, context) => handler(context) });
  };
  return { get: add("GET"), post: add("POST") };
}
