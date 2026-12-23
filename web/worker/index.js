// The only server code at Cloudflare: hands /api and /ws to the game server behind the tunnel, so
// that the site and its server share one address. Every other request is a static file and never
// gets here (see run_worker_first in wrangler.jsonc). A socket counts as one request, however many
// messages pass through it.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    url.hostname = env.BACKEND_HOST;
    return fetch(new Request(url, request), { cf: { resolveOverride: env.TUNNEL_HOST } });
  },
};
