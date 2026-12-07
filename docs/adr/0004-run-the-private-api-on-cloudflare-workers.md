# ADR-0004: Run the private experiment's API on Cloudflare Workers

- Status: Accepted
- Date: 2026-12-07
- Deciders: project owner

## Context

The private web experiment in [ADR-0003](0003-private-web-experiment-and-staged-expansion.md) serves two Users in one Family. The project owner wants to start without a monthly hosting fee for the API. The previously selected native Axum and Tokio runtime can run on Cloudflare Containers with a paid Workers subscription. A local Wrangler prototype ran Axum as Rust WebAssembly, served Whisker's static assets, and exercised local D1 and R2 bindings.

## Decision

Use Cloudflare Workers Free as the initial API runtime for the private experiment. Keep Axum routing and the typed JSON API. Route HTTP requests into Axum through the Workers Rust SDK's fetch entry point. Use Wrangler for local Workers development and deployment.

Before using real family photos, verify the sign-in, Japanese search, and authorized preview flows with sample data on a deployed Worker. Measure invocation CPU time against the HTTP request limit on Workers Free.

## Consequences

- The API can start on a free hosting plan subject to its request and CPU limits. Check actual deployment performance before relying on the free plan.
- The Worker entry point and service adapters must support WebAssembly. Whisker continues to build with the Rust toolchain. Wrangler adds Node.js to the Workers development and deployment toolchain.
- Keep heavy AI and media work behind the processing boundary from [ADR-0001](0001-separable-processing-workers.md). The metadata database, object storage, and their data regions require separate decisions.

## Alternatives considered

- Keep native Axum with Tokio on Cloudflare Containers. This retains native crate compatibility and has a monthly Workers Paid fee.
- Keep native Axum with Tokio on a separate host and combine it with managed services. This preserves the native runtime and adds a hosting provider to operate.
