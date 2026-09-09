import { describe, before, after, it } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, uploadResume, api, resetStore } from './helpers.js';

const RESUME_A = `P. GNANA RAJESWARA REDDY
Bengaluru, India
ponnapureddyrajesh43936@gmail.com
+91 93812 65797

Data Analyst with 1+ years of experience using Python, SQL, and Tableau.

Experience
Junior Data Analyst, Acme Corp, 2024 - present
- Built dashboards and wrote SQL queries.

Education
Bachelor of Technology (B.Tech), Computer Science, 2022 - 2026

Skills
Python, SQL, Tableau, Power BI, Excel
`;

const RESUME_B = `Anita Sharma
Delhi, India
anita.sharma@example.com
+91 90000 11111

Software Engineer with JavaScript, React, and Node.js experience.

Experience
Frontend Developer, WebWorks, 2023 - present
- Built React applications.

Education
B.Tech, Information Technology

Skills
JavaScript, React, Node.js, Git
`;

describe('Resume intake and profile', () => {
  let server;
  before(async () => { server = await startTestServer(); });
  after(async () => { await server.close(); });

  it('extracts a draft profile from an uploaded resume', async () => {
    const { status, data } = await uploadResume(server.base, RESUME_A);
    assert.equal(status, 201);
    assert.ok(data.resume?.id?.startsWith('resume_'));
    assert.equal(data.resume.parseStatus, 'PARSED');
    const profile = data.profile;
    assert.ok(profile.id.startsWith('profile_'));
    assert.equal(profile.primaryResumeId, data.resume.id);
    assert.match(profile.fullName, /RAJESWARA/i);
    assert.equal(profile.email, 'ponnapureddyrajesh43936@gmail.com');
    assert.equal(profile.phone, '+91 93812 65797');
    assert.ok(profile.skills.some((skill) => /^python$/i.test(skill.name)));
    assert.ok(profile.skills.some((skill) => /^sql$/i.test(skill.name)));
    assert.ok(profile.skills.some((skill) => /^tableau$/i.test(skill.name)));
    assert.ok(profile.targetRoles.includes('Data Analyst'));
    assert.ok(profile.education.some((item) => /B\.?Tech/i.test(item.text)));
    assert.equal(profile.experienceMonths, 12);
    assert.deepEqual(profile.warnings, []);
  });

  it('flags a low-content upload as PARSE_PARTIAL with warnings', async () => {
    const { status, data } = await uploadResume(server.base, 'Name Only\nNo contact details here.');
    assert.equal(status, 201);
    assert.equal(data.resume.parseStatus, 'PARSE_PARTIAL');
    assert.ok(data.profile.warnings.some((warning) => /email/i.test(warning)));
    assert.ok(data.profile.warnings.some((warning) => /scanned/i.test(warning)));
  });

  it('reuses the exact same file without creating a second resume', async () => {
    const { data: first } = await uploadResume(server.base, RESUME_A, { filename: 'resume.txt' });
    const { status, data: second } = await uploadResume(server.base, RESUME_A, { filename: 'resume.txt' });
    assert.equal(status, 200);
    assert.equal(second.reused, true);
    assert.equal(second.resume.id, first.resume.id);
  });

  it('keeps the confirmed profile when an earlier file is re-uploaded', async () => {
    await uploadResume(server.base, RESUME_A);
    const { data: withB } = await uploadResume(server.base, RESUME_B);
    assert.match(withB.profile.fullName, /Anita/i);
    const { data: reuploadA } = await uploadResume(server.base, RESUME_A);
    assert.equal(reuploadA.reused, true);
    assert.match(reuploadA.profile.fullName, /Anita/i, 're-uploading an older file must not overwrite the active profile');
    assert.equal(reuploadA.profile.primaryResumeId, withB.resume.id);
  });

  it('rejects unsupported file types', async () => {
    const form = new FormData();
    form.append('resume', new Blob(['not a resume'], { type: 'application/octet-stream' }), 'notes.exe');
    const { status, data } = await api(server.base, '/api/resumes', { method: 'POST', body: form });
    assert.equal(status, 400);
    assert.match(data.error, /PDF, DOCX, TXT/i);
  });

  it('confirms and persists profile corrections', async () => {
    await uploadResume(server.base, RESUME_A);
    const { status, data } = await api(server.base, '/api/profile', {
      method: 'PUT',
      body: {
        fullName: 'P. Gnana Rajeswara Reddy (Confirmed)',
        email: 'ponnapureddyrajesh43936@gmail.com',
        phone: '+91 93812 65797',
        location: 'Bengaluru, India',
        headline: 'Entry-level Data Analyst',
        targetRoles: ['Data Analyst', 'Business Analyst'],
        experienceMonths: 14,
        skills: [{ name: 'Python', sourceType: 'user_confirmed', confidence: 1 }, { name: 'SQL', sourceType: 'user_confirmed', confidence: 1 }],
        workAuthorization: { India: 'authorised' },
      },
    });
    assert.equal(status, 200);
    assert.ok(data.profile.reviewedAt);
    assert.match(data.profile.fullName, /Confirmed/);
    assert.equal(data.profile.experienceMonths, 14);
    assert.deepEqual(data.profile.targetRoles, ['Data Analyst', 'Business Analyst']);
    assert.equal(data.profile.skills[0].sourceType, 'user_confirmed');
  });

  it('requires a profile before profile confirmation', async () => {
    await resetStore(server);
    const { status, data } = await api(server.base, '/api/profile', { method: 'PUT', body: { fullName: 'X' } });
    assert.equal(status, 404);
    assert.match(data.error, /Upload a resume first/i);
  });
});