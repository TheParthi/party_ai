import { drawMarkdown } from './markdown'

const draw = (text: string) => {
  const box = document.createElement('div')
  box.append(...drawMarkdown(text, (code) => Object.assign(document.createElement('button'), { textContent: 'Copy', value: code })))
  return box
}

it('draws headings, lists, tables and programs with colours', () => {
  const box = draw('# Title\n\n1. **one**\n2. two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```python\ndef f():\n    return 1\n```')
  expect(box.querySelector('h3')!.textContent).toBe('Title')
  expect(box.querySelectorAll('ol > li')).toHaveLength(2)
  expect(box.querySelectorAll('th, td')).toHaveLength(4)
  expect(box.querySelector('pre')!.textContent).toBe('def f():\n    return 1')
  expect(box.querySelector('.hljs-keyword')!.textContent).toBe('def')
  expect(box.querySelector('button')!.value).toBe('def f():\n    return 1')
})

it('never makes HTML, scripts, pictures or unusual links of what a model wrote', () => {
  const box = draw('<img src=x onerror=alert(1)>\n\nA <b>tag</b> ![p](https://evil.example/x.png) [bad](javascript:alert(1)) [data](data:text/html,x) [good](https://example.com)')
  expect(box.querySelector('img, script, b')).toBeNull()
  expect(box.textContent).toContain('<img src=x onerror=alert(1)>')
  const links = [...box.querySelectorAll('a')]
  expect(links.map(({ href }) => href)).toEqual(['https://example.com/'])
  expect(links[0]!.rel).toBe('noopener noreferrer')
})
