# QuickAssist AI

An AI assistant platform. This repository currently contains the backend AI platform and the admin
panel. The Chrome extension and the local companion service are planned and have no code yet.

## Quick start

Requirements: Node.js 22+, Python 3.12, Docker Desktop, Git.

```sh
npm run setup           # install packages, create .env with random secrets, create the Python environment
npm run db:up           # start PostgreSQL
npm run db:migrate      # create the tables
npm run admin:create -- --email you@example.com --name "Your Name"   # asks for a password
npm run dev:backend     # http://localhost:8200, API docs at /api/v1/docs
npm run dev:admin       # http://localhost:5180 (second terminal)
```

## Checks

```sh
npm run check           # every check below, independent ones side by side
npm run lint
npm run typecheck
npm run test
npm run build
```

## Documentation

- [System architecture](docs/architecture/system-architecture.md)
- [Database schema](docs/architecture/database-schema.md)
- [Local development](docs/development/local-development.md)
