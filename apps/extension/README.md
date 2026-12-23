# QuickAssist Chrome extension

Side panel, popup and page scripts of QuickAssist. See the [architecture](../../docs/extension/extension-architecture.md),
[installation](../../docs/extension/chrome-installation.md), [permissions](../../docs/extension/permissions.md) and
[sign-in](../../docs/extension/authentication.md).

```sh
npm run build:extension   # from the repository root; load apps/extension/dist in chrome://extensions
npm run dev:extension     # build again after every change
npm run test:extension    # unit and component tests
npm run test:browser      # real Chromium and backend; needs PostgreSQL (npm run db:up)
```
