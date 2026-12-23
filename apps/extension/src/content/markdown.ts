/**
 * Draws an answer inside a web page, without React and the styles of the panel. The text comes from a model, so it is
 * treated as untrusted: every part is made as an element or as text, never from HTML. Links go only to web and mail
 * addresses, and pictures are never loaded.
 */
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import { createLowlight } from 'lowlight'
import type { Nodes, Parents } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

const colours = createLowlight({ bash, c, cpp, go, java, javascript, python, sql, typescript })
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

const all = (node: Parents, copy: Copy) => node.children.map((child) => draw(child, copy))
type Copy = (code: string) => HTMLElement

function draw(node: Nodes, copy: Copy): Node | string {
  switch (node.type) {
    case 'text':
    case 'html':
      return node.value
    case 'paragraph':
      return element('p', '', ...all(node, copy))
    case 'heading':
      return element(node.depth < 3 ? 'h3' : 'h4', '', ...all(node, copy))
    case 'strong':
      return element('strong', '', ...all(node, copy))
    case 'emphasis':
      return element('em', '', ...all(node, copy))
    case 'delete':
      return element('del', '', ...all(node, copy))
    case 'inlineCode':
      return element('code', '', node.value)
    case 'break':
      return element('br')
    case 'thematicBreak':
      return element('hr')
    case 'blockquote':
      return element('blockquote', '', ...all(node, copy))
    case 'list': {
      const list = element(node.ordered ? 'ol' : 'ul', '', ...all(node, copy))
      if (node.ordered && node.start && node.start !== 1) list.setAttribute('start', String(node.start))
      return list
    }
    case 'listItem':
      return element('li', '', ...(typeof node.checked === 'boolean' ? [node.checked ? '☑ ' : '☐ '] : []), ...all(node, copy))
    case 'link': {
      if (!/^(https?:|mailto:)/i.test(node.url)) return element('span', '', ...all(node, copy))
      const link = element('a', '', ...all(node, copy)) as HTMLAnchorElement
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
      return element('div', 'code', element('div', 'code-head', node.lang || 'Code', copy(node.value)), pre)
    }
    case 'table': {
      const rows = node.children.map((row, index) => element('tr', '', ...row.children.map((cell) => element(index ? 'td' : 'th', '', ...all(cell, copy)))))
      return element('div', 'table', element('table', '', ...rows))
    }
    default:
      return 'children' in node ? element('span', '', ...all(node, copy)) : ''
  }
}

/** `copy` makes the button above a program. */
export function drawMarkdown(text: string, copy: Copy): (Node | string)[] {
  const tree = fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
  return tree.children.map((node) => draw(node, copy))
}
