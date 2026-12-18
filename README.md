# Dexa Presence

A WFH attendance prototype for the Dexa Group full-stack assessment. Employees record attendance with camera photos. HR manages employee records and reviews submissions in a read-only view.

**Early build.** The local stack runs, but no product features exist yet. There is no deployment.

## Start here

| I want to… | Open |
| --- | --- |
| Start or resume work | [Delivery plan](PLAN.md) |
| Check scope and business rules | [Product context](CONTEXT.md) |
| Locate a feature or trace a request | [Code map](CODEMAP.md) |
| Understand service boundaries and deployment | [Architecture](docs/architecture.md) |
| Check persistence and concurrency rules | [Database](docs/database.md) |
| Implement or consume an endpoint | [HTTP contract](docs/api.md) |
| Design a screen or interaction | [Interface guide](docs/ui.md) |
| Verify a change or prepare the demo | [Acceptance checks](docs/verification.md) |
| Maintain this workspace | [Working agreements](AGENTS.md) |

## What the reviewer should be able to do

1. Create an employee as HR, then sign in with the issued credentials.
2. Change the temporary password and complete a photo check-in and check-out.
3. Find both photos in HR monitoring, deactivate the account and confirm that its history remains.

## Run locally

Requires Node 26, pnpm 12.29 and Docker Compose.

```sh
pnpm install
cp .env.example .env
pnpm stack:up     # web on http://127.0.0.1:8080, gateway on http://127.0.0.1:3000
pnpm db:migrate   # rerun migrations and the create-only seed (also runs on stack:up)
pnpm stack:down
```

To restart with data kept, run `pnpm stack:down` then `pnpm stack:up`. Avoid `docker compose restart`: it restarts the one-shot migrations before MySQL is ready.

Frontend dev server with hot reload: `pnpm --filter web dev` (http://localhost:5173, proxies `/api` to the gateway).

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. Attendance and employee write tests against the stack's MySQL: `pnpm test:db`. End-to-end checks against the running stack: `pnpm test:e2e` (first run `pnpm exec playwright install chromium`). API docs: http://127.0.0.1:3000/docs. Gateway health: `curl 127.0.0.1:3000/health`. Seeded accounts: `hr@example.com` (HR) and `budi@example.com`, passwords in `.env.example`. The seed also adds fictional employees across eight departments (some inactive) and 30 days of synthetic attendance history without photos.

Start at [Phase 1](PLAN.md#phase-1) or [resume the current step](PLAN.md#handoff). The [first working demo](PLAN.md#phase-3) uses two seeded accounts. Add setup instructions, demo links and test commands here as they are verified.
