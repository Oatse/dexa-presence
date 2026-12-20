# Acceptance checks

[Plan](../PLAN.md) · [Rules](../CONTEXT.md) · [HTTP](api.md)

These are expected outcomes. Record execution evidence in CI and the [current handoff](../PLAN.md#handoff). Use fictional data, an isolated MySQL instance, Redis and disposable photo storage.

## Quality gates

Run lint and TypeScript checks, then unit and integration suites, build all four applications and run critical browser journeys. Use Jest and Supertest for backend behavior, Vitest and React Testing Library for UI, and Playwright for browser flows. Control time in date tests. Simulate camera input only in automation. Rehearse on a real phone over HTTPS.

| ID | Exercise | Pass condition |
| --- | --- | --- |
| V01 | Bootstrap clean, restart, then interrupt a service | Migrations and seed repeat safely, data survives, health reports failure, internal requests without credentials fail |
| V02 | Create two employees concurrently, duplicate an email and force account creation failure | Unique NIKs, duplicate rejected, no partial employee, temporary credential shown once |
| V03 | Sign in by both identifiers, force password change, test invalid credentials, throttling, CSRF and logout | Restricted access until changed, generic failures, rate limit enforced, forged mutation rejected, old cookie unusable |
| V04 | Try client role injection, HR routes as employee and admin edits. Deactivate, reactivate and reset password | Unauthorized actions denied. Previously issued sessions stay invalid even after simulated Redis cleanup failure |
| V05 | Check out before check-in, cross WIB midnight with an open session, then start a new day | Invalid transition blocked, yesterday remains incomplete, today accepts a new session |
| V06 | Submit ten concurrent attempts for one user and day, then race two checkouts | Exactly one row per day, one evidence and one stored photo per accepted action, no abandoned files |
| V07 | Lose the response after commit, replay across midnight, change the payload, then try a different owner | Original receipt only for matching owner, action, key and bytes. No duplicate write or cross-user data leak |
| V08 | Send malformed, oversized and over-pixel-limit files. Test private read, storage failure and transaction rollback | Invalid files rejected, metadata removed, owner and HR only, no false success or unreferenced file after reconciliation |
| V09 | Use a roster larger than one page, inactive history and an unavailable Attendance service | Correct summary across pages, filters applied before pagination, batch lookups and explicit outage state |
| V10 | Deny camera, retake, lose connection, retry and navigate away | Helpful recovery, no mirrored output, retry without recapture, no active camera tracks after leaving |
| V11 | Run reviewer journey below using two browser contexts | Independent sessions, correct role navigation, readable mobile and desktop views, keyboard access and accurate UI states |
| V12 | Rehearse the live build from a fresh browser | HTTPS capture, session cookie, private retrieval, provider limits and protected service routes verified |
| V13 | Run retention twice, including an interrupted deletion | Retry succeeds, evidence marked expired, attendance unchanged, recent photo intact |
| V14 | Reuse identical normalized photos on two distinct events and replay one event | HR sees a warning for reuse, submission accepted, retry alone adds no warning |
| V15 | Follow README from a clean clone as a reviewer | Setup and tests match docs, links resolve, shared material has no secrets, real employee records or unsupported claims |
| V16 | Submit required device locations on both actions; deny/omit location, cross the join date at WIB midnight, reorder JSON, race/retry with changed metadata, read as owner/HR/other employee and expire evidence | Missing location fails with 400 LOCATION_REQUIRED and cannot be sent by the camera; pre-join submissions fail with 409 NOT_YET_JOINED after input validation. Legacy null-location rows still display; V06–V08 still pass; locations remain separate, canonical and detail-only; invalid/duplicate/oversized metadata fails with 400, payload changes with the same key fail with 409; private detail, redacted logs, unchanged normalized-photo hash. Web checks also cover consent/denial/timeout, frozen retries, accessible stamp and optional map privacy/fallback |

## Reviewer journey

1. In an HR session, find an employee and create another. Copy the one-time credentials privately.
2. In a separate browser context, sign in as that employee, change the password and open Beranda.
3. Capture a check-in, verify the working state, check out and inspect both photos in history.
4. Return to HR. Find the same attendance in both tabs. Verify read-only detail and totals.
5. Deactivate the employee. Refresh the employee tab and verify access is denied. Confirm HR still sees the submitted history.

Suggested local seed for repeatability: one HR account, 25 active and five inactive employees across eight fictional departments, with 30 days of mixed history relative to today. Include one employee awaiting first login and one eligible for today's check-in.
