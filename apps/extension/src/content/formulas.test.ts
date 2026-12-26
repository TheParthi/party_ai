import './formulas'
import type { Formulas } from './formulas'

const { quickassistFormulas: formulas } = globalThis as unknown as { quickassistFormulas: Formulas }
const draw = (formula: string) => formulas.draw(formula, false) as HTMLElement
/** What is drawn, without the source that stays in it for screen readers. */
const drawn = (formula: string) => {
  const made = draw(formula)
  made.querySelector('annotation')?.remove()
  return made
}
const { ...limits } = formulas.limits
afterEach(() => void Object.assign(formulas.limits, limits))

describe('a formula that is not drawn is shown as written', () => {
  const written = (formula: string) => {
    const made = draw(formula)
    expect(made.querySelector('math')).toBeNull()
    expect(made.textContent).toBe(formula)
  }

  it('when it defines commands, with which a short one becomes megabytes', () => {
    const ten = ' + #1'.repeat(10)
    written(`\\def\\a#1{${ten}}\\def\\b#1{${ten}}\\b{\\a{x}}`)
    written('\\newcommand{\\a}{x}\\a')
    // A command whose name only starts like one of those is no definition.
    expect(draw('a \\leq b, \\left( c \\right)').querySelector('math')).not.toBeNull()
  })

  it('when it or its markup is too long', () => {
    formulas.limits.source = 5
    written('x + y + z')
    Object.assign(formulas.limits, limits, { markup: 50 })
    written('x + y')
  })

  it('when KaTeX cannot read it or cannot build it', () => {
    written('\\begin{array}{{c}}1\\end{array}')
    written('\\text{días_restantes} = 3')
    written('\\frac{1}')
  })
})

describe('what Chrome does not draw by itself', () => {
  it('styled letters become letters of Unicode', () => {
    expect(drawn('\\mathbb{R}').textContent).toBe('ℝ')
    expect(drawn('\\mathbf{x}\\mathcal{L}\\mathfrak{g}\\boldsymbol{\\mu}\\mathbf{12}').textContent).toBe('𝐱ℒ𝔤𝝁𝟏𝟐')
    expect(drawn('\\mathbb{R}\\mathbf{x}').querySelector('[mathvariant]')).toBeNull()
    // The value that Chrome knows stays.
    expect(drawn('\\mathrm{d}').querySelector('mi')!.getAttribute('mathvariant')).toBe('normal')
    expect(drawn('\\textbf{bold}').querySelector('mtext')!.getAttribute('style')).toContain('font-weight: bold')
  })

  it('boxes, strokes and columns become styles', () => {
    expect(drawn('\\boxed{x}').querySelector('menclose')!.getAttribute('style')).toContain('border: ')
    expect(drawn('\\cancel{x}').querySelector('menclose')!.getAttribute('style')).toContain('to bottom right')
    const cells = drawn('\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}').querySelectorAll('mtd')
    expect([...cells].map((cell) => cell.getAttribute('style')!.match(/text-align: -webkit-(\w+)/)![1])).toEqual(['right', 'left', 'right', 'left'])
  })
})

describe('spaces', () => {
  const styles = (formula: string, name: string) => [...drawn(formula).querySelectorAll('mi')].find((mi) => mi.textContent === name)!.getAttribute('style')

  it('a name that is a whole index leaves the index two parts', () => {
    for (const formula of ['v_{\\max}', 'x^{\\max}', 'E_{\\operatorname{kin}}']) expect(drawn(formula).querySelector('msub, msup')!.childElementCount).toBe(2)
  })

  it('stand beside the name of a function, also in a power', () => {
    expect(styles('n \\log n', 'log')).toBe('margin: 0 .17em 0 .17em')
    const power = drawn('O(2^{\\log n})').querySelector('msup')!
    expect(power.getAttribute('style')).toBeNull()
    expect(power.querySelector('mi')!.getAttribute('style')).toBe('margin: 0 .17em 0 0')
    expect(drawn('n \\log_2 n').querySelector('msub')!.getAttribute('style')).toBe('margin: 0 .17em 0 .17em')
  })

  it('go from a sign that belongs to its number, and stay around one that joins two', () => {
    const prefixes = (formula: string) => drawn(formula).querySelectorAll('[form="prefix"]').length
    for (const formula of ['x = -1', 'f(-x)', 'a \\times -3', '(1, -2)']) expect(prefixes(formula), formula).toBe(1)
    for (const formula of ['1 + 2 + \\cdots + n', '\\lfloor n/2 \\rfloor + 1', '\\langle x \\rangle + 1', '\\lvert x \\rvert - 1', 'n! + 1']) expect(prefixes(formula), formula).toBe(0)
  })
})
