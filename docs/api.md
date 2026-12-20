# HTTP contract

Gateway prefix `/api/v1`. Full request and response schemas are in Swagger at `/docs`; this page records the route inventory and contract decisions. Keep internal lookups private. [README](../README.md) · [Session flow](architecture.md#request-trust)

## Routes

| Access | Method and path |
| --- | --- |
| Public, throttled | `POST /auth/login` |
| Session including forced change | `GET /auth/me`, `PATCH /auth/password`, `POST /auth/logout` |
| HR | `GET /departments`, `GET /employees`, `GET /employees/:id` |
| HR, regular employees only | `POST /employees`, `PATCH /employees/:id`, `DELETE /employees/:id` |
| HR, regular employees only | `POST /employees/:id/activate`, `POST /employees/:id/reset-password` |
| Personal, both roles | `GET /attendances/me/today`, `GET /attendances/me` |
| Personal, both roles | `POST /attendances/check-in`, `POST /attendances/check-out` |
| HR | `GET /monitoring/today`, `GET /monitoring/summary`, `GET /attendances` |
| Owner or HR | `GET /attendances/:id`, `GET /attendances/:id/evidences/:type` |

Expose minimal `/health` and assessment Swagger at `/docs` outside the prefix. Restrict docs in live deployments.

## Contract decisions

- Use camelCase JSON, ISO 8601 UTC instants and YYYY-MM-DD dates. Allowlist fields and sort columns. Reject client role, NIK, ownership or server timestamp overrides.
- Return a single resource directly. Collections use `data` and `meta` with page, limit, total and totalPages. Default page 1, limit 10, maximum 100. Include a stable tie-breaker in sorting. Lists accept optional `sort` and `order` (`asc` when omitted, or `desc`): `/employees` keys `name`, `nik`, `email`, `department`, `joinDate`, `status`; `/monitoring/today` keys `name`, `nik`, `department`, `status`, `checkIn`, `checkOut`, `duration`; `/attendances` and `/attendances/me` keys `workDate`, `checkIn`, `checkOut`, with unchanged default ordering when neither parameter is given and 400 `VALIDATION_FAILED` for unknown keys, repeated parameters, invalid order or order without sort.
- DELETE deactivates, removes from the default list and revokes access. Repeating it leaves the account inactive. Only explicit activation restores eligibility.
- Attendance mutations accept one multipart `photo` plus `Idempotency-Key`, and required text field `location` containing JSON `{ latitude, longitude, accuracyM, altitudeM, deviceCapturedAt }`. The first three are required finite numbers (latitude −90…90, longitude −180…180, accuracy 0…1000000 m); altitude is null or −12000…100000 m, device time is null or a valid UTC ISO instant in MySQL DATETIME range. Omitted optional values become null. Reject unknown fields, coercion and JSON over 1024 UTF-8 bytes with 400 `VALIDATION_FAILED`. Canonicalize coordinates to six decimals, distances to two, device time to milliseconds. Missing location returns 400 `LOCATION_REQUIRED`. Gateway constructs `X-Attendance-Location`; Attendance requires and revalidates it. After body validation, Gateway rejects check-in and check-out before the session employee’s `joinDate` using the server date in Asia/Jakarta (409 `NOT_YET_JOINED`). Login, session resolve and password change return `joinDate` as YYYY-MM-DD. See [retry rules](database.md#submission-integrity). Return a stable submission receipt with attendance ID, event type and event time.
- History, HR records/detail and monitoring rows include `evidence` and `expiredEvidence` arrays of `CHECK_IN`/`CHECK_OUT` types. Available photos appear only in `evidence`; photos removed by retention appear only in `expiredEvidence`. Both arrays are empty for records without evidence.
- Evidence reads return JPEG bytes after authorization, with `Cache-Control: private, no-store`. Do not expose storage credentials or raw storage URLs. Only `GET /attendances/:id` adds nullable `checkInLocation` and `checkOutLocation` objects with those five fields; legacy, absent or expired evidence returns null. Detail is also `private, no-store`. Lists and summary omit location.
- Return 200 for reads and updates, 201 for creation and 204 for logout or deactivation. Return problem details with `type`, `title`, `status`, `detail`, stable `code` and `requestId`. Translate codes at the UI boundary.
- Codes in use: `INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `PASSWORD_CHANGE_REQUIRED`, `CSRF_REJECTED`, `RATE_LIMITED`, `VALIDATION_FAILED`, `WEAK_PASSWORD`, `EMAIL_TAKEN`, `EMPLOYEE_INACTIVE` (409, reset requires an active employee), `NOT_FOUND`, `UPSTREAM_UNAVAILABLE`, `UPSTREAM_TIMEOUT`, `INTERNAL_ERROR`, `FILE_TOO_LARGE` (over 3 MiB), `IMAGE_TOO_LARGE` (over 12 MP), `UNSUPPORTED_IMAGE`, `LOCATION_REQUIRED` (400, missing device location), `NOT_YET_JOINED` (409, WIB date before the employee join date), `ALREADY_CHECKED_IN`, `IDEMPOTENCY_CONFLICT`, `FORBIDDEN` (HR-only route), `NOT_CHECKED_IN`, `ALREADY_CHECKED_OUT`. `GET /attendances/me` takes `page`, `limit`, `from` and `to` (WIB dates, default the last 30 days, at most 366 days). Evidence reads answer 404 `NOT_FOUND` for missing, expired and other employees' photos alike. `Idempotency-Key` is a UUID v4. A wrong current password on `PATCH /auth/password` returns 401 `INVALID_CREDENTIALS` while the session stays valid.
- Mutations require an allowlisted `Origin` and, once signed in, `X-CSRF-Token` with the `csrfToken` from login or `GET /auth/me`. Logout needs only the `Origin`, so a tab holding an old token can still sign out.

## Failure behavior

| Status | Example |
| --- | --- |
| 400 / 413 / 415 | Invalid fields, oversized upload or unsupported image |
| 401 / 403 / 404 | Invalid session, disallowed action or missing resource |
| 409 | Duplicate email, invalid attendance transition or reused key with changed payload |
| 429 | Rate limited, include Retry-After |
| 500 / 503 / 504 | Unexpected failure, unavailable dependency or upstream timeout |

Login errors must not disclose whether the account exists. Never include stack traces, password hashes or internal network details.

`POST /employees/:id/reset-password` returns 200 `{ employee, temporaryPassword }` once, revokes existing sessions immediately and requires a password change at next login. HR administrators cannot be reset (403 `FORBIDDEN`); inactive employees return 409 `EMPLOYEE_INACTIVE`.

`GET /monitoring/today` takes `q`, `departmentId`, `status` (`BELUM_ABSEN`, `SEDANG_BEKERJA`, `SELESAI`), `page` and `limit`; filters apply before pagination. `GET /monitoring/summary` counts the whole filtered roster for the WIB business date. `GET /attendances` lists submitted records for all employees, including inactive ones, with current directory names; it takes `q`, `departmentId`, `status` (`SEDANG_BEKERJA`, `SELESAI`, `BELUM_LENGKAP`), `from`, `to`, `page` and `limit` (default the last 30 days, at most 366). When Attendance is unavailable these routes return 503 `UPSTREAM_UNAVAILABLE` or 504 `UPSTREAM_TIMEOUT`, never an empty result.
