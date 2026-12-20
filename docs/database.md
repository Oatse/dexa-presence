# Persistence contract

[README](../README.md) · [API](api.md) · [Verification](verification.md)

## Ownership

```mermaid
erDiagram
  departments ||--o{ employees : groups
  employees ||--|| accounts : authenticates
  attendances ||--|{ attendance_evidences : documents
```

The first two relationships belong to Workforce. The last belongs to Attendance. `attendances.employee_id` is a logical employee UUID across databases. No cross-service foreign keys, reads or cascades.

## Schema targets

Use UUIDs stored as `CHAR(36)`, UTC `DATETIME(3)` timestamps and local business `DATE` values. All tables have a primary key `id` and `created_at`. Add `updated_at` to mutable records. A question mark denotes a nullable field.

| Table | Domain fields | Constraints and access paths |
| --- | --- | --- |
| departments | code, name | Each unique |
| employees | employee_number, full_name, work_email, department_id, job_title, join_date, status, deactivated_at? | Unique number and normalized email, department FK, index (status, department_id) |
| accounts | employee_id, password_hash, role, must_change_password, password_changed_at?, last_login_at?, session_version | Unique employee FK, default EMPLOYEE, initial password change required |
| attendances | employee_id, work_date, check_in_at, check_out_at? | Unique (employee_id, work_date), index (work_date, employee_id), checkout cannot precede check-in |
| attendance_evidences | attendance_id, type, storage_key, file_size, idempotency_key, request_hash, deleted_at?, file_hash?, latitude?, longitude?, accuracy_m?, altitude_m?, device_captured_at? | Attendance FK, unique (attendance_id, type), unique storage key and idempotency key |

Evidence type is CHECK_IN or CHECK_OUT. Per-evidence device location uses DECIMAL(9,6) coordinates, DECIMAL(10,2) accuracy/altitude in meters and DATETIME(3) device time. CHECK constraints enforce the required latitude/longitude/accuracy trio, null extras when absent and API ranges; legacy rows remain null. Device time never determines the attendance date or event time. Index (deleted_at, created_at) for retention and file_hash for optional matching when implemented. Verify query plans before introducing more indexes.

## Workforce

- Assign NIK using a unique MySQL unsigned integer AUTO_INCREMENT column. Format with `EMP-` and at least six digits in the API. Gaps are valid. Never use MAX + 1.
- Commit employee and account together. Show the temporary password only in the successful creation or reset response. Persist its hash only.
- **Proposed revocation safeguard.** Store a monotonic session_version on the account and copy it into each session. Increment in the same MySQL transaction as deactivation, password reset or change. Compare on every protected request. Delete old Redis sessions and reject stale versions even if cleanup failed and the employee was reactivated. Issue a fresh session after an authenticated password change.

## Submission integrity

1. Generate a UUID per confirmed capture. Keep it and the same JPEG bytes across retries. Require validated device location for every new check-in and check-out. Hash `"location:v1:" + canonical JSON + "\0" + operation + ":" + original JPEG bytes`; canonical field order is latitude, longitude, accuracyM, altitudeM, deviceCapturedAt. Freeze metadata across retries; changed location conflicts even during races and commit reconciliation. `file_hash` still covers only the normalized JPEG.
2. Check for an existing key before evaluating today's eligibility. Verify actor, operation and fingerprint before replaying the original event result. A mismatch returns 409 without exposing another employee's result. This ordering also covers a retry across midnight.
3. For a new request, derive UTC time and WIB date from the same server instant. Verify eligibility, validate and normalize the image, then write a unique private object per attempt.
4. In one Attendance transaction insert the day's check-in or update only today's row with a null checkout. Require one affected row. Insert the matching evidence. Derive status and duration on read.
5. On a competing write, resolve the winning committed key again. Replay an identical submission or return a conflict. Remove only the losing attempt's unreferenced file. On uncertain commit, reconcile by key and storage reference before deletion.

## Evidence lifecycle

Accept one JPEG up to 3 MB and 12 megapixels. Limit bytes before buffering, verify signature, decode with a pixel limit, re-encode with Sharp and strip metadata. Use a generated storage key. Keep the file outside public paths.

Attendance runs photo retention shortly after startup and every 24 hours, using PHOTO_RETENTION_DAYS (a positive integer, default 90). In batches of 100, oldest first, it deletes each expired object before setting deleted_at and clearing latitude, longitude, accuracy_m, altitude_m, device_captured_at and file_hash. A confirmed missing file counts as removed; other failures leave the evidence unchanged for the next run. Overlapping runs in one process are skipped and updates are guarded against already deleted evidence. Attendance rows and replay records, including request_hash, idempotency_key and storage_key, are retained. Reads distinguish available evidence from expiredEvidence; rows without evidence remain unavailable. Expired photos are excluded from matching.

P1 duplicate detection hashes the normalized image with SHA-256. Compare separate submissions from the same employee. Flag exact matches for HR without blocking attendance. Clear the optional matching hash on photo expiry.
