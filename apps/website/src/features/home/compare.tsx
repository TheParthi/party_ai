import { formatPrice } from '@quickassist/ui/lib/plans'
import { PRODUCTS, productOf, useSite, type PublicProduct } from '@/features/site/api'

const ROWS = [
  ['Works in', 'Chrome and Edge', 'Every program on Windows 10 and 11'],
  ['Answers selected text', 'On web pages', 'In any program'],
  ['Answers a picture', 'Of the page you see, or a part of it', 'Of the whole screen, or a part of it'],
  ['Listens to a call', 'In a tab of the browser', 'In any program, through the sound of the computer'],
  ['Shows the answer', 'Below the text, or in a panel at the side', 'Below the bar at the top of the screen'],
]

export function Compare() {
  const site = useSite().data
  const prices = [startsAt(productOf(site, 'EXTENSION')), startsAt(productOf(site, 'DESKTOP'))]
  const rows = [...ROWS, ['Price', ...prices]]
  return (
    <table className="mt-12 w-full border-collapse text-left max-md:block md:mt-16 md:table-fixed">
      <thead className="max-md:sr-only">
        <tr>
          <td className="w-1/4" />
          <th scope="col" className="pr-8 pb-5 type-figure">
            {PRODUCTS.EXTENSION.name}
          </th>
          <th scope="col" className="pb-5 type-figure">
            {PRODUCTS.DESKTOP.name}
          </th>
        </tr>
      </thead>
      <tbody className="max-md:block">
        {rows.map(([name, extension, desktop]) => (
          <tr key={name} className="border-t max-md:grid max-md:grid-cols-2 max-md:gap-x-5 max-md:py-4">
            <th scope="row" className="font-normal text-muted max-md:col-span-2 max-md:mb-1 md:py-4 md:pr-8">
              {name}
            </th>
            <Cell of="EXTENSION">{extension}</Cell>
            <Cell of="DESKTOP">{desktop}</Cell>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Cell({ of, children }: { of: 'EXTENSION' | 'DESKTOP'; children?: string }) {
  return (
    <td className="align-top md:py-4 md:pr-8 md:text-lg">
      {/* On a phone the names of the columns are out of sight, so each cell says whose it is. */}
      <span aria-hidden className="block text-sm font-semibold text-signal md:hidden">
        {of === 'EXTENSION' ? 'Extension' : 'Windows app'}
      </span>
      {children || <span aria-hidden>&nbsp;</span>}
    </td>
  )
}

function startsAt(product?: PublicProduct) {
  if (!product) return ''
  if (product.free_for_all) return 'Free for everybody at the moment'
  const paid = product.plans.filter((plan) => !plan.is_free)
  if (paid.length === 0) return 'Free'
  const least = paid.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a))
  const free = product.plans.some((plan) => plan.is_free)
  return `${free ? 'Free, then from' : 'From'} ${formatPrice(least.price)} for ${least.period_days} days`
}
