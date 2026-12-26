import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { splitBlocks } from '@/panel/conversation/blocks'
import Markdown from '@/panel/conversation/markdown'

const show = (text: string, live = false) => render(<Markdown text={text} live={live} />).container

it('never loads pictures or runs HTML', () => {
  const box = show('![A chart](https://evil.example/?q=secret)\n\n<img src="https://evil.example/x"><script>alert(1)</script>\n\n[![Badge](https://evil.example/b)](https://example.com)')
  expect(box.querySelector('img, script, iframe')).toBeNull()
  expect(screen.getByRole('link', { name: 'Picture: A chart' })).toHaveAttribute('href', 'https://evil.example/?q=secret')
  expect(screen.getByRole('link', { name: 'Picture: Badge' })).toHaveAttribute('href', 'https://example.com')
  expect(box).toHaveTextContent('<script>alert(1)</script>')
})

it('links only to web and mail addresses, in a new tab', () => {
  show('[a](javascript:alert(1)) [b](data:text/html,x) [c](chrome://settings) [d](/panel.html) [e](mailto:a@example.com) [f](https://example.com)')
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['e', 'f'])
  expect(screen.getByRole('link', { name: 'f' })).toHaveAttribute('target', '_blank')
  expect(screen.getByRole('link', { name: 'f' })).toHaveAttribute('rel', 'noopener noreferrer')
})

it('names the language of code and copies it exactly', async () => {
  const user = userEvent.setup()
  const box = show('```py\nprint("hi")\n```\n\n```unknownlang\nx\n```')
  expect(screen.getByText('Python')).toBeInTheDocument()
  expect(box.querySelector('.hljs-string')).toHaveTextContent('"hi"')
  expect(screen.getByText('unknownlang')).toBeInTheDocument()
  await user.click(screen.getAllByRole('button', { name: 'Copy the code' })[0]!)
  expect(await navigator.clipboard.readText()).toBe('print("hi")')
})

it('draws finished parts of a growing answer once', () => {
  const text = 'One.\n\n```js\nlet a = 1\n\nlet b = 2\n```\n\nTwo'
  const { container, rerender } = render(<Markdown text={text} live />)
  const first = container.querySelector('p')
  rerender(<Markdown text={`${text} more`} live />)
  expect(container.querySelector('p')).toBe(first)
  expect(container).toHaveTextContent('Two more')
})

it.each([
  ['One.\n\nTwo.', 2],
  ['```\na\n\nb\n```\n\nEnd', 2],
  ['````\n```\n\n```\n````', 1],
  ['1. One\n\n2. Two\n\n   more', 1],
  ['> One\n\n> Two', 1],
  ['See [it][1].\n\nText.\n\n[1]: https://example.com', 1],
  ['', 1],
])('cuts %j into %i parts without losing anything', (text, parts) => {
  const blocks = splitBlocks(text)
  expect(blocks).toHaveLength(parts)
  expect(blocks.join('\n')).toBe(text)
})

it('shows a formula that defines commands or is very long as written, and draws the others', async () => {
  const long = 'x + '.repeat(600) + 'x'
  const box = show(`Here $a^2$ and $\\def\\a{x}\\a$ and $${long}$.`)
  await vi.waitFor(() => expect(box.querySelectorAll('.katex')).toHaveLength(1))
  expect(box).toHaveTextContent('\\def\\a{x}\\a')
  expect(box).toHaveTextContent(long)
})
