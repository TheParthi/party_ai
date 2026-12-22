import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Toaster } from 'sonner'
import { routes } from './app/routes'
import { queryClient } from './lib/query-client'

export function App({ createRouter = createBrowserRouter }: { createRouter?: typeof createBrowserRouter }) {
  const [router] = useState(() => createRouter(routes))
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster
        position="bottom-right"
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              'flex w-full items-center gap-2.5 rounded-control bg-ink px-4 py-3 font-sans text-sm text-sheet shadow-float',
          },
        }}
      />
    </QueryClientProvider>
  )
}
