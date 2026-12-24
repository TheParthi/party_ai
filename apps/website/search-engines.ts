/**
 * What search engines and the previews of shared links read. Previews do not run the app, so all of it is written when
 * the website is built, and only WEBSITE_URL can say where the website will stand.
 */
import type { HtmlTagDescriptor, Plugin } from 'vite'

/** The pages that mean something to a stranger. */
export const LISTED = [
  ...['/', '/pricing', '/download', '/help', '/about', '/contact', '/terms', '/privacy', '/refunds'],
  ...['/signup', '/signin'],
]

/** The public address, or nothing as long as the website stands on somebody's own computer. */
export function publicAddress(given = '') {
  const url = URL.canParse(given) ? new URL(given) : undefined
  if (url?.protocol !== 'https:' || /^(localhost|127\.|\[)/.test(url.hostname)) return ''
  return url.origin
}

export const robots = (address: string) =>
  address
    ? `User-agent: *\nDisallow: /account\nDisallow: /api/\n\nSitemap: ${address}/sitemap.xml\n`
    : '# Built without a public address in WEBSITE_URL, so search engines are asked to stay away.\nUser-agent: *\nDisallow: /\n'

export const sitemap = (address: string) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...LISTED.map((path) => `  <url><loc>${address}${path}</loc></url>`),
    '</urlset>\n',
  ].join('\n')

/**
 * The card that chats and social networks show for a link. They want whole addresses. One file of HTML answers for every
 * page, so nothing in it says which page it is: whoever shares the prices would share the first page.
 */
export function preview(address: string, html: string): HtmlTagDescriptor[] {
  const description = /<meta\s+name="description"\s+content="([^"]+)"/.exec(html)![1]!
  const card = {
    'og:type': 'website',
    'og:site_name': 'Party',
    'og:title': 'What is Party?',
    'og:description': description,
    'og:image': `${address}/preview.png`,
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': 'The question "What is Party?", selected, with its answer below.',
  }
  return [
    ...Object.entries(card).map(([property, content]) => ({ tag: 'meta', attrs: { property, content } })),
    { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
  ].map((tag) => ({ ...tag, injectTo: 'head' }))
}

export function searchEngines(): Plugin {
  const address = publicAddress(process.env.WEBSITE_URL)
  return {
    name: 'search-engines',
    apply: 'build',
    // Each page names its own address as soon as it runs (use-page.ts).
    config: () => ({ define: { 'import.meta.env.PUBLIC_ADDRESS': JSON.stringify(address) } }),
    transformIndexHtml: (html) => (address ? preview(address, html) : []),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots(address) })
      if (address) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(address) })
    },
  }
}
