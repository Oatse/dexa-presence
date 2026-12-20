# Dexa Presence

**Work-from-home attendance with camera evidence.**

Employees check in and out with a live photo, the server's time and their device location. HR manages employee accounts and reviews submissions without being able to change them. Built as a full-stack technical assessment with NestJS microservices, MySQL and React.

[![CI](https://github.com/Oatse/dexa-presence/actions/workflows/ci.yml/badge.svg)](https://github.com/Oatse/dexa-presence/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![NestJS](https://img.shields.io/badge/NestJS-12-e0234e)
![React](https://img.shields.io/badge/React-19-61dafb)
![MySQL](https://img.shields.io/badge/MySQL-8.4-4479a1)

![An employee checks in: Beranda, camera, stamped review, then the working state](docs/images/checkin.gif)

**[Watch the 85-second walkthrough](https://drive.google.com/file/d/1fxBqfOuJos7ZYQJPBez6ulvuKFONr5Ov/view?usp=sharing)**: an employee checks in, then HR reviews the records.

[Features](#features) · [Quick start](#quick-start) · [Reviewer walkthrough](#reviewer-walkthrough) · [Architecture](#architecture) · [Security](#security) · [Testing](#testing)

## Features

| Requirement | Implementation |
| --- | --- |
| Employee login | Sign in with NIK or work email. The first login and every HR reset require a new password. Logout, password change and deactivation end existing sessions. |
| WFH attendance | Check in and out from Beranda with a live camera photo. The server sets the time. Each photo is stamped with name, NIK, WIB time and device location, and location is required. Photos and their location are deleted after 90 days by default; attendance times are kept. |
| Attendance history | Riwayat lists each day with status, duration and both photos. |
| Employee management (HR) | Data Karyawan creates, edits, deactivates and reactivates employees and resets passwords. NIKs such as `EMP-000042` are issued automatically. The list supports search, filters, column sorting and bulk actions. |
| Attendance monitoring (HR) | Monitoring shows today's roster with totals and a history by date range, including deactivated employees. A record opens its photos and a map of where it was submitted. HR has read access only. |
| Microservices | A gateway in front of two services. Each service owns its MySQL database, and calls between them are authenticated. |
| API | 22 endpoints documented in Swagger at `/docs`. |

The interface is in Bahasa Indonesia. It works on phones and with a keyboard, and it explains how to recover from camera, network and session errors.

## Screenshots

| Employee | HR |
| --- | --- |
| ![Beranda for an employee](docs/images/beranda-employee.png) | ![Monitoring, today's roster](docs/images/monitoring.png) |
| ![Camera review with the attendance stamp](docs/images/camera.png) | ![Attendance detail with photo and map](docs/images/detail.png) |
| ![Beranda on a phone](docs/images/mobile.png) | ![Employee directory with sorting and bulk actions](docs/images/employees.png) |

Screenshots use a synthetic camera feed and fictional data.

## Quick start

Requires **Node 26**, **pnpm 12.29** (`corepack enable`) and **Docker Compose**.

```sh
pnpm install
cp .env.example .env
pnpm stack:up        # builds and starts everything, runs migrations and the seed
```

Open http://127.0.0.1:8080 and sign in:

| Role | Email | Password |
| --- | --- | --- |
| HR admin | `hr@example.com` | `HRtest123` |
| Employee | `budi@example.com` | `EMPtest123` |

The seed adds about 30 fictional employees across eight departments, some inactive, with 30 days of attendance history.

| Service | URL |
| --- | --- |
| Swagger | http://127.0.0.1:3000/docs |
| Gateway health | http://127.0.0.1:3000/health |

Stop with `pnpm stack:down`. Data stays in Docker volumes until the next `pnpm stack:up`; use these two commands instead of `docker compose restart`, which reruns migrations before MySQL is ready. For a frontend dev server with hot reload, run `pnpm --filter web dev` (http://localhost:5173, proxies `/api` to the gateway).

Camera and location need a secure origin. `127.0.0.1` and `localhost` qualify; a phone on the LAN needs HTTPS.

## Reviewer walkthrough

1. As **HR**, open **Data Karyawan** and add an employee with today as the join date. Copy the one-time credentials.
2. In a private window, sign in as that employee and change the temporary password.
3. On **Beranda**, press **Absen Masuk**, allow camera and location, take the photo and send it. Repeat with **Absen Pulang**.
4. Back as HR, find the record in **Monitoring** under **Hari ini** and **Riwayat**. Open **Detail** to see both photos and the map.
5. Deactivate the employee in **Data Karyawan**. The employee's session ends on the next request, while HR still sees the history.

## Architecture

```mermaid
flowchart LR
  Web["React web (nginx)"] -->|/api| Gateway["API Gateway"]
  Gateway -->|internal HTTP| Workforce["Workforce service"]
  Gateway -->|internal HTTP| Attendance["Attendance service"]
  Gateway --> Redis[(Redis)]
  Workforce --> Redis
  Workforce --> WDB[(workforce_db)]
  Attendance --> ADB[(attendance_db)]
  Attendance --> Photos[(Private photo volume)]
```

| Part | Owns |
| --- | --- |
| **API Gateway** | The only public API: session cookie, CSRF, rate limits, input validation, Swagger, and joins across services. |
| **Workforce** | Departments, employees, accounts, login, sessions and lockout. |
| **Attendance** | Check-in and check-out, photos and their location, history and HR records. |

| Decision | Reason |
| --- | --- |
| One database and one MySQL user per service | A service can only read and write its own data. Internal calls carry a service token and a request ID. |
| Identity and time come from the server | The browser never supplies its role, the record owner or a timestamp. Dates follow the Asia/Jakarta calendar. |
| Idempotency key per capture | Resending after a lost response returns the original receipt instead of creating a second record or file. |

**Stack:** TypeScript 6, NestJS 12, Prisma 7, MySQL 8.4, Redis 8, React 19, Vite 8, Tailwind CSS 4, TanStack Query, Leaflet, Docker Compose, GitHub Actions.

```text
apps/
  api-gateway/         public HTTP API, sessions, Swagger
  workforce-service/   employees, accounts, auth (Prisma: workforce_db)
  attendance-service/  attendance, photos, history (Prisma: attendance_db)
  web/                 React app (Beranda, Riwayat, Data Karyawan, Monitoring, Profil)
packages/contracts/    shared request and response types
tests/e2e/             Playwright browser and API journeys
docs/                  architecture, API, database, UI and acceptance notes
```

## Security

Each control below has a test that fails if it breaks.

| Risk | Control | Tested in |
| --- | --- | --- |
| Leaked password database | Passwords are stored only as Argon2id hashes. | [employees.db.spec.ts](apps/workforce-service/test/employees.db.spec.ts) |
| Password guessing | An account locks for 15 minutes after five failed attempts, and the gateway limits logins per IP. Failures look the same whether or not the account exists. | [auth.spec.ts](apps/workforce-service/test/auth.spec.ts), [auth.api.spec.ts](tests/e2e/auth.api.spec.ts) |
| Stolen or outdated session | The browser holds only an opaque ID in an HttpOnly, host-only cookie. Sessions live in Redis and end on logout, password change, password reset and deactivation. | [auth.spec.ts](apps/api-gateway/test/auth.spec.ts), [auth.api.spec.ts](tests/e2e/auth.api.spec.ts) |
| Cross-site requests | Every change requires the session's CSRF token and an allowed Origin. | [auth.api.spec.ts](tests/e2e/auth.api.spec.ts) |
| Employees reaching HR features or other people's data | Role and owner come from the session. A test calls every documented operation as each role. | [authorization.api.spec.ts](tests/e2e/authorization.api.spec.ts), [history.spec.ts](tests/e2e/history.spec.ts) |
| Forged identity or time on attendance | The gateway drops identity headers sent by the client, the server sets the time, and internal services reject calls without their service token. | [attendance.spec.ts](apps/api-gateway/test/attendance.spec.ts), [authorization.api.spec.ts](tests/e2e/authorization.api.spec.ts) |
| Harmful or revealing uploads | Only JPEGs up to 3 MB and 12 MP are accepted. Photos are re-encoded without metadata, kept outside public paths and served `private, no-store` to the owner and HR only. | [photo.spec.ts](apps/attendance-service/test/photo.spec.ts), [attendance.api.spec.ts](tests/e2e/attendance.api.spec.ts) |
| Personal data kept too long | Photos and their location are deleted after `PHOTO_RETENTION_DAYS` (90 by default). Interrupted deletions are retried on the next run. | [photo-retention.spec.ts](apps/attendance-service/test/photo-retention.spec.ts), [attendance.db.spec.ts](apps/attendance-service/test/attendance.db.spec.ts) |
| Secrets committed to the repository | CI scans the full git history with gitleaks. | [ci.yml](.github/workflows/ci.yml) |

## Testing

| Command | Covers |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Static checks across all apps |
| `pnpm test` | Unit and integration tests (Jest + Supertest for services, Vitest + Testing Library for the web) |
| `pnpm test:db` | Attendance and employee writes against real MySQL: concurrency, idempotent replay, midnight boundaries, sorting |
| `pnpm test:e2e` | Playwright journeys against the running stack, including the full reviewer journey at desktop and phone sizes, an authorization matrix over every API operation, and keyboard paths. Run `pnpm exec playwright install chromium` once first. |

CI runs every command above on each push, along with a secret scan of the git history.

## Documentation

| Topic | Document |
| --- | --- |
| Service boundaries and request trust | [Architecture](docs/architecture.md) |
| HTTP API | [API contract](docs/api.md) · Swagger at `/docs` |
| Schema and concurrency rules | [Database](docs/database.md) |
| Screen behaviour and copy | [Interface guide](docs/ui.md) |
| Acceptance checks | [Verification](docs/verification.md) |
