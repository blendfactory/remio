# ADR-0006: Store private experiment photos in private Cloudflare R2

- Status: Accepted
- Date: 2026-12-07
- Deciders: project owner

## Context

The two-user private experiment uses [Workers for the API](0004-run-the-private-api-on-cloudflare-workers.md) and [D1 for metadata](0005-use-cloudflare-d1-for-private-experiment-metadata.md). Photo originals and previews need private object storage with enough free-tier capacity for the experiment. A local Wrangler probe exercised R2 reads and writes from the Rust API. The project owner confirmed that pinning photo storage to Japan is optional for Phase 0.

## Decision

Use private Cloudflare R2 Standard for Phase 0 photo originals and preview derivatives. Keep public bucket endpoints disabled. The API checks the User's Asset permission before issuing a short-lived URL for a preview. Set the Asia-Pacific location hint.

## Consequences

- The API can use an R2 binding and develop against a local bucket through Wrangler.
- The free allowance applies to Standard storage and operations. Usage above the allowance can incur charges. The experiment still needs storage limits and usage measurement.
- The Asia-Pacific hint guides placement, and Japan remains preferred where available. The project's privacy policy applies to further expansion and processing outside Japan.
- Signed URLs grant access to their bearer until expiry. The URL lifetime and upload limits still require implementation decisions.

## Alternatives considered

- Supabase Storage provides private buckets and a Tokyo project region. R2 offers a larger free storage allowance and integrates with the existing Worker development environment.
