# Glemser

`.specify/memory/constitution.md` governs this repository. Read it before changing behaviour.

Two of its rules are the ones sessions actually break:

- **Branch before editing.** Run `git branch --show-current` before your first file change.
  If the branch is not yours, create `NNN-slug` and work there — specs included. Another
  session may be on this branch right now.
- **Spec first.** No implementation code before that feature's `spec.md`, `plan.md` and
  `tasks.md` exist, with blocking `[NEEDS CLARIFICATION]` markers resolved.

FR and SC numbers are one append-only sequence across all specs, assigned in the order they
are written, never restarted per spec. Take the next free number; the code cites them.

Keep specs short. Reading time is the scarce resource, not disk.
