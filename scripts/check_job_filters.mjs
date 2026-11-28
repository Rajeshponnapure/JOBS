import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { app } from '../server.js';

const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const jobs = [
    { id: '1', title: 'Analyst', company: 'Acme', location: 'Bengaluru', workMode: 'on-site', experienceLevel: 'entry', provider: 'greenhouse', url: 'https://boards.greenhouse.io/acme/jobs/123', match: { score: 80 } },
    { id: '2', title: 'Engineer', company: 'Other', location: 'Hyderabad, India', workMode: 'on-site', experienceLevel: 'entry', provider: 'jobicy', url: 'https://jobicy.com/jobs/123', match: { score: 70 } },
  ];
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === '/api/profile' ? { profile: { fullName: 'Test', targetRoles: [], skills: [] }, preferences: {} }
      : path === '/api/jobs' ? { jobs } : path === '/api/applications' ? { applications: [] } : {};
    await route.fulfill({ json: body });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForSelector('#jobs-count:text("2")');
  await page.locator('[data-view-link="jobs"]').first().click();
  await page.locator('#india-state-select').selectOption('karnataka');
  assert.equal(await page.locator('#jobs-list .job-card').count(), 1);
  assert.equal(await page.locator('#jobs-list').getByText('Apply on employer portal', { exact: false }).count(), 1);
  await page.locator('#work-filter [data-value="on-site"]').click();
  assert.equal(await page.locator('#jobs-list .job-card').count(), 0);
  await page.locator('#clear-filters').click();
  assert.equal(await page.locator('#jobs-list .job-card').count(), 2);
  assert.equal(await page.locator('#jobs-list').getByText('View source listing', { exact: false }).count(), 1);
  await page.locator('#work-filter [data-value="on-site"]').click();
  assert.equal(await page.locator('#jobs-list .job-card').count(), 0);
  console.log('Job filter UI checks passed.');
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
