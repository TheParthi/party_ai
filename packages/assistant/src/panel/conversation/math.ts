/** Finds formulas in an answer. Models write them as $x$, $$x$$, \(x\) or \[x\]; prices also contain dollar signs. */

const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`)/

/** As in Pandoc: no space inside the dollar signs, and no digit after them. */
const FORMULA = /\$\$[\s\S]+?\$\$|(?<![\\$])\$(?![\s$])(?:\\.|[^$\\\n])*?(?<!\s)\$(?!\d)|(?<!\\)\$/g

/** The same Markdown with every formula in dollar signs and every other dollar sign escaped, or null without formulas. */
export function withFormulas(markdown: string): string | null {
  if (!/\$|\\\(|\\\[/.test(markdown)) return null
  let found = false
  const parts = markdown.split(CODE).map((part, index) => {
    if (index % 2) return part
    return part
      .replace(/\\\[([\s\S]+?)\\\]/g, (_all, formula: string) => `$$${formula}$$`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_all, formula: string) => `$${formula.trim()}$`)
      .replace(FORMULA, (match) => {
        if (match === '$') return '\\$'
        found = true
        return match
      })
      .replace(/^([ \t]*)\$\$([\s\S]+?)\$\$[ \t]*$/gm, (_all, indent: string, formula: string) => {
        const lines = formula.split('\n').filter((line) => line.trim())
        return ['$$', ...lines, '$$'].map((line) => indent + line.trim()).join('\n')
      })
  })
  return found ? parts.join('') : null
}
