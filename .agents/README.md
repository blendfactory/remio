# Shared agent skills

`.agents/skills/` is the project-local SSoT for reusable Agent Skills. Tool-specific directories contain relative symlinks to these skill directories; they must not contain copied skill implementations.

```text
.agents/skills/                       shared skill implementations
├── remio-commit-changes/
├── remio-research-decision/
└── remio-record-decision/
.claude/skills/<skill>               -> ../../.agents/skills/<skill>
.codex/skills/<skill>                -> ../../.agents/skills/<skill>
.gemini/skills/<skill>               -> ../../.agents/skills/<skill>
```

## Responsibilities

- `.agents/skills/`: procedural knowledge that should trigger for a class of tasks.
- `docs/`: canonical product, requirement, architecture, security, and decision content referenced by skills.
- `AGENTS.md`: thin tool-neutral repository entrypoint.
- `CLAUDE.md` and `GEMINI.md`: thin compatibility entrypoints only.
- `.agents/scripts/sync-skills.sh`: create or verify project-local symlinks.

Do not turn every document into a skill. Add a skill only for a repeatable workflow or specialized context. Keep each `SKILL.md` concise and link directly to the relevant canonical `docs/` files. Research, developer decision, and decision recording are deliberately separate workflows.

## Commands

```sh
.agents/scripts/sync-skills.sh --check
.agents/scripts/sync-skills.sh
```

The sync script never replaces a real file or directory. Resolve reported conflicts manually.
