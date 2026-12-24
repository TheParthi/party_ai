import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { App } from '@/App'
import { restoreSession } from '@/lib/session'
import { mockApi, type Routes } from './mock-api'
import { account, site, tokens, user } from './samples'

/** Opens the whole website at a path, signed in as `as` (null: a visitor), with the given backend answers. */
export function openSite(path: string, routes: Routes = {}, as: ReturnType<typeof user> | null = null) {
  if (as) document.cookie = 'qa_site_csrf=csrf-1; path=/'
  const server = mockApi({
    'POST /auth/refresh': tokens(as ?? user()),
    'GET /public/site': site(),
    'GET /account': account(),
    ...routes,
  })
  void restoreSession()
  let router!: ReturnType<typeof createMemoryRouter>
  render(
    <App
      createRouter={(siteRoutes) => {
        router = createMemoryRouter(siteRoutes, { initialEntries: [path] })
        return router
      }}
    />,
  )
  return { server, router, actor: userEvent.setup() }
}
