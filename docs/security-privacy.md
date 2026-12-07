# Security and privacy

Remio handles highly sensitive family media, extracted text, voices, faces, location, relationships, and potentially children's data. Privacy and safety are product requirements, not deployment polish.

## Core controls

- Deny by default and authorize every server-side read/mutation.
- Keep the Asset's single owning Family, uploader User, Family membership, Connection, and per-Asset ShareGrant as distinct facts.
- Permit owning-Family members to update/share Assets, but restrict deletion to an owning-Family Boss.
- Limit recipient Families to view-only access and deny modification or resharing, including through indirect APIs or bulk actions.
- Encrypt transport and provider storage; use managed key rotation and narrowly scoped service identities.
- Issue short-lived, purpose-bound object access; never expose permanent bucket URLs.
- Validate file signatures, limits, decompression ratios, codecs, and parser behavior; quarantine before publishing.
- Sandbox media/document processing with CPU, memory, time, network, and filesystem limits.
- Store passwordless/OIDC credentials with a specialist provider where selected; support session/device revocation and protected recovery.
- Apply rate limits and abuse protections to sign-in, invitations, Connection requests, uploads, search, export, and deletion.
- Audit membership, role, Connection, grant, export, deletion, and administrative access events.
- Minimize collection and retention. AI training on customer content is opt-out by default only if an explicit future policy and consent design are approved; current requirement is no general-model training.

## Private experiment access

Use a Cloudflare Access rule group to allow the project owner and spouse into the private experiment. Authorized administrators manage the two real email addresses in the Cloudflare Zero Trust dashboard. Infrastructure code references the existing group by ID. Keep group membership out of version control, infrastructure inputs, Terraform plans and state, and CI logs and artifacts.

The Worker verifies the Access application token's signature, issuer, audience, and validity period before looking up its issuer and subject in D1. Requests without an active identity mapping and an active Remio User are denied. Remio enforces its own Family and Asset permissions on server-side requests.

An administrator links the two Access identities to existing Remio Users before granting app access. If an Access subject changes, verify the person's identity and replace the old link on the same Remio User. The link stores opaque identity values. Keep email addresses out of this lookup and raw Access tokens out of logs.

## AI-specific privacy

OCR, transcripts, captions, embeddings, face/person signals, and prompts are sensitive derivatives. Record source, processor, model/version, time, region/provider, and confidence. Prefer providers with no-training and bounded-retention contractual controls. Delete or rederive outputs when source consent or model policy changes. Surface uncertainty and correction paths.

## Threats that require explicit tests

- Cross-Family IDOR/BOLA and stale authorization caches
- Member deletion, recipient mutation, and recipient resharing attempts
- Search result, count, snippet, embedding, and timing leakage after revocation
- Invitation/request enumeration and social engineering
- Malicious files, parser exploits, archive/decompression bombs, and transcoder escape
- Signed URL replay, confused deputy behavior, and ownership spoofing
- Prompt injection inside documents influencing tools or metadata
- Export/deletion abuse after account takeover
- Insider/admin access and sensitive telemetry leakage
- Backup/replica/vector-index remnants after deletion

## Privacy lifecycle

Before beta, publish understandable purposes and retention classes for originals, derivatives, account data, audit logs, backups, and support material. Provide access/export/correction/deletion flows. A deletion request must track every derived store and disclose legally/security-required retention. Validate residency and cross-border transfers for launch jurisdictions.

For the private experiment and Japan beta, prefer Japan regions for originals, metadata, derivatives, search data, and backups where selected providers support them. Maintain an inventory of every processor, processing location, retention behavior, subprocessors, and whether customer content is used for model training. Any processing outside Japan requires an explicit transfer assessment and an understandable disclosure before expanding beyond the private experiment.

## Children and biometrics

Child accounts, guardian consent, face recognition/grouping, and biometric templates are blocked from launch until dedicated jurisdictional legal review, age assurance/consent design, deletion behavior, and harm testing are complete. Basic photos containing children are still sensitive and require conservative defaults.

## Incident readiness

Maintain severity definitions, on-call ownership, containment playbooks, credential/key rotation, user/regulator notification decision paths, immutable evidence access, and post-incident review. Exact SLO/RTO/RPO and disclosure contacts are `TBD` before private beta.
