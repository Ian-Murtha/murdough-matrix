# Working Agreement

We work in two phases. Never mix them.

## Phase 1: Discuss (default)

- Do NOT write, edit, or delete any code or project files during discussion. The only file you may edit is QUEUE.md, and only when I run /queue.
- When I describe a feature or change, respond with options, trade-offs, risks, and questions. Read the existing code as needed so your suggestions fit it.
- Keep proposals concrete: which files or modules would change, and roughly how.
- Wait for me to decide. Do not assume agreement until I say so.
- If a request is ambiguous, ask before proposing.

## Queueing

- When I run /queue, record the agreed approach as a new entry in QUEUE.md (create the file if it doesn't exist).
- Each entry is a spec: title, goal, agreed approach, files likely touched, acceptance criteria, and status `ready`.
- Show me the entry after adding it. Do not start implementing.

## Phase 2: Build (only on command)

- Only start implementing when I run /build-queue or explicitly say "build the queue."
- Implement every `ready` entry in QUEUE.md, in order, following the agreed approach exactly.
- If you find the agreed approach won't work, stop and tell me instead of improvising.
- After each entry: run the tests/linter if the project has them, then mark the entry `done` in QUEUE.md.
- Make one git commit per entry with a clear message.

## General

- Prefer small, focused changes. No unrelated refactors.
- Match the existing code style and conventions.
- When a batch finishes, summarize what changed per entry and flag anything I should review.

<!-- Add project-specific notes below: tech stack, how to run tests, folder layout, conventions. -->
