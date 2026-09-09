# Career Agent Implementation Plan

## Current conclusion

The local MVP demonstrates the intended user flow, but it is not a complete production agent. It is suitable for product validation and controlled pilots only. The next work must be completed in this order so that matching and application quality improve before automation expands.

## Phase 0 Stabilize the existing MVP

**Goal:** Make current behaviour repeatable and safe for local pilot use.

1. Add automated tests for resume upload, duplicate recovery, profile confirmation, source refresh, eligibility flags, selection, approval expiry, and manual handoff.
2. Replace heuristic-only parsing with evidence spans and a review queue for ambiguous facts.
3. Persist resume versions, source variants, job snapshots, and application events in SQLite for local mode and PostgreSQL-ready migrations for deployment.
4. Add user-visible source health, last-verified time, and no-results explanations.
5. Validate current source feeds and enforce rate limits, freshness windows, and closure checks.

**Exit gate:** All critical flows have passing tests; no duplicate application can be prepared; no remote job is labeled globally eligible without evidence.

## Phase 1 Production foundation

**Goal:** Turn the single-user local prototype into a secure multi-user service.

1. Add OIDC authentication, tenant/user isolation, role-aware authorization, and passwordless MFA.
2. Move from JSON storage to PostgreSQL and encrypted object storage. Use KMS-managed envelope encryption for resumes and application artifacts.
3. Introduce a workflow engine for parsing, discovery, verification, preparation, approvals, retry, and event tracking.
4. Add a secret vault for OAuth refresh tokens and provider credentials; do not store secrets in the database or browser.
5. Add structured audit events, PII redaction, backup/restore testing, source circuit breakers, and observability.

**Exit gate:** Security review, threat model, privacy policy, retention/deletion flow, database migration tests, and operational runbook are complete.

## Phase 2 Job discovery and verification

**Goal:** Produce a useful volume of current, eligible opportunities without prohibited scraping.

1. Retain public Greenhouse, Lever, Ashby, and Jobicy connectors with versioned normalizers and contract tests.
2. Add licensed India-market and international job-provider APIs only after commercial and terms review. Do not automate LinkedIn, Naukri, or another source without explicit permitted access.
3. Build an employer watchlist and an official-careers-page registry for India and global target companies.
4. Add source-specific freshness policies, official URL verification, canonical job grouping, and removed-post detection.
5. Add location, work authorization, sponsorship, timezone, salary, and employment-type parsers with `yes`, `no`, `unknown`, and `not applicable` states.

**Exit gate:** Every displayed job has source provenance, a verified time, a canonical URL, and an accurate open/closed status. Unknown eligibility is never presented as eligible.

## Phase 3 Matching and candidate intelligence

**Goal:** Deliver consistently useful rankings with transparent reasons.

1. Create a versioned skill/title/education taxonomy with aliases and job-family weighting.
2. Separate required and preferred qualifications using structured job-description parsing and evaluator tests.
3. Implement deterministic eligibility rules before fit scoring. Store factors, model/version, evidence confidence, and user-visible reasons for every match.
4. Build a human-labeled evaluation set across fresher, experienced, India, remote, and international roles.
5. Calibrate thresholds and measure precision, false exclusions, profile correction rate, and user relevance feedback.

**Exit gate:** The product can explain each match, distinguish preferred gaps from required gaps, and meet agreed evaluation thresholds by job family.

## Phase 4 Application preparation and execution

**Goal:** Make high-quality applications easier while retaining user control.

1. Add job-specific resume variants, truthful cover letters, question mapping, and missing-information collection.
2. Implement immutable packet hashing and per-job, expiring approval records.
3. Integrate only employer-approved or licensed application channels. Default to official hosted-form handoff.
4. Add user-authorized email drafting and sending through scoped OAuth; do not ask for or store mailbox passwords.
5. Add receipt capture, user-confirmed manual submission, duplicate-application blocking, and outcome tracking.

**Exit gate:** No external submit, email, declaration, or consent can occur without exact approved content and an auditable approval record.

## Phase 5 Release readiness

**Goal:** Operate safely at production scale.

1. Complete accessibility, performance, security, privacy, legal, and source-terms reviews.
2. Run end-to-end tests against provider sandboxes or test tenants and conduct failure/chaos tests for network, rate-limit, and ambiguous-submission scenarios.
3. Pilot with a small consented cohort; monitor relevance, errors, stale-job rate, and unapproved-action rate.
4. Release progressively with feature flags, source kill switches, incident response, support procedures, and rollback plans.

**Exit gate:** Production launch approval requires zero unapproved actions, verified deletion/export paths, source agreement compliance, and successful pilot metrics.

## Recommended immediate next sprint

1. Build test coverage and a database migration path.
2. Add a permitted India jobs provider after selecting and contracting the source.
3. Improve the candidate profile editor with evidence, resume-version selection, and skill taxonomy suggestions.
4. Build the application preparation queue and immutable approval audit trail against a real database.
