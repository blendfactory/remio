# Requirements

Priority uses MoSCoW: Must, Should, Could, Won't (for MVP).

## MVP functional requirements

| ID      | Priority | Requirement                                                                                        | Acceptance direction                                           |
| ------- | -------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| AUTH-01 | Must     | A user can securely sign in and manage active sessions                                             | Strong provider-backed authentication; sessions revocable      |
| FAM-01  | Must     | A Boss can create a Family, invite/remove Members, and manage roles                                | Every membership change is authorized and audited              |
| FAM-02  | Must     | Families can request, approve, reject, and revoke a Connection                                     | A Connection alone reveals no Assets                           |
| AST-01  | Must     | Users can upload supported photos, videos, audio, and documents                                    | Upload is resumable; owner and original integrity are recorded |
| AST-02  | Must     | An owner can share/unshare an Asset with a Family                                                  | Revocation prevents future access; every read is authorized    |
| AST-03  | Must     | Assets expose processing state and recoverable failure                                             | Long-running work is asynchronous and idempotent               |
| EVT-01  | Must     | Authorized users can create Events and add/remove Assets                                           | Asset access remains independently enforced                    |
| SRCH-01 | Must     | Users can search authorized Assets by filename, metadata, OCR, transcript, and semantic similarity | Results never include unauthorized content or snippets         |
| AI-01   | Must     | Images/documents can produce OCR and searchable embeddings                                         | Derived data records model/version/provenance                  |
| AI-02   | Must     | Audio/video can produce transcripts and embeddings                                                 | Language/support limitations are shown                         |
| MED-01  | Must     | Service creates safe previews, thumbnails, and normalized derivatives                              | Original is retained; derivative lineage and checksum stored   |
| PRI-01  | Must     | Users can export account-owned data and initiate deletion                                          | Retention/deletion status is visible                           |
| AUD-01  | Must     | Sensitive membership, sharing, and deletion actions are audited                                    | Audit data is tamper-resistant and access-controlled           |

## MVP non-functional requirements

- Authorization is enforced server-side on every object read and mutation.
- API requests are fast and bounded; AI/media processing is queued.
- Jobs are idempotent, retryable, observable, and quarantined after repeated failure.
- Upload bytes are checksummed, malware-scanned where applicable, and isolated until accepted.
- Search uses the same authorization boundary as canonical metadata; no post-hoc UI-only filtering.
- Basic web flows meet WCAG 2.2 AA; touch targets and keyboard operation are supported.
- UI supports Japanese first, with internationalization-ready message boundaries.
- Structured logs exclude content, extracted text, raw prompts, and secrets by default.
- Recovery objectives, availability SLO, storage limits, and pricing are `TBD` before private beta.

## Later phases

- Native iOS/Android capture and background upload
- Automatic Event suggestions, people grouping, maps, deduplication, and family timelines
- Collaborative annotations, printed albums, storytelling, TV display, and legacy/import connectors
- End-to-end encrypted/private-compute modes where product tradeoffs permit
- Multiple Boss roles, granular custom roles, legal guardian flows, and child accounts after dedicated safety design

## Explicitly out of MVP

- Public profiles or public feeds
- Automatic Family linking based on contacts or face recognition
- Training general-purpose models on customer content
- Destructive replacement of originals after compression
- Claims that AI output is authoritative

## Open product decisions

- Whether “Boss” remains the customer-facing role label
- Minimum age and guardian consent model by launch jurisdiction
- Default storage quota, paid tiers, recovery window, and inactive-account policy
- Whether Asset ownership may be transferred and what consent is required
- Detailed conflict behavior after Family exit, owner death, or account deletion
