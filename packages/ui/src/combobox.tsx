import { useId, useMemo, useState } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Popover } from 'radix-ui'
import { cn } from './lib/utils'
import { controlClasses } from './input'
import { menuItemClasses, type SelectOption } from './select'

const MAX_SHOWN = 50

type ComboboxProps = {
  id?: string
  value: string
  onValueChange: (value: string) => void
  options: readonly SelectOption[]
  placeholder?: string
  /** Shown when no option matches what was typed. */
  noMatch?: string
  disabled?: boolean
  onBlur?: () => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

/** A searchable choice for long lists. Only listed options can be chosen. */
export function Combobox({ value, onValueChange, options, noMatch = 'Nothing matches.', onBlur, ...input }: ComboboxProps) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [active, setActive] = useState(0)

  const matches = useMemo(() => {
    const words = (text ?? '').toLowerCase().split(/[\s_/]+/).filter(Boolean)
    const found = options.filter((option) => {
      const target = `${option.label} ${option.value}`.toLowerCase()
      return words.every((word) => target.includes(word))
    })
    return found.slice(0, MAX_SHOWN)
  }, [options, text])

  function show() {
    if (open) return
    setOpen(true)
    // Without a search, start at the current choice.
    setActive(Math.max(0, options.slice(0, MAX_SHOWN).findIndex((option) => option.value === value)))
  }
  function close() {
    setOpen(false)
    setText(null)
  }
  function choose(option: SelectOption | undefined) {
    if (!option) return
    onValueChange(option.value)
    close()
  }
  function move(by: number) {
    if (!open) return show()
    const next = Math.min(Math.max(active + by, 0), matches.length - 1)
    setActive(next)
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? show() : close())}>
      <Popover.Anchor asChild>
        <div className="relative">
          <input
            {...input}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={open && matches.length ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className={cn(controlClasses, 'pr-10')}
            value={text ?? options.find((option) => option.value === value)?.label ?? value}
            onClick={(event) => {
              if (open) return
              // Typing replaces the current choice, so that a search starts empty.
              event.currentTarget.select()
              show()
            }}
            onBlur={() => {
              close()
              onBlur?.()
            }}
            onChange={(event) => {
              setText(event.target.value)
              setActive(0)
              setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') move(1)
              else if (event.key === 'ArrowUp') move(-1)
              else if (event.key === 'Enter' && open) choose(matches[active])
              else if (event.key === 'Escape' && open) close()
              else return
              event.preventDefault()
              event.stopPropagation()
            }}
          />
          <ChevronsUpDown
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-muted"
          />
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-h-72 w-(--radix-popover-trigger-width) animate-fade-in overflow-y-auto rounded-control border bg-sheet p-1 shadow-float outline-none"
        >
          <ul id={listId} role="listbox" aria-label="Choices">
            {matches.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                data-highlighted={index === active ? '' : undefined}
                className={menuItemClasses}
                onPointerMove={() => setActive(index)}
                // Keep focus in the text field, so that its blur does not close the list first.
                onPointerDown={(event) => event.preventDefault()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                {option.value === value && <Check aria-hidden className="absolute top-2.5 left-2 size-4" />}
                {option.label}
                {option.description && <span className="block text-xs text-muted">{option.description}</span>}
              </li>
            ))}
          </ul>
          {matches.length === 0 && <p className="px-3 py-2 text-sm text-muted">{noMatch}</p>}
          {matches.length === MAX_SHOWN && (
            <p className="px-3 py-2 text-xs text-muted">Showing the first {MAX_SHOWN}. Type to narrow the list.</p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
