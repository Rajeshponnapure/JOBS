import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchQueries,
  classifySource,
  sourceLabel,
  collectFillPlan,
  executeFillPlan,
  runWebSearch,
} from '../lib/web-agent.js';
import { canonicalJob } from '../server.js';

describe('Web-search query building', () => {
  it('builds site-restricted, location, and remote variants from the profile', () => {
    const queries = buildSearchQueries({ targetRoles: ['Data Analyst'], experienceMonths: 12 }, { markets: ['india'] });
    assert.ok(queries.includes('"Data Analyst" site:boards.greenhouse.io'));
    assert.ok(queries.includes('"Data Analyst" site:jobs.lever.co'));
    assert.ok(queries.includes('"Data Analyst" site:jobs.ashbyhq.com'));
    assert.ok(queries.includes('"Data Analyst" site:jobs.smartrecruiters.com'));
    assert.ok(queries.includes('"Data Analyst" jobs India'));
    assert.ok(queries.some((query) => query.includes('entry level')));
    assert.ok(queries.some((query) => query.includes('remote jobs')));
    assert.equal(queries.length, 7);
  });

  it('adds skill hints from the resume to the jobs query', () => {
    const queries = buildSearchQueries(
      { targetRoles: ['Data Analyst'], skills: [{ name: 'Python' }, { name: 'SQL' }] },
      { markets: ['india'] },
    );
    assert.ok(queries.some((q) => q.includes('Python') && q.includes('jobs India')));
  });

  it('drops the country suffix for international-only searches', () => {
    const queries = buildSearchQueries({ targetRoles: ['AI Engineer'] }, { markets: ['international'] });
    assert.ok(queries.includes('"AI Engineer" jobs'));
    assert.ok(!queries.some((query) => / India$/.test(query)));
  });

  it('puts selected locations within the query limit', () => {
    const queries = buildSearchQueries({ targetRoles: ['Data Analyst'] }, { markets: ['india', 'international'], indiaState: 'Hyderabad', internationalCountry: 'Canada' });
    assert.deepEqual(queries.slice(0, 2), ['"Data Analyst" jobs Hyderabad India', '"Data Analyst" jobs Canada']);
  });

  it('merges preferences and deduplicates roles', () => {
    const queries = buildSearchQueries({ targetRoles: ['Data Analyst'], experienceMonths: 12 }, { targetRoles: ['Data Analyst', 'Business Analyst'], markets: [] });
    assert.equal(queries.filter((query) => /Data Analyst/.test(query)).length, 7);
    assert.ok(queries.some((query) => /Business Analyst/.test(query)));
  });

  it('returns no queries without target roles', () => {
    assert.deepEqual(buildSearchQueries({ targetRoles: [] }, {}), []);
  });
});

describe('Source classification', () => {
  it('recognizes public ATS boards', () => {
    assert.deepEqual(classifySource('https://boards.greenhouse.io/acme'), { provider: 'greenhouse', board: 'acme' });
    assert.deepEqual(classifySource('https://jobs.lever.co/acme'), { provider: 'lever', board: 'acme' });
    assert.deepEqual(classifySource('https://jobs.ashbyhq.com/acme'), { provider: 'ashby', board: 'acme' });
    assert.deepEqual(classifySource('https://jobs.smartrecruiters.com/AcmeCorp/data-analyst-123'), { provider: 'smartrecruiters', board: 'AcmeCorp' });
  });

  it('recognizes official employer careers pages', () => {
    assert.deepEqual(classifySource('https://www.stripe.com/careers'), { type: 'careers', url: 'https://www.stripe.com/careers' });
    assert.equal(classifySource('https://careers.microsoft.com/us/en').type, 'careers');
  });

  it('never classifies prohibited platforms as usable sources', () => {
    assert.equal(classifySource('https://www.linkedin.com/jobs/view/123'), null);
    assert.equal(classifySource('https://www.naukri.com/data-analyst-jobs'), null);
    assert.equal(classifySource('https://www.internshala.com/internships'), null);
    assert.equal(classifySource('https://www.indeed.com/viewjob?jk=123'), null);
    assert.equal(classifySource('https://www.glassdoor.com/job-listing/123'), null);
    assert.equal(classifySource('https://www.workatastartup.com/companies'), null);
  });

  it('ignores non-job URLs and malformed URLs', () => {
    assert.equal(classifySource('https://example.com/blog/post'), null);
    assert.equal(classifySource('not a url'), null);
    assert.equal(classifySource('https://boards.greenhouse.io'), null);
  });

  it('labels sources for summaries', () => {
    assert.equal(sourceLabel({ provider: 'greenhouse', board: 'acme' }), 'greenhouse:acme');
    assert.equal(sourceLabel({ type: 'careers', url: 'https://stripe.com/careers' }), 'careers:https://stripe.com/careers');
    assert.equal(sourceLabel(null), 'unusable');
  });
});

describe('Assisted-apply field planning', () => {
  const packet = { fullName: 'P. Reddy', email: 'p@example.com', phone: '+91 90000 00000', coverLetter: 'Dear team…', resumePath: '/tmp/resume.pdf' };
  const fields = [
    { idx: 0, fileIndex: -1, inputType: 'text', name: 'fullName', ariaLabel: 'Full name', placeholder: '', labelText: 'Full name' },
    { idx: 1, fileIndex: -1, inputType: 'email', name: 'email', ariaLabel: '', placeholder: '', labelText: 'Email address' },
    { idx: 2, fileIndex: -1, inputType: 'tel', name: 'phone', ariaLabel: '', placeholder: 'Phone number', labelText: '' },
    { idx: 3, fileIndex: -1, inputType: 'textarea', name: 'coverLetter', ariaLabel: '', placeholder: 'Cover letter', labelText: '' },
    { idx: 4, fileIndex: 0, inputType: 'file', name: 'resume', ariaLabel: '', placeholder: '', labelText: 'Upload your resume' },
    { idx: 5, fileIndex: -1, inputType: 'checkbox', name: 'agree', ariaLabel: '', placeholder: '', labelText: 'I agree to the terms' },
    { idx: 6, fileIndex: -1, inputType: 'select', name: 'source', ariaLabel: '', placeholder: '', labelText: 'How did you hear about us?' },
  ];

  it('fills name, email, phone, cover letter, and the resume file', () => {
    const plan = collectFillPlan(fields, packet);
    const fills = plan.filter((item) => item.kind === 'fill').map((item) => item.field.idx);
    assert.deepEqual(fills, [0, 1, 2, 3]);
    assert.equal(plan.filter((item) => item.kind === 'file').length, 1);
    assert.equal(plan.find((item) => item.kind === 'file').value, '/tmp/resume.pdf');
  });

  it('skips checkboxes, selects, and sensitive questions', () => {
    const withSensitive = [...fields, { idx: 7, fileIndex: -1, inputType: 'text', name: 'sponsorship', ariaLabel: '', placeholder: '', labelText: 'Visa sponsorship required?' },
      { idx: 8, fileIndex: -1, inputType: 'text', name: 'salary', ariaLabel: '', placeholder: 'email', labelText: 'Salary expectation' }];
    const plan = collectFillPlan(withSensitive, packet);
    const planned = plan.map((item) => item.field.idx);
    assert.ok(!planned.includes(6), 'select must be skipped');
    assert.ok(!planned.includes(7), 'sponsorship question must be skipped');
    assert.ok(!planned.includes(8), 'salary question must be skipped even with an email-like placeholder');
  });

  it('never plans the file field without a resume path, or a missing value', () => {
    const plan = collectFillPlan(fields, { ...packet, resumePath: null, phone: null });
    assert.ok(!plan.some((item) => item.kind === 'file'));
    assert.ok(!plan.some((item) => item.field.idx === 2));
  });

  it('does not fill a field twice', () => {
    const dup = [fields[0], fields[1], { ...fields[1], idx: 9, placeholder: 'Email again' }];
    const plan = collectFillPlan(dup, packet);
    assert.equal(plan.filter((item) => item.kind === 'fill').length, 2);
    assert.ok(!plan.some((item) => item.field.idx === 9), 'second email field must not be filled once email is used');
  });
});

describe('Fill plan execution', () => {
  it('writes values with native setters and attaches files', async () => {
    const evaluateCalls = [];
    const fileCalls = [];
    const page = {
      evaluate: async (_fn, arg) => { evaluateCalls.push(arg); },
      locator: (selector) => ({ nth: (index) => ({ setInputFiles: async (value) => fileCalls.push({ selector, index, value }) }) }),
    };
    const fields = [
      { idx: 0, fileIndex: -1, inputType: 'text', name: 'fullName', labelText: 'Full name' },
      { idx: 4, fileIndex: 0, inputType: 'file', labelText: 'Upload resume' },
    ];
    const plan = collectFillPlan(fields, { fullName: 'P. Reddy', resumePath: '/tmp/resume.pdf' });
    const result = await executeFillPlan(page, plan);
    assert.equal(result.filled, 1);
    assert.equal(result.files, 1);
    assert.deepEqual(evaluateCalls[0], [{ idx: 0, value: 'P. Reddy' }]);
    assert.deepEqual(fileCalls[0], { selector: 'input[type="file"]', index: 0, value: '/tmp/resume.pdf' });
  });
});

describe('Web search orchestration', () => {
  it('does not let one large board crowd out other employers', async () => {
    const engine = {
      search: async () => [],
      boardJobs: async (provider, board) => Array.from({ length: 30 }, (_, i) => ({ title: 'Analyst', location: 'Hyderabad, India', url: `https://boards.greenhouse.io/${board}/jobs/${i}`, provider })),
      careersJobs: async () => [], ycJobs: async () => [],
    };
    const registry = [{ provider: 'greenhouse', board: 'first' }, { provider: 'greenhouse', board: 'second' }];
    const result = await runWebSearch({ profile: { targetRoles: ['Analyst'] }, engine, registry, maxJobs: 100, maxJobsPerBoard: 10 });
    assert.ok(result.boards.includes('greenhouse:first'));
    assert.ok(result.boards.includes('greenhouse:second'));
    assert.equal(result.jobs.filter((j) => j.url.includes('/first/')).length, 10);
    assert.equal(result.jobs.filter((j) => j.url.includes('/second/')).length, 10);
  });
  it('collects ATS boards, public job-board APIs, and careers pages while excluding prohibited sources', async () => {
    const job = canonicalJob({
      provider: 'greenhouse', externalId: '1', title: 'Data Analyst', company: 'Acme',
      location: 'Remote', description: 'Required: Python, SQL.', url: 'https://boards.greenhouse.io/acme/jobs/1',
    });
    const engine = {
      search: async () => ['https://boards.greenhouse.io/acme', 'https://jobs.smartrecruiters.com/AcmeCorp/123', 'https://www.stripe.com/careers', 'https://www.linkedin.com/jobs/view/1'],
      boardJobs: async (provider, board) => [job],
      careersJobs: async (url) => [canonicalJob({ provider: 'web', externalId: 'x', title: 'Stripe Engineer', company: 'stripe.com', location: 'Not stated', description: 'Engineer role', url })],
      ycJobs: async () => [],
    };
    const result = await runWebSearch({ profile: { targetRoles: ['Data Analyst'], experienceMonths: 12 }, preferences: { markets: ['india'] }, engine, registry: [] });
    // 1 ATS board + 1 SmartRecruiters board + 4 role-based public APIs + 1 careers page
    assert.ok(result.jobs.length >= 6);
    assert.ok(result.boards.includes('greenhouse:acme'));
    assert.ok(result.boards.includes('smartrecruiters:AcmeCorp'));
    assert.ok(result.boards.some((b) => b.startsWith('jobicy:')));
    assert.ok(result.boards.some((b) => b.startsWith('arbeitnow:')));
    assert.ok(result.boards.some((b) => b.startsWith('remotive:')));
    assert.ok(result.boards.some((b) => b.startsWith('remoteok:')));
    assert.deepEqual(result.pages, ['https://www.stripe.com/careers']);
    assert.ok(!result.jobs.some((item) => item.url.includes('linkedin.com')), 'LinkedIn must never appear in results');
    assert.deepEqual(result.errors, []);
  });

  it('captures per-source errors and keeps going', async () => {
    const engine = {
      search: async (query) => { if (query.includes('remote')) throw new Error('search blocked'); return ['https://boards.greenhouse.io/acme']; },
      boardJobs: async () => { throw new Error('board down'); },
      careersJobs: async () => [],
      ycJobs: async () => { throw new Error('yc down'); },
    };
    const result = await runWebSearch({ profile: { targetRoles: ['Data Analyst'] }, preferences: {}, engine, registry: [] });
    assert.equal(result.jobs.length, 0);
    assert.ok(result.errors.length >= 2);
    assert.ok(result.errors.some((error) => /board down/.test(error)));
  });
});
