# Architecture

[README](../README.md) · [HTTP](api.md) · [Persistence](database.md) · [Checks](verification.md)

## Boundaries

```mermaid
flowchart LR
  Web["React web"] -->|HTTPS| Gateway["NestJS Gateway"]
  Gateway -->|REST| Workforce["Workforce"]
  Gateway -->|REST| Attendance["Attendance"]
  Gateway -->|Request limits| Redis
  Workforce -->|Sessions and login limits| Redis
  Workforce --> WDB[(workforce_db)]
  Attendance --> ADB[(attendance_db)]
  Attendance --> Photos[(Private photos)]
```

Keep credentials and employee records in Workforce so provisioning needs one transaction. Attendance owns submissions, photos and historical queries. Gateway provides the browser contract and joins read results. HTTP supports multipart and binary responses without a broker. One MySQL server can host both databases with separate grants.

Use NestJS with Express, Prisma, DTO validation, NestJS Axios, Helmet, Pino and Terminus. Each service owns its config and build. Share only transport contracts and tooling.

## Request trust

1. Gateway applies request limits and strips all client-supplied internal identity and service headers. Use a trusted request ID on both HTTP hops. Never log cookies, authorization values, passwords, media or request bodies containing personal data.
2. Workforce verifies Argon2id credentials, issues a random opaque session with a 12-hour absolute TTL and stores it in Redis. Gateway sets a host-only HttpOnly cookie, SameSite=Lax, Secure over HTTPS. Protect mutations against CSRF, including multipart requests. Restrict browser origins.
3. On every protected request, Gateway calls Workforce to resolve the session, active status, role and password-change restriction. Do not cache this result across requests. If validation is unavailable, deny the operation with a service error.
4. Gateway constructs actor context from the result and authenticates to each downstream service with a distinct internal secret. Check the secret and enforce action plus target ownership in the receiving service. Never accept an employee identifier from a personal attendance request.
5. Use separate Redis keys for request limits, account-based failed logins and sessions. Rotate sessions on password change and invalidate on logout. Apply the [revocation rule](database.md#workforce) on reset or deactivation.

Static service credentials assume an isolated local network or HTTPS with restricted origins in the live environment. Rotate exposed secrets. A shared secret cannot prove individual user identity on its own.

## Composition

- **Today.** Workforce paginates eligible employees by department and search. Fetch today's rows for the page with one Attendance batch. A missing row has meaning only after a successful response.
- **Summary.** Use all matching employee IDs in bounded batches, independent of page size. Reconcile counts to the eligible roster. Do not offer a daily status filter until it can be applied before pagination.
- **History.** Resolve employee filters including inactive accounts first. Attendance applies dates, employee IDs and status before pagination. Batch-fetch identities for the returned page. Short-circuit an empty match.
- **Failures.** Set bounded HTTP timeouts. Never convert upstream failure to zero counts. Avoid per-row requests and automatic mutation retries. Use [submission replay](database.md#submission-integrity) for uncertain writes.

## Local environment

Run four app containers, Redis, MySQL and persistent private storage via Compose. Publish web and Gateway only. Run migrations before seeding each database. Pass deterministic employee fixture IDs between seeds. Restarting must preserve user changes. Keep example credentials local to fictional development data.

## Hosting plan (not built)

The submission runs locally only. This section records how a hosted demo would be assembled.

Plan separate [Vercel projects](https://vercel.com/docs/monorepos) from one workspace. Route browser requests through same-origin [rewrites](https://vercel.com/docs/routing/rewrites) to Gateway. Treat services as externally reachable until access restrictions are verified.

| Verify early | Go/no-go evidence |
| --- | --- |
| [NestJS Functions](https://vercel.com/docs/frameworks/backend/nestjs) | Four builds resolve workspace dependencies. Internal calls require valid service credentials. |
| Managed MySQL and Redis | Two isolated database grants, connection budgets, TLS and session TTL work within confirmed plan limits. |
| [Request limits](https://vercel.com/docs/functions/limitations) | A permitted photo survives multipart overhead and every hop. Test timeout and oversize responses. |
| [Private Blob](https://vercel.com/docs/vercel-blob/private-storage) | Use a storage adapter instead of local disk. Unauthorized direct reads fail. Browser responses are private and uncached. |
| [Cron](https://vercel.com/docs/cron-jobs) | For P1, invoke the same cleanup job as local scheduling through a protected trigger. Avoid duplicate schedulers. |

Providers, cost and deployment access are unconfirmed. Use synthetic evidence for rehearsal. Limit demo access, explain photo handling before capture, and arrange deletion after review even if scheduled cleanup is deferred.
