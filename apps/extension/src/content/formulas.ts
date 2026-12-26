/**
 * Draws the formulas of an answer. A file of its own, brought into a page only for an answer that has one, because it is
 * larger than the rest. The formulas are MathML, which Chrome draws by itself, so the page needs no fonts for them. Chrome
 * draws MathML Core only, so what KaTeX writes beyond it (styled letters, boxes and strokes, the columns of a table) is
 * turned into Unicode letters and styles here.
 */
import { renderToString } from 'katex'
import { mathFromMarkdown } from 'mdast-util-math'
import { math } from 'micromark-extension-math'

export type Formulas = typeof formulas

/** Commands that define others. With them a short formula writes megabytes: `maxExpand` counts expansions, not their size. */
const DEFINES = /\\(def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand)\b/

const formulas = {
  /** How they are found in Markdown, see shared/math.ts for the other ways that models write them. */
  syntax: math(),
  tree: mathFromMarkdown(),
  /**
   * A formula longer than `source`, one that defines commands, or one whose markup comes out longer than `markup` is shown
   * as written: a formula comes from the model, and through it from any web page, and KaTeX could take seconds on it. The
   * same limits are in packages/assistant/src/panel/conversation/math-block.tsx for the panel.
   */
  limits: { source: 2000, markup: 200_000 },
  draw(formula: string, displayMode: boolean): Node {
    if (formula.length > formulas.limits.source || DEFINES.test(formula)) return asWritten(formula)
    try {
      // `trust` stays off: a formula must not be able to load a picture or carry a link. What is parsed here was written by KaTeX.
      const made = renderToString(formula, { displayMode, output: 'mathml', trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20, throwOnError: true })
      if (made.length > formulas.limits.markup) return asWritten(formula)
      const drawn = new DOMParser().parseFromString(made, 'text/html').body.firstElementChild
      if (!drawn) return asWritten(formula)
      forChrome(drawn)
      addSpaces(drawn)
      return drawn
    } catch {
      // KaTeX throws for what it cannot read, and for a few things it reads but cannot build.
      return asWritten(formula)
    }
  },
}

/** The formula as the model wrote it, for one that is not drawn. */
function asWritten(formula: string): Node {
  const text = document.createElement('span')
  text.style.whiteSpace = 'pre-wrap'
  text.textContent = formula
  return text
}

function addStyle(element: Element, style: string) {
  if (style) element.setAttribute('style', [element.getAttribute('style'), style].filter(Boolean).join('; '))
}

/** Where the mathematical letters of Unicode start for each `mathvariant`: capital, small, digit (0 when there are none) and Greek. */
const LETTERS: Record<string, [upper: number, lower: number, digit: number, greek?: number]> = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce, 0x1d6a8],
  italic: [0x1d434, 0x1d44e, 0, 0x1d6e2],
  'bold-italic': [0x1d468, 0x1d482, 0, 0x1d71c],
  script: [0x1d49c, 0x1d4b6, 0],
  'bold-script': [0x1d4d0, 0x1d4ea, 0],
  fraktur: [0x1d504, 0x1d51e, 0],
  'double-struck': [0x1d538, 0x1d552, 0x1d7d8],
  'bold-fraktur': [0x1d56c, 0x1d586, 0],
  'sans-serif': [0x1d5a0, 0x1d5ba, 0x1d7e2],
  'bold-sans-serif': [0x1d5d4, 0x1d5ee, 0x1d7ec, 0x1d756],
  'sans-serif-italic': [0x1d608, 0x1d622, 0],
  'sans-serif-bold-italic': [0x1d63c, 0x1d656, 0, 0x1d790],
  monospace: [0x1d670, 0x1d68a, 0x1d7f6],
}
/** The Greek letters in the order of those blocks. */
const GREEK = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ'
/** Letters that Unicode had before those blocks, which leave a hole for them. */
const OLDER: Record<string, Record<string, string>> = {
  italic: { h: 'ℎ' },
  script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
  'double-struck': { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
}

/** The mathematical letter for a letter under a `mathvariant`, which Chrome honours only as "normal". */
function letter(char: string, variant: string): string {
  const starts = LETTERS[variant]
  if (!starts) return char
  const older = OLDER[variant]?.[char]
  if (older) return older
  const [upper, lower, digit, greek] = starts
  const code = char.codePointAt(0)!
  if (code >= 0x41 && code <= 0x5a) return String.fromCodePoint(upper + code - 0x41)
  if (code >= 0x61 && code <= 0x7a) return String.fromCodePoint(lower + code - 0x61)
  if (code >= 0x30 && code <= 0x39 && digit) return String.fromCodePoint(digit + code - 0x30)
  const at = greek ? GREEK.indexOf(char) : -1
  return at < 0 ? char : String.fromCodePoint(greek! + at)
}

/** For text and signs the same is done with styles. */
function textStyle(variant: string): string {
  const styles: string[] = []
  if (variant.includes('bold')) styles.push('font-weight: bold')
  if (variant.includes('italic')) styles.push('font-style: italic')
  if (variant.includes('sans-serif')) styles.push('font-family: sans-serif')
  if (variant === 'monospace') styles.push('font-family: monospace')
  return styles.join('; ')
}

/** The line stands across the direction: towards the bottom right it runs from the bottom left to the top right. */
const stroke = (direction: string) =>
  `linear-gradient(${direction}, transparent calc(50% - .04em), currentColor calc(50% - .04em) calc(50% + .04em), transparent calc(50% + .04em))`

/** A box or a stroke by styles, in place of `menclose`, which Chrome does not know. */
function enclosure(notation: string): string {
  const line = '.06em solid currentColor'
  const styles: string[] = []
  const strokes: string[] = []
  for (const kind of notation.split(/\s+/)) {
    if (kind === 'box') styles.push(`border: ${line}`, 'padding: .15em .3em')
    else if (/^(top|bottom|left|right)$/.test(kind)) styles.push(`border-${kind}: ${line}`)
    else if (kind === 'horizontalstrike') strokes.push(stroke('to bottom'))
    else if (kind === 'updiagonalstrike') strokes.push(stroke('to bottom right'))
    else if (kind === 'downdiagonalstrike') strokes.push(stroke('to top right'))
  }
  if (strokes.length) styles.push(`background: ${strokes.join(', ')}`)
  return styles.join('; ')
}

/** The columns of a table: Chrome takes their alignment, spacing and lines from each cell, not from the table. */
function alignColumns(table: Element) {
  const values = (name: string) => table.getAttribute(name)?.split(/\s+/)
  const aligns = values('columnalign')
  const gaps = values('columnspacing')?.map((gap) => `${parseFloat(gap) / 2}em`)
  const columnLines = values('columnlines')
  const rowLines = values('rowlines')
  // A list shorter than the columns goes on with its last value.
  const at = (list: string[] | undefined, index: number) => list && (list[index] ?? list[list.length - 1])
  for (const [r, row] of [...table.children].entries()) {
    const cells = [...row.children]
    for (const [c, cell] of cells.entries()) {
      const styles: string[] = []
      const align = at(aligns, c)
      // The content of a cell is a block, and only this form of the value moves a block in Chrome.
      if (align) styles.push(`text-align: -webkit-${align}`)
      if (gaps) styles.push(`padding-left: ${c ? at(gaps, c - 1) : 0}`, `padding-right: ${c < cells.length - 1 ? at(gaps, c) : 0}`)
      const left = c ? at(columnLines, c - 1) : undefined
      if (left && left !== 'none') styles.push(`border-left: .06em ${left} currentColor`)
      const top = r ? at(rowLines, r - 1) : undefined
      if (top && top !== 'none') styles.push(`border-top: .06em ${top} currentColor`)
      addStyle(cell, styles.join('; '))
    }
  }
}

/** Turns what KaTeX writes beyond MathML Core into what Chrome draws. */
function forChrome(formula: Element) {
  for (const styled of formula.querySelectorAll('[mathvariant]')) {
    const variant = styled.getAttribute('mathvariant')!
    // The one value that Chrome honours, for an upright letter.
    if (variant === 'normal' && styled.localName === 'mi') continue
    styled.removeAttribute('mathvariant')
    if (styled.localName === 'mi' || styled.localName === 'mn') styled.textContent = [...styled.textContent].map((char) => letter(char, variant)).join('')
    else addStyle(styled, textStyle(variant))
  }
  for (const enclosed of formula.querySelectorAll('menclose')) addStyle(enclosed, enclosure(enclosed.getAttribute('notation') ?? ''))
  for (const table of formula.querySelectorAll('mtable')) alignColumns(table)
}

/** What KaTeX puts after the name of a function. Nothing is drawn for it. */
const APPLIED = '\u2061'
/** Parents with a fixed number of children: the sign would be one too many, and Chrome would draw a plain row. */
const COUNTED = /^m(sub|sup|subsup|under|over|underover|frac|root)$/
/** Of those, the ones that put something at a name, as in log₂: then the whole of it is the name. */
const INDEXED = /^m(sub|sup|subsup|under|over|underover)$/
/** After these a plus or minus belongs to what follows, as in x = -1, and gets no space around it. */
const BEFORE_A_SIGN = '([{⟨⌊⌈,;:=≠<>≤≥≪≫≈≃≅≡∼≐∝∈∉∋⊂⊃⊆⊇→←↔⇒⇐⇔⟶⟹⟺↦⊥⊢⊨≺≻≼≽+−±∓×÷⋅∗∘∙∧∨∩∪⊕⊗⊖⊙'
const isSign = (element: Element | null, signs?: string): element is Element =>
  element?.localName === 'mo' && element.textContent !== '' && (!signs || signs.includes(element.textContent))

/** KaTeX sees to these spaces only in its own fonts: "n log n" in place of "nlogn", and "x = -1" in place of "x = - 1". */
function addSpaces(formula: Element) {
  for (const sign of formula.querySelectorAll('mo')) {
    const before = sign.previousElementSibling
    if (sign.textContent === APPLIED) {
      const row = sign.parentElement!
      if (COUNTED.test(row.localName)) {
        sign.remove()
      } else if (before) {
        // With an index, as in log₂, the name is the first part of something larger: a row of just name and sign at its front.
        const whole = row.parentElement
        const indexed = whole && INDEXED.test(whole.localName) && whole.firstElementChild === row && row.childElementCount === 2 && row.firstElementChild === before
        const name = indexed ? whole : before
        const after = name === before ? sign.nextElementSibling : name.nextElementSibling
        const left = name.previousElementSibling && !isSign(name.previousElementSibling) ? '.17em' : '0'
        const right = after && !isSign(after, '([{|') ? '.17em' : '0'
        addStyle(name, `margin: 0 ${right} 0 ${left}`)
      }
    } else if (isSign(sign, '−+±∓') && isSign(before, BEFORE_A_SIGN)) {
      sign.setAttribute('form', 'prefix')
    }
  }
}

Object.assign(globalThis, { quickassistFormulas: formulas })
