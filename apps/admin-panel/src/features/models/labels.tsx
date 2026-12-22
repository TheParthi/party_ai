import { StatusBadge } from '@/components/ui/status-badge'
import { formatMoney, formatNumber } from '@/lib/format'
import type { Model } from './api'

export function AvailabilityBadge({ model }: { model: Model }) {
  if (model.availability === 'AVAILABLE') return <StatusBadge tone="success">Confirmed</StatusBadge>
  if (model.availability === 'UNAVAILABLE') return <StatusBadge tone="danger">Not offered</StatusBadge>
  return <StatusBadge tone="pending">Not checked</StatusBadge>
}

/** "₹8.50 in, ₹34.00 out" for a million tokens, or null when no price is known. */
export function priceText(model: Model) {
  const { input_price_per_million: input, output_price_per_million: output, price_currency: currency } = model
  if (input === null || output === null || currency === null) return null
  return `${formatMoney(input, currency)} in, ${formatMoney(output, currency)} out`
}

export const tokensText = (value: number | null) => (value === null ? 'Not known' : `${formatNumber(value)} tokens`)

export function capabilitiesOf(model: Model) {
  return [
    model.supports_text_input && 'Reads text',
    model.supports_text_output && 'Writes text',
    model.supports_image_input && 'Reads images',
    model.supports_streaming && 'Streams answers',
  ].filter((value) => value !== false)
}
