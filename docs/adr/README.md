# Architecture decision records

ADRs capture consequential decisions and their tradeoffs. Status values are Proposed, Accepted, Superseded, or Rejected.

- [ADR-0001: Keep AI and media processing separable from the application](0001-separable-processing-workers.md)
- [ADR-0002: Adopt FSL incrementally for executable specifications](0002-adopt-fsl-incrementally.md)
- [ADR-0003: Begin with a private web experiment and expand in stages](0003-private-web-experiment-and-staged-expansion.md)
- [ADR-0004: Run the private experiment's API on Cloudflare Workers](0004-run-the-private-api-on-cloudflare-workers.md)
- [ADR-0005: Use Cloudflare D1 for private experiment metadata](0005-use-cloudflare-d1-for-private-experiment-metadata.md)
- [ADR-0006: Store private experiment photos in private Cloudflare R2](0006-use-private-r2-for-private-experiment-photos.md)
- [ADR-0007: Link Cloudflare Access identities to Remio Users](0007-link-cloudflare-access-identities-to-remio-users.md)
- [ADR-0008: Use lossless AVIF for photo storage](0008-use-lossless-avif-for-photo-storage.md)
- [ADR-0009: Store new photos only as lossless AVIF](0009-store-new-photos-only-as-lossless-avif.md)
- [ADR-0010: Share client UI in a Rust workspace](0010-share-client-ui-in-a-rust-workspace.md)

Copy `template.md`, use the next unused sequential number, and link superseding records rather than rewriting accepted history.
