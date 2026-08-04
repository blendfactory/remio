# Data model

This is a logical model, not a finalized database schema. IDs are opaque UUID/ULID-like values; timestamps are UTC; mutable records carry optimistic concurrency/version fields where needed.

## Core entities

| Entity           | Key fields and invariants                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| User             | id, status, locale; authentication identities stored separately                                       |
| Family           | id, name, status, created_by; authorization boundary                                                  |
| FamilyMembership | family_id, user_id, role, status; unique active pair; role is Boss or Member for MVP                  |
| FamilyInvitation | family_id, invited identity, role, token_digest, expires_at, accepted_at                              |
| FamilyConnection | ordered family pair, requester, status, reviewed_by; no implicit Asset grant                          |
| Asset            | id, owner_user_id, media_kind, original_blob_id, status, captured_at; ownership independent of Family |
| Blob             | storage_key, bytes, media_type, checksum, encryption_key_ref; never exposes provider URL as identity  |
| AssetDerivative  | asset_id, kind, blob_id/data_ref, pipeline/version, source_checksum, status                           |
| ShareGrant       | asset_id, subject_type/id, capability, granted_by, revoked_at; explicit and revocable                 |
| Event            | id, family_id, title, time range, place, created_by                                                   |
| EventAsset       | event_id, asset_id, added_by; membership does not override Asset authorization                        |
| ProcessingJob    | asset_id, job_type, version, state, attempts, idempotency_key, error_code                             |
| SearchDocument   | asset_id, chunk/provenance, embedding model/version; access derived from Asset grants                 |
| AuditEvent       | actor, action, target, decision, request metadata, occurred_at; append-oriented                       |
| DeletionRequest  | requester, target, state, retention_deadline, completed_at                                            |

## Relationships

```mermaid
erDiagram
  USER ||--o{ FAMILY_MEMBERSHIP : joins
  FAMILY ||--o{ FAMILY_MEMBERSHIP : contains
  FAMILY ||--o{ FAMILY_CONNECTION : participates
  USER ||--o{ ASSET : owns
  ASSET ||--|| BLOB : has_original
  ASSET ||--o{ ASSET_DERIVATIVE : produces
  ASSET ||--o{ SHARE_GRANT : grants
  FAMILY ||--o{ EVENT : organizes
  EVENT ||--o{ EVENT_ASSET : groups
  ASSET ||--o{ EVENT_ASSET : appears_in
  ASSET ||--o{ PROCESSING_JOB : processes
  ASSET ||--o{ SEARCH_DOCUMENT : indexes
```

## Authorization model

Effective access is calculated from actor, Asset owner, active memberships, active grants, requested capability, and object state. A Family Connection is a prerequisite for some cross-Family grants but is never itself a grant. Cache keys and search filters must include an authorization revision so revocation does not leave stale access.

## Asset lifecycle

`initiated -> uploading -> quarantined -> accepted -> processing -> ready | partially_ready | failed -> deleting -> deleted`

The Blob and derivatives have independent lifecycle state. Deleting metadata, provider objects, search chunks, embeddings, caches, backups, and audit evidence follows documented retention classes; deletion is a workflow, not a single row deletion.

## Unresolved modeling questions

- Ownership transfer and joint ownership
- Child/dependent identities and guardianship
- Family merge/split and inheritance/deceased-user handling
- Event visibility independent from contained Assets
- Exact database row-level security strategy and vector store placement
