# Commit message convention

Remio follows [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

## Format

```text
<type>[optional scope][optional !]: <description>

[optional body]

[optional footer(s)]
```

Descriptions use the imperative mood, start lowercase, and have no trailing period.

Allowed types are `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `style`, and `revert`.

Use a short stable scope when useful, such as `web`, `auth`, `assets`, `search`, `workers`, or `docs`. Breaking changes use `!` and/or a `BREAKING CHANGE:` footer. Reference issues with footers such as `Refs: #123`.

Examples:

```text
feat(assets): add resumable upload session
fix(auth): deny expired family invitation
docs(adr): record vector database selection
feat(api)!: replace share grant response
```
