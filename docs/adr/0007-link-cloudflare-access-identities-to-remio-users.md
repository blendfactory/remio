# ADR-0007: Link Cloudflare Access identities to Remio Users

- Status: Accepted
- Date: 2026-12-07
- Deciders: project owner

## Context

Cloudflare Access restricts the private experiment to two people. Remio needs distinct internal User IDs for Family membership, Asset uploads, and audit history. An Access subject can change if a user is removed and re-added. The two members' email addresses are managed through the Zero Trust dashboard.

## Decision

Use Cloudflare Access for sign-in and sessions in Phase 0. An administrator links each of the two verified Access identities to an existing Remio User. Verify the application JWT before resolving its `iss` and `sub` to the internal User in D1. Deny access for an unknown identity or inactive User. Evaluate Family and Asset permissions in Remio.

When a subject changes, an administrator verifies the person and replaces the identity link on the same Remio User. Preserve the internal User ID, membership, and uploader history.

## Consequences

- Remio can use provider-managed sign-in and session revocation while keeping its own authorization model.
- The identity mapping requires only the issuer, subject, and internal User ID. E-mail addresses stay out of the lookup. The two initial mappings and any re-linking require administrative action.
- The application can add another identity provider in a later phase while retaining internal User IDs.

## Alternatives considered

- Run separate app authentication alongside Access. This would add another sign-in and session to manage for the two-user experiment.
