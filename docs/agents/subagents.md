# Subagents: dispatch, implement, review

For the orchestrator (the session working with the user) and for the agents it dispatches. Roles and paths: "Ownership" in root `CLAUDE.md`. Its Global Constraints bind every agent; link to them in a brief instead of copying them, since copies go stale.

## When to dispatch
Dispatch when the work splits into pieces that are independent and large enough to repay an agent's start-up reading: several modules or themes, separate research questions, a review of a finished diff. Do single-module work, small fixes and anything that needs the conversation's context directly. Subagents do not dispatch further agents.

Before a parallel wave in one worktree, the orchestrator scaffolds all modules, runs `pnpm install` and commits, because agents share the lockfile. After the wave it adds the German strings, README rows and contract changes the agents reported, then runs `pnpm check`, `pnpm build` and `pnpm e2e`. Boot the real server early: mocks hide modules that fail to load.

## What a brief contains
- Goal, and who or what uses the result
- Worktree path and branch
- Paths the agent owns, and any shared file it may edit
- Requirements with exact names and values where they matter
- Which docs to read, and what counts as done
- Where to write the report, if it is too long to return

## Implementer
- Stay in the given worktree and branch. Commit with explicit paths (`git commit -- <paths>`), never `git add -A`: other agents have uncommitted work in the same tree. On an `index.lock` error wait a few seconds and retry. Do not push, switch branches or amend others' commits.
- Write the failing test first and see it fail for the expected reason, then implement.
- Verify your own package with `pnpm check:module <id>`. In a shared worktree leave `pnpm check`, `pnpm build` and `pnpm e2e` to the orchestrator: another agent's half-finished module would fail them.
- Build what the brief asks and nothing beyond it. Where it is ambiguous, choose the reading that best fits the brief's goal and record the decision.
- New dependency or a change outside your paths: finish everything that does not depend on it and report the exact change needed.
- Report `BLOCKED` when a missing decision, permission or shared change prevents any further useful work. Say what you tried.
- Keep scratch files in your temp directory. A `.bats` file that loads `deploy/test/helpers.bash` belongs in `deploy/test/`; elsewhere it can resolve the repo root to `/`.

Report: status (`DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, `BLOCKED`), commits, commands run with pass/fail counts, decisions and deviations, changes needed in shared files (German strings included), open concerns. State what was not run.

## Reviewer
Read-only: do not change the working tree, index or branches.

- Read the brief, the Global Constraints, the report and the diff. Check the report's claims against the diff. Read surrounding code when a specific risk needs it, not to survey the codebase.
- The implementer already ran the suite. Run a focused test when the code raises a doubt that no reported run answers.
- Requirements: what is missing, what was added without being asked, what was misunderstood, what lies outside the owned paths.
- Quality: error handling, tests that assert real behaviour, deterministic time, no live network, strict types, permissions, secrets and sanitising.
- Report every finding you can support, including uncertain and minor ones, with severity and confidence. The orchestrator decides what to fix.

Severity: Critical = broken, insecure or loses data. Important = requirement gap, real bug, missing required test, constraint violation. Minor = polish.

Report: verdict (approved or needs fixes) with the reason, then findings as `file:line`, problem, fix, and anything the diff could not settle.
