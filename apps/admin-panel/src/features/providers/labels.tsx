import type { Schema } from '@quickassist/shared-types'
import { StatusBadge } from '@/components/ui/status-badge'
import type { Provider } from './api'

/** What went wrong and what to do about it. */
export const FAILURES: Record<Schema<'ErrorCategory'>, { label: string; advice: string }> = {
  INVALID_CREDENTIAL: {
    label: 'Key refused',
    advice: 'The provider does not accept this API key. Create a new one there and replace it here.',
  },
  UNAUTHORIZED: {
    label: 'Not permitted',
    advice: 'The key is valid but may not use this service. Check its permissions at the provider.',
  },
  RATE_LIMITED: { label: 'Too many requests', advice: 'The provider is limiting this key. Wait a minute and test again.' },
  QUOTA_EXHAUSTED: {
    label: 'Out of quota',
    advice: 'The account at the provider has no credit or quota left. Add some there.',
  },
  PROVIDER_UNAVAILABLE: { label: 'Provider is down', advice: 'The provider has a problem of its own. Test again later.' },
  NETWORK: { label: 'Not reachable', advice: 'The server could not reach the provider. Check the address and the network.' },
  TIMEOUT: { label: 'Too slow', advice: 'The provider did not answer in time. Test again.' },
  UNSUPPORTED_MODEL: { label: 'Model not found', advice: 'The provider does not offer this model to this key.' },
  INVALID_REQUEST: { label: 'Request refused', advice: 'The provider did not accept the request.' },
  CONTENT_BLOCKED: { label: 'Content blocked', advice: 'The provider declined to answer the content.' },
  UNKNOWN: { label: 'Unexpected answer', advice: 'The provider answered in a way this version does not understand.' },
}

export const CAPABILITY_LABELS: Record<Schema<'Capability'>, string> = {
  TEXT_INPUT: 'Reads text',
  TEXT_OUTPUT: 'Writes text',
  IMAGE_INPUT: 'Reads images',
  STREAMING: 'Streams answers',
}

/** Whether the assistant uses this provider now, and what is missing if it does not. */
export function ProviderState({ provider }: { provider: Provider }) {
  if (!provider.credential) return <StatusBadge tone="pending">Needs a key</StatusBadge>
  if (provider.connection_status === 'FAILING') {
    return <StatusBadge tone="danger">{provider.is_enabled ? 'On, but failing' : 'Failing'}</StatusBadge>
  }
  if (provider.is_enabled) return <StatusBadge tone="success">On</StatusBadge>
  if (provider.connection_status === 'UNTESTED') return <StatusBadge tone="pending">Needs a test</StatusBadge>
  return <StatusBadge tone="neutral">Off</StatusBadge>
}
