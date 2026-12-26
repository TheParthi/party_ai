// The free address <name>.pages.dev: passes every request on to the server, also answers that come in pieces and the
// WebSocket for listening. When the server moves, only ORIGIN_HOST changes, and the programs people have keep working.
// Settings of the Pages project, both as secrets: ORIGIN_HOST, FRONT_KEY.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    url.protocol = 'https:'
    url.port = ''
    url.hostname = env.ORIGIN_HOST
    const passed = new Request(url, request)
    passed.headers.set('X-Party-Front', env.FRONT_KEY)
    passed.headers.set('X-Party-Client', request.headers.get('CF-Connecting-IP') ?? '')
    return fetch(passed, { redirect: 'manual' })
  },
}
