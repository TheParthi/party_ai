import type { RouteObject } from 'react-router'
import { LaterPage } from '@/features/later/later-page'
import { AppShell } from './app-shell'
import { RequireAdmin } from './require-admin'
import { NotFoundPage, RouteError } from './route-error'
import { Splash } from './splash'

export const routes: RouteObject[] = [
  {
    ErrorBoundary: RouteError,
    HydrateFallback: Splash,
    children: [
      { path: '/login', lazy: () => import('@/features/auth/login-page') },
      {
        Component: RequireAdmin,
        children: [
          {
            Component: AppShell,
            children: [
              {
                // Inside the shell, so navigation still works when one page fails.
                ErrorBoundary: RouteError,
                children: [
                  { index: true, lazy: () => import('@/features/overview/overview-page') },
                  {
                    path: 'providers',
                    element: (
                      <LaterPage title="AI Providers">
                        You will connect the companies whose models answer requests, test each connection and turn a
                        provider off.
                      </LaterPage>
                    ),
                  },
                  {
                    path: 'keys',
                    element: (
                      <LaterPage title="API Keys">
                        You will store, replace and revoke the secret keys that providers give you. A saved key is
                        encrypted and never shown again.
                      </LaterPage>
                    ),
                  },
                  {
                    path: 'models',
                    element: (
                      <LaterPage title="AI Models">
                        You will choose which models the assistant may use and record what each one costs.
                      </LaterPage>
                    ),
                  },
                  {
                    path: 'routing',
                    element: (
                      <LaterPage title="Model Routing">
                        You will decide which model answers first for each kind of request, and which one takes over
                        when it fails.
                      </LaterPage>
                    ),
                  },
                  {
                    path: 'usage',
                    element: (
                      <LaterPage title="Usage & Billing">
                        You will see requests, tokens and estimated cost by day, model and user, and set the spending
                        limits.
                      </LaterPage>
                    ),
                  },
                  { path: 'users', lazy: () => import('@/features/users/users-page') },
                  { path: 'users/:userId', lazy: () => import('@/features/users/user-page') },
                  { path: 'system', lazy: () => import('@/features/system/system-page') },
                  { path: 'audit-logs', lazy: () => import('@/features/audit/audit-page') },
                  { path: 'settings', lazy: () => import('@/features/settings/settings-page') },
                  { path: '*', Component: NotFoundPage },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]
