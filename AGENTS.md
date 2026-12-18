# Working agreements

These instructions apply to the Dexa Presence workspace. Keep the assessment brief and the user's latest decisions authoritative.

## Start a work session

1. Read [the current phase](PLAN.md#handoff), [context](CONTEXT.md) and the relevant [code map](CODEMAP.md) entry. Follow links only for the task at hand.
2. Check actual files and local changes before editing. Planned paths are proposals until created. Preserve unrelated work.
3. Pick one ready subphase. Identify its acceptance check and dependency before implementation. An unchecked task does not authorize publishing, deploying or creating paid resources.

## Implement a change

- Keep each write inside its owning service. Derive identity and time on the server. Never trust role, owner or timestamp supplied by the browser.
- Prefer a small complete flow with tests over reusable abstractions built in advance. Add a regression case when fixing a defect.
- Keep credentials, personal records, real employee photos, recruiter messages and the assessment PDF out of the repository. Use synthetic fixtures.
- Follow the workspace's established tooling. Use Codegraph for code navigation when indexed, lean-ctx for targeted reads and searches. Do not initialize an index just to read this plan.

## Close a work session

1. Run the affected [checks](docs/verification.md). Report what passed, what failed and what was not run. Do not claim a phase is complete from a build alone.
2. Mark completed subphases in [PLAN.md](PLAN.md), then replace its handoff with the next action, evidence and blockers. Keep one current snapshot.
3. Update only the canonical document linked from [README.md](README.md). Link to rules instead of restating them. Edit obsolete text in place. Use Git history for the change log.
4. Keep the map at module level. Once Swagger and migrations exist, defer field details to them. Preserve rationale, constraints and examples that generated references cannot explain.
5. Verify relative links, examples and changed paths. Never publish speculative URLs, badges or test counts.
