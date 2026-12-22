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
                  { path: 'providers', lazy: () => import('@/features/providers/providers-page') },
                  { path: 'providers/:providerId', lazy: () => import('@/features/providers/provider-page') },
                  { path: 'keys', lazy: () => import('@/features/keys/keys-page') },
                  { path: 'models', lazy: () => import('@/features/models/models-page') },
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
