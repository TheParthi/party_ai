import { pageTextInPage, selectionInPage } from './page'
import { suggest } from '@/shared/text-actions'

const page = (html: string) => (document.body.innerHTML = html)
const read = (limit = 10_000) => pageTextInPage(limit)

const ARTICLE = `
  <header><a href="/">Home</a> Site name</header>
  <nav>Products Pricing Login</nav>
  <main>
    <h1>Closures</h1>
    <p>A closure keeps the <a href="/v">variables</a> of its
       function.</p>
    <ul class="links"><li><a href="1">One</a></li><li><a href="2">Two</a></li><li><a href="3">Three</a></li><li><a href="4">Four</a></li></ul>
    <h2>Example</h2>
    <pre>function a() {
  return 1
}</pre>
    <ul><li>First point</li><li>Second point</li></ul>
    <table><tr><th>Call</th><th>Result</th></tr><tr><td>one</td><td>1</td></tr></table>
    <p>This teaser about the course is repeated on the page.</p>
    <p>This teaser about the course is repeated on the page.</p>
    <div class="cookie-banner">We use cookies</div>
    <aside>Related courses</aside>
    <form><input value="typed secret"><textarea>half a letter</textarea></form>
    <script>var tracking = 1</script>
    <p hidden>Not visible</p>
  </main>
  <footer>Copyright</footer>`

it('keeps the content with its structure and leaves out everything around it', () => {
  page(ARTICLE)
  expect(read().text).toBe(
    [
      '# Closures',
      'A closure keeps the variables of its function.',
      '## Example',
      '```\nfunction a() {\n  return 1\n}\n```',
      '- First point\n- Second point\n| Call | Result |\n| one | 1 |',
      'This teaser about the course is repeated on the page.',
    ].join('\n\n'),
  )
})

it('does not change the page', () => {
  page(ARTICLE)
  const before = document.body.innerHTML
  read()
  expect(document.body.innerHTML).toBe(before)
})

it('stops at the limit between words and says how long the page is', () => {
  page(`<main>${'<p>word word word word word word word word word word</p>'.replace(/word/g, 'word').repeat(1)}<p>${'more '.repeat(300)}</p></main>`)
  const found = read(100)
  expect(found.text.length).toBeLessThanOrEqual(100)
  expect(found.text.endsWith('more')).toBe(true)
  expect(found.total).toBeGreaterThan(1_500)
})

it('reads a page without a marked main part', () => {
  page('<div><nav>Menu</nav><div>Just some text.<br>And more.</div></div><footer>Imprint</footer>')
  expect(read().text).toBe('Just some text. And more.')
})

it('gives the paragraphs around a short selection, and nothing for a password', () => {
  page('<p>Before it.</p><p id="own">The variable is captured by the function.</p><p>After it.</p><input type="password" value="hunter22">')
  // jsdom has no innerText.
  Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get(this: HTMLElement) { return this.textContent } })
  const words = document.getElementById('own')!.firstChild!
  const range = document.createRange()
  range.setStart(words, 4)
  range.setEnd(words, 12)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
  expect(selectionInPage()).toMatchObject({ text: 'variable', surrounding: 'Before it.\n\nThe variable is captured by the function.\n\nAfter it.' })
  window.getSelection()!.removeAllRanges()
  const input = document.querySelector('input')!
  input.focus()
  input.select()
  expect(selectionInPage().text).toBe('')
})

it.each([
  ['TypeError: x is not a function\n    at run (app.js:3:1)', 'EXPLAIN_ERROR'],
  ['error CS1002: ; expected', 'EXPLAIN_ERROR'],
  ['The error of the measurement was small.', 'EXPLAIN'],
  ['const total = items.reduce((a, b) => a + b)', 'EXPLAIN_TECHNICAL'],
  ['Dear Ms Rao,\nI am writing about the invoice', 'IMPROVE'],
  ['The river flows through three countries.', 'EXPLAIN'],
])('suggests a fitting action first for "%s"', (text, action) => {
  expect(suggest(text, 'SELECTION')[0]).toBe(action)
})
