/** Draws formulas. A file of its own, because most answers have none and the fonts and rules for them are large. */
import type { ComponentProps } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'

type Props = ComponentProps<typeof ReactMarkdown>
type Plugin = NonNullable<Props['rehypePlugins']>[number]

/** `trust` stays off: a formula must not be able to load a picture or carry a link. */
const katex: Plugin = [rehypeKatex, { trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20, errorColor: 'currentColor' }]

export default function MathBlock({ remarkPlugins, rehypePlugins, ...props }: Props) {
  return (
    <ReactMarkdown {...props} remarkPlugins={[...(remarkPlugins ?? []), remarkMath]} rehypePlugins={[katex, ...(rehypePlugins ?? [])]} />
  )
}
