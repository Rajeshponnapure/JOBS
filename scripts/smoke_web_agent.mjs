import { runWebSearch, createPlaywrightEngine } from '../lib/web-agent.js';

const profile = { targetRoles: ['Data Analyst', 'AI Engineer'], experienceMonths: 12, skills: [{ name: 'Python' }, { name: 'SQL' }], location: 'Bengaluru, India' };
const preferences = { markets: ['india', 'international'] };

const engine = createPlaywrightEngine();
const started = Date.now();
try {
  const result = await runWebSearch({ profile, preferences, engine, maxQueries: 4, maxBoards: 6, maxCareersPages: 2, maxJobs: 120 });
  console.log(`cycle took ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log('queries:', JSON.stringify(result.queries));
  console.log('boards used:', JSON.stringify(result.boards));
  console.log('careers pages:', JSON.stringify(result.pages));
  console.log('jobs found:', result.jobs.length);
  const byProvider = {};
  for (const job of result.jobs) byProvider[job.provider] = (byProvider[job.provider] || 0) + 1;
  console.log('by provider:', JSON.stringify(byProvider));
  for (const job of result.jobs.slice(0, 8)) {
    console.log(` - [${job.provider}] ${job.title} @ ${job.company} (${job.location})`);
  }
  console.log('errors:', JSON.stringify(result.errors.slice(0, 6)));
} finally {
  await engine.close();
}