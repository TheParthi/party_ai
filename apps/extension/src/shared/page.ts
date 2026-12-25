/**
 * The readable text of a page, taken only when the user presses "Use this page".
 *
 * Both functions run inside the page through `chrome.scripting`, so they must not use anything from outside their own
 * body. They read; they never change the page.
 */
import type { PageText } from '@/platform'

/** Chrome shows a PDF with a program of its own, which keeps the selection to itself. Its right-click menu still tells the text. */
export const NO_TEXT_IN_PDF =
  'Chrome does not let extensions read text that is selected in a PDF. Right-click the selected text and choose Party, or capture the question as a picture.'

export function pageTextInPage(limit: number): PageText {
  const SKIP_TAGS = 'script,style,noscript,template,svg,canvas,iframe,object,nav,footer,aside,button,select,textarea,input,dialog,menu'
  const SKIP_ROLES = '[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=search],[role=dialog],[role=alert],[role=menu],[aria-hidden=true],[hidden]'
  const SKIP_NAMES = /(^|[-_ ])(cookies?|consent|breadcrumbs?|newsletter|share|social|advert|ads?|sponsor(ed)?|promo|related|recommend(ed|ations)?|comments|pagination|skip-link|toolbar)([-_ ]|$)/i
  const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|H[1-6]|UL|OL|LI|DL|DT|DD|PRE|BLOCKQUOTE|TABLE|TR|FIGURE|FIGCAPTION|DETAILS|SUMMARY|HR|ADDRESS|BODY)$/
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

  const isSkipped = (element: Element, isRoot: boolean) => {
    if (isRoot) return false
    if (element.matches(SKIP_TAGS) || element.matches(SKIP_ROLES)) return true
    // The header of an article holds its title; the header of a site holds a menu.
    if (element.tagName === 'HEADER' && !element.closest('article, main, [role=main]')) return true
    const named = `${element.id} ${element.getAttribute('class') ?? ''}`
    if (SKIP_NAMES.test(named) && !element.querySelector('h1')) return true
    return typeof element.checkVisibility === 'function' && !element.checkVisibility({ visibilityProperty: true })
  }
  /** A menu is mostly links. A paragraph with links is not. */
  const isMenu = (element: Element) => {
    if (!/^(UL|OL|DIV|SECTION|TABLE)$/.test(element.tagName)) return false
    const links = [...element.querySelectorAll('a')]
    if (links.length < 4) return false
    const all = tidy(element.textContent).length
    const linked = links.reduce((sum, link) => sum + tidy(link.textContent).length, 0)
    return linked > all * 0.8 && linked / links.length < 40
  }

  const blocks: string[] = []
  const seen = new Set<string>()
  let inline = ''
  let prefix = ''
  const flush = () => {
    const text = tidy(inline)
    inline = ''
    if (!text) return
    const block = prefix + text
    prefix = ''
    // The same teaser or label often appears more than once. Short lines may repeat with good reason.
    if (text.length > 30) {
      if (seen.has(text)) return
      seen.add(text)
    }
    blocks.push(block)
  }
  const walk = (node: Node, isRoot = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      inline += node.nodeValue ?? ''
      return
    }
    if (!(node instanceof Element) || isSkipped(node, isRoot) || (!isRoot && isMenu(node))) return
    const tag = node.tagName
    if (tag === 'BR') {
      inline += ' '
      return
    }
    if (!BLOCK.test(tag)) {
      for (const child of (node.shadowRoot ?? node).childNodes) walk(child)
      return
    }
    flush()
    if (tag === 'PRE') {
      const code = (node.textContent ?? '').replace(/\s+$/, '')
      if (code.trim()) blocks.push(`\`\`\`\n${code}\n\`\`\``)
      return
    }
    if (tag === 'TR') {
      const cells = [...node.children].map((cell) => tidy(cell.textContent))
      if (cells.some(Boolean)) blocks.push(`| ${cells.join(' | ')} |`)
      return
    }
    if (/^H[1-6]$/.test(tag)) prefix = `${'#'.repeat(Number(tag[1]))} `
    else if (tag === 'LI') prefix = '- '
    else if (tag === 'BLOCKQUOTE') prefix = '> '
    for (const child of (node.shadowRoot ?? node).childNodes) walk(child)
    flush()
    prefix = ''
  }

  const candidates = [...document.querySelectorAll('main, article, [role=main]')].filter((element) => !element.closest('aside, footer'))
  const longest = candidates.sort((a, b) => b.textContent.length - a.textContent.length)[0]
  const whole = document.body?.textContent.length ?? 0
  // A page may use <article> for small teasers only.
  walk(longest && longest.textContent.length > Math.min(500, whole / 4) ? longest : document.body, true)
  flush()

  let text = ''
  let total = 0
  let full = false
  for (const block of blocks) {
    // Items of one list and rows of one table stay together.
    const gap = total === 0 ? '' : /^(- |\| )/.test(block) && /(^|\n)(- |\| )[^\n]*$/.test(text) ? '\n' : '\n\n'
    total += gap.length + block.length
    if (full) continue
    if (text.length + gap.length + block.length <= limit) text += gap + block
    else {
      full = true
      // Never end in the middle of a word, unless there is nothing else.
      const part = (gap + block).slice(0, limit - text.length)
      const end = part.lastIndexOf(' ')
      text += end > 0 ? part.slice(0, end) : part
    }
  }
  return { text: text.trim(), title: document.title.slice(0, 500), url: location.href.slice(0, 2_000), total }
}

export type PageSelection = {
  text: string
  title: string
  url: string
  /** The paragraphs around the selection, so that a word or a sentence can be understood. */
  surrounding: string
}

export function selectionInPage(): PageSelection {
  const MAX_AROUND = 1_500
  const page = { title: document.title.slice(0, 500), url: location.href.slice(0, 2_000) }
  const active = document.activeElement
  const selection = window.getSelection()
  const text = selection?.toString().trim() ?? ''
  if (!text && (active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && active.type !== 'password'))) {
    return { ...page, text: active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0).trim(), surrounding: '' }
  }
  if (!text || text.length > MAX_AROUND) return { ...page, text, surrounding: '' }

  const start = selection!.getRangeAt(0).commonAncestorContainer
  const element = start instanceof Element ? start : start.parentElement
  const block = element?.closest('p, li, td, th, pre, blockquote, dd, dt, figcaption, section, article, div')
  const read = (node: Element | null | undefined) => (node instanceof HTMLElement && node.matches('p, li, pre, blockquote, dd, dt, h1, h2, h3, h4, h5, h6') ? node.innerText : '') ?? ''
  const own = block instanceof HTMLElement ? (block.innerText ?? '') : ''
  const around = [read(block?.previousElementSibling), own, read(block?.nextElementSibling)].map((part) => part.trim()).filter(Boolean).join('\n\n')
  // Without anything new around it there is nothing worth sending.
  const isUseful = around.length <= MAX_AROUND * 2 && around.length > text.length + 20
  return { ...page, text, surrounding: isUseful ? around : '' }
}
