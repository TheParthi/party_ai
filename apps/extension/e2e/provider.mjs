// A model provider that answers from a script, in the format of the OpenAI chat API. It lets browser tests
// check the whole way through the real backend without an account at a provider.
import { createServer } from 'node:http'

export const LONG = `# Closures

A *closure* is a function together with the variables it can still reach.

1. The outer function creates \`count\`.
2. The inner function keeps using it.

\`\`\`javascript
function counter() {
  let count = 0
  return () => ++count // remembers count between calls
}
\`\`\`

| Call | Result |
|---|---:|
| first | 1 |
| second | 2 |

> Each call of \`counter()\` creates a new, separate \`count\`.

See [the reference](https://example.com/closures).`

/** The latest message decides the answer, so tests stay readable. */
function reply(text) {
  if (/closure/i.test(text)) return LONG
  if (/fail please/i.test(text)) return null
  if (/slowly/i.test(text)) return Array.from({ length: 200 }, (_, i) => `Sentence number ${i + 1}.`).join(' ')
  return `You asked: ${text.split('\n').at(-1).slice(0, 300)}`
}

const textOf = (content) => (typeof content === 'string' ? content : content.map((part) => part.text ?? '').join(' '))

export function startProvider(port, script = reply) {
  const requests = []
  const server = createServer(async (request, response) => {
    if (request.url.endsWith('/models')) {
      response.setHeader('Content-Type', 'application/json')
      return response.end(JSON.stringify({ data: [{ id: 'test-model' }] }))
    }
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    requests.push(body)
    const question = textOf(body.messages.at(-1).content)
    const text = script(question, body)
    if (text === null) {
      response.writeHead(400, { 'Content-Type': 'application/json' })
      return response.end('{"error":{"code":"bad_request","message":"scripted failure"}}')
    }
    const usage = { prompt_tokens: Math.ceil(raw.length / 4), completion_tokens: Math.ceil(text.length / 4) }
    if (!body.stream) {
      response.setHeader('Content-Type', 'application/json')
      return response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage }))
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = (data) => response.write(`data: ${JSON.stringify(data)}\n\n`)
    const wait = /slowly/i.test(question) ? 60 : 8
    for (const piece of text.match(/[\s\S]{1,12}/g) ?? []) {
      if (response.destroyed) return
      send({ choices: [{ delta: { content: piece } }] })
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
    send({ choices: [{ delta: {}, finish_reason: 'stop' }] })
    send({ choices: [], usage })
    response.end('data: [DONE]\n\n')
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ requests, close: () => server.closeAllConnections() || server.close() })))
}
