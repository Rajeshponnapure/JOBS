import http from 'node:http';
import { chromium } from 'playwright';
import { assistApplication } from '../lib/web-agent.js';

const formHtml = `<!doctype html><html><body>
<form>
  <label>Full name <input name="fullName" /></label>
  <label>Email address <input name="email" type="email" /></label>
  <label>Phone number <input name="phone" type="tel" /></label>
  <label>Cover letter <textarea name="cover"></textarea></label>
  <label>Upload your resume <input name="resume" type="file" /></label>
  <label>Salary expectation <input name="salary" /></label>
  <button type="submit">Submit</button>
</form>
</body></html>`;

const server = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html'); res.end(formHtml); });
await new Promise((resolve) => server.listen(0, resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
const resumePath = path.join(process.cwd(), 'data', '.assist-check-resume.txt');
await writeFile(resumePath, 'fake resume content for assist check', 'utf8');

const packet = {
  fullName: 'P. Gnana Rajeswara Reddy',
  email: 'ponnapureddyrajesh43936@gmail.com',
  phone: '+91 93812 65797',
  coverLetter: 'Dear Hiring Team, I am interested in this role.',
  resumePath,
};

const browser = await chromium.launch({ headless: true });
const result = await assistApplication({ officialUrl: url, packet, browser });
console.log(JSON.stringify(result, null, 2));
await browser.close();
server.close();

if (!result.opened || result.filled !== 4 || result.files !== 1) {
  console.error('ASSIST CHECK FAILED');
  process.exit(1);
}
console.log('ASSIST CHECK OK — filled 4 fields + attached resume, salary question untouched');