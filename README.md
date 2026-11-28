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
* Background web-search agent with real browser control (Playwright/Chromium): searches the web for your target roles, searches public ATS boards and employer career pages, and imports the listings it can parse into your dashboard. It also reads a curated registry of candidate employer boards (Stripe, OpenAI, Datadog, Coinbase, Postman, Groww, and more) through their public feeds. LinkedIn, Internshala, Naukri, and other platforms whose terms prohibit automation are never touched.
* Assisted applying: after you approve a packet, the agent opens the official employer form in a visible browser, pre-fills only the permitted fields from your approved packet (name, email, phone, cover letter, resume file), and stops — CAPTCHA, login, and sensitive questions (authorization, EEO, salary) are always left for you.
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
| `POST /api/web-search` | Run one background web-search cycle (searches + verified employer registry); imports and scores new jobs. |
| `GET /api/web-search/status` | Read the last web-search run summary. |
| `GET /api/jobs` | Read current verified jobs and scores. |
| `POST /api/jobs/:id/selection` | Select/deselect; this never applies. |
| `POST /api/applications/prepare` | Build packets for selected jobs. |
| `POST /api/applications/:id/approve` | Record one exact user approval. |
| `POST /api/applications/:id/execute` | Produce official-hosted-form handoff only. |
| `POST /api/applications/:id/assist` | Open the official form in a visible browser and pre-fill approved fields (candidate completes and submits). |
| `PATCH /api/applications/:id/status` | Record a user-confirmed outcome. |

## Web-search agent notes

* The agent needs a Chromium browser once: `npx playwright install chromium`.
* The background cycle runs every `WEB_AGENT_INTERVAL_MINUTES` (default 360, i.e. 6 hours; set `0` to disable). You can also trigger a cycle any time with the **Search the web for jobs** button on the Overview screen.
* Each cycle rotates through the verified employer board registry, so every registered board is refreshed over time; searches and careers-page reads run through a real headless browser.
* Jobs found by the web agent are scored and merged the same way as manually imported boards; a single search cycle does not close jobs it did not return (search results fluctuate), while explicit source refreshes keep their existing closure semantics.

## Source policy

Public feeds provide point-in-time discovery. Manual board refreshes close roles missing from that board; web-search results can remain visible after a role closes, so check the source and last-checked date. Employer-hosted ATS posting links are labelled Apply; other listings link to their source and may require another step to reach the employer. Source details:

* [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
* [Lever Postings API](https://github.com/lever/postings-api)
* [Ashby public job-posting API](https://developers.ashbyhq.com/docs/public-job-posting-api)
* [Jobicy remote jobs API](https://jobicy.com/jobs-rss-feed)

These APIs can expose public job data, but candidate-side direct submission commonly requires an employer-controlled credential. Therefore this app defaults to the employer’s hosted application flow.

Location filters match the text supplied by each source, including aliases for common Indian cities. The selected locations influence a manually triggered web search; coverage depends on source availability and indexing. Remote roles with unclear restrictions are labelled as such, not assumed to be open worldwide. The agent does not cover every employer, newsletter, or country.
