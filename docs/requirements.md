# Requirements

Priority uses MoSCoW: Must, Should, Could, Won't (for MVP).

## MVP functional requirements

| ID      | Priority | Requirement                                                                                        | Acceptance direction                                                              |
| ------- | -------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| AUTH-01 | Must     | A user can securely sign in and manage active sessions                                             | Strong provider-backed authentication; sessions revocable                         |
| FAM-01  | Must     | A User can belong to multiple Families and choose the active Family context                        | Membership and active context never imply cross-Family access                     |
| FAM-02  | Must     | Every Family has at least one Boss and may have multiple Bosses; roles are Boss or Member only     | Removing/demoting the last Boss is rejected; there is no Guest role               |
| FAM-03  | Must     | A Boss can create a Family, invite/remove Members, and manage roles                                | Every membership change is authorized and audited                                 |
| FAM-04  | Must     | Families can request, approve, reject, and revoke a Connection                                     | A Connection alone reveals no Assets                                              |
| AST-01  | Must     | A User can upload supported content into a selected owning Family                                  | Asset records exactly one owner Family and its uploader User; upload is resumable |
| AST-02  | Must     | Owning-Family members can update Assets; only its Bosses can delete them                           | Members cannot delete; every mutation is authorized and audited                   |
| AST-03  | Must     | An owning-Family member can share/unshare an Asset with a connected Family                         | Grant is per Asset and view-only; recipient cannot modify or reshare              |
| AST-04  | Must     | Users can filter/search Assets and bulk-apply sharing to the resulting explicit selection          | Bulk action resolves to an auditable grant for each selected Asset                |
| AST-05  | Must     | Assets expose processing state and recoverable failure                                             | Long-running work is asynchronous and idempotent                                  |
| EVT-01  | Must     | Authorized users can create Events with a period and assign each Asset to zero or one Event        | Attempting to assign a second Event replaces or rejects explicitly                |
| SRCH-01 | Must     | Users can search authorized Assets by filename, metadata, OCR, transcript, and semantic similarity | Results never include unauthorized content or snippets                            |
| AI-01   | Must     | Images/documents can produce OCR and searchable embeddings                                         | Derived data records model/version/provenance                                     |
| AI-02   | Must     | Audio/video can produce transcripts and embeddings                                                 | Language/support limitations are shown                                            |
| MED-01  | Must     | Service creates safe previews, thumbnails, and normalized derivatives                              | Derivative lineage and checksum are stored. User-selected originals are retained. |
| PRI-01  | Must     | Users can export account-owned data and initiate deletion                                          | Retention/deletion status is visible                                              |
| AUD-01  | Must     | Sensitive membership, sharing, and deletion actions are audited                                    | Audit data is tamper-resistant and access-controlled                              |

For Phase 0 photo uploads, default to lossless AVIF across supported input formats when it produces a smaller file. Downsize photos to a maximum long edge of 1,024 pixels while preserving aspect ratio. Keep smaller photos at their current resolution. Let the User choose whether to save the original file. Show the input and output sizes and a preview before saving. The User can export the saved file. An original can be recovered from Remio only if it was saved.

Accept iPhone still photos in HEIC or HEIF, JPEG, and PNG. Preserve the resized pixel values, bit depth, color, and supported transparency. Resize supported HDR gain maps in proportion to the primary image and preserve their gain parameters. Extract supported Exif and other image metadata from the input before conversion and store it in the database. Offer original-file storage if conversion fails, cannot preserve the image, or produces a file at least as large as the input. See [ADR-0008](adr/0008-use-lossless-avif-for-photo-storage.md).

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
- Granular custom roles, legal guardian flows, and child accounts after dedicated safety design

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
- Whether Asset ownership may be transferred between Families and what consent is required
- Detailed conflict behavior after Family exit, owner death, or account deletion
