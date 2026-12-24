/** Which package suits whom. */
import { isEdge } from '@/lib/device'
import { productOf, type Download, type PublicSite } from '../site/api'

export type Offer = {
  windows?: Download
  /** For the browser in use, or for Chrome. */
  extension?: Download
  other?: Download
  store: string | null
}

export function offerOf(site: PublicSite, wanted: string | null): Offer {
  const files = site.products.flatMap(({ downloads }) => downloads)
  const find = (platform: Download['platform']) => files.find((file) => file.platform === platform)
  const [first, second] =
    (wanted ?? (isEdge() ? 'EDGE' : 'CHROME')) === 'EDGE'
      ? (['EDGE', 'CHROME'] as const)
      : (['CHROME', 'EDGE'] as const)
  const extension = find(first) ?? find(second)
  const other = find(second)
  const store = productOf(site, 'EXTENSION')?.store_url ?? ''
  return {
    windows: find('WINDOWS'),
    extension,
    other: other === extension ? undefined : other,
    store: /^https:\/\//.test(store) ? store : null,
  }
}

export const BROWSERS: Record<Download['platform'], string> = { WINDOWS: 'Windows', CHROME: 'Chrome', EDGE: 'Edge' }
