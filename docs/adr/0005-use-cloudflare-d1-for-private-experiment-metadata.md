# ADR-0005: Use Cloudflare D1 for private experiment metadata

- Status: Accepted
- Date: 2026-12-07
- Deciders: project owner

## Context

The [two-user private experiment](0003-private-web-experiment-and-staged-expansion.md) needs a relational database for Users, Families, and Asset metadata. The API runs on [Cloudflare Workers Free](0004-run-the-private-api-on-cloudflare-workers.md). A local Wrangler probe used D1 to query 5,000 sample photos and return only metadata and counts from the authorized Family. Japan is the preferred region where available. The project owner confirmed that pinning this database to Japan is optional for Phase 0.

## Decision

Use Cloudflare D1 on Workers Free for Phase 0 metadata. Connect through a Worker binding and manage the schema with versioned SQL migrations. Use the Asia-Pacific placement hint and verify the provisioned location. Apply Family and Asset authorization in the server-side API, including to search results and counts.

## Consequences

- Developers can run the Worker, migrations, and a local D1 database through Wrangler.
- The Asia-Pacific hint guides placement. Cloudflare does not offer a Japan jurisdiction setting for D1. The project's privacy policy governs the assessment and disclosure of processing outside Japan before expansion.
- Queries consume the rows they scan. Check rows read for representative searches before using real family data.
- Asset files require a separate object storage decision. Advanced search and data-access tooling remain separate decisions.

## Alternatives considered

- Supabase Postgres offers an explicit Tokyo project region and database row-level security. D1 fits the two-user experiment with a direct Worker binding and one development toolchain. Reconsider a Tokyo-hosted database if domestic placement becomes mandatory.
