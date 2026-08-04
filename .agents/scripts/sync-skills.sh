#!/usr/bin/env bash

set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
skills_root="$repo_root/.agents/skills"
check_only=false

if [[ "${1:-}" == "--check" ]]; then
  check_only=true
elif [[ $# -gt 0 ]]; then
  echo "usage: $0 [--check]" >&2
  exit 2
fi

if [[ ! -d "$skills_root" ]]; then
  echo "error: skills SSoT not found: $skills_root" >&2
  exit 1
fi

errors=0

sync_tool() {
  local tool_dir="$1"
  local tool_name="$2"

  mkdir -p "$tool_dir"

  for link in "$tool_dir"/*; do
    [[ -L "$link" ]] || continue
    local stale_target
    stale_target=$(readlink "$link")
    if [[ "$stale_target" == ../../.agents/skills/* && ! -e "$link" ]]; then
      if $check_only; then
        echo "error: stale $link points to $stale_target" >&2
        errors=$((errors + 1))
      else
        unlink "$link"
        echo "removed: $tool_name/$(basename "$link")"
      fi
    fi
  done

  for skill_dir in "$skills_root"/*/; do
    local skill_name link expected actual
    skill_name=$(basename "$skill_dir")
    link="$tool_dir/$skill_name"
    expected="../../.agents/skills/$skill_name"

    if [[ -L "$link" ]]; then
      actual=$(readlink "$link")
      if [[ "$actual" == "$expected" && -e "$link" ]]; then
        echo "ok: $tool_name/$skill_name"
      else
        echo "error: $link points to $actual; expected $expected" >&2
        errors=$((errors + 1))
      fi
    elif [[ -e "$link" ]]; then
      echo "error: $link is not a symlink; resolve manually" >&2
      errors=$((errors + 1))
    elif $check_only; then
      echo "error: missing $link" >&2
      errors=$((errors + 1))
    else
      ln -s "$expected" "$link"
      echo "created: $tool_name/$skill_name"
    fi
  done
}

sync_tool "$repo_root/.claude/skills" "claude"
sync_tool "$repo_root/.codex/skills" "codex"
sync_tool "$repo_root/.gemini/skills" "gemini"

if [[ $errors -gt 0 ]]; then
  exit 1
fi
