import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { App } from '@/App'
import { restoreSession } from '@/lib/session'
import { admin, mockApi, overview, page, tokens } from './mock-api'

/**
 * Opens the whole panel at a path, signed in as `as` (null: signed out), with the given backend answers.
 * The overview and the waiting orders are always answered because the shell reads them.
 */
export function openApp(
  path: string,
  routes: Parameters<typeof mockApi>[0] = {},
  { as = admin() }: { as?: ReturnType<typeof admin> | null } = {},
) {
  if (as) document.cookie = 'qa_csrf=csrf-1; path=/'
  const server = mockApi({
    'POST /auth/refresh': tokens(as ?? admin()),
    'GET /overview': overview(),
    'GET /orders': page([]),
    ...routes,
  })
  void restoreSession()
  let router!: ReturnType<typeof createMemoryRouter>
  render(
    <App
      createRouter={(appRoutes) => {
        router = createMemoryRouter(appRoutes, { initialEntries: [path] })
        return router
      }}
    />,
  )
  return { server, router, user: userEvent.setup() }
}

/** Choose an option of the Select component. */
export async function chooseOption(actor: ReturnType<typeof userEvent.setup>, trigger: HTMLElement, name: string) {
  await actor.click(trigger)
  await actor.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }))
}
