import { describe, before, after, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTestServer, uploadResume, api, resetStore, withFetchStub, jsonResponse } from './helpers.js';

const RESUME = `P. GNANA RAJESWARA REDDY
Bengaluru, India
ponnapureddyrajesh43936@gmail.com
+91 93812 65797

Data Analyst with Python, SQL, and Tableau experience.

Experience
Junior Data Analyst, Acme Corp, 2024 - present

Education
Bachelor of Technology (B.Tech)

Skills
Python, SQL, Tableau, Excel
`;

function greenhouseBoard(jobs) {
  return { jobs };
}
function greenhouseJob(id, title, extra = {}) {
  return {
    id,
    title,
    location: { name: extra.location || 'Bengaluru, India' },
    content: extra.content || 'We are looking for a Data Analyst. Required: Python, SQL, Tableau. Experience with dashboards is preferred.',
    absolute_url: `https://boards.greenhouse.io/acme/jobs/${id}`,
    updated_at: '2026-09-01T00:00:00Z',
    ...extra,
  };
}

describe('Job discovery, freshness, and eligibility', () => {
  let server;
  before(async () => { server = await startTestServer(); await uploadResume(server.base, RESUME); });
  after(async () => { await server.close(); });

  it('rejects discovery and web search before a profile exists', async () => {
    await resetStore(server);
    try {
      const { status, data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'greenhouse', board: 'acme' } });
      assert.equal(status, 400);
      assert.match(data.error, /Upload and review a resume/i);
      const webSearch = await api(server.base, '/api/web-search', { method: 'POST' });
      assert.equal(webSearch.status, 400);
      assert.match(webSearch.data.error, /Upload and review a resume/i);
    } finally {
      await uploadResume(server.base, RESUME);
    }
  });

  it('reports no web-search run before one happens', async () => {
    const { data } = await api(server.base, '/api/web-search/status');
    assert.equal(data.status, null);
  });

  it('imports, scores, and verifies jobs from a public board', async () => {
    await withFetchStub(async (url) => {
      assert.match(String(url), /boards-api\.greenhouse\.io/);
      return jsonResponse(greenhouseBoard([
        greenhouseJob(101, 'Data Analyst'),
        greenhouseJob(102, 'Senior Data Analyst', { content: 'Required: Python, SQL. 5+ years experience.' }),
      ]));
    }, async () => {
      const { status, data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'greenhouse', board: 'acme' } });
      assert.equal(status, 200);
      assert.equal(data.received, 2);
      assert.equal(data.created, 2);
    });
    const { data: jobsData } = await api(server.base, '/api/jobs');
    assert.equal(jobsData.total, 2);
    const analyst = jobsData.jobs.find((job) => Number(job.externalId) === 101);
    assert.equal(analyst.status, 'OPEN_VERIFIED');
    assert.ok(analyst.lastVerifiedAt);
    assert.ok(analyst.match.score >= 0 && analyst.match.score <= 100);
    assert.ok(analyst.match.band);
    assert.ok(analyst.match.reasons.length >= 3);
    assert.ok(analyst.match.missingRequiredSkills.length === 0, 'Python/SQL/Tableau all matched');
  });

  it('marks jobs absent on the latest refresh as closed and deselects them', async () => {
    const { data: jobsData } = await api(server.base, '/api/jobs');
    const closingJob = jobsData.jobs.find((job) => Number(job.externalId) === 102);
    await api(server.base, `/api/jobs/${closingJob.id}/selection`, { method: 'POST', body: { selected: true } });

    await withFetchStub(async () => jsonResponse(greenhouseBoard([greenhouseJob(101, 'Data Analyst')])), async () => {
      const { data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'greenhouse', board: 'acme' } });
      assert.equal(data.closed, 1);
      assert.equal(data.updated, 1);
    });
    const { data: afterRefresh } = await api(server.base, '/api/jobs');
    assert.equal(afterRefresh.total, 1);
    assert.equal(Number(afterRefresh.jobs[0].externalId), 101);
    const saved = JSON.parse(await readFile(server.storePath, 'utf8'));
    const closedJob = saved.jobs.find((job) => Number(job.externalId) === 102);
    assert.equal(closedJob.status, 'CLOSED_OR_REMOVED');
    assert.equal(closedJob.selection, false, 'closing a job must clear its selection');
  });

  it('excludes explicit demo and test postings', async () => {
    await withFetchStub(async () => jsonResponse({ success: true, jobs: [
      { id: 'demo-1', jobTitle: 'Fictional Job', companyName: 'Docs Corp', jobGeo: 'Remote', jobDescription: 'This is a test posting created solely for API documentation.', url: 'https://jobicy.com/jobs/demo-1', pubDate: '2026-09-01T00:00:00Z' },
      { id: 'real-1', jobTitle: 'Data Analyst', companyName: 'Real Corp', jobGeo: 'Remote', jobDescription: 'Required: Python, SQL.', url: 'https://jobicy.com/jobs/real-1', pubDate: '2026-09-01T00:00:00Z' },
    ] }), async () => {
      const { status, data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'jobicy', board: 'Data Analyst' } });
      assert.equal(status, 200);
      assert.equal(data.received, 1, 'demo posting must be filtered out');
      assert.equal(data.jobs[0].externalId, 'real-1');
    });
  });

  it('rejects an invalid board identifier', async () => {
    const { status, data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'greenhouse', board: 'bad board!!' } });
    assert.equal(status, 400);
    assert.match(data.error, /valid public board identifier/i);
  });

  it('labels a country-restricted remote role Not Eligible when the candidate has no right to work there', async () => {
    await api(server.base, '/api/profile', {
      method: 'PUT',
      body: { location: 'Bengaluru, India', workAuthorization: { India: 'authorised' } },
    });
    await withFetchStub(async () => jsonResponse({ jobs: [
      {
        title: 'Data Analyst',
        location: 'Remote - United States only',
        descriptionPlain: 'Remote role. Must be based in the United States. Required: Python, SQL.',
        jobUrl: 'https://jobs.ashbyhq.com/acme/1',
        publishedAt: '2026-09-01T00:00:00Z',
        isListed: true,
      },
    ] }), async () => {
      const { status, data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'ashby', board: 'acme' } });
      assert.equal(status, 200);
      assert.equal(data.received, 1);
      assert.equal(data.jobs[0].match.eligibility.status, 'NOT_ELIGIBLE');
      assert.equal(data.jobs[0].match.band, 'Not Eligible');
    });
  });

  it('never labels a remote role with unclear restrictions as globally eligible', async () => {
    await withFetchStub(async () => jsonResponse({ jobs: [
      {
        title: 'Data Analyst',
        location: 'Remote worldwide',
        descriptionPlain: 'Fully remote position. Required: Python, SQL.',
        jobUrl: 'https://jobs.ashbyhq.com/acme/2',
        publishedAt: '2026-09-01T00:00:00Z',
        isListed: true,
      },
    ] }), async () => {
      const { data } = await api(server.base, '/api/discovery', { method: 'POST', body: { provider: 'ashby', board: 'acme' } });
      const job = data.jobs[0];
      assert.equal(job.match.eligibility.status, 'UNKNOWN');
      assert.notEqual(job.match.band, 'Not Eligible');
      assert.match(job.match.eligibility.reason, /worldwide eligibility/i);
    });
  });
});