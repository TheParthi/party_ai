/**
 * Draws an answer. The text comes from a model, so it is treated as untrusted: HTML in it stays text, links go only
 * to web and mail addresses, and pictures are never loaded, because a picture's address can carry data away.
 */
import { createContext, lazy, memo, Suspense, useContext, useDeferredValue, useRef, type ComponentProps, type ReactElement } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { languageName, languages } from '@/shared/languages'
import { withFormulas } from '@/shared/math'
import { CopyButton } from './copy-button'
import { splitBlocks } from './blocks'

const MathBlock = lazy(() => import('./math-block'))

const safeUrl = (url: string) => (/^(https?:|mailto:)/i.test(url) ? url : '')

const InsideLink = createContext(false)

function Link({ href, children }: ComponentProps<'a'>) {
  if (!href) return <span>{children}</span>
  return (
    <a href={href} title={href} target="_blank" rel="noopener noreferrer">
      <InsideLink value={true}>{children}</InsideLink>
    </a>
  )
}

function Picture({ src, alt }: ComponentProps<'img'>) {
  const inside = useContext(InsideLink)
  const name = alt || 'no description'
  return inside || !src ? <span>Picture: {name}</span> : <Link href={src as string}>Picture: {name}</Link>
}

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const code = useRef<HTMLPreElement>(null)
  const { className = '' } = (children as ReactElement<{ className?: string }>).props
  const name = languageName(className.match(/language-(\S+)/)?.[1])
  return (
    <div className="rounded-control bg-sunken">
      <div className="flex items-center justify-between border-b py-0.5 pr-0.5 pl-3 text-xs text-muted">
        {name}
        <CopyButton label="Copy the code" text={() => (code.current?.textContent ?? '').replace(/\n$/, '')} />
      </div>
      <pre ref={code} tabIndex={0} aria-label={`${name}, scrolls sideways`}>
        {children}
      </pre>
    </div>
  )
}

const components: Components = {
  a: Link,
  img: Picture,
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
      <table>{children}</table>
    </div>
  ),
  // The panel's own title is the first heading.
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h5>{children}</h5>,
  h6: ({ children }) => <h5>{children}</h5>,
}

const remark = [remarkGfm]
const rehype: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [[rehypeHighlight, { languages }]]

const Block = memo(function Block({ text, colour }: { text: string; colour: boolean }) {
  const props = { remarkPlugins: remark, rehypePlugins: colour ? rehype : undefined, urlTransform: safeUrl, components }
  const plain = <ReactMarkdown {...props}>{text}</ReactMarkdown>
  // A formula that is still being written would show as an error.
  const formulas = colour ? withFormulas(text) : null
  if (!formulas) return plain
  return (
    <Suspense fallback={plain}>
      <MathBlock {...props}>{formulas}</MathBlock>
    </Suspense>
  )
})

/** While `live`, the last part is drawn again with every piece, and gets its colours and formulas once it is finished. */
export default function Markdown({ text, live }: { text: string; live: boolean }) {
  // Typing a question goes first when both want to draw.
  const blocks = splitBlocks(useDeferredValue(text))
  return (
    <div className="answer" data-live={live || undefined}>
      {blocks.map((block, index) => (
        <Block key={index} text={block} colour={!live || index < blocks.length - 1} />
      ))}
    </div>
  )
}
