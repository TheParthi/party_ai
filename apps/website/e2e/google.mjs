// Stands in for Google: the page where people choose an account, and the exchange of a code for who they are. It is on
// another site than the website (127.0.0.1, not localhost), so cookies behave as they do with the real one.
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const encoded = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

/** `accounts` are the people who can be chosen: `{ sub, email, name, hd }`. */
export async function startGoogle(port, accounts) {
  const id = 'stand-in.apps.googleusercontent.com'
  const secret = randomBytes(12).toString('hex')
  const origin = `http://127.0.0.1:${port}`
  const codes = new Map()
  const server = createServer((request, response) => {
    const url = new URL(request.url, origin)
    if (url.pathname === '/sign-in') {
      const { redirect_uri: back, state, ...asked } = Object.fromEntries(url.searchParams)
      const leading = (values) => `${back}?${new URLSearchParams({ state, ...values })}`.replaceAll('&', '&amp;')
      const links = accounts.map((account) => {
        const code = randomBytes(12).toString('hex')
        codes.set(code, { account, back, ...asked })
        return `<p><a href="${leading({ code })}">${account.email}</a></p>`
      })
      response.setHeader('Content-Type', 'text/html')
      return response.end(
        `<title>Choose an account</title>${links.join('')}<p><a href="${leading({ error: 'access_denied' })}">Cancel</a></p>`,
      )
    }
    let body = ''
    request.on('data', (part) => (body += part))
    request.on('end', () => {
      const form = Object.fromEntries(new URLSearchParams(body))
      const given = codes.get(form.code)
      codes.delete(form.code)
      const proof = createHash('sha256')
        .update(form.code_verifier ?? '')
        .digest('base64url')
      const isRight =
        given?.client_id === id &&
        form.client_id === id &&
        form.client_secret === secret &&
        form.redirect_uri === given.back &&
        proof === given.code_challenge
      response.statusCode = isRight ? 200 : 400
      response.setHeader('Content-Type', 'application/json')
      if (!isRight) return response.end('{"error":"invalid_grant"}')
      const now = Math.floor(Date.now() / 1000)
      const claims = {
        ...{ iss: 'https://accounts.google.com', aud: id, iat: now, exp: now + 3600 },
        ...{ nonce: given.nonce, email_verified: true, ...given.account },
      }
      response.end(JSON.stringify({ id_token: `${encoded({ alg: 'RS256' })}.${encoded(claims)}.${encoded('nobody')}` }))
    })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return { id, secret, signInUrl: `${origin}/sign-in`, tokenUrl: `${origin}/token`, close: () => server.close() }
}
