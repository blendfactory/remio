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

### Initial delivery shape

The private experiment is delivered as an invite-only responsive web application. The application begins as a modular monolith so authentication, Family and Asset rules, sharing, Events, and audit behavior can be developed and operated together without premature distributed-system overhead.

Cloudflare Access gates entry to the private experiment using the [private experiment access rules](security-privacy.md#private-experiment-access).

Heavy AI and media work still crosses the processing boundary defined above. It may initially run in a simple deployment, but job contracts, state, idempotency, and provider adapters must permit later worker separation.

The initial system uses a metadata database and object storage as distinct responsibilities. Original Asset bytes remain durable and are not replaced by previews or normalized derivatives. Exact products and providers remain open decisions.

See [ADR-0003](adr/0003-private-web-experiment-and-staged-expansion.md).

### Interactive web UI

Use Whisker for the private experiment's interactive web UI. Build the application's screens and interactions in Rust targeting WebAssembly, including the photo library, Japanese search, and photo previews. The UI build must work without Node.js. Use browser APIs from Rust where needed for web platform features such as selecting a local file.

The [photo-library prototype](../ideas/whisker-photo-demo/README.md) exercised these interactions at desktop and mobile viewport widths in Chrome. On-device checks for Japanese IME composition and local photo selection are pending.

### Server-side application

Use Axum with Tokio as a native Rust server for the private experiment. Serve a typed JSON API to the Whisker UI. Build and run the server with the Rust toolchain.

The first end-to-end implementation connects the signed-in photo library, Japanese search, and photo previews to this API. Limit photo lists, search results, and result counts to Assets the current User can view. Check the same permission before issuing a short-lived preview URL for an object in private storage. See [Security and privacy](security-privacy.md#core-controls).

### Executable specifications

Remio adopts FSL incrementally for domain behavior where operation order, roles, permissions, or state combinations can violate important rules. The first specification slice covers Family membership and roles, Asset ownership, cross-Family sharing, and Event assignment.

Human-readable product context remains in `docs/`; accepted technical decisions remain in ADRs. FSL files are the executable source of truth for the formalized invariants and transitions they contain, and requirement IDs link those specifications back to the canonical requirements. Framework, platform, vendor, legal-policy, and visual-design choices are not decided by an FSL proof.

FSL tooling must be version-pinned, checksum-verified, and run in CI once the first reviewed specification is accepted. Expansion to business and design refinement layers follows only after the requirements-layer pilot demonstrates useful counterexamples, traceability, and maintainable verification cost.

See [ADR-0002](adr/0002-adopt-fsl-incrementally.md).

## Open decisions

The following remain undecided and require research followed by explicit developer approval:

- future native mobile framework if the native trigger is reached
- worker runtime
- database and data-access tooling
- object storage
- queue and job orchestration technology
- lexical and vector search infrastructure
- application authentication provider
- AI and media-processing providers
- hosting vendor, exact regions, and deployment topology within the initial Japan-region direction
- testing and UI tooling
