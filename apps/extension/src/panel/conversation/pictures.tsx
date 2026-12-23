import { useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ImageOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { Dialog, DialogFooter } from '@ui/dialog'
import { formatNumber } from '@ui/lib/format'
import { cn } from '@ui/lib/utils'
import { authorizedFetch } from '@/api/client'
import { toApiError } from '@ui/lib/http'
import { toDataUrl } from '@/shared/data-url'
import { chat, type ShownImage } from '../chat'
import { useConfig } from '../query'

export const sizeOf = ({ width, height }: { width: number; height: number }) => `${formatNumber(width)} × ${formatNumber(height)} pixels`

type Viewable = { name: string; width: number; height: number }

/** A picture that opens large when it is pressed. */
export function PictureButton(props: { image: Viewable; src: string; className?: string; actions?: ReactNode; note?: string }) {
  const { image, src, className, actions, note } = props
  const [open, setOpen] = useState(false)
  const [large, setLarge] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={`View ${image.name}`}
        onClick={() => setOpen(true)}
        className={cn('block max-w-full overflow-hidden rounded-control border bg-sunken hover:border-control', className)}
      >
        <img src={src} alt="" width={image.width} height={image.height} className="mx-auto h-auto max-h-[inherit] w-auto max-w-full object-contain" />
      </button>
      <Dialog open={open} onOpenChange={setOpen} title={image.name} description={[sizeOf(image), note].filter(Boolean).join('. ')} className="max-w-5xl">
        <div className="space-y-3">
          <div tabIndex={0} role="region" aria-label="The picture" className="max-h-[60dvh] overflow-auto rounded-control bg-sunken">
            <img src={src} alt={image.name} className={large ? 'max-w-none' : 'mx-auto h-auto max-w-full'} />
          </div>
          <DialogFooter>
            <Button onClick={() => setLarge(!large)}>{large ? 'Fit into the panel' : 'Show actual size'}</Button>
            {actions}
          </DialogFooter>
        </div>
      </Dialog>
    </>
  )
}

/** The pictures of a question that was asked. */
export function ShownImages({ images }: { images: ShownImage[] }) {
  return (
    <ul className={cn('grid gap-2', images.length > 1 && 'grid-cols-2')} aria-label={images.length > 1 ? 'Pictures' : 'Picture'}>
      {images.map((image, index) => (
        <li key={index} className="min-w-0">
          {image.src ? <Shown image={image} src={image.src} /> : image.id ? <Kept image={image} id={image.id} /> : <Gone image={image} />}
        </li>
      ))}
    </ul>
  )
}

function Shown({ image, src }: { image: ShownImage; src: string }) {
  const days = useConfig().data?.image_retention_days
  const deleting = useMutation({
    mutationFn: () => chat.deleteImage(image.id),
    onSuccess: () => toast.success('Picture deleted'),
    onError: (error) => toast.error(error.message),
  })
  return (
    <PictureButton
      image={image}
      src={src}
      className="max-h-48"
      note={image.id && days ? `Your server deletes it ${days === 1 ? 'one day' : `${days} days`} after it was sent` : 'Not kept on your server'}
      actions={
        image.id && (
          <Button variant="danger-outline" pending={deleting.isPending} onClick={() => deleting.mutate()}>
            Delete this picture
          </Button>
        )
      }
    />
  )
}

/** Read from the server. The address needs the access token, so an `<img>` cannot load it by itself. */
function Kept({ image, id }: { image: ShownImage; id: string }) {
  const { data, isError } = useQuery({
    queryKey: ['image', id],
    staleTime: Infinity,
    gcTime: 60_000,
    queryFn: async ({ signal }) => {
      const response = await authorizedFetch(`/images/${id}`, { signal })
      if (!response.ok) throw await toApiError(response)
      return toDataUrl(await response.blob())
    },
  })
  if (isError) return <Gone image={image} />
  if (!data) return <div className="h-24 animate-pulse rounded-control bg-sunken motion-reduce:animate-none" />
  return <Shown image={image} src={data} />
}

function Gone({ image }: { image: ShownImage }) {
  return (
    <p className="flex items-center gap-2 rounded-control bg-sunken px-3 py-2 text-xs text-muted">
      <ImageOff aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{image.name}. The picture is not kept.</span>
    </p>
  )
}
