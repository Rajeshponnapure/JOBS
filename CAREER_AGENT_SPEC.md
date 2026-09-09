# Career Agent — Production Design Specification

**Version:** 1.0 (implementation-ready MVP)  
**Audience:** product, engineering, security, operations, and legal teams  
**Primary principle:** maximize *eligible, high-quality* applications; never manufacture candidate facts, job facts, eligibility, or submission outcomes.

## 1. Product overview

Career Agent is a consent-led job discovery and application-preparation product. A candidate uploads a resume, reviews the structured profile derived from it, receives verified current openings that are ranked against that profile, selects jobs using checkboxes, and approves a per-job submission preview. The system either hands the candidate to the employer-supported application page or, only where a permitted integration explicitly supports it, submits through that integration after final approval.

The product is **not** an indiscriminate auto-applier. It does not scrape or automate sources whose rules prohibit that behaviour, bypass CAPTCHAs, reuse another party's API credentials, or claim an application was submitted without an authoritative confirmation.

### MVP outcome

1. Accurate resume extraction with an editable candidate profile and uncertainty flags.
2. Current job discovery from approved public feeds, official employer careers pages, and licensed providers.
3. Transparent match, eligibility, and freshness ranking with filters and checkbox selection.
4. Application packets, required-question mapping, explicit approval, official handoff, and a durable tracker.

Browser form automation is deliberately not an MVP dependency. It is a controlled, source-by-source Phase 2 capability.

## 2. Functional requirements

| Area | Required behaviour | Non-negotiable control |
|---|---|---|
| Resume intake | Accept PDF/DOCX; OCR scans; retain source and extraction confidence. | User can delete resume and derived data. |
| Profile | Extract education, jobs, skills, projects, certifications, achievements, titles, geography, and gaps. | Display every inference separately from explicit evidence. |
| Discovery | Search India, remote, and international opportunities based on approved sources and candidate targets. | Only show a role as open after a recent source validation. |
| Ranking | Produce an explainable score and eligibility classification. | Required qualification gaps lower/limit eligibility; preferred gaps do not reject. |
| Dashboard | Combined filters, sort, pagination, selection checkboxes, reset. | Selections never submit anything. |
| Applications | Produce truthful resume/cover letter/question answers and missing-field checklist. | Explicit, job-specific approval before send/submit/declaration. |
| Tracking | Record state transitions, evidence, time, artifacts, and error details. | Enforce duplicate protections. |
| Privacy | Encrypt sensitive data and use least privilege. | No secrets in UI, logs, prompts, or analytics. |

## 3. End-to-end user journey

```text
Upload resume → Review extracted profile → Set preferences
     ↓                         ↓
Discover + verify jobs → deduplicate → rank/flag eligibility
     ↓
Filter/sort → inspect match reasons → check selected jobs
     ↓
Prepare truthful application packets → user reviews each preview
     ↓
Explicit approval → official handoff / permitted submission → track outcome
```

1. The user uploads one or more resumes, selects a primary version, and consents to processing.
2. The profile review calls out uncertain or missing information (for example, work authorization, notice period, salary expectation, phone number). The user corrects it before search or application use.
3. The user chooses preferences: target roles, fresher/experienced/both, India/international, work modes, salary, countries, employment types, sponsorship policy, and alert cadence.
4. Discovery runs in the background. Results are normalised, validated, deduplicated, matched, and labelled with the time last checked.
5. The Jobs dashboard shows only a manageable first page of best candidates. The candidate can combine filters, expand “why this matches,” and select roles with checkboxes.
6. “Prepare selected” builds a separate application packet per job. No application is submitted at this point.
7. The final preview shows employer, job, method, source URL, documents, answers, declarations, missing items, and eligibility warnings. Each selected job must be approved individually or through a narrowly scoped, expiring approval batch.
8. The system opens the official application URL or performs a permitted API submission. It then records either authoritative confirmation, “manual action required,” or a precise failure—not an invented success.

## 4. Complete agent workflow

| # | Stage | Inputs → outputs | Decision logic | Failure / safe next action |
|---:|---|---|---|---|
| 1 | Resume upload | File, consent → immutable encrypted object + `resume_id` | Virus scan, MIME/signature check, size/page limits, versioning. | Reject unsafe/corrupt file; ask for another copy. |
| 2 | Full parsing | Resume bytes → page text, layout blocks, OCR text, citations/confidence | Native text extractor first; OCR only for image pages; preserve page/line evidence. | `PARSE_PARTIAL` for scans/low confidence; allow manual fields. |
| 3 | Candidate profile extraction | Parsed evidence → structured profile draft | Schema-constrained LLM + deterministic extractors; every value retains provenance. | Do not infer missing facts; surface review task. |
| 4 | Normalize skills/experience | Draft profile → canonical skills, dates, titles, seniority ranges | Map aliases to taxonomy; calculate tenure only from explicit dates; never turn familiarity into years. | Keep original term + unresolved flag. |
| 5 | Target roles | Profile + preferences → role/query plan | Explicit preferences outrank inferred roles; adjacent roles need a rationale. | If no target is reliable, request target titles. |
| 6 | Current search | Query plan → raw source records | Use approved source connectors with quota/rate limits; retrieve job detail. | Partial-source notice and retry job; never fill with stale fake listings. |
| 7 | Eligibility/location | Job + profile/preferences → policy flags | Evaluate work mode, country, work authorisation, sponsorship, timezone, salary, employment type. | Unknown means `UNKNOWN`, never “eligible.” |
| 8 | Resume/job matching | Normalized profile + job → score, band, reasons, gaps | Required and preferred requirements are parsed separately; score version retained. | Insufficient description yields `LOW_EVIDENCE`, not a confident score. |
| 9 | Deduplication | Candidate jobs → canonical job + source variants | Exact ATS ID first, then company/domain/title/location fingerprint and semantic check. | Ambiguous pairs remain separate for review. |
| 10 | Ranking/filtering | Matches + filters → ordered page | Eligibility gate, then fit, recency, confidence, credible source, clear path. | Empty state suggests safe filter relaxation. |
| 11 | Review dashboard | Page data → inspectable cards/table | Show source, time checked, evidence, reasons, restrictions, and link. | Removed/expired jobs become unavailable. |
| 12 | Checkbox selection | User intent → `selected` state | Store user/device/time; selection is reversible and non-authorising. | Role changed/closed: require re-selection. |
| 13 | Application preparation | Selected job + verified profile → packet/question draft | Populate only supported, evidence-backed answers; documents are job-versioned. | Mark missing or ambiguous answer—do not guess. |
| 14 | Authorization | Complete preview + user action → signed approval record | Scope = job, document hashes, answers, method, expiry, declarations. | Changes invalidate approval. |
| 15 | Execution | Valid approval + connector → result evidence | Prefer official hosted handoff; submit only through permitted, authenticated integration. | CAPTCHA/login/unsupported route → manual-action checklist. |
| 16 | Status tracking | Connector result, user update, inbound email → event stream | `submitted` only with receipt, official API response, or user attestation. | `FAILED` includes redacted code and retry/manual path. |
| 17 | History/reporting | Jobs/apps/events → exportable timeline and metrics | Idempotent state transitions; retain audit references. | Retention/deletion policy applies. |

## 5. Resume intelligence pipeline

### Evidence model

The parser emits an evidence-linked profile instead of a free-form summary. Each extracted fact includes `source_type` (`explicit`, `user_confirmed`, or `inferred`), confidence, and `resume_id/page/character offsets`. Inferences—such as likely seniority or transferable skill—cannot populate application fields until the user confirms them.

```json
{
  "skill": {"canonical": "Python", "raw": "Python programming", "source_type": "explicit", "confidence": 0.98},
  "experience": {"title": "Data Analyst", "months": 18, "source_type": "explicit", "evidence": [{"page": 1, "start": 421, "end": 619}]},
  "inference": {"name": "entry-to-mid data analyst", "confidence": 0.71, "reason": "18 months of analyst work and independent projects"}
}
```

### Processing steps

1. Store the original file encrypted; inspect MIME using both declared type and file signature.
2. Extract DOCX/PDF text and layout. For a scanned or image-only PDF, run OCR page-by-page and retain confidence per page.
3. Segment contact information, summary, employment, education, projects, skills, certificates, awards, and links using layout plus headings.
4. Extract structured facts using a schema-locked model; validate dates, email, URL, phone, and chronology with deterministic rules.
5. Canonicalize skill aliases against a versioned taxonomy (for example, `PostgreSQL` is a database skill, not a separate “SQL years” claim). Keep raw text and taxon ID.
6. Derive only clearly labelled signals: career trajectory, title/seniority hypothesis, domain, transferable skills, strengths, gaps, and target/adjacent roles.
7. Render the “Candidate profile” review page. Search uses explicitly extracted items plus user-confirmed inferences; applications use explicit or user-confirmed items only.

### Useful profile output

* Professional summary; confirmed target roles; seniority hypothesis.
* Core and transferable competencies, technology stack, domains, achievements, portfolio links, and job chronology.
* Hard constraints: current country, authorised countries, willingness to relocate, language, notice period, compensation range, availability.
* Search-only signals: realistic adjacent roles and skill gaps.
* Data quality: conflicting dates, missing employment dates, absent contact method, unclear degree/certification, scan confidence, and incomplete authorisation details.

## 6. Job-search strategy and source policy

### Source tiers

| Tier | Sources | Use | Verification policy |
|---|---|---|---|
| 1 | Employer career pages and approved ATS public feeds | Primary canonical listing and application URL | Re-fetch detail before display and again before handoff. |
| 2 | Licensed job-board APIs/partner feeds | Discovery and enrichment | Retain source terms, license, attribution, and refresh SLA. |
| 3 | Search-engine results pointing to employer pages | Candidate lead only | Must resolve to a live official page before becoming “open.” |
| 4 | Government/institutional portals | Relevant India/international public-sector roles | Use allowed API/feed or official page and role-specific rule set. |

For the initial connector set, use public ATS job feeds only where the relevant board is explicitly public, and always retain the employer-hosted URL as the canonical application path:

* Greenhouse Job Board API: public GET endpoints expose public job-board data; its custom application POST needs a board API key, which belongs to the employer, so it is **not** a candidate-side universal submit channel. [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
* Lever Postings API: public postings can be listed; programmatic application POST requires the employer’s Super Admin-generated key. The hosted application page is the suitable default handoff. [Lever Postings API](https://github.com/lever/postings-api)
* Ashby’s public job-posting API returns currently published jobs and can optionally include published compensation; link to the hosted flow unless a documented, authorised partner arrangement exists. [Ashby Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)

Do not use unauthorised LinkedIn crawling, browser automation, or scraping. LinkedIn explicitly prohibits scraping and unauthorised bots; use a licensed/authorised integration if one is contracted, otherwise show a user-provided or permitted link without automated collection/action. [LinkedIn User Agreement](https://ac.linkedin.com/legal/user-agreement)

### Discovery, freshness, and closure rules

* Create searches from role/title synonyms, skill clusters, career stage, country/work-mode, and user constraints. Search one source/query cursor at a time with backoff.
* Capture raw response, normalized record, source ID, fetch time, HTTP/evidence status, and content hash.
* A posting is `OPEN_VERIFIED` only if its official page/feed returned it successfully in the configured freshness window (default: 24 hours; 6 hours for selected jobs). `OPEN_UNVERIFIED` is not shown as currently open; it appears only under a “needs refresh” state.
* Read structured `JobPosting` fields where present, but do not treat a search snippet as proof. Use `datePosted` only when source-supplied; report “date unknown” otherwise.
* Detect removal via 404/410, missing source listing across two spaced polls, or a source-declared closed state. Keep history with `CLOSED` rather than deleting it.

### International eligibility policy

The system uses a four-value field for every restriction: `YES`, `NO`, `UNKNOWN`, `NOT_APPLICABLE`. It explicitly labels each job as:

* remote worldwide;
* remote country-restricted (with countries stated);
* on-site/hybrid with sponsorship;
* on-site/hybrid without sponsorship;
* work authorisation required or unclear.

“Remote” never implies global eligibility. Missing sponsorship information stays unknown. A user’s stated authorisation is sensitive, is never inferred from nationality/name/address, and is not sent to an employer without review.

## 7. Matching and ranking engine

### Two-layer result: eligibility first, fit second

Hard contradictions produce `NOT_ELIGIBLE`: explicit mandatory work authorisation mismatch, explicit location exclusion, explicit degree/license requirement that is absent, or an unambiguously mandatory minimum experience threshold that cannot be met. An unknown is **not** a contradiction; it causes a visible warning and a capped confidence score.

All other roles receive a 0–100 fit score and a separate 0–1 evidence confidence. Classification uses fit and confidence:

| Classification | Rule |
|---|---|
| Strong Match | score ≥ 80, confidence ≥ .75, no eligibility blocker |
| Good Match | 65–79, confidence ≥ .60, no blocker |
| Potential Match | 45–64, or a material but resolvable unknown |
| Weak Match | 1–44, no hard blocker |
| Not Eligible | explicit hard requirement conflict |

### Explainable weighted score

Weights are configurable by job family but sum to 100. Version the configuration and score inputs so a displayed score can be reproduced.

| Factor | Default weight | Method |
|---|---:|---|
| Required skills | 24 | Weighted coverage by skill importance; missing required skill reduces score and is listed. |
| Preferred skills | 8 | Bonus only; absence cannot trigger ineligibility. |
| Experience & seniority | 16 | Compare explicit months/range to stated requirement; cap, do not invent. |
| Title/role relevance | 12 | Taxonomy similarity plus user-target boost. |
| Technology/tool alignment | 10 | Exact/alias/tool-family coverage. |
| Education & certifications | 8 | Separate required from preferred and recognise verified equivalents only. |
| Industry/domain relevance | 6 | Evidence from employment/projects/achievements. |
| Location, work mode, timezone | 6 | Explicit policy compatibility. |
| Work authorisation/sponsorship | 5 | Strongly penalise explicit mismatch; unknown explained. |
| Salary and employment type | 3 | Compare only when both sides are available. |
| Resume strength | 2 | Quality/readability/evidence coverage; never a hidden proxy for protected traits. |

```text
fit = Σ(weight_i × normalized_factor_i) − explicit_gap_penalty
ranking = eligibility_gate × fit × evidence_confidence × freshness_factor × source_quality
```

The card explanation is generated from structured factor data, not a free-form LLM assertion: “Matched 7 of 8 stated required skills (Python, SQL, Tableau…); 18 months vs. 1–2 years requested; location compatible; sponsorship not stated.” A user can inspect source excerpts and opt to apply despite any warning.

### Deduplication

1. Exact key: `(source, external_job_id)` and canonical ATS URL.
2. Cross-source candidate: normalized employer domain + title taxon + city/work mode + employment type + requisition ID + description fingerprint.
3. A high-similarity candidate merges only if company identity agrees and score crosses a conservative threshold. Keep every source variant, choose the official/latest one as canonical, and show “also listed on …”.
4. Application duplicate guard: candidate + canonical job/requisition + company + title/location period. A re-posted requisition alerts the user; it does not submit again by default.

## 8. Dashboard UX specification

### Information architecture

* **Overview:** profile health, recommended roles, jobs discovered, strong matches, selected count, ready-to-review count, application status summary.
* **Jobs:** list/table with filters, sorting, pagination/progressive load, saved views, and selection bar.
* **Job detail:** verified source, last checked, complete description, match breakdown, missing/preferred qualifications, restrictions, application method, and source history.
* **Preparation queue:** per-application readiness, document version, questions, unresolved fields, preview, approval status.
* **Applications:** timeline/kanban of all statuses, receipts/evidence, notes, follow-ups, export.
* **Profile & preferences:** resume versions, evidence-backed profile, authorisation and privacy settings.

### Jobs screen

Prominent segmented controls: **Freshers**, **Experienced**, **Both**. Work-mode pills: **Remote**, **Hybrid**, **On-site**. Market pills: **India**, **International**. All filters compose with AND across categories and OR within a selected value group.

Additional controls: country/region, target title, skill, min/max score, salary/currency, employment type, sponsorship (`available`, `unknown`), recent posting, low-friction official path, source, application method, and status. “Clear all” restores the saved default. Sorting supports best match, newest verified, recently posted (only source date), salary, and deadline.

Each row includes a checkbox, title/company, work mode/location, match band/score, verified time, sponsorship/work-authorisation label, salary if published, method, and the first two explainable match reasons. Bulk actions are only **Select**, **Deselect**, **Prepare**, **Save**, and **Hide**—never “Apply now.”

### Accessibility and usability

Keyboard-operable checkboxes, visible focus, semantic tables/cards, screen-reader score explanation, colour-independent status labels, mobile review mode, timezone-aware timestamps, and plain-language copy (“We need your answer” rather than “validation failed”).

## 9. Application architecture and human control

### Method selection

1. Official employer hosted form — default. Open the canonical URL; optionally offer a locally prepared answer checklist and user-initiated clipboard/prefill assistance where permitted.
2. Supported platform flow — only a documented, contracted integration with scopes sufficient for candidate-authorised submission.
3. Employer-provided application email — draft only. Send requires an explicit email-specific approval immediately before send.
4. Other documented method — show exact official steps; no invented alternative.

The executor must not attempt to defeat CAPTCHA, MFA, login controls, anti-bot systems, terms, or website restrictions. On CAPTCHA/login/unsupported form detection, halt, set `MANUAL_ACTION_REQUIRED`, preserve the prepared packet, and open/show the official link.

### Approval contract

An approval record is created only after the user sees a preview containing:

* employer, role, job URL, source and method;
* exact resume/cover-letter versions and cryptographic hashes;
* every form answer/email body, attachments, salary/notice/authorisation answer, and declaration;
* missing/unknown required fields and warnings;
* scope, one-time nonce, approver, timestamp, and short expiry.

Any content, job, or method change invalidates the approval. Batch approval is allowed only for the exact immutable set of jobs and packets—not future jobs, and never as a blanket account setting. The final confirmation text must be action-specific: “Submit application to Acme for Data Analyst.”

### Truthful answer policy

The answer service assigns one of `AUTO_FILLED_FROM_EXPLICIT_RESUME`, `USER_CONFIRMED_PROFILE`, `DRAFT_REQUIRES_REVIEW`, `MISSING`, or `UNSUPPORTED`. It never transforms a missing value into an affirmative answer. Answers like work authorisation, disability/EEO/self-identification, compensation expectations, legal declarations, agreements, and consent always require explicit current user confirmation; sensitive voluntary questions default to unfilled.

### State machine

```text
DISCOVERED → SHORTLISTED → SELECTED → PREPARING → AWAITING_APPROVAL
                                      ↘ MANUAL_ACTION_REQUIRED
AWAITING_APPROVAL → APPROVED → SUBMITTING → APPLICATION_SUBMITTED
                                      ↘ EMAIL_SENT
                                      ↘ FAILED
APPLICATION_SUBMITTED → REJECTED | INTERVIEW | OFFER | WITHDRAWN
```

All transitions are append-only `application_event` records. A retry after an ambiguous network failure must query the integration/receipt first; it must not resubmit blindly.

## 10. System architecture

```text
Next.js web app ──► API/BFF ───────────────► PostgreSQL + pgvector
     │                    │                     │
     │                    ├──► Object store (encrypted resumes/artifacts)
     │                    ├──► Redis queue / workflow engine
     │                    ├──► LLM gateway + schema validator
     │                    ├──► Resume/OCR service
     │                    ├──► Source connectors + verification workers
     │                    ├──► Matching/deduplication service
     │                    ├──► Approval/execution service
     │                    └──► Notification + audit pipeline
     │
     └── Auth provider (OIDC/passkeys) + consent/preferences
```

### Recommended services

| Component | Responsibility | Practical MVP choice |
|---|---|---|
| Frontend | Responsive dashboard, profile review, approval previews | Next.js + TypeScript + accessible component library. |
| API/BFF | AuthZ, input validation, rate limits, orchestration | TypeScript (NestJS/Fastify) or Next.js API routes for MVP. |
| Resume worker | Parse, OCR, segment, evidence spans | Python service with isolated document conversion/OCR. |
| LLM gateway | JSON-schema extraction, summaries, answer drafting | Provider abstraction, strict schema validation, redacted/minimal context. |
| Job connectors | Fetch approved feeds/pages, normalize and retain provenance | TypeScript workers; one connector per source contract. |
| Match service | Taxonomy, hard-policy rules, scoring/explanations | Deterministic Python/TypeScript service; LLM only parses text. |
| Workflow | Idempotent long-running search/preparation/execution | Temporal preferred; BullMQ/Redis acceptable MVP. |
| Data | Transactional state and search | PostgreSQL + pgvector; S3-compatible encrypted object storage. |
| Secrets | OAuth tokens, email credentials, source keys | Cloud KMS/Vault envelope encryption and rotation. |
| Observability | Metrics, traces, security/audit events | OpenTelemetry + redacted logs + alerting. |

**Why this split:** LLMs interpret unstructured resume/job descriptions, while rules and versioned scoring make eligibility, ranking, and submissions reproducible. Workers isolate untrusted files and unreliable external sources from the request path.

## 11. Core APIs

All endpoints require authenticated user context, request validation, tenant/user scoping, idempotency keys for mutations, and audit hooks.

| Method/path | Purpose |
|---|---|
| `POST /v1/resumes` | Start upload; returns signed one-time upload target. |
| `POST /v1/resumes/{id}/analyze` | Enqueue extraction; returns workflow ID. |
| `GET/PATCH /v1/candidate-profile` | Read and user-confirm/correct profile facts. |
| `GET/PATCH /v1/preferences` | Manage filters, targets, constraints, consent. |
| `POST /v1/searches` / `GET /v1/searches/{id}` | Create and observe discovery run. |
| `GET /v1/jobs` | Cursor-paginated, filtered/sorted canonical jobs with match state. |
| `GET /v1/jobs/{id}` | Full job evidence, variants, restrictions, breakdown. |
| `POST /v1/jobs/{id}/selection` | Set shortlist/selection; not approval. |
| `POST /v1/applications/prepare` | Build packets for selected job IDs. |
| `GET/PATCH /v1/applications/{id}/packet` | Review/edit permitted draft content. |
| `POST /v1/applications/{id}/approvals` | Create immutable approval after preview acknowledgement. |
| `POST /v1/applications/{id}/execute` | Execute exactly one valid approval; idempotent. |
| `GET /v1/applications` / `GET /v1/applications/{id}` | Tracker, events, evidence and manual steps. |
| `POST /v1/integrations/{provider}/oauth/callback` | Token exchange into vault; never return refresh token. |
| `DELETE /v1/privacy/data` | Initiate scoped data deletion with legal-retention handling. |

Use server-sent events or WebSocket channels for job-progress and preparation state, but fetch authoritative state through the REST resources. Never expose provider credentials through the browser.

## 12. Data model and schema

### Entity relationships

```text
User 1─* Resume 1─1 CandidateProfile 1─* {Experience, Education, ProfileSkill}
User 1─1 UserPreference
Company 1─* Job 1─* JobSource; Job *─* Skill via JobRequirement
CandidateProfile 1─* Match *─1 Job
User 1─* Application *─1 Job
Application 1─* {Document, Question, Response, Email, Event, Approval}
User 1─* IntegrationCredential
```

### Key tables and required fields

| Entity | Key fields |
|---|---|
| `users` | `id`, auth subject, email (encrypted/verified), locale, timezone, created/updated/deleted timestamps. |
| `resumes` | `id`, `user_id`, object key, SHA-256, MIME, source filename, version, parse status, consent version, timestamps. |
| `candidate_profiles` | `id`, `user_id`, primary resume, JSON structured snapshot, profile version, review status, timestamps. |
| `skills` | canonical ID, name, aliases, category, taxonomy version. |
| `profile_skills` | profile/skill IDs, raw phrase, evidence, confidence, source type, user-confirmed timestamp. |
| `experiences`, `educations`, `certifications`, `projects` | profile FK, normalized fields, evidence refs, explicit/inferred marker. |
| `companies` | ID, canonical name, verified domain, country, trust metadata. |
| `jobs` | UUID, company FK, canonical external ID, title, normalized title, location JSON, work mode, employment type, description, content hash, job status, posted/valid-through/last-verified timestamps. |
| `job_sources` | job FK, source name, source job ID, URL, original payload/object ref, fetch status/time, canonical flag; unique `(source_name, source_job_id)`. |
| `job_requirements` | job FK, type (`required/preferred`), normalized skill/qualification, text evidence, importance, confidence. |
| `matches` | profile/job FKs, score, evidence confidence, band, eligibility status/reasons, factor JSON, scoring version, computed timestamp; unique `(profile_id, job_id, scoring_version)`. |
| `applications` | UUID, user/job/resume FKs, status, method, selected timestamp, canonical dedupe key, source URL, receipt ref, status time; unique user+dedupe key for active statuses. |
| `application_documents` | app FK, type, object key, SHA-256, template/version, generated-by, approval lock timestamp. |
| `application_questions`, `application_responses` | app FK, source question/requiredness/options, draft/answer source, review/lock state, sensitive classification. |
| `emails` | app FK, mailbox integration ID, redacted metadata, encrypted body/artifact ref, draft/sent timestamp, provider message ID. |
| `authorizations` | app FK, scope JSON, packet hash, approver/user ID, nonce, issued/expiry/revoked/executed times. |
| `application_events` | app FK, append-only state, actor, redacted details, timestamp, correlation/idempotency key. |
| `integration_credentials` | user/provider/scopes, vault reference (not secret), expiry/rotation/revocation timestamps. |

### Critical constraints and indexes

* `jobs(company_id, external_requisition_id)` unique when both are present; unique partial index on non-null canonical ATS URL hash.
* `applications(user_id, dedupe_key)` unique for statuses except explicitly `WITHDRAWN`/user-authorised reapply flows.
* Every user-owned query includes `user_id`; row-level security enforces it at the database layer.
* Timestamps are UTC (`created_at`, `updated_at`, `deleted_at`, `last_verified_at`) and all mutable business rows use `version` for optimistic concurrency.
* Raw resume/job payloads are held in encrypted object storage; database records store references and hashes, not unnecessary duplicate PII.

## 13. Security, privacy, and reliability model

* Authenticate with OIDC/passkeys; enforce MFA for mailbox connection, bulk approval, export, and account recovery. Use RBAC/ABAC (`user`, support-with-time-bound-consent, administrator) and database row-level security.
* Encrypt in transit (TLS) and at rest with per-tenant envelope keys. Store refresh tokens and email credentials only in a managed secret vault; workers receive short-lived scoped tokens.
* Keep raw resume text out of standard logs, tracing attributes, analytics, and crash reports. Redact email/phone/address/access tokens and use correlation IDs.
* Perform malware scanning, content-type validation, archive-bomb/page/size limits, sandboxed document conversion, SSRF-safe URL fetching, outbound allowlists, and HTML sanitisation.
* LLM guardrails: treat resumes and job descriptions as untrusted data; never execute their embedded instructions; JSON schema validation; policy engine is authoritative; minimise sensitive context; configurable provider retention; human review for generated materials.
* Establish data retention defaults, download/export, deletion, consent withdrawal, incident response, vendor DPAs, regional residency choices, and a privacy notice before launch. Legal team must determine the relevant India DPDP Act, GDPR/UK GDPR, and other jurisdictional obligations for the actual deployment footprint.
* Use circuit breakers, bounded retries with jitter, source rate limits, idempotency keys, dead-letter queues, provider health dashboards, and encrypted backups with restore tests.

## 14. Compliance and automation limits

The permitted-automation matrix is deliberately conservative.

| Action | May automate? | Condition |
|---|---|---|
| Resume parsing/profile draft | Yes | User consent; isolated processing; review before application use. |
| Public feed retrieval | Yes | Feed/page is public or licensed; comply with contract/robots/rate limits. |
| Match/ranking/deduplication | Yes | Explainable, versioned and non-discriminatory policy. |
| Create draft email/cover letter | Yes | Truthful evidence only; labelled draft. |
| Populate an employer’s form | Conditional | Only technically/permissibly supported, user present/authorised, with final review. |
| Submit/send/accept declaration | Conditional | Specific, unexpired approval plus source-supported legitimate channel. |
| CAPTCHA/MFA/login bypass | No | Stop and request the user completes the required step. |
| Unauthorised scraping/bot actions | No | Use an approved API/feed or omit source. |
| Claim success | No, unless evidenced | Require API receipt, official confirmation, or user confirmation. |

## 15. Error handling and edge cases

| Situation | System action | User-facing next step |
|---|---|---|
| Parse failure or damaged file | Preserve error class, no partial facts promoted. | Upload a new PDF/DOCX or enter details manually. |
| Scanned/image-only resume | OCR with page confidence; mark uncertain segments. | Review highlighted fields or upload text-native version. |
| Multiple resumes | Version separately; select primary/search resume. | Choose version per application; never blend contradictions silently. |
| Contact/conflicting data missing | Mark profile blocker/ambiguity. | Confirm the correct value before preparation. |
| Posting removed/expired | Revalidate; mark closed and block handoff. | Review similar verified roles. |
| Duplicate role | Merge sources, preserve variants; block active duplicate application. | Open existing application or explicitly authorise reapply. |
| CAPTCHA/login required | Stop executor; retain packet and source URL. | Complete it personally in the official flow. |
| Required answer absent | Do not submit/claim. | Answer, skip the job, or save draft. |
| Unsupported platform/structure change | Quarantine connector and alert operations. | Use official link; retry only after connector is repaired. |
| Rate limit | Backoff and queue; do not hammer site. | Show delayed refresh state. |
| Email delivery failure | Query provider idempotently; record redacted diagnostic. | Retry draft after review or use official portal. |
| Ambiguous submission outcome | Do not retry automatically. | Check receipt/portal; user confirms or cancels retry. |
| User revokes approval | Invalidate future execution and secure-delete revocable drafts/tokens where requested. | Re-approve after reviewing a fresh preview. |

## 16. Testing strategy

* **Unit:** resume normalisers, requirement classification, score factor boundaries, eligibility policy, status transitions, duplicate keys, PII redaction.
* **Contract:** fixture-based tests per ATS/API schema; provider API version monitors; replay redacted recorded payloads.
* **Integration:** queue idempotency, storage encryption, OAuth/token rotation, source backoff, email sandbox, approval invalidation on content change.
* **E2E:** upload → reviewed profile → verified job → filter → select → prepare → approve → hosted handoff/approved sandbox submit → receipt/tracker. Include mobile and accessibility checks.
* **Security:** SAST/dependency scanning, secret scanning, authZ/RLS tests, document parser fuzzing, SSRF tests, penetration test before launch, audit-log tamper checks.
* **Quality:** human-labeled resume/job evaluation set, required-vs-preferred precision/recall, calibration by job family/career stage, hallucination audits, fairness review for protected-trait proxies.
* **Operations:** load testing source workers, chaos tests for provider timeouts, backup/restore, disaster-recovery exercise, rollback of score/taxonomy versions.

Success metrics: profile correction rate, verified-open rate, match save/apply conversion by band, duplicate-application prevention rate, prep completion rate, submission-confirmation rate, user-reported relevance, parsing error rate, and zero unapproved external submissions.

## 17. MVP scope and Phase 2

### MVP (ship first)

* PDF/DOCX plus OCR resume ingestion, editable evidence-backed profile, user preferences.
* Approved public ATS feeds/official career-page connectors, freshness validation, canonicalisation, and source provenance.
* Deterministic eligibility/matching/explanations, India/international/work-mode filters, checkboxes, saved searches, and pagination.
* Application packet and answer drafting, strict per-job approval, official hosted-form handoff, employer-email drafting/sending only after explicit approval, and tracker.
* Security baseline, audit events, retry/dead-letter workflows, and admin source health.

### Phase 2

* Licensed regional job-board integrations and employer partnerships; more government/institutional connectors.
* User-present, permission-tested assistive form fill for supported sources; never CAPTCHA/auth bypass.
* Calendar/interview and mailbox read integrations with granular OAuth scopes.
* Resume variants and cover-letter tailoring with diff review, job alerts, referral workflow, multilingual support, and explainability analytics.
* Employer feedback ingestion, user-controlled learning-to-rank, and a curated company watchlist.

## 18. Recommended technology and deployment stack

| Layer | Recommendation | Reason |
|---|---|---|
| Web | Next.js, TypeScript, React Query, Tailwind/accessible primitives | Fast dashboard delivery and type-safe UX. |
| API/workers | TypeScript + Fastify/NestJS; Python for OCR/NLP workers | Strong connector ecosystem plus mature document tooling. |
| Workflow | Temporal | Durable, observable retries and human approval waits. |
| Data | PostgreSQL 16, pgvector, Redis | Transactional application state plus simple similarity search/queue support. |
| Files/secrets | S3-compatible object store + KMS/Vault | Encryption, lifecycle policy, short-lived credentials. |
| Auth | Managed OIDC provider with passkeys/MFA | Robust identity and OAuth connections. |
| Observability | OpenTelemetry, managed logs/metrics/traces | Cross-worker diagnostics without leaking PII. |
| Deploy | Containers on managed Kubernetes/ECS/Cloud Run equivalent; private workers | Horizontal worker scaling, network segmentation. |

Production topology: CDN/WAF → web/API in private service network → managed Postgres/Redis/object store/KMS. Connector and document workers use separate identities and egress allowlists. Use environment-separated accounts/projects, infrastructure as code, migrations, secret rotation, blue/green or canary releases, and a regional disaster-recovery plan.

## 19. Example end-to-end workflow

1. Priya uploads `resume.pdf`. The system extracts “Python,” “SQL,” two projects, B.Tech, and 14 months of analyst experience. It flags that work authorisation outside India is unknown.
2. Priya confirms the profile, chooses “Data Analyst,” “Business Analyst,” Fresher + Experienced, Remote/Hybrid/On-site, India + selected international remote, and no unconfirmed sponsorship assumption.
3. The job workers retrieve an official Greenhouse listing and verify it moments later on the employer URL. The job is canonicalised and scored 82/100: strong required-skill coverage, title alignment, India-hybrid location; no published sponsorship applies. Its card reads “Strong Match,” includes the official URL and exact missing preferred skill.
4. Priya filters to Strong/Good, selects three roles by checkbox, and clicks “Prepare selected.” One asks for notice period, so that packet is `AWAITING_USER_INPUT`; the other two have drafts with highlighted source-backed answers.
5. Priya reviews each preview, changes a cover-letter sentence, enters a truthful notice period, and explicitly approves the exact three packets. The changed packet receives a fresh approval.
6. For two hosted forms, Career Agent opens the official page and gives Priya the final checklist; it records `MANUAL_ACTION_REQUIRED` until she confirms receipt. For the third, a permitted employer integration returns an application receipt; only then does the application become `APPLICATION_SUBMITTED`.
7. The Applications view stores each timeline, materials, source URL, approval, receipt/manual next action, and later interview/rejection/offer updates.

## 20. Build order and release gates

1. Foundation: identity, encrypted storage, audit schema, resume pipeline, editable profile.
2. Search: source registry, first official ATS connectors, normalisation, verification, dedupe, job data quality dashboard.
3. Decisioning: eligibility policy, versioned matcher, explanations, filters and job selection.
4. Applications: packet generator, approval ledger, official handoff, tracker, email draft/send with scoped OAuth.
5. Hardening: evaluation corpus, security review, legal/privacy review, accessibility review, source-contract approval, incident runbooks.

Do not enable any submission connector until it passes: documented provider permission review, consent/approval test suite, idempotency/receipt validation, security threat model, and a human-operated pilot. The initial public launch gate is “reliable discovery + preparation + explicit approval + tracking,” not maximum automation.
