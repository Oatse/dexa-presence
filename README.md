# Dexa Presence

**Work-from-home attendance with camera evidence.**

Employees check in and out with a live photo, the server's time and their device location. HR manages employee accounts and reviews submissions without being able to change them. Built as a full-stack technical assessment with NestJS microservices, MySQL and React.

[![CI](https://github.com/Oatse/dexa-presence/actions/workflows/ci.yml/badge.svg)](https://github.com/Oatse/dexa-presence/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![NestJS](https://img.shields.io/badge/NestJS-12-e0234e)
![React](https://img.shields.io/badge/React-19-61dafb)
![MySQL](https://img.shields.io/badge/MySQL-8.4-4479a1)

![An employee checks in: Beranda, camera, stamped review, then the working state](docs/images/checkin.gif)

[Features](#features) · [Quick start](#quick-start) · [Reviewer walkthrough](#reviewer-walkthrough) · [Architecture](#architecture) · [Testing](#testing) · [Limitations](#limitations)

## Features

| Requirement | Implementation |
| --- | --- |
| Employee login | Sign in with NIK or work email. The first login and every HR reset require a new password. Logout, password change and deactivation end existing sessions. |
| WFH attendance | Check in and out from Beranda with a live camera photo. The server sets the time. Each photo is stamped with name, NIK, WIB time and device location, and location is required. |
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
| Photos re-encoded and stored privately | Only the owner and HR can read them, and responses are not cached. |
| Server-side sessions | Opaque session IDs in Redis, Argon2id password hashes, account lockout, CSRF tokens with an Origin allowlist. |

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

## Testing

| Command | Covers |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Static checks across all apps |
| `pnpm test` | Unit and integration tests (Jest + Supertest for services, Vitest + Testing Library for the web) |
| `pnpm test:db` | Attendance and employee writes against real MySQL: concurrency, idempotent replay, midnight boundaries, sorting |
| `pnpm test:e2e` | Playwright journeys against the running stack, including the full reviewer journey at desktop and phone sizes, an authorization matrix over every API operation, and keyboard paths. Run `pnpm exec playwright install chromium` once first. |

CI runs every command above on each push, along with a secret scan of the git history.

## Limitations

- There is no hosted demo. The app runs locally with Docker Compose.
- Capture is tested in Chromium with a synthetic camera, not yet on a real phone. A phone needs the app served over HTTPS.
- Location is reported by the device. It helps HR review WFH submissions but does not prove presence, and there is no geofencing.
- Photos are kept until removed manually. Automatic retention is not implemented.
- Monitoring loads the full roster on each request. This suits hundreds of employees; thousands would need a dedicated reporting store.

## Documentation

| Topic | Document |
| --- | --- |
| Service boundaries and request trust | [Architecture](docs/architecture.md) |
| HTTP API | [API contract](docs/api.md) · Swagger at `/docs` |
| Schema and concurrency rules | [Database](docs/database.md) |
| Screen behaviour and copy | [Interface guide](docs/ui.md) |
| Acceptance checks | [Verification](docs/verification.md) |
