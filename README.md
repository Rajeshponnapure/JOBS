# Career Agent MVP

A runnable, consent-led foundation for resume analysis, verified job discovery, transparent matching, checkbox selection, application preparation, approval, and tracking.

## Run locally

```powershell
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

## Run tests

```powershell
npm test
```

The suite covers resume intake and duplicate recovery, profile confirmation, source refresh and closure, demo-posting exclusion, eligibility flags, matching bands and filters, selection, application preparation, approval expiry, official handoff, and outcome tracking. Tests run against a throwaway data directory and stubbed source feeds; your local `data/store.json` is never touched.

The app persists local development state in `data/store.json` and uploaded files in `data/resumes/` (both ignored by Git). Delete those paths to reset the local workspace.

## What works now

* Resume upload for PDF, DOCX, TXT, and Markdown; local text extraction and an editable profile draft.
* Skill/role/education/contact extraction with visible uncertainty warnings—no missing facts are invented.
* Automatic remote-job discovery from Jobicy using the confirmed target role, plus public Greenhouse, Lever, and Ashby employer boards. Enter an ATS identifier from an employer careers URL, never an account credential.
* Fresh source timestamps, job source URLs, basic demo/test-posting exclusion, and closure on a refresh that no longer returns a role.
* Transparent, versioned scoring using skills, role relevance, work mode, experience signal, education signal, and evidence confidence.
* Fresher/experienced, remote/hybrid/on-site, India/international, score, and text filters; selection checkboxes and duplicate preparation protection.
* Per-job application packet, explicit 30-minute approval, official-form handoff, manual-action checklist, and user-confirmed tracking.

## Intentional limits

This is an MVP foundation, not a production deployment. It does **not** scrape LinkedIn or other prohibited sources, automate login/CAPTCHA, use employer-owned ATS application keys, send email, or claim a successful submission without user confirmation. The execution step opens the official employer page after an exact packet approval.

The production design, including managed authentication, encrypted storage, database schema, queues/workflows, token vault, licensed integrations, source contracts, audit logging, and deployment controls, is in [CAREER_AGENT_SPEC.md](CAREER_AGENT_SPEC.md).

## API map

| Endpoint | Purpose |
|---|---|
| `POST /api/resumes` | Upload and extract a resume draft. |
| `GET/PUT /api/profile` | Review and confirm application-safe profile fields. |
| `PUT /api/preferences` | Store target roles and matching preferences. |
| `POST /api/discovery` | Fetch a current public ATS board: `{ "provider", "board" }`. |
| `GET /api/jobs` | Read current verified jobs and scores. |
| `POST /api/jobs/:id/selection` | Select/deselect; this never applies. |
| `POST /api/applications/prepare` | Build packets for selected jobs. |
| `POST /api/applications/:id/approve` | Record one exact user approval. |
| `POST /api/applications/:id/execute` | Produce official-hosted-form handoff only. |
| `PATCH /api/applications/:id/status` | Record a user-confirmed outcome. |

## Source policy

Public job feeds provide current discovery only. A job remains visible only if it is returned by its source on the latest refresh. Source details:

* [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
* [Lever Postings API](https://github.com/lever/postings-api)
* [Ashby public job-posting API](https://developers.ashbyhq.com/docs/public-job-posting-api)
* [Jobicy remote jobs API](https://jobicy.com/jobs-rss-feed)

These APIs can expose public job data, but candidate-side direct submission commonly requires an employer-controlled credential. Therefore this app defaults to the employer’s hosted application flow.
