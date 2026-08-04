# Executable specifications

This directory holds Remio's reviewed FSL specifications. See [ADR-0002](../docs/adr/0002-adopt-fsl-incrementally.md) for the adoption boundary.

The initial pilot formalizes the confirmed `FAM-*`, `AST-*`, and `EVT-*` requirements after developer approval of the formalization memo. Do not infer missing behavior merely to make verification pass.

## Source-of-truth boundary

- `docs/` explains product intent, terminology, screens, architecture, security, and decisions.
- `.fsl` files are authoritative for the invariants and transitions they explicitly encode.
- Requirement IDs connect both representations.
- A successful proof applies to the written model, not automatically to production implementation or unstated intent.

## Initial pilot

```text
specs/
└── domain/
    └── family-assets.requirements.fsl
```

The first slice intentionally keeps related rules together so cross-domain permission and lifecycle interactions are verified in one state space. Split it only when refinement or composition preserves those checks clearly.
