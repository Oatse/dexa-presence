# Interface guide

[Product rules](../CONTEXT.md) · [API](api.md) · [Checks](verification.md)

## Direction

Use Indonesian copy, an original Dexa Presence wordmark and a minimalist white workspace with a grey desktop sidebar and one inset white content panel. Describe the project as an assessment prototype. The red is sampled from the Dexa favicon and carries no claim of official brand approval.

| Token | Starting choice |
| --- | --- |
| Primary / hover / soft | `#B0211A` / `#951C16` / `#FEF3F2` |
| Canvas / surface / border | `#F4F5F7` / `#FFFFFF` / `#E5E7EB` |
| Text / secondary | `#18181B` / `#52525B` |
| Type / icons | System sans (-apple-system, BlinkMacSystemFont, Inter fallback, Segoe UI), 13–14px UI, tabular numerals, Lucide |
| Tables | Flush sections, full hairline grid, ~40px rows, muted 12px header, light hover |
| Rhythm | 4px scale, 8px controls / 16px main panel, restrained 150–200ms transitions |

Reserve red for primary actions, selected navigation and focus. Combine destructive actions with an explicit verb, icon and confirmation. Label every status in text. Status pills: Belum Absen grey, Sedang Bekerja blue, Selesai green, Belum Lengkap amber; form errors use amber, never red. Target WCAG 2.2 AA and verify before claiming conformance.

## Build in journey order

| Surface | Interaction | Recovery |
| --- | --- | --- |
| Login | NIK or email, password, forced change when required | Generic failure, actionable throttling feedback |
| Beranda | WIB clock, today's state, one primary action and recent history | Recheck state on return, retry fetch on failure |
| Kamera | Live preview, capture, review, retake, confirm | Keep confirmed image on network failure |
| Riwayat Absensi | Filtered personal records, time interval and protected evidence | Explain expired or unavailable photos |
| Profil & Keamanan | View identity, change password, log out | Clear session-specific data on logout |
| Data Karyawan | Search, filter, create, edit, deactivate, reset and reactivate | Explain conflicts and show issued credentials once |
| Monitoring Absensi | Today and history tabs, full summary, employee detail and photo viewer | Distinguish unavailable data from empty results |

Use the existing mobile bottom navigation on a full-bleed white surface. Desktop uses a grey sidebar (240px, collapsible to a 64px rail with local persistence), a bottom account popover with logout, and a white bordered panel inset 12px from the window. Filters sit in a slim toolbar; monitoring totals use a compact strip. Beranda shows real personal 30-day totals and five recent records; HR also sees today’s office summary. Each data block can load or fail independently of the attendance action. Maintain keyboard navigation, visible focus, reduced motion, explicit labels and usable small-screen layouts. Provide loading, empty, failure and retry states where relevant.

## Capture details

Request video only through getUserMedia on HTTPS or localhost. Prefer the front camera. Mirror only the live front-facing preview. Stop all tracks on capture, cancel and unmount. Start a new stream for retake. Target JPEG quality 0.8 and 1280px longest edge for transfer.

Show separate guidance for permission denial, missing hardware, a busy camera and an insecure origin. If retry fails, suggest another device or HR contact. A retake starts a new submission. Disable submit while pending.

## Component boundaries

- React + Vite, React Router, Tailwind, shadcn/ui primitives and Sonner. Customize actual business components such as CameraCapture, AttendanceCard, DataTable and EvidenceViewer.
- TanStack Query owns remote state. Invalidate affected views after mutations. TanStack Table consumes server pages. Store shareable filters in the URL and reset pagination when filters change.
- Use React Hook Form and Zod for forms, date-fns for display, local state for dialogs and a dedicated camera hook for media resources. Never persist photos or passwords in browser storage.
