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

/** The ways models write formulas, and a price that is none. */
export const FORMULAS = `The roots come from the **quadratic formula**:

$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$

Here $a = 1$ and \\(b = -3\\), and sorting needs $O(n \\log n)$ steps. A book about it costs $5.`

/** Formulas that need more than Chrome's own MathML, and two that must not stop the answer. */
export const HARD_FORMULAS = `For $x \\in \\mathbb{R}^n$ with $v_{\\max}$ and $\\cancel{abc} + \\mathbf{b}$:

$$\\begin{aligned} a &= b + c \\\\ long + d &= e \\end{aligned}$$

$$f(x) = \\begin{cases} 1 & x > 0 \\\\ -100 & \\text{otherwise} \\end{cases}$$

$$\\boxed{x = 2^{\\log n}}$$

Not drawn: $\\begin{array}{{c}}1\\end{array}$ and $\\def\\a{x}\\a$. That was the last line.`

const PROGRAMS = {
  Java: 'class Solution {\n  static int twice(int x) {\n    return x * 2;\n  }\n}',
  Python: 'def twice(x):\n    return x * 2',
  C: 'int twice(int x) {\n  return x * 2;\n}',
  'C++': '#include <vector>\nint twice(int x) {\n  return x * 2;\n}',
  JavaScript: 'const twice = (x) => x * 2',
  TypeScript: 'const twice = (x: number): number => x * 2',
  SQL: 'SELECT value * 2 AS twice\nFROM numbers;',
  Go: 'package main\n\nfunc twice(x int) int {\n\treturn x * 2\n}',
}
const program = (language, code = PROGRAMS[language]) => `## Code\n\n\`\`\`${language.toLowerCase()}\n${code}\n\`\`\`\n\nDoubling takes constant time.`

/** The latest message decides the answer, so tests stay readable. */
function reply(text) {
  if (/^Read this résumé/.test(text)) return 'FIELD: Backend development with Java\nBACKGROUND:\n- Built a payments service'
  if (/broken program/i.test(text)) return program('Python', 'def twice(x:\n    return x *')
  const language = text.match(/^Solve this problem in (.+)\.$/m)?.[1]
  if (language) return program(language)
  if (/closure/i.test(text)) return LONG
  if (/hard formulas/i.test(text)) return HARD_FORMULAS
  if (/quadratic/i.test(text)) return FORMULAS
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
