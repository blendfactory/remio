# Data model

This is a logical model, not a finalized database schema. IDs are opaque UUID/ULID-like values; timestamps are UTC; mutable records carry optimistic concurrency/version fields where needed.

## Core entities

| Entity           | Key fields and invariants                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User             | id, status, locale; authentication identities stored separately                                                                                                        |
| AuthenticationIdentity | issuer, subject, user_id; unique issuer and subject pair; the linked User keeps its internal ID when an administrator replaces an external identity             |
| Family           | id, name, status, created_by; authorization boundary                                                                                                                   |
| FamilyMembership | family_id, user_id, role, status; unique active pair; role is Boss or Member; Users may have multiple Family memberships; each Family retains at least one active Boss |
| FamilyInvitation | family_id, invited identity, role, token_digest, expires_at, accepted_at                                                                                               |
| FamilyConnection | ordered family pair, requester, status, reviewed_by; no implicit Asset grant                                                                                           |
| Asset            | id, owner_family_id, uploaded_by_user_id, event_id (nullable), media_kind, stored_blob_id, original_blob_id (nullable), status, captured_at                           |
| Blob             | storage_key, bytes, media_type, checksum, encryption_key_ref; never exposes provider URL as identity                                                                   |
| AssetDerivative  | asset_id, kind, blob_id/data_ref, pipeline/version, source_checksum, status                                                                                            |
| ShareGrant       | asset_id, shared_with_family_id, capability=view, granted_by_user_id, revoked_at; one explicit, revocable grant per Asset and recipient Family                         |
| Event            | id, family_id, title, start_at, end_at, place, created_by; represents a period                                                                                         |
| ProcessingJob    | asset_id, job_type, version, state, attempts, idempotency_key, error_code                                                                                              |
| SearchDocument   | asset_id, chunk/provenance, embedding model/version; access derived from Asset grants                                                                                  |
| AuditEvent       | actor, action, target, decision, request metadata, occurred_at; append-oriented                                                                                        |
| DeletionRequest  | requester, target, state, retention_deadline, completed_at                                                                                                             |

## Relationships

```mermaid
erDiagram
  USER ||--o{ AUTHENTICATION_IDENTITY : signs_in_with
  USER ||--o{ FAMILY_MEMBERSHIP : joins
  FAMILY ||--o{ FAMILY_MEMBERSHIP : contains
  FAMILY ||--o{ FAMILY_CONNECTION : participates
  FAMILY ||--o{ ASSET : owns
  USER ||--o{ ASSET : uploads
  ASSET ||--|| BLOB : has_stored_file
  ASSET ||--o| BLOB : may_retain_original
  ASSET ||--o{ ASSET_DERIVATIVE : produces
  ASSET ||--o{ SHARE_GRANT : grants
  FAMILY ||--o{ EVENT : organizes
  EVENT o|--o{ ASSET : groups
  ASSET ||--o{ PROCESSING_JOB : processes
  ASSET ||--o{ SEARCH_DOCUMENT : indexes
```

## Authorization model

Effective access is calculated from actor, the Asset's owning Family, active memberships, active grants, requested capability, and object state. Members of the owning Family may update and share its Assets, but only its Bosses may delete them. A recipient Family receives view-only access and cannot modify or reshare the Asset. A Family Connection is required before a cross-Family grant but is never itself a grant. Cache keys and search filters must include an authorization revision so revocation does not leave stale access.

## Domain invariants

- A User may belong to multiple Families.
- A Family has one or more Bosses, may have multiple Bosses, and has only Boss and Member roles; there is no Guest role.
- An Asset has exactly one owning Family and separately records the User who uploaded it.
- A newly saved Phase 0 photo references its lossless AVIF. The original reference may exist for photos saved under an earlier policy. Supported image metadata comes from the input before conversion.
- A Member cannot delete an Asset. Only a Boss of its owning Family can delete it.
- Sharing is granted to a connected Family per Asset. The recipient has view-only access and cannot reshare it.
- A bulk sharing operation freezes an explicit Asset selection and creates or revokes grants for each Asset; it does not create a dynamic collection-level grant.
- An Asset belongs to zero or one Event. An Event records a period.

## Asset lifecycle

`initiated -> uploading -> quarantined -> accepted -> processing -> ready | partially_ready | failed -> deleting -> deleted`

The Blob and derivatives have independent lifecycle state. Deleting metadata, provider objects, search chunks, embeddings, caches, backups, and audit evidence follows documented retention classes; deletion is a workflow, not a single row deletion.

## Unresolved modeling questions

- Ownership transfer between Families
- Child/dependent identities and guardianship
- Family merge/split and inheritance/deceased-user handling
- Event visibility independent from contained Assets
- Exact database row-level security strategy and vector store placement
