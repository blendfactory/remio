# ADR-0001: Keep AI and media processing separable from the application

- Status: Accepted
- Date: 2026-08-03
- Deciders: project owner

## Context

Remio needs OCR, transcription, embedding generation, compression, format normalization, and other processing whose execution time and resource needs can differ substantially from normal application requests.

The initial system should stay operationally simple, while avoiding a design that makes future worker separation require rewriting product and domain behavior.

## Decision

Define heavy AI and media processing behind an explicit boundary so it can be moved to independently operated workers in the future.

Keep domain rules independent from the processing execution location and specific AI, media, queue, or hosting providers.

## Consequences

- Processing contracts and state must remain distinct from request and UI concerns.
- Provider-specific integrations belong behind adapters.
- The initial implementation may execute some work without a separately deployed worker, provided it preserves the boundary.
- Worker runtime, queue technology, deployment topology, retry semantics, and provider selection remain separate decisions.

## Alternatives considered

No particular worker technology or deployment topology was selected as part of this decision. Coupling product behavior directly to one execution location was rejected because it would conflict with the required future separation.
