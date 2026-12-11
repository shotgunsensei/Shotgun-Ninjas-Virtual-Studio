import { useRef } from 'react'
import { useCommandState } from 'cmdk'

import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

export interface StudioCommand {
  id: string
  label: string
  group: string
  keywords?: readonly string[]
  shortcut?: string
  run: () => void
}

interface StudioCommandPaletteProps {
  commands: readonly StudioCommand[]
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocus?: HTMLElement | null
}

function CommandSearchStatus() {
  const noMatches = useCommandState((state) => state.search.trim().length > 0 && state.filtered.count === 0)
  return (
    <div role="status" className={noMatches ? 'py-6 text-center text-sm' : 'sr-only'}>
      {noMatches && 'No matching commands.'}
    </div>
  )
}

export function StudioCommandPalette({ commands, open, onOpenChange, returnFocus }: StudioCommandPaletteProps) {
  const searchRef = useRef<HTMLInputElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const groups = new Map<string, StudioCommand[]>()

  for (const command of commands) {
    const group = groups.get(command.group)
    if (group) group.push(command)
    else groups.set(command.group, [command])
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="translate-y-0 gap-0 overflow-hidden rounded-lg p-0"
        style={{ top: 'min(12vh, 6rem)', width: 'min(32rem, calc(100% - 1.5rem))' }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const active = document.activeElement
          openerRef.current = returnFocus ?? (active instanceof HTMLElement ? active : null)
          searchRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const active = document.activeElement
          // A command can focus its destination or open another modal in the same gesture.
          if ((!active || active === document.body) && openerRef.current?.isConnected) {
            openerRef.current.focus({ preventScroll: true })
          }
        }}
      >
        <DialogTitle className="border-b px-4 py-3 pr-12 text-sm">Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search Studio actions. Use the arrow keys to select, Enter to run, or Escape to close.
        </DialogDescription>
        <Command loop vimBindings={false} label="Search Studio commands">
          <CommandInput ref={searchRef} className="focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" placeholder="Search Studio commands…" />
          <CommandList label="Matching Studio commands" style={{ maxHeight: 'min(20rem, 45dvh)' }}>
            {[...groups].map(([group, items]) => (
              <CommandGroup key={group} heading={group}>
                {items.map((command) => (
                  <CommandItem
                    key={command.id}
                    value={command.id}
                    keywords={[command.label, command.group, ...(command.keywords ?? [])]}
                    className="min-h-11 cursor-pointer sm:min-h-9"
                    onSelect={() => {
                      onOpenChange(false)
                      command.run()
                    }}
                  >
                    <span>{command.label}</span>
                    {command.shortcut && <CommandShortcut>{command.shortcut}</CommandShortcut>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <CommandSearchStatus />
        </Command>
      </DialogContent>
    </Dialog>
  )
}
