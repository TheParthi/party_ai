import { matchRoutes } from 'react-router'
import { LISTED, preview, publicAddress, robots, sitemap } from '../../search-engines'
import { NotFoundPage } from './route-error'
import { routes } from './routes'

const ADDRESS = 'https://party.example'
const HTML = '<meta name="viewport" content="x" /><meta\n name="description"\n content="Party answers." />'

test.each(['', 'nonsense', 'http://party.example', 'http://localhost:5200', 'https://localhost', 'https://127.0.0.1'])(
  'search engines stay away from %j',
  (given) => {
    expect(publicAddress(given)).toBe('')
    expect(robots(publicAddress(given))).toMatch(/^Disallow: \/$/m)
  },
)

test('at a public address they are shown every page for strangers, and no account', () => {
  expect(publicAddress(`${ADDRESS}/`)).toBe(ADDRESS)
  expect(robots(ADDRESS)).toContain(`Sitemap: ${ADDRESS}/sitemap.xml`)
  expect(robots(ADDRESS)).not.toMatch(/^Disallow: \/$/m)
  const listed = [...sitemap(ADDRESS).matchAll(/<loc>(.+?)<\/loc>/g)].map(([, address]) => new URL(address!).pathname)
  expect(listed).toEqual(LISTED)
  expect(listed.some((path) => path.startsWith('/account'))).toBe(false)
})

test.each(LISTED)('%s is a page', (path) => {
  const found = matchRoutes(routes, path)!.at(-1)!.route
  expect(found.Component).not.toBe(NotFoundPage)
  expect(found.lazy).toBeDefined()
})

test('a shared link gets a card with the words of the page and whole addresses', () => {
  const tags = preview(ADDRESS, HTML).map(({ attrs }) => attrs!)
  const card = Object.fromEntries(tags.map(({ property, name, content }) => [property ?? name, content]))
  expect(card).toMatchObject({
    'og:image': `${ADDRESS}/preview.png`,
    'og:description': 'Party answers.',
    'twitter:card': 'summary_large_image',
  })
  // The same HTML answers for every page.
  expect(JSON.stringify(preview(ADDRESS, HTML))).not.toMatch(/og:url|canonical/)
})
