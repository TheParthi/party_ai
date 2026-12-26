/** Draws formulas. A file of its own, because most answers have none and the fonts and rules for them are large. */
import type { ComponentProps } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'

type Props = ComponentProps<typeof ReactMarkdown>
type Plugin = NonNullable<Props['rehypePlugins']>[number]

/**
 * A formula longer than this or one that defines commands is shown as written: a formula comes from the model, and through
 * it from any web page, and KaTeX could take seconds and megabytes on it (`maxExpand` counts expansions, not their size).
 * The same limits are in apps/extension/src/content/formulas.ts for the answers on a page.
 */
const LONGEST = 2000
const DEFINES = /\\(def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand)\b/
type Node = { type: string; value?: string; children?: Node[] }

function asWritten(node: Node) {
  node.children?.forEach((child, index) => {
    if ((child.type === 'inlineMath' || child.type === 'math') && child.value !== undefined && (child.value.length > LONGEST || DEFINES.test(child.value))) {
      const text: Node = { type: 'text', value: child.value }
      node.children![index] = child.type === 'math' ? { type: 'paragraph', children: [text] } : text
    } else {
      asWritten(child)
    }
  })
}
/** Runs after remark-math has found the formulas and before anything draws them. */
const limits: Plugin = () => asWritten

/** `trust` stays off: a formula must not be able to load a picture or carry a link. */
const katex: Plugin = [rehypeKatex, { trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20, errorColor: 'currentColor' }]

export default function MathBlock({ remarkPlugins, rehypePlugins, ...props }: Props) {
  return (
    <ReactMarkdown {...props} remarkPlugins={[...(remarkPlugins ?? []), remarkMath, limits]} rehypePlugins={[katex, ...(rehypePlugins ?? [])]} />
  )
}
