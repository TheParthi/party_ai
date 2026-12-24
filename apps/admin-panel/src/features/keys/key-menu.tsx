import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

type KeyMenuProps = {
  provider: { name: string }
  onChoose: (kind: 'key' | 'revoke') => void
}

export function KeyMenu({ provider, onChoose }: KeyMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="-my-2" aria-label={`Manage the key of ${provider.name}`}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onChoose('key')}>Replace key</DropdownMenuItem>
        <DropdownMenuItem tone="danger" onSelect={() => onChoose('revoke')}>
          Revoke key
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
