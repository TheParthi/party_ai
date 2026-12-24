import type { RouteObject } from 'react-router'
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
                  { path: 'keys/:providerId', lazy: () => import('@/features/keys/key-page') },
                  { path: 'models', lazy: () => import('@/features/models/models-page') },
                  { path: 'routing', lazy: () => import('@/features/routing/routing-page') },
                  { path: 'usage', lazy: () => import('@/features/usage/usage-page') },
                  { path: 'plans', lazy: () => import('@/features/plans/plans-page') },
                  { path: 'orders', lazy: () => import('@/features/orders/orders-page') },
                  { path: 'customers', lazy: () => import('@/features/customers/customers-page') },
                  { path: 'website', lazy: () => import('@/features/website/website-page') },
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
