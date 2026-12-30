# Platforms and roadmap

## Confirmed release strategy

Remio begins as an invite-only responsive web application for a private experiment with the project owner and spouse: two Users in one Family. The first implementation is hosted with Japan as the default data region where selected providers support it.

Expansion is evidence-gated rather than date-driven. Each phase must validate sustained use, retrieval value, operational reliability, privacy controls, and unit cost before broadening scope.

See [ADR-0003](adr/0003-private-web-experiment-and-staged-expansion.md).

## Phases

### 0. Private experiment

- Audience: project owner and spouse only, with entry managed through [Cloudflare Access](security-privacy.md#private-experiment-access)
- Platform: responsive web with a [Whisker UI written in Rust](architecture.md#interactive-web-ui)
- API: [Axum on Cloudflare Workers Free](architecture.md#server-side-application)
- Metadata database: [Cloudflare D1 on Workers Free](architecture.md#metadata-database)
- Photo storage: [private Cloudflare R2 Standard](architecture.md#object-storage)
- Account model: [two manually linked Access identities](security-privacy.md#private-experiment-access) for two Users in one Family, preserving User, Family, Asset ownership, and uploader boundaries
- Initial Family roles: project owner as Boss and spouse as Member
- Product slice: authenticated photo upload with lossless AVIF storage for new photos, safe previews, limited AI-assisted retrieval, processing status and retry, update/delete, export, and cost measurement
- Goal: establish whether both participants repeatedly preserve and retrieve real family content and whether the experience is more useful than folder-only organization

Family Connections, public registration, billing, native applications, biometric processing, and worldwide availability are not required for this phase.

### 1. Relatives-only experiment

Expand by invitation to other relatives after the private experiment demonstrates repeat use and acceptable reliability. Add multiple Families, invitations, Connections, per-Asset grants and revocation, recipient view-only access, and the related authorization and audit tests.

Validate whether relatives primarily contribute, organize, or only view content before committing to later interaction and notification design.

### 2. Invite-only Japan beta

Expand beyond relatives to a limited set of Japan-based households only after retention and deletion behavior, recovery, support, incident response, capacity limits, privacy disclosures, and per-Family cost visibility are ready.

### 3. Japan commercialization

Introduce paid plans only after Remio has demonstrated repeat use, a clear willingness-to-pay hypothesis, and measured storage, transfer, media/AI processing, backup, and support costs. Pricing, quotas, recovery windows, and inactive-account policy remain separate decisions.

### 4. International expansion

Expand one jurisdiction or region at a time rather than launching worldwide at once. Each expansion requires review of privacy and child-safety obligations, residency and cross-border transfers, language and localization, billing and tax, support, AI language quality, and regional operating cost.

## Native application trigger

The [shared UI catalog](adr/0010-share-client-ui-in-a-rust-workspace.md) can be used to evaluate Whisker on iOS and Android during Phase 0. These checks do not commit Remio to a mobile framework or release.

For the current native client evaluation, support only the latest stable Android and iOS releases. The [client setup guide](../apps/README.md) lists the current version targets and simulator limitations.

Native mobile applications are deferred. Reconsider them when evidence shows that manual web upload is a material adoption barrier, reliable large background transfers or deep photo-library integration are required, offline operation becomes essential, or target relatives cannot use the web experience effectively.

## Open roadmap decisions

- phase exit measures and thresholds
- capacity limits for each experimental phase
- native mobile framework if a native trigger is reached
- first international market after Japan
