import { CircleCheck } from 'lucide-react'

/** Says beside the button that it worked, until something is changed again. */
export function Saved({ shown, children }: { shown: boolean; children: string }) {
  return (
    <p role="status" className="flex items-center gap-2">
      {shown && (
        <>
          <CircleCheck aria-hidden className="size-5 text-success" />
          {children}
        </>
      )}
    </p>
  )
}
