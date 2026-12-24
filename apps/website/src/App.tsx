import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { routes } from './app/routes'
import { queryClient } from './lib/query-client'

export function App({ createRouter = createBrowserRouter }: { createRouter?: typeof createBrowserRouter }) {
  const [router] = useState(() => createRouter(routes))
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
