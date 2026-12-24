/** Who runs Party. Nothing is entered at first, and then the pages say so: no placeholder looks like an answer. */
import { Notice } from '@quickassist/ui/states'
import type { PublicSite } from '../site/api'

type OwnerProps = { site: Pick<PublicSite, 'business_name' | 'business_address'> }

export function Owner({ site: { business_name: name, business_address: address } }: OwnerProps) {
  const missing = [!name && 'name', !address && 'postal address'].filter(Boolean).join(' and the ')
  return (
    <>
      {(name || address) && (
        <address className="whitespace-pre-line not-italic wrap-anywhere">
          {name && <strong className="font-semibold">{name}</strong>}
          {name && address && '\n'}
          {address}
        </address>
      )}
      {missing && (
        <Notice tone="warning">
          The {missing} of who runs Party {missing.includes('and') ? 'have' : 'has'} not been entered here yet.
        </Notice>
      )}
    </>
  )
}

/** "Asha Rao Software", or words that fit in a sentence as long as there is no name. */
export const ownerOf = ({ business_name }: PublicSite) => business_name || 'the person who runs Party'
