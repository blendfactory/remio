# ADR-0003: Begin with a private web experiment and expand in stages

- Status: Accepted
- Date: 2026-08-08
- Deciders: project owner

## Context

Remio is intended to grow from use by the project owner and spouse, to other relatives, to a Japan offering, and eventually to international markets if product value and economics support expansion.

Family media is sensitive and expensive to store and process. Building native applications, commercial operations, and worldwide compliance before validating repeated household use would add cost and complexity without evidence that the core preservation and retrieval experience is valuable. At the same time, a disposable prototype that ignores Family ownership, durable originals, deletion, export, or processing boundaries could make real family data unsafe or difficult to migrate.

## Decision

Begin Remio as an invite-only responsive web application for a private experiment with the project owner and spouse as two Users in one Family.

Keep the first product slice narrow while preserving the accepted domain and security boundaries. It includes authenticated upload, durable originals, safe derivatives, limited AI-assisted retrieval, observable processing, update/delete, export, and unit-cost measurement.

Implement the application initially as a modular monolith. Keep heavy AI and media processing behind the separable boundary established by ADR-0001. Prefer Japan regions for initial data storage and processing where selected providers support them; assess and disclose processing outside Japan.

Expand only through evidence-gated phases:

1. private experiment with the project owner and spouse
2. relatives-only experiment with multiple Families and explicit sharing
3. invite-only Japan beta
4. Japan commercialization after value and unit economics are demonstrated
5. jurisdiction-by-jurisdiction international expansion

Defer native applications until observed usage requires reliable large background uploads, deep photo-library integration, offline behavior, or a simpler experience for target relatives.

## Consequences

- The shortest path to testing real preservation and retrieval behavior does not require app-store distribution.
- Initial operating and development complexity stays bounded while the processing boundary remains separable.
- The implementation must not collapse the two initial Users into one identity or bypass Family ownership merely because only one Family is visible.
- Export, deletion, provenance, processing state, and cost telemetry are part of the private experiment rather than commercialization cleanup.
- Family Connections, billing, native clients, biometrics, and internationalization can be deferred until their phase or trigger.
- The web experience may prove insufficient for large background uploads; reaching that limit is evidence for a later native-client decision rather than a reason to build one immediately.
- Each expansion phase needs explicit exit measures, privacy readiness, operating-cost evidence, and a separate approval to proceed.

## Alternatives considered

- **Build native or cross-platform mobile clients first:** deferred because app distribution and platform-specific upload behavior add work before the core value is validated. It remains available when the native trigger is reached.
- **Build the full relatives and commercial MVP before private use:** rejected because it commits to sharing, support, billing, and scale before observing repeated use by the first household.
- **Create a disposable single-user prototype:** rejected because real family content requires durable ownership, export, deletion, and security boundaries from the start, and a single-user model would conflict with confirmed domain requirements.
- **Launch broadly in Japan or worldwide from the beginning:** rejected because legal, localization, support, residency, and unit-economic obligations should expand only after the preceding phase supplies evidence.
