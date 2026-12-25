import type { Formulas } from './formulas'
import { drawMarkdown } from './markdown'

const copy = (code: string) => Object.assign(document.createElement('button'), { textContent: 'Copy', value: code })
const draw = (text: string, formulas?: Formulas) => {
  const box = document.createElement('div')
  box.append(...drawMarkdown(text, { copy, formulas }))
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

it('writes the names of languages as people do, and lines up the columns of a table', () => {
  const heads = (text: string) => [...draw(text).querySelectorAll('.code-head')].map((head) => head.firstChild!.textContent)
  expect(heads('```java\nint a;\n```\n\n```c++\nint a;\n```\n\n```\nplain\n```\n\n```rust\nlet a;\n```')).toEqual(['Java', 'C++', 'Code', 'rust'])
  const cells = draw('| a | b | c |\n|---|---:|:---:|\n| 1 | 2 | 3 |').querySelectorAll('td')
  expect([...cells].map((cell) => cell.style.textAlign)).toEqual(['', 'right', 'center'])
})

describe('formulas', () => {
  const written = 'It takes $O(n \\log n)$ steps and costs $5 or $6.\n\n\\[ \\sqrt{x^2} = |x| \\]\n\nIn `a$b$` nothing happens.'
  const load = async () => {
    await import('./formulas')
    return (globalThis as { quickassistFormulas?: Formulas }).quickassistFormulas!
  }

  it('stay as they are written until the script that draws them is there', () => {
    expect(draw(written).querySelector('math')).toBeNull()
    expect(draw(written).textContent).toContain('$O(n \\log n)$')
  })

  it('are drawn as MathML, and prices and code are left alone', async () => {
    const box = draw(written, await load())
    expect(box.querySelectorAll('math')).toHaveLength(2)
    expect(box.querySelector('p math mi')!.textContent).toBe('O')
    expect(box.querySelector('.formula math')!.getAttribute('display')).toBe('block')
    expect(box.querySelector('.formula msqrt msup')).not.toBeNull()
    expect(box.textContent).toContain('costs $5 or $6.')
    expect(box.querySelector('code')!.textContent).toBe('a$b$')
  })

  it('have the spaces that KaTeX leaves to its fonts', async () => {
    const formulas = await load()
    const marked = (formula: string) => {
      const drawn = draw(`$${formula}$`, formulas)
      const names = [...drawn.querySelectorAll('[style]')].map((name) => `${name.localName} ${name.getAttribute('style')}`)
      return [...names, ...[...drawn.querySelectorAll('[form=prefix]')].map((sign) => `${sign.textContent} is a sign`)]
    }
    expect(marked('n \\log n')).toEqual(['mi margin: 0 .17em 0 .17em'])
    expect(marked('\\log(n)')).toEqual(['mi margin: 0 0 0 0'])
    expect(marked('n \\log_2 n')).toEqual(['msub margin: 0 .17em 0 .17em'])
    expect(marked('x = -1')).toEqual(['− is a sign'])
    expect(marked('(a) - 1')).toEqual([])
    expect(draw('$x\\,dx$', formulas).querySelector('mtext, mspace')).not.toBeNull()
  })

  it('cannot load or link to anything, and a wrong one shows what was written', async () => {
    const box = draw('$\\href{javascript:alert(1)}{a}$ and $\\includegraphics{https://evil.example/x.png}$ and $\\frac{1$ end', await load())
    expect(box.querySelector('a, img, [href], [src]')).toBeNull()
    expect(box.textContent).toContain('\\frac{1')
  })
})
