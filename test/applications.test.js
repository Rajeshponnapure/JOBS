import { describe, before, after, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { startTestServer, uploadResume, api, resetStore, withFetchStub, jsonResponse } from './helpers.js';

const RESUME_OK = `P. GNANA RAJESWARA REDDY
Bengaluru, India
ponnapureddyrajesh43936@gmail.com
+91 93812 65797

Data Analyst with Python, SQL, and Tableau experience.

Experience
Junior Data Analyst, Acme Corp, 2024 - present

Education
Bachelor of Technology (B.Tech)

Skills
Python, SQL, Tableau
`;

const RESUME_NO_EMAIL = `P. GNANA RAJESWARA REDDY
Bengaluru, India

Data Analyst with Python, SQL experience.

Experience
Junior Data Analyst, Acme Corp, 2024 - present

Education
Bachelor of Technology (B.Tech)

Skills
Python, SQL
`;

function greenhouseJob(id, title = 'Data Analyst', extra = {}) {
  return {
    id,
    title,
    location: { name: 'Bengaluru, India' },
    content: 'We are looking for a Data Analyst. Required: Python, SQL.',
    absolute_url: `https://boards.greenhouse.io/acme/jobs/${id}`,
    updated_at: '2026-09-01T00:00:00Z',
    ...extra,
  };
}
const board = () => jsonResponse({ jobs: [greenhouseJob(201, 'Data Analyst'), greenhouseJob(202, 'Data Analyst II')] });

async function setupWithJobs(base, resumeText = RESUME_OK) {
  await resetStore(server);
  await uploadResume(base, resumeText);
  await withFetchStub(async () => board(), async () => {
    await api(base, '/api/discovery', { method: 'POST', body: { provider: 'greenhouse', board: 'acme' } });
  });
  const { data } = await api(base, '/api/jobs');
  return data.jobs;
}

let server;

after(async () => { if (server) await server.close(); });

describe('Application preparation, approval, and handoff', () => {
  let job;
  before(async () => {
    server = await startTestServer();
    [job] = await setupWithJobs(server.base);
  });

  it('tracks checkbox selection without submitting anything', async () => {
    const { status, data } = await api(server.base, `/api/jobs/${job.id}/selection`, { method: 'POST', body: { selected: true } });
    assert.equal(status, 200);
    assert.equal(data.job.selection, true);
    const { data: jobsData } = await api(server.base, '/api/jobs');
    assert.equal(jobsData.jobs.find((item) => item.id === job.id).selection, true);
    assert.equal(jobsData.jobs.find((item) => item.id === job.id).status, 'OPEN_VERIFIED', 'selecting must not change job status');
  });

  it('prepares an application packet from selected jobs', async () => {
    const { status, data } = await api(server.base, '/api/applications/prepare', { method: 'POST', body: { jobIds: [job.id] } });
    assert.equal(status, 201);
    assert.equal(data.applications.length, 1);
    assert.equal(data.skippedDuplicates, 0);
    const application = data.applications[0];
    assert.equal(application.status, 'AWAITING_APPROVAL');
    assert.equal(application.method, 'OFFICIAL_HOSTED_FORM');
    assert.equal(application.officialUrl, job.url);
    assert.match(application.packet.coverLetter, new RegExp(job.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(application.approval, null);
  });

  it('blocks duplicate active applications', async () => {
    const { data } = await api(server.base, '/api/applications/prepare', { method: 'POST', body: { jobIds: [job.id] } });
    assert.equal(data.applications.length, 0);
    assert.equal(data.skippedDuplicates, 1);
  });

  it('requires explicit confirmation to approve', async () => {
    const { data: apps } = await api(server.base, '/api/applications');
    const application = apps.applications.find((item) => item.jobId === job.id);
    for (const body of [{}, { confirmed: false }]) {
      const { status, data } = await api(server.base, `/api/applications/${application.id}/approve`, { method: 'POST', body });
      assert.equal(status, 400);
      assert.match(data.error, /Explicit confirmation/i);
    }
  });

  it('records an expiring, content-hashed approval', async () => {
    const { data: apps } = await api(server.base, '/api/applications');
    const application = apps.applications.find((item) => item.jobId === job.id);
    const { status, data } = await api(server.base, `/api/applications/${application.id}/approve`, { method: 'POST', body: { confirmed: true } });
    assert.equal(status, 200);
    assert.equal(data.application.status, 'APPROVED');
    assert.ok(data.application.approval.packetHash);
    assert.equal(data.application.approval.scope, 'ONE_JOB_OFFICIAL_HANDOFF');
    const expiresIn = new Date(data.application.approval.expiresAt) - new Date(data.application.approval.approvedAt);
    assert.ok(expiresIn > 29 * 60 * 1000 && expiresIn <= 30 * 60 * 1000, `expected ~30 min expiry, got ${expiresIn} ms`);
  });

  it('hands off to the official employer flow after approval', async () => {
    const { data: apps } = await api(server.base, '/api/applications');
    const application = apps.applications.find((item) => item.jobId === job.id);
    const { status, data } = await api(server.base, `/api/applications/${application.id}/execute`, { method: 'POST' });
    assert.equal(status, 200);
    assert.equal(data.application.status, 'MANUAL_ACTION_REQUIRED');
    assert.equal(data.officialUrl, job.url);
    assert.ok(data.application.manualSteps.length >= 3);
    assert.match(data.application.manualSteps[0], /official employer application page/i);
  });

  it('requires user confirmation before recording a submission', async () => {
    const { data: apps } = await api(server.base, '/api/applications');
    const application = apps.applications.find((item) => item.jobId === job.id);
    const withoutConfirmation = await api(server.base, `/api/applications/${application.id}/status`, { method: 'PATCH', body: { status: 'APPLICATION_SUBMITTED' } });
    assert.equal(withoutConfirmation.status, 400);
    const withConfirmation = await api(server.base, `/api/applications/${application.id}/status`, { method: 'PATCH', body: { status: 'APPLICATION_SUBMITTED', confirmedByUser: true, receipt: 'CONF-2026-0001' } });
    assert.equal(withConfirmation.status, 200);
    assert.equal(withConfirmation.data.application.status, 'APPLICATION_SUBMITTED');
    assert.equal(withConfirmation.data.application.receipt, 'CONF-2026-0001');
  });

  it('rejects unsupported status transitions', async () => {
    const { data: apps } = await api(server.base, '/api/applications');
    const application = apps.applications.find((item) => item.jobId === job.id);
    const { status, data } = await api(server.base, `/api/applications/${application.id}/status`, { method: 'PATCH', body: { status: 'HIRED' } });
    assert.equal(status, 400);
    assert.match(data.error, /Unsupported status/i);
  });
});

describe('Approval expiry', () => {
  let applicationId;
  before(async () => {
    const [job] = await setupWithJobs(server.base);
    await api(server.base, `/api/jobs/${job.id}/selection`, { method: 'POST', body: { selected: true } });
    await api(server.base, '/api/applications/prepare', { method: 'POST' });
    const { data: apps } = await api(server.base, '/api/applications');
    applicationId = apps.applications[0].id;
    await api(server.base, `/api/applications/${applicationId}/approve`, { method: 'POST', body: { confirmed: true } });
  });

  it('refuses handoff after the approval expires', async () => {
    const saved = JSON.parse(await readFile(server.storePath, 'utf8'));
    saved.applications[0].approval.expiresAt = new Date(Date.now() - 1000).toISOString();
    await writeFile(server.storePath, JSON.stringify(saved, null, 2), 'utf8');
    const { status, data } = await api(server.base, `/api/applications/${applicationId}/execute`, { method: 'POST' });
    assert.equal(status, 409);
    assert.match(data.error, /approval/i);
    const { data: apps } = await api(server.base, '/api/applications');
    assert.equal(apps.applications[0].status, 'APPROVED', 'expired approval must not silently change state');
  });
});

describe('Missing information blocks approval', () => {
  let job;
  before(async () => {
    [job] = await setupWithJobs(server.base, RESUME_NO_EMAIL);
  });

  it('prepares with an explicit missing-field checklist and blocks approval', async () => {
    await api(server.base, `/api/jobs/${job.id}/selection`, { method: 'POST', body: { selected: true } });
    const { data: prepared } = await api(server.base, '/api/applications/prepare', { method: 'POST' });
    const application = prepared.applications[0];
    assert.equal(application.status, 'AWAITING_USER_INPUT');
    assert.ok(application.packet.missing.includes('Professional email address'));
    assert.equal(application.packet.answers.find((answer) => answer.question === 'Email').source, 'MISSING');
    const { status, data } = await api(server.base, `/api/applications/${application.id}/approve`, { method: 'POST', body: { confirmed: true } });
    assert.equal(status, 409);
    assert.match(data.error, /Resolve the missing information/i);
    assert.equal(application.approval, null);
  });
});