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

Cloudflare Access provides sign-in, admission, and sessions for the private experiment. The Worker resolves verified Access identities to existing Remio Users according to the [private experiment access rules](security-privacy.md#private-experiment-access). See [ADR-0007](adr/0007-link-cloudflare-access-identities-to-remio-users.md).

Heavy AI and media work still crosses the processing boundary defined above. It may initially run in a simple deployment, but job contracts, state, idempotency, and provider adapters must permit later worker separation.

The initial system stores application metadata in Cloudflare D1 and Asset bytes in private Cloudflare R2 storage. Original Asset bytes remain durable and are not replaced by previews or normalized derivatives.

See [ADR-0003](adr/0003-private-web-experiment-and-staged-expansion.md).

### Interactive web UI

Use Whisker for the private experiment's interactive web UI. Build the application's screens and interactions in Rust targeting WebAssembly, including the photo library, Japanese search, and photo previews. The UI build must work without Node.js. Use browser APIs from Rust where needed for web platform features such as selecting a local file.

The [client workspace](../apps/README.md) separates design values in `remio-tokens`, shared Whisker components in `remio-ui`, and screens in `features/`. Compose the app in `apps/remio` and exercise components with local fixtures in `apps/catalog`. Keep browser and OS integrations outside shared components. The existing demo and Worker remain independent during migration. See [ADR-0010](adr/0010-share-client-ui-in-a-rust-workspace.md).

The [photo-library prototype](../ideas/whisker-photo-demo/README.md) exercised these interactions at desktop and mobile viewport widths in Chrome. On-device checks for Japanese IME composition and local photo selection are pending.

### Server-side application

Run the private experiment's Axum API as Rust WebAssembly on Cloudflare Workers, starting on Workers Free. The Worker fetch handler routes requests to Axum. Use the Rust toolchain to build the API and Wrangler for Workers development and deployment. See [ADR-0004](adr/0004-run-the-private-api-on-cloudflare-workers.md).

The first end-to-end implementation connects the signed-in photo library, Japanese search, and photo previews to this API. Limit photo lists, search results, and result counts to Assets the current User can view. Check the same permission before issuing a short-lived preview URL for an object in private storage. See [Security and privacy](security-privacy.md#core-controls).

### Metadata database

Use Cloudflare D1 on Workers Free for Phase 0, with a Worker binding and versioned SQL migrations. Use the Asia-Pacific location hint and verify the resulting placement when provisioning. Japan remains preferred where available. Phase 0 does not require the database to be pinned to Japan. See [ADR-0005](adr/0005-use-cloudflare-d1-for-private-experiment-metadata.md).

### Object storage

Use private Cloudflare R2 Standard for Phase 0 stored photos and preview derivatives. Keep public bucket endpoints disabled and issue short-lived preview URLs after Asset authorization. Use the Asia-Pacific location hint. Japan remains preferred where available. Phase 0 does not require photo storage to be pinned to Japan. See [ADR-0006](adr/0006-use-private-r2-for-private-experiment-photos.md).

For new Phase 0 uploads, resize supported photos on the device to at most 1,024 pixels on the long edge and store lossless AVIF in R2 regardless of the size difference. Resize supported ISO HDR gain maps with the photo and keep their rendering parameters in the AVIF. Store the original-resolution depth map as an auxiliary image with its supported metadata. Skip upload when conversion cannot preserve the required information. Read supported Exif before conversion and persist it in D1. See [MED-01](requirements.md#mvp-functional-requirements) and [ADR-0009](adr/0009-store-new-photos-only-as-lossless-avif.md).

### Executable specifications

Remio adopts FSL incrementally for domain behavior where operation order, roles, permissions, or state combinations can violate important rules. The first specification slice covers Family membership and roles, Asset ownership, cross-Family sharing, and Event assignment.

Human-readable product context remains in `docs/`; accepted technical decisions remain in ADRs. FSL files are the executable source of truth for the formalized invariants and transitions they contain, and requirement IDs link those specifications back to the canonical requirements. Framework, platform, vendor, legal-policy, and visual-design choices are not decided by an FSL proof.

FSL tooling must be version-pinned, checksum-verified, and run in CI once the first reviewed specification is accepted. Expansion to business and design refinement layers follows only after the requirements-layer pilot demonstrates useful counterexamples, traceability, and maintainable verification cost.

See [ADR-0002](adr/0002-adopt-fsl-incrementally.md).

## Open decisions

The following remain undecided and require research followed by explicit developer approval:

- future native mobile framework if the native trigger is reached
- worker runtime
- database access tooling beyond the D1 binding and SQL migrations
- queue and job orchestration technology
- lexical and vector search infrastructure
- application authentication strategy after the private experiment
- AI and media-processing providers
- exact data regions and hosting for services outside the private experiment's API
- testing and UI tooling
