# Architecture

## Confirmed direction

Remio must keep heavy AI and media processing separable from the application so it can move to independently operated workers as the product grows.

This boundary applies to processing such as:

- OCR
- audio and video transcription
- embedding generation
- image and video compression
- media inspection and format normalization
- derivative generation

Application code must depend on a processing boundary rather than directly coupling product behavior to a specific execution location or provider. The initial implementation may remain operationally simple, but it must not make later worker separation require rewriting domain rules.

See [ADR-0001](adr/0001-separable-processing-workers.md).

### Executable specifications

Remio adopts FSL incrementally for domain behavior where operation order, roles, permissions, or state combinations can violate important rules. The first specification slice covers Family membership and roles, Asset ownership, cross-Family sharing, and Event assignment.

Human-readable product context remains in `docs/`; accepted technical decisions remain in ADRs. FSL files are the executable source of truth for the formalized invariants and transitions they contain, and requirement IDs link those specifications back to the canonical requirements. Framework, platform, vendor, legal-policy, and visual-design choices are not decided by an FSL proof.

FSL tooling must be version-pinned, checksum-verified, and run in CI once the first reviewed specification is accepted. Expansion to business and design refinement layers follows only after the requirements-layer pilot demonstrates useful counterexamples, traceability, and maintainable verification cost.

See [ADR-0002](adr/0002-adopt-fsl-incrementally.md).

## Open decisions

The following remain undecided and require research followed by explicit developer approval:

- release platforms and their order
- web, mobile, and desktop frameworks
- application and worker runtimes
- database and data-access tooling
- object storage
- queue and job orchestration technology
- lexical and vector search infrastructure
- authentication provider
- AI and media-processing providers
- hosting vendor, regions, and deployment topology
- testing and UI tooling
