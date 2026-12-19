# Code map

**Target structure.** The four apps exist as bootable shells; module paths below are still planned. Replace them with verified paths as modules land. Follow [PLAN.md](PLAN.md) for current progress.

## Where changes belong

| Planned path | Owns | Work steps |
| --- | --- | --- |
| `apps/web/src/{app,layouts}` | Providers, router and guards, AppShell with role navigation (built) | 2.3 |
| `apps/web/src/components/{ui,shared}` | Primitives, form error, error state, password field, evidence viewer with attendance stamp, lazy Leaflet location map (built); table and dialog next | 2.3, 4.4 |
| `apps/web/src/features/{auth,profile}`, `src/lib` | Login, forced change, profile, logout, API client and error copy (built) | 2.3 |
| `apps/web/src/features/employees` | Data Karyawan: directory, filters, create/edit dialog, one-time credentials, deactivate/activate, password reset (built) | 4.1–4.2 |
| `apps/web/src/features/attendance` | Beranda card, camera capture for both actions, Riwayat (built) | 3.2–3.4 |
| `apps/web/src/features/monitoring` | Today and history tabs, summary cards, filters, attendance detail, outage state (built) | 3.3, 4.3 |
| `apps/api-gateway/src/{common,clients,modules}` | Config, problem filter, logging, internal HTTP client, `/health` (built); controllers, guards and OpenAPI next | 1.3 |
| `apps/{workforce,attendance}-service/src/common` | Env config, internal token guard, request-ID logging | 1.3 |
| `apps/workforce-service/src/modules/auth` | Login, session resolve, password change, lockout (built) | 2.2 |
| `apps/workforce-service/src/modules/accounts` | HR reset and revocation | 4.2 |
| `apps/api-gateway/src/common/{session,rate-limit}.guard.ts`, `src/modules/auth` | Cookie, CSRF, request limits, public auth routes (built) | 2.2 |
| `packages/contracts` | Types-only auth shapes shared by Gateway and Workforce (built) | 2.2 |
| `apps/workforce-service/src/modules/employees` | Eligible roster, departments, directory, provisioning transaction, deactivation, reactivation and password reset (built) | 2.1, 4.1–4.2 |
| `apps/attendance-service/src/modules/attendance` | Date and status rules, photo check-in and checkout with idempotent replay and commit reconciliation, personal history (built); HR reporting queries next | 3.1–3.4, 4.3 |
| `apps/attendance-service/src/modules/attendance/photo.ts`, `src/modules/storage` | JPEG validation and re-encoding, private local photo store (built); retention next | 3.2, 6.2 |
| `apps/workforce-service/{prisma,prisma.config.ts}`, `src/prisma.service.ts` | Workforce schema, migrations, create-only seed, fixture IDs (built) | 2.1 |
| `apps/attendance-service/prisma` | Attendance schema and migrations (built; no seed) | 3.1 |
| `tsconfig.base.json`, `eslint.config.js`, `.prettierrc` | Shared tooling at the root, no config packages | 1.1 |
| `compose.yaml`, `Dockerfile` (targets `service`, `web`), `infrastructure/{mysql,nginx}` | Local services, database grants, `/api` proxy, networking and volumes | 1.2 |
| `apps/*/test`, colocated unit specs, `tests/e2e` | Service integration, unit and browser checks | 1–5 |
| `.github/workflows/ci.yml` | Reproducible checks | 1.3, 5.1 |

## Trace a change

| User action | Follow the flow | Check |
| --- | --- | --- |
| Create employee | Employee form → Gateway → Workforce employee + account transaction | V02 |
| Sign in | Login → Gateway → Workforce auth → Redis → session cookie | V03 |
| Deactivate | Directory → Workforce status + revocation → next protected request | V04 |
| Submit photo | Camera → Gateway → Attendance policy → storage + MySQL | V05–V08 |
| Review attendance | HR tabs → Gateway composition → both read APIs | V09 |
| View evidence | Evidence viewer → Gateway → Attendance ownership check → private store | V08 |
| Expire photo | Scheduler → retention job → storage deletion → evidence marker | V13 |

Inside a NestJS feature, start with the controller and DTO, follow the service for policy and transactions, then inspect the repository for nontrivial queries. Keep domain rules out of shared packages. See [architecture](docs/architecture.md), [HTTP](docs/api.md) and [verification](docs/verification.md).
