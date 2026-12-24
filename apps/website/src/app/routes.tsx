import type { RouteObject } from 'react-router'
import { RequireUser } from './require-user'
import { NotFoundPage, RouteError } from './route-error'
import { Shell } from './shell'
import { Splash } from './splash'

export const routes: RouteObject[] = [
  {
    Component: Shell,
    ErrorBoundary: RouteError,
    HydrateFallback: Splash,
    children: [
      {
        // Inside the shell, so the header still works when one page fails.
        ErrorBoundary: RouteError,
        children: [
          { index: true, lazy: () => import('@/features/home/home-page') },
          { path: 'pricing', lazy: () => import('@/features/plans/pricing-page') },
          { path: 'download', lazy: () => import('@/features/downloads/download-page') },
          { path: 'help', lazy: () => import('@/features/help/help-page') },
          { path: 'signup', lazy: () => import('@/features/auth/signup-page') },
          { path: 'signin', lazy: () => import('@/features/auth/signin-page') },
          {
            Component: RequireUser,
            children: [
              { path: 'account', lazy: () => import('@/features/account/account-page') },
              { path: 'account/settings', lazy: () => import('@/features/account/settings-page') },
            ],
          },
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
]
