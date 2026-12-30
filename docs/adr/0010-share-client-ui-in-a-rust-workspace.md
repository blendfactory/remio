# ADR-0010: Share client UI in a Rust workspace

- Status: Accepted
- Date: 2026-12-30
- Deciders: project owner

## Context

The private [web experiment](0003-private-web-experiment-and-staged-expansion.md) renders much of its photo library through JavaScript and Shadow DOM. Those views and CSS rules depend on the browser. We want to reuse the current visual design across screens and evaluate the same Rust UI on mobile while keeping the experiment available.

## Decision

Use a root Cargo workspace for the new client. Keep design values in remio-tokens, reusable Whisker components in remio-ui, and screen behavior in feature crates. Compose the application in apps/remio. Use apps/catalog to exercise the shared components with local fixtures independently of the backend. Keep browser and OS integrations outside shared UI components.

Keep the existing photo demo and Worker independent during migration. This decision covers the client structure and cross-platform evaluation. The mobile release trigger and final mobile framework remain open under the [roadmap](../roadmap.md#native-application-trigger).

## Consequences

The app and catalog can use the same components without exposing family photos in the catalog. Each host still needs its own build and interaction checks. The initial catalog rendered on Web and iOS Simulator with different image widths and corner clipping. Web swipe and button navigation worked. Native gestures, Android rendering and production photo access remain unverified. Resolve these gaps before relying on equivalent behavior across hosts.

## Alternatives considered

- Extract only CSS and Web Components. This would preserve the current browser rendering but leave native hosts without reusable views.
- Replace the existing library in one step. This would tie the private experiment to unverified image rendering, gestures and platform integrations.
