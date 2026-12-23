import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { Crop, Ellipsis, ImagePlus, RefreshCw, X } from 'lucide-react'
import { Button } from '@ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@ui/dropdown-menu'
import { cn } from '@ui/lib/utils'
import { DIRECT, FURTHER, IMAGE_ACTIONS, type ImagePreset } from '@/shared/image-actions'
import { useChat } from '../chat'
import { aboutPictures } from '../compose'
import { Composer } from '../composer/composer'
import { PictureButton, sizeOf } from '../conversation/pictures'
import { ACCEPTED, type Picture } from '../images'
import { addFiles, choosePart, removePicture, stopChoosing, submit, useWorkspace } from '../workspace'
import type { ModeProps } from './registry'

export default function ImageMode({ limit }: ModeProps) {
  const { pictures, choosing, preparing } = useWorkspace()
  const [over, setOver] = useState(false)
  const one = pictures.length === 1

  function paste(event: ClipboardEvent) {
    if (!event.clipboardData.files.length) return
    event.preventDefault()
    void addFiles(event.clipboardData.files)
  }
  const drag = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      setOver(true)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      setOver(false)
      void addFiles(event.dataTransfer.files)
    },
  }

  return (
    <div {...drag} className={cn('rounded-control', over && 'outline-2 outline-offset-2 outline-ink')}>
      <Composer
        label={pictures.length ? `Your question about the ${one ? 'picture' : 'pictures'}` : 'Your question'}
        placeholder={pictures.length ? `Ask about ${one ? 'this picture' : 'these pictures'}` : 'Add a picture, then ask about it'}
        limit={limit}
        attached={pictures.length > 0}
        build={(text) => aboutPictures(null, pictures, text)}
        onPaste={paste}
        above={
          <>
            {choosing !== null && <Choosing />}
            {preparing && (
              <p role="status" className="px-1 text-xs text-muted">
                Preparing the picture
              </p>
            )}
            {pictures.length > 0 ? (
              <>
                <Pictures pictures={pictures} />
                <Actions pictures={pictures} />
              </>
            ) : (
              choosing === null &&
              !preparing && (
                <p className="px-1 text-xs text-muted">From another program: take a screenshot of it, then paste it here.</p>
              )
            )}
          </>
        }
        tools={<Sources />}
      />
    </div>
  )
}

function Sources() {
  const { choosing } = useWorkspace()
  const file = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button size="sm" variant="ghost" className="px-1.5" disabled={choosing !== null} onClick={() => void choosePart()}>
        <Crop aria-hidden />
        Capture
      </Button>
      <Button size="sm" variant="ghost" className="px-1.5" onClick={() => file.current?.click()}>
        <ImagePlus aria-hidden />
        File
      </Button>
      <input
        ref={file}
        type="file"
        accept={ACCEPTED}
        multiple
        hidden
        aria-label="Picture files"
        onChange={(event) => {
          // The list is emptied below, so that the same file can be chosen again.
          void addFiles([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
    </>
  )
}

function Choosing() {
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && stopChoosing()
    document.addEventListener('keydown', cancel)
    return () => document.removeEventListener('keydown', cancel)
  }, [])
  return (
    <div role="status" className="flex items-center gap-2 rounded-control bg-sunken py-1 pr-1 pl-3 text-sm">
      <span className="min-w-0 flex-1 py-1">Choose an area on the page.</span>
      <Button size="sm" onClick={stopChoosing}>
        Cancel
      </Button>
    </div>
  )
}

function Pictures({ pictures }: { pictures: Picture[] }) {
  const many = pictures.length > 1
  const isSent = pictures.some((picture) => picture.isSent)
  // Once it has been asked about, the answer needs the room more than the picture.
  const small = isSent && !many
  return (
    <div className="space-y-1">
      <ul className={cn('grid gap-2', many && 'grid-cols-2')} aria-label="Pictures your question is about">
        {pictures.map((picture) => (
          <li key={picture.id} className={cn('min-w-0', small && 'flex items-center gap-2')}>
            <PictureButton
              image={picture}
              src={picture.dataUrl}
              className={small ? 'max-h-12 w-20 shrink-0' : cn('w-full', many ? 'max-h-20' : 'max-h-[22dvh]')}
            />
            <div className="flex min-w-0 flex-1 items-center text-xs text-muted">
              <p className="min-w-0 flex-1">
                <span className="block truncate" title={picture.name}>
                  {picture.name}
                </span>
                {!many && <span className="block">{isSent ? 'Sent again with your next question' : sizeOf(picture)}</span>}
              </p>
              {picture.isCaptured && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="Capture again"
                  title="Capture again"
                  onClick={() => void choosePart(picture.id)}
                >
                  <RefreshCw aria-hidden />
                </Button>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="-mr-1 size-8"
                aria-label={`Remove ${picture.name}`}
                title="Remove"
                onClick={() => removePicture(picture.id)}
              >
                <X aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {many && isSent && <p className="text-xs text-muted">Sent again with your next question</p>}
    </div>
  )
}

function Actions({ pictures }: { pictures: Picture[] }) {
  const { draft, excerpt } = useWorkspace()
  const idle = useChat().activity === 'idle'
  const run = (action: ImagePreset) => void submit(aboutPictures(action, pictures), { draft, excerpt })
  return (
    <div role="group" aria-label="What to do with the picture" className="flex gap-1.5">
      {DIRECT.map((action) => (
        <Button key={action} size="sm" className="min-w-0 flex-auto px-1" disabled={!idle} onClick={() => run(action)}>
          {IMAGE_ACTIONS[action].label}
        </Button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="px-2" disabled={!idle} aria-label="More actions" title="More actions">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {FURTHER.map((action) => (
            <DropdownMenuItem key={action} onSelect={() => run(action)}>
              {IMAGE_ACTIONS[action].label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
