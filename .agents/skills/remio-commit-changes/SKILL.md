---
name: remio-commit-changes
description: Inspect the current branch against the branch it was based on, review staged, unstaged, and untracked changes separately, divide only the intended work into coherent commits, and commit it with Conventional Commits messages. Use when asked to commit, organize commits, prepare commit history, or create the initial commit in the Remio repository.
---

# Commit Remio Changes

Preserve user changes and produce reviewable, intentional commits.

## Establish scope

1. Run `git status --short --branch` and confirm the repository and current branch.
2. Resolve the branch-off base in this order: a base explicitly named by the developer, the configured upstream/default branch when unambiguous, then repository/remote metadata. Use `git merge-base` to establish the comparison point. If multiple bases remain plausible, stop and ask; do not guess.
3. Inspect existing branch work with `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD` so new commits fit the branch's purpose.
4. Inspect each working-tree surface separately:
   - staged: `git diff --cached --stat` and `git diff --cached`
   - unstaged tracked files: `git diff --stat` and `git diff`
   - untracked files: `git status --short` and file contents as needed
5. Identify generated files, secrets, personal data, build output, and unrelated edits before staging anything.

## Plan commits

- Group by one behavior or decision, not merely by directory or file type.
- Keep code, its tests, and directly required documentation together.
- Separate independent features, fixes, refactors, CI, and documentation decisions.
- Treat the existing staging boundary as developer intent. Do not unstage, rewrite, or mix staged work with unstaged work without explaining why and receiving approval when it changes that intent.
- Do not include unrelated changes. If ownership or scope is unclear, present the proposed grouping and wait for confirmation.

## Commit

1. Run the relevant validation before committing; report failures and do not bypass hooks.
2. Stage explicit paths for one planned unit. Use patch staging when only part of a file belongs; never use `git add -A` in a mixed worktree.
3. Review `git diff --cached` immediately before every commit.
4. Write the message according to `../../../docs/conventions/commits.md`.
5. Commit, then repeat for the next approved unit.
6. Finish with `git status --short --branch` and `git log --oneline <base>..HEAD`.

Report commit hashes/messages, validation performed, and every intentionally uncommitted change.
