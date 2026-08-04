---
name: remio-record-decision
description: Record a Remio requirement or policy after the developer has explicitly decided it, updating the relevant canonical docs and, when the developer requests an ADR, creating or superseding the ADR consistently. Use after a research decision, requirement approval, platform/framework choice, architecture decision, or policy decision has been confirmed by the developer.
---

# Record a Remio Decision

Record only explicit developer decisions. Do not infer approval from a recommendation, silence, existing implementation, or provisional experiment.

## Confirm the decision

Extract the selected option, scope, decision date, status, constraints, rejected alternatives, and whether the developer requested an ADR. If any material part is ambiguous, ask before writing.

## Update canonical documentation

1. Read `../../../docs/README.md` and the documents affected by the decision.
2. Update every relevant canonical document so normal development does not require reading ADR history to discover current requirements or policy. Typical mappings are:
   - product language/scope: `product-overview.md` or `requirements.md`
   - screens/flows: `screens.md`
   - entities/invariants: `data-model.md`
   - technology/boundaries: `architecture.md`
   - phases/platforms: `roadmap.md`
   - security/privacy: `security-privacy.md`
3. Replace contradictory `TBD` or provisional wording and keep MVP versus future scope explicit.
4. Avoid duplicating rationale across docs; canonical docs state the operative requirement or direction.

## Update ADRs when requested

- Create an ADR only when the developer explicitly chose to do so.
- Copy `../../../docs/adr/template.md`, allocate the next unused sequential number, and update `../../../docs/adr/README.md`.
- Capture context, the developer's decision, consequences, and genuinely considered alternatives.
- Do not rewrite accepted history. Create a superseding ADR and cross-link both records when a prior decision changes.
- Keep the ADR's status aligned with the developer's wording; do not mark a proposal Accepted on your own.

## Verify

Search for stale contradictory statements, validate links and numbering, and summarize exactly which docs and ADRs changed. If implementation does not yet match the decision, report the gap without silently expanding the task.
