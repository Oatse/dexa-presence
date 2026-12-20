# One-day delivery plan

[Handoff](#handoff) · [Boot](#phase-1) · [Login](#phase-2) · [First demo](#phase-3) · [Complete scope](#phase-4) · [QA](#phase-5) · [Extras](#phase-6) · [Package](#phase-7)

**Goal for one focused session** — a reviewer can run the full employee and HR journey from a clean clone. The recruiter deadline remains 22 December 2026, with no confirmed cutoff time.

## Handoff

| State | Current value |
| --- | --- |
| Completed | Phase 1 except 1.4; Phase 2; Phase 3; shared UI system; 4.1 employee lifecycle; 4.2 password reset with revocation; 4.3 monitoring (today with whole-roster summary and filters before pagination, HR history including inactive employees, attendance detail, explicit outage state, synthetic 30-day seed); 4.5 sortable tables (four server-paginated lists, URL state and accessible desktop headers); 4.4 UX (reviewer journey with an HR-created account at 1280 and 390 px, keyboard paths, recovery states). Phase 4 exit met; 5.1 automation (authorization matrix over every OpenAPI operation, browser-error guard on every UI test, gitleaks history scan in CI, WIB-midnight guard) |
| Next | 5.2: real phone camera over HTTPS (needs the user's phone and a HTTPS route), then Phase 5 exit review. 1.4 waits for the hosting decision |
| First demo | Employee signs in, takes a photo and HR sees the saved evidence |
| Evidence | Attendance rules (2026-12-20): location required at both HTTP boundaries, join date enforced in WIB, Beranda locks actions before the join date; root gates, `pnpm test:db` (64 tests) and `pnpm test:e2e` (48 tests) pass on an isolated stack. 4.5 sortable tables (2026-12-20): root gates, `pnpm test:db` (64 tests, real MySQL ordering incl. department name, tie-breakers and null last) and `pnpm test:e2e` (47 tests) pass on an isolated stack. Phase 5 rehearsal (2026-12-19): clean clone of `main` following README on a separate Compose project: install, `stack:up`, repeat `db:migrate`, root gates, `test:db` and 39 e2e tests passed on empty volumes, again after a restart and after `stack:down`/`stack:up` with populated volumes; with Attendance stopped `/health` returned 503 naming it, then 200 after recovery. Phase 4 exit (V02, V04, V09, V11): root gates pass; `pnpm test:db` (49 tests, real MySQL) passed and `pnpm test:e2e` (37 tests) passed twice on one stack, including the reviewer journey in two browser contexts at 1280×900 and 390×844 (HR creates the account, forced password change, check-in and check-out with photos, HR today summary, history detail, deactivation revokes the session and history stays with Nonaktif), keyboard paths (skip link, dialogs, menu, tabs, nested photo Escape), recovery (expired session returns to the requested page, offline and gateway errors offer retry, 429 login message, no double submit) and no horizontal scroll on any route. Phase 3 exit (V05–V08, V10) recorded in git history |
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
- [x] **3.3 First demo.** Show today's check-in in an HR list. Open the protected photo and verify its timestamp against the employee view.
- [x] **3.4 Complete the journey.** Connect atomic checkout, personal history, idempotent retries and cleanup. Test concurrent uploads and failure recovery.

**Exit — V05–V08, V10.** HR sees the actual submission. A retry creates no extra record or file.

## Phase 4

**Complete the assessment scope**

- [x] **4.1 Employee CRUD.** Implement directory, departments, creation, update, logical deletion and reactivation through UI and API. Verify automatic NIK and transactional provisioning.
- [x] **4.2 Account controls.** Add credential handoff, password reset and immediate revocation. Test restricted actions and target roles.
- [x] **4.3 Monitoring.** Expand fixtures. Finish daily and historical tabs with batch reads, totals, filters, pagination, inactive history and outage handling.
- [x] **4.4 UX.** Complete mobile layouts, keyboard navigation and recovery states. Rehearse both journeys using an HR-created account.
- [x] **4.5 Sortable tables.** Validate and sort all four paginated lists on the server; keep desktop header direction and pagination in the URL, with stable tie-breakers, null values last and regression tests.

**Exit — V02, V04, V09, V11.** Both roles complete their journeys without using Swagger or manual database changes.

## Phase 5

**Verify the release candidate**

- [x] **5.1 Automation.** Run [the quality gates](docs/verification.md#quality-gates) in CI. Resolve flaky tests, accidental secrets, browser errors and broken authorization. Require device location for submissions and enforce the employee join date in WIB; retain legacy evidence reads (V16).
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
