import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await mkdtemp(path.join(os.tmpdir(), 'career-agent-e2e-'));
process.env.CAREER_AGENT_DATA_DIR = dir;
const { app } = await import('../server.js');
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const resume = `P. GNANA RAJESWARA REDDY
Bengaluru, India
ponnapureddyrajesh43936@gmail.com
+91 93812 65797

AI Engineer with Python, machine learning, and generative AI experience.

Experience
AI Engineer Intern, Tech Corp, 2025 - present

Education
Bachelor of Technology (B.Tech), 3rd year

Skills
Python, Machine Learning, Generative AI
`;

try {
  const form = new FormData();
  form.append('resume', new Blob([resume], { type: 'text/plain' }), 'resume.txt');
  const upload = await fetch(`${base}/api/resumes`, { method: 'POST', body: form });
  console.log('upload:', upload.status);
  await upload.json();

  const profile = await fetch(`${base}/api/profile`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ targetRoles: ['AI Engineer', 'Data Analyst'], location: 'Bengaluru, India' }),
  });
  console.log('profile:', profile.status);

  const before = await fetch(`${base}/api/jobs`).then((r) => r.json());
  console.log('jobs before web search:', before.total);

  const t = Date.now();
  const search = await fetch(`${base}/api/web-search`, { method: 'POST' });
  const result = await search.json();
  console.log(`web-search: HTTP ${search.status} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  console.log('  received:', result.received, '| created:', result.created, '| updated:', result.updated, '| boards:', result.boards.length, '| pages:', result.pages.length, '| errors:', result.errors.length);

  const after = await fetch(`${base}/api/jobs`).then((r) => r.json());
  console.log('jobs after web search:', after.total);
  const strong = after.jobs.filter((job) => job.match?.band === 'Strong Match');
  const entry = after.jobs.filter((job) => job.experienceLevel === 'entry');
  console.log('  strong matches:', strong.length, '| entry-level:', entry.length);
  for (const job of after.jobs.slice(0, 5)) {
    console.log(`  [${job.match?.band}] ${job.title} @ ${job.company} (${job.workMode}, ${job.match?.score})`);
  }
  const status = await fetch(`${base}/api/web-search/status`).then((r) => r.json());
  console.log('status endpoint: runs =', status.status?.runs);
} finally {
  server.close();
  await rm(dir, { recursive: true, force: true });
}