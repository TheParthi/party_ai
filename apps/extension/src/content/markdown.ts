/**
 * Draws an answer inside a web page, without React and the styles of the panel. The text comes from a model, so it is
 * treated as untrusted: every part is made as an element or as text, never from HTML. Links go only to web and mail
 * addresses, and pictures are never loaded.
 */
import { createLowlight } from 'lowlight'
import type { Nodes, Parents } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { languageName, languages } from '@/shared/languages'
import { withFormulas } from '@/shared/math'
import type { Formulas } from './formulas'

const colours = createLowlight(languages)
type Coloured = ReturnType<typeof colours.highlight>['children'][number]

function element(tag: string, className = '', ...children: (Node | string)[]) {
  const made = document.createElement(tag)
  if (className) made.className = className
  made.append(...children)
  return made
}

function coloured(node: Coloured): Node | string {
  if (node.type === 'text') return node.value
  if (node.type !== 'element') return ''
  const names = node.properties.className
  return element('span', Array.isArray(names) ? names.join(' ') : '', ...node.children.map(coloured))
}

/** `copy` makes the button above a program. `formulas` is there once ./formulas.ts is in the page. */
type Tools = { copy: (code: string) => HTMLElement; formulas?: Formulas }
const all = (node: Parents, tools: Tools) => node.children.map((child) => draw(child, tools))

function draw(node: Nodes, tools: Tools): Node | string {
  switch (node.type) {
    case 'text':
    case 'html':
      return node.value
    case 'paragraph':
      return element('p', '', ...all(node, tools))
    case 'heading':
      return element(node.depth < 3 ? 'h3' : 'h4', '', ...all(node, tools))
    case 'strong':
      return element('strong', '', ...all(node, tools))
    case 'emphasis':
      return element('em', '', ...all(node, tools))
    case 'delete':
      return element('del', '', ...all(node, tools))
    case 'inlineCode':
      return element('code', '', node.value)
    case 'break':
      return element('br')
    case 'thematicBreak':
      return element('hr')
    case 'blockquote':
      return element('blockquote', '', ...all(node, tools))
    case 'list': {
      const list = element(node.ordered ? 'ol' : 'ul', '', ...all(node, tools))
      if (node.ordered && node.start && node.start !== 1) list.setAttribute('start', String(node.start))
      return list
    }
    case 'listItem':
      return element('li', '', ...(typeof node.checked === 'boolean' ? [node.checked ? '☑ ' : '☐ '] : []), ...all(node, tools))
    case 'link': {
      if (!/^(https?:|mailto:)/i.test(node.url)) return element('span', '', ...all(node, tools))
      const link = element('a', '', ...all(node, tools)) as HTMLAnchorElement
      link.href = link.title = node.url
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      return link
    }
    case 'image':
      return `Picture: ${node.alt || 'no description'}`
    case 'code': {
      const language = node.lang?.toLowerCase() ?? ''
      const content = colours.registered(language) ? colours.highlight(language, node.value).children.map(coloured) : [node.value]
      const pre = element('pre', '', element('code', '', ...content))
      pre.tabIndex = 0
      return element('div', 'code', element('div', 'code-head', languageName(node.lang), tools.copy(node.value)), pre)
    }
    case 'table': {
      const rows = node.children.map((row, index) => {
        const cells = row.children.map((cell, column) => {
          const made = element(index ? 'td' : 'th', '', ...all(cell, tools))
          made.style.textAlign = node.align?.[column] ?? ''
          return made
        })
        return element('tr', '', ...cells)
      })
      return element('div', 'table', element('table', '', ...rows))
    }
    case 'inlineMath':
      return tools.formulas!.draw(node.value, false)
    case 'math':
      return element('div', 'formula', tools.formulas!.draw(node.value, true))
    default:
      return 'children' in node ? element('span', '', ...all(node, tools)) : ''
  }
}

export function drawMarkdown(text: string, tools: Tools): (Node | string)[] {
  const { formulas } = tools
  const source = formulas ? withFormulas(text) : null
  const tree = fromMarkdown(source ?? text, {
    extensions: [gfm(), ...(source ? [formulas!.syntax] : [])],
    mdastExtensions: [gfmFromMarkdown(), ...(source ? [formulas!.tree] : [])],
  })
  return tree.children.map((node) => draw(node, tools))
}
