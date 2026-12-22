import { formatAgo, formatMoney, formatWait, humanize } from './format'

test('money keeps enough decimals to be true', () => {
  expect(formatMoney('123456.5')).toBe('₹1,23,456.50')
  expect(formatMoney('0')).toBe('₹0.00')
  expect(formatMoney('0.0421')).toBe('₹0.0421')
  expect(formatMoney('0.00031')).toBe('₹0.00031')
})

test('times and names read as words', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  expect(formatAgo('2026-12-20T11:59:30Z', now)).toBe('just now')
  expect(formatAgo('2026-12-20T09:00:00Z', now)).toBe('3 hours ago')
  expect(formatWait(61)).toBe('2 minutes')
  expect(humanize('QUOTA_EXHAUSTED')).toBe('Quota exhausted')
})
