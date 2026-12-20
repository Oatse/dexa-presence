# Product context

**Objective.** Deliver a small web application whose full-stack behavior a reviewer can verify in one sitting. The UI is in Bahasa Indonesia. Technical documentation and code identifiers use English.

## What the assessment asks for

| Requirement | Reviewer evidence |
| --- | --- |
| TypeScript or JavaScript, NestJS, React and a supported database | TypeScript applications and MySQL migrations |
| Database design, connectivity and microservice APIs | Two service-owned schemas and a working HTTP integration |
| CRUD through an API | HR creates, reads, updates and logically deletes employees |
| Employee login, WFH attendance, date, time and photo upload | Authenticated capture with server time and private evidence |
| HR creates and updates employees, views submitted attendance only | Employee directory and read-only attendance views |
| Frontend API integration and custom components | Camera capture, stateful attendance card and shared table |

## Product decisions

These are assessment assumptions. Dexa's internal attendance policies are unknown.

**Access.** An HR administrator is also an employee with personal attendance access. Only a seeded HR account can administer regular employees. HR cannot modify administrator accounts, assign roles or change submitted attendance. Employees can view only their own records and photos.

**Employment.** HR enters full name, work email, department, job title and join date. The system issues an immutable NIK such as `EMP-000042`. Employees sign in with NIK or email. The first login and every HR password reset require a password change. Until then only own identity, password change and logout are accessible.

**Deactivation.** Remove the employee from the default active directory, block existing sessions on their next protected request and retain history. Reactivation keeps the NIK and requires a fresh login. Email and NIK remain reserved.

**Attendance.** One session per employee per Asia/Jakarta calendar date. Both actions require a fresh camera capture in the UI. Store server time in UTC. No overnight checkout, automatic checkout, attendance edits or gallery input. Camera failure leads to troubleshooting and HR contact. Device-reported location is required for each submission so the company can review WFH location; it is not proof of presence. Check-in and check-out are allowed only from the employee’s join date, based on the server date in Asia/Jakarta. A photo alone cannot establish location or liveness.

| Condition | Display |
| --- | --- |
| Active employee, no record today | Belum Absen |
| Today's check-in only | Sedang Bekerja |
| Both timestamps present | Selesai |
| Past check-in without checkout | Belum Lengkap |

Duration is the elapsed interval between the two timestamps. Missing checkout leaves duration blank. A missing record does not establish absence. Yesterday's incomplete record never blocks today.

**Monitoring.** Today's view includes active employees who have joined by the business date. History includes submitted records even after deactivation and uses current directory names and departments. No historical department snapshots.

## Boundaries

[The plan](PLAN.md) owns priority and timing. Defer corrections (possible H+2 window), invitations, administrator management, shifts and SSO. Exclude geofencing, location tracking and GPS-based decisions, biometrics, payroll, leave, attendance scoring and event infrastructure. Reopen scope only when a requirement or verified blocker changes.
