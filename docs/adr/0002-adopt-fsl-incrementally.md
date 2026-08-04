# ADR-0002: Adopt FSL incrementally for executable specifications

- Status: Accepted
- Date: 2026-08-04
- Deciders: project owner

## Context

Remio has high-impact domain rules involving Family membership, roles, Asset ownership, cross-Family connections and sharing, deletion authority, and Event assignment. These rules interact through sequences of operations and authorization state, so prose and example-based tests alone can miss invalid reachable states.

The project also needs specifications that AI coding agents can write, verify, and repair while preserving traceability from requirements to design and tests. At the same time, product discovery, framework selection, privacy policy, and visual design include judgments that formal verification cannot decide.

## Decision

Adopt [FSL](https://github.com/ymm-oss/fsl) incrementally as the executable specification format for suitable Remio behavior.

Start with a requirements-layer pilot covering:

- Family membership and the Boss/Member role invariants
- Asset ownership and uploader identity
- per-Asset sharing with connected Families
- view-only recipient access and prohibition of resharing
- Boss-only Asset deletion
- zero-or-one Event assignment per Asset

Keep human-readable product and architecture context in `docs/` and accepted decisions in ADRs. Treat an FSL file as authoritative only for the invariants and transitions it explicitly formalizes. Link FSL declarations to canonical requirement IDs and require human confirmation of the formalization memo before creating or behaviorally changing a specification.

Pin the FSL release, verify published checksums, and add automated verification after the first specification is reviewed. Expand into business-to-requirements-to-design refinement only when the pilot demonstrates useful traceability and sustainable verification cost.

## Consequences

- Important authorization and lifecycle rules can be checked for counterexamples across operation sequences.
- Requirement IDs must remain stable enough to connect prose, executable specifications, diagnostics, and generated scenarios.
- Developers and agents must distinguish proof of the written model from validation that the model matches product intent.
- FSL version updates require deliberate compatibility review rather than silently following the latest release.
- Some behavior remains outside FSL and continues to rely on ADRs, prose, tests, security review, and product judgment.
- The repository gains an additional toolchain and CI cost; the pilot must measure whether that cost remains justified.

## Alternatives considered

- **Adopt all three FSL layers immediately:** rejected for now because many product and technology choices remain open, increasing duplication and premature formalization risk.
- **Use FSL only as an occasional verification tool:** rejected because it would lose stable requirement traceability and allow specifications to drift outside the normal workflow.
- **Continue with prose and tests only:** rejected for the selected domain rules because permission and state interactions benefit from generated counterexamples and explicit forbidden flows.
