# One-day delivery plan

[Handoff](#handoff) · [Boot](#phase-1) · [Login](#phase-2) · [First demo](#phase-3) · [Complete scope](#phase-4) · [QA](#phase-5) · [Extras](#phase-6) · [Package](#phase-7)

**Goal for one focused session** — a reviewer can run the full employee and HR journey from a clean clone. The recruiter deadline remains 22 December 2026, with no confirmed cutoff time.

## Handoff

| State | Current value |
| --- | --- |
| Completed | Phase 1 except 1.4; Phase 2; 3.1 attendance rules; 3.2 camera check-in with validated, privately stored evidence |
| Next | 3.3 first demo: today's check-ins in an HR list and the protected photo viewer. 1.4 waits for the hosting decision |
| First demo | Employee signs in, takes a photo and HR sees the saved evidence |
| Evidence | Root gates pass. `pnpm test:db` (13 tests, real MySQL) passed twice: check-in writes one row, one evidence and one file; identical replay (also after WIB midnight) returns the original receipt; changed photo or other owner with the same key gives 409; failed transactions and concurrent attempts leave no file. Removing the file cleanup turns 3 tests red. `pnpm test:e2e` (16 tests) passed twice, including a fake-camera check-in through the browser and 413/415 rejections. Stored photos are 0600 in a 0700 directory with no EXIF or ICC. Locally, build images one at a time if Docker DNS fails under parallel builds |
| Open dependencies | Live MySQL and Redis providers, account limits, Vercel access and submission channel |

## How to use this plan

- **Core path** — 1 → 2 → 3 → 4 → 5 → 7. Build the UI and API together for each journey. Run its [acceptance cases](docs/verification.md) before checking off the work.
- **Overlap** — Prepare fixtures and UI tokens while images build. Run the full test suite during documentation review.
- **Stop rule** — Reserve the final part of the session for verification and packaging. Skip Phase 6 if a P0 check is red. Record any outstanding failures. Recheck the release after optional changes.

## Phase 1

**Boot a working stack**

- [x] **1.1 Workspace.** Inventory Node, pnpm, Docker and Git. Choose compatible versions, pin the toolchain and create the four [app boundaries](CODEMAP.md). Set strict TS, lint, format and shared scripts.
- [x] **1.2 Infrastructure.** Configure Compose, example environment, two MySQL databases and restricted users, Redis and a persistent private volume. Add readiness checks.
- [x] **1.3 First request.** Route one gateway call to each service. Enforce internal credentials, propagate a request ID and return bounded timeout errors. Start CI with lint, types and builds.
- [ ] **1.4 Feasibility.** Check [live deployment constraints](docs/architecture.md#live-demo) against actual account limits. Record unverified items in Handoff. Prepare a local route for each external dependency.

**Exit — V01.** A clean workspace boots and can distinguish a healthy dependency from an unavailable one.

## Phase 2

**Get both roles signed in**

- [x] **2.1 Persistence.** Add Workforce migrations. Seed one department, one HR administrator and one employee eligible to check in. Make seeding repeatable.
- [x] **2.2 Authentication.** Implement session creation, password change, logout, CSRF, rate limits and account status checks. Exercise the flow through Gateway.
- [x] **2.3 Shell.** Establish design tokens, shared API client, role navigation and feedback states. Connect login, forced password change, profile and logout.
- [x] **2.4 Contract.** Publish initial Swagger examples and add an authentication test with real MySQL and Redis.

**Exit — V03.** Two browser contexts reach the employee and HR screens through the real Gateway.

## Phase 3

**Demonstrate camera capture and HR review before building the full directory**

- [x] **3.1 Attendance rules.** Write time-boundary tests, migrations and state derivation. Prevent duplicate sessions and checkout without check-in.
- [x] **3.2 Evidence.** Connect the camera, retake and today's card to image validation, transactional check-in and private storage.
- [ ] **3.3 First demo.** Show today's check-in in an HR list. Open the protected photo and verify its timestamp against the employee view.
- [ ] **3.4 Complete the journey.** Connect atomic checkout, personal history, idempotent retries and cleanup. Test concurrent uploads and failure recovery.

**Exit — V05–V08, V10.** HR sees the actual submission. A retry creates no extra record or file.

## Phase 4

**Complete the assessment scope**

- [ ] **4.1 Employee CRUD.** Implement directory, departments, creation, update, logical deletion and reactivation through UI and API. Verify automatic NIK and transactional provisioning.
- [ ] **4.2 Account controls.** Add credential handoff, password reset and immediate revocation. Test restricted actions and target roles.
- [ ] **4.3 Monitoring.** Expand fixtures. Finish daily and historical tabs with batch reads, totals, filters, pagination, inactive history and outage handling.
- [ ] **4.4 UX.** Complete mobile layouts, keyboard navigation and recovery states. Rehearse both journeys using an HR-created account.

**Exit — V02, V04, V09, V11.** Both roles complete their journeys without using Swagger or manual database changes.

## Phase 5

**Verify the release candidate**

- [ ] **5.1 Automation.** Run [the quality gates](docs/verification.md#quality-gates) in CI. Resolve flaky tests, accidental secrets, browser errors and broken authorization.
- [ ] **5.2 Rehearsal.** Start from a clean clone and empty volumes. Rehearse the reviewer path, then restart with populated volumes. Verify mobile camera and desktop keyboard navigation.

**Exit — V01–V11.** Record actual results in Handoff. Resolve P0 defects before expanding scope.

## Phase 6

**Optional enhancements · P1 after the core package is ready**

- [ ] **6.1 Vercel demo.** After authorization, deploy with isolated test data, verify V12 and set a teardown date. Keep local review available.
- [ ] **6.2 Retention.** Implement expiration, retryable deletion and the expired evidence UI. Verify V13.
- [ ] **6.3 Duplicate photos.** Add optional exact-match warnings for HR. Verify V14.
- [ ] **6.4 Walkthrough.** Record a short demo with fictional accounts. Hide passwords and sensitive request data.

**Exit.** Repeat affected checks and 7.1–7.2 after changes. If hosting is blocked, prioritize a recorded local walkthrough.

## Phase 7

**Package the verified build**

- [ ] **7.1 Documentation.** Update [README](README.md) with verified setup, sample flow, test commands, screenshots and working links. Reconcile planned paths, diagrams and API docs with the implementation.
- [ ] **7.2 Final review.** Run V15. Record limitations and omitted P1 items. Prepare the final revision and check the recruiter's instructions.
- [ ] **7.3 Delivery.** Confirm recipient, channel and access. Share only with explicit authorization. Record the submitted revision and schedule demo data removal.

**Exit.** A reviewer can reproduce the assessment independently. Track actual delivery separately from readiness.
