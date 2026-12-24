import type { ReactNode } from 'react'

/** What is written on a button or in a menu, inside a sentence. */
export const Named = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>
