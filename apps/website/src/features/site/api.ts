/** What everybody may see: prices, free limits and what can be downloaded. */
import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/lib/api'

export type PublicSite = Schema<'PublicSite'>
export type PublicProduct = Schema<'PublicProduct'>
export type Plan = Schema<'PlanOut'>
export type Product = Schema<'Product'>
export type Download = Schema<'DownloadOut'>

/** The extension first, as everywhere on the site. */
export const PRODUCTS: Record<Product, { name: string; inText: string; where: string; runs: string }> = {
  EXTENSION: {
    name: 'Browser extension',
    inText: 'browser extension',
    where: 'in the browser',
    runs: 'Chrome and Edge',
  },
  DESKTOP: { name: 'Windows app', inText: 'Windows app', where: 'in the Windows app', runs: 'Windows 10 and 11' },
}

export function useSite() {
  return useQuery({
    queryKey: ['site'],
    queryFn: ({ signal }) => api.get<PublicSite>('/public/site', { signal }),
    staleTime: 60_000,
    meta: { isPublic: true },
  })
}

export const productOf = (site: PublicSite | undefined, product: Product) =>
  site?.products.find((one) => one.product === product)
