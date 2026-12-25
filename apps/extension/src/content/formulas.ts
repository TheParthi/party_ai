/**
 * Draws the formulas of an answer. A file of its own, brought into a page only for an answer that has one, because it is
 * larger than the rest. The formulas are MathML, which Chrome draws by itself, so the page needs no fonts for them.
 */
import { renderToString } from 'katex'
import { mathFromMarkdown } from 'mdast-util-math'
import { math } from 'micromark-extension-math'

export type Formulas = typeof formulas

const formulas = {
  /** How they are found in Markdown, see shared/math.ts for the other ways that models write them. */
  syntax: math(),
  tree: mathFromMarkdown(),
  draw(formula: string, displayMode: boolean): Node {
    // `trust` stays off: a formula must not be able to load a picture or carry a link. What is parsed here was written by KaTeX.
    const made = renderToString(formula, { displayMode, output: 'mathml', trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20, throwOnError: false, errorColor: 'currentColor' })
    const { body } = new DOMParser().parseFromString(made, 'text/html')
    addSpaces(body)
    return body.firstChild!
  },
}

/** What KaTeX puts after the name of a function. Nothing is drawn for it. */
const APPLIED = '\u2061'
const isSign = (element: Element | null, signs?: string) => element?.localName === 'mo' && (!signs || signs.includes(element.textContent))

/** KaTeX sees to these spaces only in its own fonts: "n log n" in place of "nlogn", and "x = -1" in place of "x = - 1". */
function addSpaces(formula: Element) {
  for (const sign of formula.querySelectorAll('mo')) {
    const before = sign.previousElementSibling
    if (sign.textContent === APPLIED && before) {
      // With an index, as in log₂, the name is the first part of something larger.
      const around = sign.parentElement!.parentElement!
      const name = /^m(sub|sup|under|over)/.test(around.localName) ? around : before
      const after = name === before ? sign.nextElementSibling : name.nextElementSibling
      const left = name.previousElementSibling && !isSign(name.previousElementSibling) ? '.17em' : '0'
      const right = after && !isSign(after, '([{|') ? '.17em' : '0'
      name.setAttribute('style', `margin: 0 ${right} 0 ${left}`)
    } else if (isSign(sign, '−+±∓') && isSign(before) && !isSign(before, ')]}|!')) {
      sign.setAttribute('form', 'prefix')
    }
  }
}

Object.assign(globalThis, { quickassistFormulas: formulas })
