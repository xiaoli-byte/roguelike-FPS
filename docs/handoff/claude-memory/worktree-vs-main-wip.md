---
name: worktree-vs-main-wip
description: Worktree sessions start from the last commit, not main's working tree; a hook blocks editing main from a worktree session
metadata:
  node_type: memory
  type: project
  originSessionId: 41d80f90-d523-4b38-a0a1-29217c8a63bb
  modified: 2026-10-03T08:04:17.362Z
---

Worktree sessions under `.claude/worktrees/*` start from the last **commit**, so any uncommitted work in the main checkout `I:\projects\roguelike-FPS` is invisible to them; a PreToolUse hook refuses Edit/Write on main-checkout paths from a worktree session.

History: until 2026-10-03 main carried a large uncommitted WIP (hero select, reactions, arsenal, demon_blade) on top of `068f5e7`; it was committed and pushed as `129e897`. The prewarm-projectile worktree (`claude/infallible-khayyam-145fa0`, based on `068f5e7`) mirrored that WIP and its `projectile-prewarm.patch` was applied to main before the commit, so it already ships in `129e897` (no separate merge needed). A second machine (same GitHub account) also pushes to origin/master — always `git fetch` and check before committing/pushing.

**Why:** Tasks reference code that may exist only in main's working tree; other sessions edit main concurrently.

**How to apply:** Before spinning off a worktree task, prefer committing main's WIP first so the worktree sees it. If main has WIP, a worktree session should mirror main's working tree (`git -C <main> ls-files -m -o --exclude-standard` → copy), work there, and hand back a patch that `git -C <main> apply --check` accepts. The worktree has no node_modules; npm/Vite resolve them from the main checkout. Main's dev server on :5173 serves main, so run a worktree server on another port. See [[git-workflow]].
