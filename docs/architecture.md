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
