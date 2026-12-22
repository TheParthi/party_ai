# Local development

## Commands

| Task | Command |
|---|---|
| Install everything | `npm run setup` |
| Create `.env` only | `npm run setup:env` |
| Start or stop PostgreSQL | `npm run db:up` / `npm run db:down` |
| Apply migrations | `npm run db:migrate` |
| Backend with reload | `npm run dev:backend` |
| Admin panel | `npm run dev:admin` |
| All checks | `npm run check`, or `npm run check backend` / `npm run check admin` |
| Regenerate shared API types | `npm run types:generate` |
| Everything in containers | `docker compose --profile full up -d --build` |

## Configuration

`.env` in the repository root configures Docker Compose and the backend. `npm run setup:env` creates it
and never overwrites an existing file. `.env.example` describes every value;
`.env.production.example` is the production template.

The backend validates its configuration at startup and refuses to run when a mandatory value is missing.
In production it also refuses insecure cookies, non-HTTPS origins, private provider URLs and a missing
encryption key.

## Tests

Backend tests use a real PostgreSQL database built from the migrations alone. They drop and recreate
databases whose names contain `_test`, and never touch the development database. `npm run check` gives
each test group its own database so that groups can run side by side.
