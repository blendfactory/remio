---
name: remio-research-decision
description: Research an unresolved Remio product or engineering question, compare credible options using current primary evidence, and present findings, tradeoffs, risks, and a recommendation to the developer without making the decision. Use for technology selection, platform or framework evaluation, architecture questions, requirement discovery, security/privacy policy choices, and other decisions that may later need an ADR or docs update.
---

# Research a Remio Decision

Keep investigation separate from authorization to decide or edit decision records.

## Investigate

1. Define the question, constraints, decision owner, and evidence needed. Read only relevant files linked from `../../../docs/README.md`.
2. Distinguish already-decided constraints from assumptions and open questions. Do not reopen an accepted ADR without identifying new evidence.
3. Inspect current implementation and repository history when they affect feasibility.
4. Research current information using primary sources: official documentation/specifications, standards, source repositories, release notes, benchmarks reproduced from disclosed methodology, and applicable authoritative guidance. Use secondary sources only to discover or contrast primary evidence.
5. Compare credible options against Remio-specific criteria. Include operational cost, migration/exit path, security/privacy, data residency, maintainability, ecosystem maturity, and unknowns where relevant.

## Report and stop

Present the developer with:

- decision to make and constraints
- evidence-backed findings with source links
- options and meaningful tradeoffs
- risks, unknowns, and validation still required
- a clearly labeled recommendation, if evidence supports one
- affected code, docs, and existing ADRs
- whether an ADR appears warranted and why

Ask the developer to choose an option and explicitly decide whether an ADR should be created. Do not modify ADRs, canonical docs, dependencies, configuration, or implementation during this research workflow unless separately authorized. A recommendation is not a decision.
