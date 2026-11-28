import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import mammoth from 'mammoth';
import multer from 'multer';
import { PDFParse } from 'pdf-parse';
import nodemailer from 'nodemailer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.CAREER_AGENT_DATA_DIR ? path.resolve(process.env.CAREER_AGENT_DATA_DIR) : path.join(__dirname, 'data');
const RESUME_DIR = path.join(DATA_DIR, 'resumes');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const PORT = Number(process.env.PORT || 3000);
const app = express();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const supported = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/markdown'];
    const allowed = supported.includes(file.mimetype) || /\.(pdf|docx|txt|md)$/i.test(file.originalname);
    if (allowed) return cb(null, true);
    const error = new Error('Use a PDF, DOCX, TXT, or Markdown resume.');
    error.status = 400;
    cb(error, false);
  },
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const SKILLS = [
  'python', 'sql', 'excel', 'power bi', 'tableau', 'javascript', 'typescript', 'react', 'node.js', 'nodejs',
  'java', 'c++', 'c#', 'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'git', 'linux', 'html', 'css',
  'figma', 'salesforce', 'sap', 'machine learning', 'data analysis', 'data visualization', 'statistics',
  'pandas', 'numpy', 'postgresql', 'mysql', 'mongodb', 'rest api', 'agile', 'scrum', 'communication',
  'project management', 'product management', 'seo', 'digital marketing', 'ui/ux', 'testing', 'qa', 'excel'
];
const ROLE_PATTERNS = [
  ['Data Analyst', /\b(data analyst|business intelligence analyst|bi analyst)\b/i],
  ['Business Analyst', /\b(business analyst)\b/i],
  ['Software Engineer', /\b(software (engineer|developer)|full[ -]?stack|backend developer|frontend developer)\b/i],
  ['Product Manager', /\b(product manager|product management)\b/i],
  ['Data Scientist', /\b(data scientist)\b/i],
  ['UX Designer', /\b(ux designer|ui designer|product designer)\b/i],
  ['Digital Marketer', /\b(digital marketing|marketing specialist|seo specialist)\b/i],
  ['Project Manager', /\b(project manager|program manager)\b/i],
  ['QA Engineer', /\b(qa engineer|quality assurance|test engineer)\b/i],
  ['DevOps Engineer', /\b(devops|site reliability)\b/i],
];
const COUNTRY_PATTERNS = [
  ['India', /\bindia\b/i], ['United States', /\b(united states|u\.s\.|usa)\b/i], ['Canada', /\bcanada\b/i],
  ['United Kingdom', /\b(united kingdom|u\.k\.|uk)\b/i], ['Australia', /\baustralia\b/i], ['Germany', /\bgermany\b/i],
  ['Europe', /\beurope\b/i], ['Singapore', /\bsingapore\b/i], ['United Arab Emirates', /\b(united arab emirates|uae)\b/i]
];

function now() { return new Date().toISOString(); }
function id(prefix) { return `${prefix}_${crypto.randomUUID()}`; }
function cleanText(value = '') { return String(value).replace(/\u0000/g, '').replace(/\r/g, '').trim(); }
function normal(value = '') { return cleanText(value).toLowerCase().replace(/[^a-z0-9+#. ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function unique(values) { return [...new Set(values.filter(Boolean))]; }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function plainDescription(html = '') {
  // Collapse horizontal whitespace but preserve line breaks so section-based
  // parsing (e.g. required vs. preferred qualifications) still works.
  return cleanText(String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/[ \t]+/g, ' ').replace(/\n[ \t]*\n+/g, '\n'));
}

async function readStore() {
  try { return JSON.parse(await fs.readFile(STORE_PATH, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { resumes: [], profile: null, preferences: defaultPreferences(), jobs: [], applications: [], events: [] };
  }
}
async function saveStore(store) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temporary = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, STORE_PATH);
}
function defaultPreferences() {
  return {
    experienceMode: 'both', workModes: ['remote', 'hybrid', 'on-site'], markets: ['india', 'international'],
    targetRoles: [], targetSkills: [], countries: [], sponsorship: 'any', employmentTypes: [], minScore: 0,
    internshipMode: false,
  };
}
function appendEvent(store, event) {
  store.events.push({ id: id('evt'), at: now(), ...event });
}

// Email application support
let emailTransporter = null;
function getEmailTransporter() {
  if (emailTransporter) return emailTransporter;
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  emailTransporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return emailTransporter;
}

async function sendEmailApplication({ to, subject, html, text, attachments = [], from }) {
  const transporter = getEmailTransporter();
  if (!transporter) throw new Error('Email not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.');
  const mailOptions = {
    from: from || process.env.SMTP_FROM || user,
    to,
    subject,
    text,
    html,
    attachments: attachments.map((att) => ({
      filename: att.filename,
      content: att.content,
      contentType: att.contentType,
    })),
  };
  const info = await transporter.sendMail(mailOptions);
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

async function extractResumeText(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  if (file.mimetype === 'text/plain' || file.mimetype === 'text/markdown' || ['.txt', '.md'].includes(extension)) return cleanText(file.buffer.toString('utf8'));
  if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || extension === '.docx') {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return cleanText(result.value);
  }
  if (file.mimetype === 'application/pdf' || extension === '.pdf') {
    const parser = new PDFParse({ data: file.buffer });
    try { return cleanText((await parser.getText()).text); }
    finally { await parser.destroy(); }
  }
  throw new Error('Unsupported resume format.');
}

function sectionAfter(text, labels) {
  const label = labels.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?:^|\\n)\\s*(?:${label})[a-z &/]{0,40}?\\s*[:\\n]([\\s\\S]*?)(?=\\n\\s*[A-Z][A-Za-z &/]{2,40}\\s*[:\\n]|$)`, 'i');
  return (text.match(re)?.[1] || '').trim();
}
function detectSkills(text) {
  const lower = ` ${text.toLowerCase()} `;
  return unique(SKILLS.filter((skill) => {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(' ', '\\s+');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(lower);
  })).map((skill) => ({ name: skill === 'nodejs' ? 'node.js' : skill, sourceType: 'explicit', confidence: 0.9 }));
}
function detectRoles(text) { return unique(ROLE_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([role]) => role)); }
function detectEducation(text) {
  const lines = text.split('\n').map(cleanText).filter(Boolean);
  return lines.filter((line) => /\b(b\.?tech|m\.?tech|bachelor|master|b\.?sc|m\.?sc|bba|mba|diploma|ph\.?d|degree)\b/i.test(line)).slice(0, 5)
    .map((line) => ({ text: line.slice(0, 220), sourceType: 'explicit' }));
}
function detectExperienceMonths(text) {
  const total = [...text.matchAll(/\b(\d{1,2})\+?\s*(?:years?|yrs?)\b/gi)].reduce((sum, match) => Math.max(sum, Number(match[1]) * 12), 0);
  if (total) return total;
  const months = [...text.matchAll(/\b(\d{1,2})\+?\s*months?\b/gi)].reduce((sum, match) => Math.max(sum, Number(match[1])), 0);
  return months || null;
}
function profileFromText(text, resumeId) {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || null;
  const phone = text.match(/(?:\+?\d{1,3}[ -]?)?(?:\(?\d{2,5}\)?[ -]?)?\d{5}[ -]?\d{5}/)?.[0] || null;
  const lines = text.split('\n').map(cleanText).filter(Boolean);
  const name = lines.find((line) => line.length < 80 && !/@|\d{5}|resume|curriculum vitae/i.test(line)) || null;
  const roles = detectRoles(text);
  const skills = detectSkills(text);
  const warnings = [];
  if (!email) warnings.push('No email address was detected. Confirm a professional contact address before preparing applications.');
  if (!phone) warnings.push('No phone number was detected.');
  if (!skills.length) warnings.push('No supported skills were confidently detected. Add or correct skills in your profile.');
  if (!roles.length) warnings.push('No target role was confidently detected. Add target roles before searching.');
  if (!text || text.length < 120) warnings.push('Very little readable text was extracted. This may be a scanned/image-only resume; review all profile fields.');
  return {
    id: id('profile'), primaryResumeId: resumeId, createdAt: now(), updatedAt: now(), reviewedAt: null,
    fullName: name, email, phone, headline: null, location: null, workAuthorization: {},
    skills, targetRoles: roles, education: detectEducation(text), experienceMonths: detectExperienceMonths(text),
    rawSummary: `Extracted ${skills.length} skill(s), ${roles.length} likely role(s), and ${detectEducation(text).length} education signal(s) from the uploaded resume.`,
    warnings, evidencePolicy: 'All extracted values are drafts until confirmed by the candidate.'
  };
}

function requiredSkillsFromDescription(description) {
  const text = plainDescription(description);
  const all = detectSkills(text).map((skill) => skill.name);
  const preferredWindow = sectionAfter(text, ['preferred', 'nice to have', 'good to have', 'bonus', 'desired qualifications']);
  const preferred = detectSkills(preferredWindow).map((skill) => skill.name);
  return { required: all.filter((skill) => !preferred.includes(skill)), preferred };
}
function classifyWorkMode(value, description) {
  const text = `${value || ''} ${description || ''}`.toLowerCase();
  if (/\bremote\b/.test(text)) return 'remote';
  if (/\bhybrid\b/.test(text)) return 'hybrid';
  return 'on-site';
}
function inferLevel(title, description) {
  const text = `${title} ${description}`.toLowerCase();
  if (/\b(intern|internship|co-op|cooperative)\b/.test(text)) return 'intern';
  if (/\b(graduate|fresher|entry[ -]?level|junior|new grad)\b/.test(text)) return 'entry';
  if (/\b(senior|lead|principal|staff|manager|director|head of)\b/.test(text)) return 'experienced';
  return 'unspecified';
}
function findPublishedDate(value) {
  const parsed = Date.parse(value || '');
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}
function countriesIn(value = '') { return unique(COUNTRY_PATTERNS.filter(([, pattern]) => pattern.test(value)).map(([country]) => country)); }
function jobEligibilityHints(workMode, location, description) {
  const text = `${location || ''} ${description || ''}`;
  const locationCountries = countriesIn(location);
  const restrictionText = text.match(/(?:remote.{0,50}(?:only|within|from|in)|(?:must|can)\s+(?:be\s+)?(?:based|located|resident)|eligible countries?)[\s\S]{0,120}/i)?.[0] || '';
  const restrictedCountries = unique([...locationCountries, ...countriesIn(restrictionText)]);
  return {
    remotePolicy: workMode !== 'remote' ? 'NOT_APPLICABLE' : restrictedCountries.length ? 'COUNTRY_RESTRICTED' : 'RESTRICTIONS_UNCLEAR',
    restrictedCountries,
    workAuthorizationRequired: /\b(work authorization|right to work|authori[sz]ed to work|eligible to work)\b/i.test(text),
    sponsorship: /\b(visa sponsorship|sponsorship available|we sponsor visas)\b/i.test(text) ? 'MENTIONED' : 'UNKNOWN'
  };
}
function evaluateEligibility(profile, job) {
  const hints = job.eligibilityHints || {}; const restrictions = hints.restrictedCountries || [];
  const locationCountries = countriesIn(profile?.location || '');
  const authorisation = Object.entries(profile?.workAuthorization || {}).map(([country, status]) => ({ country, status: normal(status) }));
  const knownAuthorised = authorisation.filter((item) => /authori[sz]ed|citizen|permanent resident/.test(item.status) && !/require|need/.test(item.status)).map((item) => item.country);
  if (hints.remotePolicy === 'COUNTRY_RESTRICTED' && restrictions.length) {
    const locatedInAllowedCountry = locationCountries.some((country) => restrictions.includes(country));
    const authorisedInAllowedCountry = knownAuthorised.some((country) => restrictions.includes(country));
    if (!locatedInAllowedCountry && !authorisedInAllowedCountry && (locationCountries.length || authorisation.length)) {
      return { status: 'NOT_ELIGIBLE', reason: `Remote work is restricted to ${restrictions.join(' / ')}; your confirmed location/work-authorisation does not show eligibility there.` };
    }
    return { status: 'CHECK_REQUIRED', reason: `Remote work is restricted to ${restrictions.join(' / ')}. Confirm work authorisation before applying.` };
  }
  if (hints.workAuthorizationRequired) return { status: 'CHECK_REQUIRED', reason: 'The listing mentions work authorisation; confirm the employerâs requirement before applying.' };
  if (job.workMode === 'remote') return { status: 'UNKNOWN', reason: 'Remote restrictions are not clearly published. Remote does not automatically mean worldwide eligibility.' };
  return { status: 'CHECK_REQUIRED', reason: 'Confirm location and work-authorisation requirements before applying.' };
}
function generateCoverLetter(profile, job, method) {
  const skills = (profile.skills || []).map((s) => s.name).slice(0, 8).join(', ');
  const experience = profile.experienceMonths ? `${Math.floor(profile.experienceMonths / 12)} year(s) ${profile.experienceMonths % 12 ? `and ${profile.experienceMonths % 12} month(s)` : ''}` : 'relevant experience';
  const education = profile.education?.[0]?.text || 'my academic background';
  const isFresher = profile.experienceMonths != null && profile.experienceMonths <= 24;
  const roleType = isFresher ? 'entry-level' : 'experienced';

  const opening = method === 'EMAIL'
    ? `Dear Hiring Team,\n\nI am writing to express my strong interest in the ${job.title} position at ${job.company}.`
    : `Dear Hiring Team,\n\nI am interested in the ${job.title} role at ${job.company}.`;

  const body = `As a ${roleType} candidate with ${experience} in ${skills || 'relevant technologies'}, I believe I can contribute meaningfully to your team. My background includes ${education.toLowerCase()}, where I developed strong foundations in ${(profile.skills || []).slice(0, 3).map((s) => s.name).join(', ') || 'core technical concepts'}.\n\nI am particularly drawn to ${job.company} because of your work in ${job.description.slice(0, 200).replace(/[^a-zA-Z0-9\s,.]/g, '').trim()}... I am eager to bring my skills in ${skills || 'software development'} to help solve challenging problems and grow with your organization.`;

  const closing = method === 'EMAIL'
    ? `\n\nI have attached my resume for your review. I would welcome the opportunity to discuss how my background aligns with your needs.\n\nThank you for your time and consideration.\n\nBest regards,\n${profile.fullName || '[Your name]'}`
    : `\n\nMy application materials are prepared from the resume information I reviewed in Career Agent. I welcome the opportunity to discuss the relevant experience and skills described in my application.\n\nSincerely,\n${profile.fullName || '[Your name]'}`;

  return opening + body + closing;
}

function sourceKey(provider, externalId) { return `${provider}:${externalId}`; }
function canonicalJob({ provider, externalId, title, company, location, description, url, postedAt, employmentType, sourceMeta = {} }) {
  const text = plainDescription(description);
  const requirements = requiredSkillsFromDescription(text);
  const contentHash = hash([company, title, location, text].map(normal).join('|'));
  const workMode = classifyWorkMode(location, text);
  return {
    id: id('job'), sourceKey: sourceKey(provider, externalId), provider, externalId: String(externalId), title: cleanText(title),
    company: cleanText(company), location: cleanText(location || 'Not stated'), workMode,
    experienceLevel: inferLevel(title, text), employmentType: employmentType || 'Not stated', description: text,
    url, postedAt: findPublishedDate(postedAt), discoveredAt: now(), lastVerifiedAt: now(), status: 'OPEN_VERIFIED',
    requiredSkills: requirements.required, preferredSkills: requirements.preferred, eligibilityHints: jobEligibilityHints(workMode, location, text), sourceMeta, contentHash,
    selection: false, match: null, workMode
  };
}

function scoreJob(profile, preferences, job) {
  const profileSkills = new Set((profile?.skills || []).map((item) => normal(item.name)));
  const required = job.requiredSkills || [];
  const preferred = job.preferredSkills || [];
  const requiredHits = required.filter((skill) => profileSkills.has(normal(skill)));
  const preferredHits = preferred.filter((skill) => profileSkills.has(normal(skill)));
  const skillScore = required.length ? (requiredHits.length / required.length) * 24 : 16;
  const preferredScore = preferred.length ? (preferredHits.length / preferred.length) * 8 : 4;
  const targetRoles = unique([...(profile?.targetRoles || []), ...(preferences?.targetRoles || [])]).map(normal);
  const titleScore = targetRoles.length ? (targetRoles.some((role) => normal(job.title).includes(role) || role.includes(normal(job.title))) ? 12 : 4) : 6;
  const skillTerms = [...profileSkills];
  const toolScore = skillTerms.length ? Math.min(10, requiredHits.length * 2 + preferredHits.length) : 3;
  const exp = Number(profile?.experienceMonths || 0);
  const levelScore = job.experienceLevel === 'intern'
    ? (exp === 0 || profile?.experienceMonths == null ? 20 : 10)
    : job.experienceLevel === 'entry' ? (exp <= 36 ? 16 : 11) : job.experienceLevel === 'experienced' ? (exp >= 24 ? 16 : 7) : 10;
  const preferenceWorkModes = preferences?.workModes || [];
  const locationScore = preferenceWorkModes.includes(job.workMode) ? 6 : 2;
  const educationScore = profile?.education?.length ? 8 : 3;
  const domainScore = 4;
  const authorizationScore = 5;
  const resumeScore = profile?.warnings?.length ? 1 : 2;
  let score = Math.round(skillScore + preferredScore + titleScore + toolScore + levelScore + locationScore + educationScore + domainScore + authorizationScore + resumeScore);
  const eligibility = evaluateEligibility(profile, job);
  const hardBlock = eligibility.status === 'NOT_ELIGIBLE';
  score = Math.max(0, Math.min(100, score));
  const confidence = Math.min(0.95, 0.45 + (required.length ? 0.25 : 0.1) + (profile?.skills?.length ? 0.2 : 0));
  const band = hardBlock ? 'Not Eligible' : score >= 80 && confidence >= 0.75 ? 'Strong Match' : score >= 65 && confidence >= 0.6 ? 'Good Match' : score >= 45 ? 'Potential Match' : 'Weak Match';
  const reasons = [
    required.length ? `Matches ${requiredHits.length} of ${required.length} detected required skill(s)` : 'The listing does not clearly separate required skills',
    preferred.length ? `Matches ${preferredHits.length} of ${preferred.length} preferred skill(s)` : 'No preferred-skill list was detected',
    targetRoles.length ? (titleScore === 12 ? 'Title aligns with a selected target role' : 'Title is adjacent to the selected target roles') : 'Add target roles to improve title relevance',
    `Work mode: ${job.workMode}; source verified ${new Date(job.lastVerifiedAt).toLocaleString()}`,
    eligibility.reason
  ];
  const gaps = required.filter((skill) => !profileSkills.has(normal(skill)));
  return { score, confidence, band, eligibility, reasons, missingRequiredSkills: gaps, matchedRequiredSkills: requiredHits, matchedPreferredSkills: preferredHits, scoringVersion: 'mvp-1.1', computedAt: now() };
}
function matchesFilters(job, query) {
  const get = (key) => String(query[key] || '').split(',').filter(Boolean);
  const workModes = get('workModes'); const levels = get('levels'); const markets = get('markets'); const search = normal(query.search || ''); const minScore = Number(query.minScore || 0);
  if (workModes.length && !workModes.includes(job.workMode)) return false;
  if (levels.length && !levels.includes(job.experienceLevel)) return false;
  if (markets.length) {
    const inIndia = /\bindia\b/i.test(job.location);
    if (!((markets.includes('india') && inIndia) || (markets.includes('international') && !inIndia))) return false;
  }
  if (job.match?.score < minScore) return false;
  if (search && !normal(`${job.title} ${job.company} ${job.location} ${(job.requiredSkills || []).join(' ')}`).includes(search)) return false;
  return true;
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'CareerAgentMVP/0.1 (respectful public-feed client)' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Source returned ${response.status}.`);
  return response.json();
}
function validBoard(value) { return /^[a-zA-Z0-9._-]{1,120}$/.test(value || ''); }
function jobicyTagFor(query = '') {
  const term = normal(query);
  if (/\b(ai|artificial intelligence|machine learning|ml|llm|generative)\b/.test(term)) return 'machine-learning';
  if (/\b(data analyst|data scientist|analytics|business intelligence)\b/.test(term)) return 'data-science';
  if (/\b(product manager|product management)\b/.test(term)) return 'product';
  if (/\b(design|ux|ui)\b/.test(term)) return 'design';
  if (/\b(marketing|seo)\b/.test(term)) return 'marketing';
  return 'software-development';
}
function remoteokTagFor(query = '') {
  const term = normal(query);
  if (/\b(ai|artificial intelligence|machine learning|ml|llm|generative|data scientist|data analyst|analytics)\b/.test(term)) return 'data';
  if (/\b(product manager|product management)\b/.test(term)) return 'product';
  if (/\b(design|ux|ui)\b/.test(term)) return 'design';
  if (/\b(marketing|seo|growth)\b/.test(term)) return 'marketing';
  if (/\b(devops|site reliability|cloud|infrastructure)\b/.test(term)) return 'devops';
  if (/\b(qa|quality assurance|test)\b/.test(term)) return 'qa';
  return 'dev';
}
function isNonProductionPosting(job) {
  const description = plainDescription(job.description || job.content || job.descriptionHtml || job.jobDescription || job.jobExcerpt || job.jobTitle || '');
  return /\b(fictional job|demo job listing|not an actual open position|applications submitted to this job will not be reviewed|test posting created solely|this is a test job)\b/i.test(description);
}
// Search-term based providers accept free text (roles/skills); ATS providers
// require a strict public board identifier.
const SEARCH_PROVIDERS = new Set(['jobicy', 'arbeitnow', 'remotive', 'remoteok']);
async function discover(provider, board) {
  if (!SEARCH_PROVIDERS.has(provider) && !validBoard(board)) {
    const error = new Error('Enter a valid public board identifier (letters, numbers, dots, dashes, underscores only).');
    error.status = 400;
    throw error;
  }
  if (SEARCH_PROVIDERS.has(provider) && !String(board || '').trim()) {
    const error = new Error('Enter a role or keyword to search.');
    error.status = 400;
    throw error;
  }
  // Lever publishes `leverdemo` as documentation/test content, not vacancies.
  if (provider === 'lever' && board.toLowerCase() === 'leverdemo') return [];
  if (provider === 'greenhouse') {
    const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`);
    return (data.jobs || []).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({ provider, externalId: job.id, title: job.title, company: board, location: job.location?.name, description: job.content, url: job.absolute_url, postedAt: job.updated_at, sourceMeta: { board } }));
  }
  if (provider === 'lever') {
    const data = await fetchJson(`https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`);
    return (data || []).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({ provider, externalId: job.id, title: job.text, company: board, location: job.categories?.location || job.categories?.allLocations?.join(', '), description: job.descriptionPlain || job.description, url: job.hostedUrl || job.applyUrl, postedAt: job.createdAt || job.updatedAt, employmentType: job.categories?.commitment, sourceMeta: { board } }));
  }
  if (provider === 'ashby') {
    const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`);
    return (data.jobs || []).filter((job) => job.isListed !== false && !isNonProductionPosting(job)).map((job) => canonicalJob({ provider, externalId: job.jobUrl || job.id || hash(job.title + job.location), title: job.title, company: board, location: job.location, description: job.descriptionPlain || job.descriptionHtml, url: job.jobUrl || job.applyUrl, postedAt: job.publishedAt, employmentType: job.employmentType, sourceMeta: { board, compensation: job.compensation || null } }));
  }
  if (provider === 'smartrecruiters') {
    const data = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(board)}/postings?limit=100&offset=0`);
    return (data.content || []).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({
      provider, externalId: job.id || job.uuid, title: job.name, company: job.company?.name || board,
      location: job.location?.fullLocation || [job.location?.city, job.location?.region, job.location?.country].filter(Boolean).join(', ') || (job.location?.remote ? 'Remote' : 'Not stated'),
      description: job.jobAd?.sections?.jobDescription?.text || job.jobAd?.sections?.companyDescription?.text || `${job.name} at ${job.company?.name || board}. ${job.function?.label || ''} ${job.department?.label || ''}`.trim(),
      url: `https://jobs.smartrecruiters.com/${encodeURIComponent(job.company?.identifier || board)}/${encodeURIComponent(String(job.id))}`,
      postedAt: job.releasedDate, employmentType: job.typeOfEmployment?.label, sourceMeta: { board, function: job.function?.label || null, department: job.department?.label || null },
    }));
  }
  if (provider === 'jobicy') {
    const tag = jobicyTagFor(board);
    const data = await fetchJson(`https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(tag)}`);
    if (data.success === false) throw new Error(data.error || 'Jobicy could not return a current job feed.');
    return (data.jobs || []).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({ provider, externalId: job.id || job.jobSlug, title: job.jobTitle, company: job.companyName, location: job.jobGeo || 'Remote', description: job.jobDescription || job.jobExcerpt, url: job.url, postedAt: job.pubDate, employmentType: Array.isArray(job.jobType) ? job.jobType.join(', ') : job.jobType, sourceMeta: { searchTerm: board, tag, sourceType: 'job_board', salary: job.salaryMin ? { min: job.salaryMin, max: job.salaryMax, currency: job.salaryCurrency, period: job.salaryPeriod } : null } }));
  }
  if (provider === 'arbeitnow') {
    // Public, no-key API: https://www.arbeitnow.com/api/job-board-api
    // Returns { data: [{ slug, company_name, title, description, remote, url, tags, job_types, location, created_at }] }
    const data = await fetchJson('https://www.arbeitnow.com/api/job-board-api');
    const items = Array.isArray(data) ? data : (data.data || []);
    const term = normal(board);
    const terms = term.split(' ').filter((w) => w.length > 2);
    const filtered = terms.length ? items.filter((job) => {
      const hay = normal(`${job.title || ''} ${job.company_name || ''} ${(job.tags || []).join(' ')} ${job.description || ''}`);
      return terms.some((t) => hay.includes(t));
    }) : items;
    return filtered.slice(0, 50).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({
      provider, externalId: job.slug || hash(`${job.company_name}${job.title}${job.url}`), title: job.title, company: job.company_name,
      location: job.location || (job.remote ? 'Remote' : 'Not stated'),
      description: job.description || `${job.title} at ${job.company_name}. Tags: ${(job.tags || []).join(', ')}`,
      url: job.url, postedAt: job.created_at, employmentType: Array.isArray(job.job_types) ? job.job_types.join(', ') : job.job_types,
      sourceMeta: { searchTerm: board, sourceType: 'job_board', tags: job.tags || null },
    }));
  }
  if (provider === 'remotive') {
    // Public, no-key API: https://remotive.com/api/remote-jobs?search=...&limit=50 (max ~4 req/day; rate-limited)
    const data = await fetchJson(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(board)}&limit=50`);
    return (data.jobs || []).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({
      provider, externalId: job.id, title: job.title, company: job.company_name,
      location: job.candidate_required_location || 'Remote', description: job.description || `${job.title} at ${job.company_name}.`,
      url: job.url, postedAt: job.publication_date, employmentType: job.job_type,
      sourceMeta: { searchTerm: board, sourceType: 'job_board', category: job.category || null, salary: job.salary || null },
    }));
  }
  if (provider === 'remoteok') {
    // Public, no-key API: https://remoteok.com/api â requires a UA, returns array (first item is metadata)
    const data = await fetchJson(`https://remoteok.com/api?tag=${encodeURIComponent(remoteokTagFor(board))}`);
    const items = (Array.isArray(data) ? data : []).filter((job) => job && job.id);
    const term = normal(board);
    const terms = term.split(' ').filter((w) => w.length > 2);
    const filtered = terms.length ? items.filter((job) => {
      const hay = normal(`${job.position || ''} ${job.company || ''} ${(job.tags || []).join(' ')} ${plainDescription(job.description || '')}`);
      return terms.some((t) => hay.includes(t));
    }) : items;
    return filtered.slice(0, 50).filter((job) => !isNonProductionPosting(job)).map((job) => canonicalJob({
      provider, externalId: job.id, title: job.position, company: job.company,
      location: job.location || 'Remote', description: job.description || `${job.position} at ${job.company}.`,
      url: job.url || job.apply_url, postedAt: job.date ? new Date(job.date).toISOString() : null,
      employmentType: job.job_type || 'Not stated', sourceMeta: { searchTerm: board, sourceType: 'job_board', tags: job.tags || null, salary: job.salary_min ? { min: job.salary_min, max: job.salary_max } : null },
    }));
  }
  throw new Error('Unsupported source provider.');
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'career-agent-mvp', at: now() }));
app.get('/api/profile', async (_req, res, next) => { try { const store = await readStore(); res.json({ profile: store.profile, preferences: store.preferences }); } catch (error) { next(error); } });
app.put('/api/profile', async (req, res, next) => {
  try {
    const store = await readStore();
    if (!store.profile) return res.status(404).json({ error: 'Upload a resume first.' });
    const allowed = ['fullName', 'email', 'phone', 'headline', 'location', 'workAuthorization', 'skills', 'targetRoles', 'education', 'experienceMonths'];
    for (const key of allowed) if (key in req.body) store.profile[key] = req.body[key];
    store.profile.updatedAt = now(); store.profile.reviewedAt = now();
    appendEvent(store, { type: 'PROFILE_CONFIRMED', entityType: 'profile', entityId: store.profile.id });
    await saveStore(store); res.json({ profile: store.profile });
  } catch (error) { next(error); }
});
app.put('/api/preferences', async (req, res, next) => {
  try { const store = await readStore(); store.preferences = { ...defaultPreferences(), ...store.preferences, ...req.body }; await saveStore(store); res.json({ preferences: store.preferences }); } catch (error) { next(error); }
});
app.post('/api/resumes', upload.single('resume'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a resume file.' });
    const store = await readStore(); const sha256 = hash(req.file.buffer);
    const existing = store.resumes.find((resume) => resume.id === store.profile?.primaryResumeId && resume.sha256 === sha256) || store.resumes.find((resume) => resume.sha256 === sha256);
    if (existing?.storageKey) return res.status(200).json({ resume: existing, profile: store.profile, reused: true });
    const text = await extractResumeText(req.file);
    const resumeId = existing?.id || id('resume'); const extension = path.extname(req.file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    await fs.mkdir(RESUME_DIR, { recursive: true });
    const storageKey = `${resumeId}${extension}`;
    await fs.writeFile(path.join(RESUME_DIR, storageKey), req.file.buffer, { mode: 0o600 });
    if (existing) {
      existing.storageKey = storageKey; existing.filename = req.file.originalname; existing.mimeType = req.file.mimetype; existing.textLength = text.length; existing.parseStatus = text.length >= 120 ? 'PARSED' : 'PARSE_PARTIAL';
      appendEvent(store, { type: 'RESUME_FILE_RECOVERED', entityType: 'resume', entityId: existing.id, details: { parseStatus: existing.parseStatus } });
      await saveStore(store); return res.status(200).json({ resume: existing, profile: store.profile, recovered: true });
    }
    const resume = { id: resumeId, filename: req.file.originalname, mimeType: req.file.mimetype, sha256, storageKey, textLength: text.length, createdAt: now(), parseStatus: text.length >= 120 ? 'PARSED' : 'PARSE_PARTIAL' };
    store.resumes.push(resume); store.profile = profileFromText(text, resume.id); appendEvent(store, { type: 'RESUME_ANALYZED', entityType: 'resume', entityId: resume.id, details: { parseStatus: resume.parseStatus } });
    await saveStore(store); res.status(201).json({ resume, profile: store.profile });
  } catch (error) { next(error); }
});
app.post('/api/discovery', async (req, res, next) => {
  try {
    const { provider, board } = req.body || {}; const store = await readStore();
    if (!store.profile) return res.status(400).json({ error: 'Upload and review a resume before discovery.' });
    const incoming = await discover(provider, board);
    const incomingKeys = new Set(incoming.map((job) => job.sourceKey));
    let created = 0; let updated = 0; let closed = 0;
    for (const priorJob of store.jobs) {
      if (priorJob.provider === provider && priorJob.sourceMeta?.board === board && priorJob.status === 'OPEN_VERIFIED' && !incomingKeys.has(priorJob.sourceKey)) {
        priorJob.status = 'CLOSED_OR_REMOVED'; priorJob.lastVerifiedAt = now(); priorJob.selection = false; closed++;
      }
    }
    for (const job of incoming) {
      job.match = scoreJob(store.profile, store.preferences, job);
      const existingIndex = store.jobs.findIndex((item) => item.sourceKey === job.sourceKey);
      if (existingIndex >= 0) { job.id = store.jobs[existingIndex].id; job.selection = store.jobs[existingIndex].selection; store.jobs[existingIndex] = job; updated++; }
      else { store.jobs.push(job); created++; }
    }
    appendEvent(store, { type: 'DISCOVERY_COMPLETED', entityType: 'source', entityId: `${provider}:${board}`, details: { created, updated, closed, received: incoming.length } });
    await saveStore(store); res.json({ provider, board, received: incoming.length, created, updated, closed, jobs: incoming });
  } catch (error) { next(error); }
});
app.get('/api/jobs', async (req, res, next) => {
  try { const store = await readStore(); const jobs = store.jobs.filter((job) => job.status === 'OPEN_VERIFIED' && (job.provider !== 'web' || job.sourceMeta?.deepScraped) && matchesFilters(job, req.query)).sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0)); res.json({ jobs, total: jobs.length }); } catch (error) { next(error); }
});
function mergeWebJobs(store, jobs) {
  // Score and upsert web-discovered jobs by source key. Unlike /api/discovery,
  // one search cycle does not close jobs it did not return (search results
  // fluctuate); explicit source refreshes keep their own closure semantics.
  let created = 0; let updated = 0;
  for (const job of jobs) {
    job.match = scoreJob(store.profile, store.preferences, job);
    const existingIndex = store.jobs.findIndex((item) => item.sourceKey === job.sourceKey);
    if (existingIndex >= 0) { job.id = store.jobs[existingIndex].id; job.selection = store.jobs[existingIndex].selection; store.jobs[existingIndex] = job; updated++; }
    else { store.jobs.push(job); created++; }
  }
  return { created, updated };
}
app.post('/api/web-search', async (req, res, next) => {
  try {
    const store = await readStore();
    if (!store.profile) return res.status(400).json({ error: 'Upload and review a resume before running a web search.' });
    const { runWebSearch, createPlaywrightEngine } = await import('./lib/web-agent.js');
    const rotation = store.webSearch?.runs || 0;
    const engine = createPlaywrightEngine();
    let summary;
    try {
      // Extract location filters from preferences
      const indiaState = cleanText(req.body?.indiaState || '').slice(0, 100) || null;
      const internationalCountry = cleanText(req.body?.internationalCountry || '').slice(0, 100) || null;
      const allowedModes = ['remote', 'hybrid', 'on-site'];
      const allowedMarkets = ['india', 'international'];
      const searchPreferences = { ...store.preferences, indiaState, internationalCountry, workModes: Array.isArray(req.body?.workModes) ? req.body.workModes.filter((mode) => allowedModes.includes(mode)) : store.preferences.workModes, markets: Array.isArray(req.body?.markets) ? req.body.markets.filter((market) => allowedMarkets.includes(market)) : store.preferences.markets };
      summary = await runWebSearch({
        profile: store.profile,
        preferences: searchPreferences,
        rotation,
        engine,
        indiaState,
        internationalCountry,
      });
    } finally {
      await engine.close();
    }
    const merged = mergeWebJobs(store, summary.jobs);
    const status = { lastRunAt: now(), runs: rotation + 1, queries: summary.queries, boards: summary.boards, pages: summary.pages, created: merged.created, updated: merged.updated, errors: summary.errors };
    store.webSearch = status;
    appendEvent(store, { type: 'WEB_SEARCH_COMPLETED', entityType: 'source', entityId: 'web', details: status });
    await saveStore(store);
    res.json({ ...status, received: summary.jobs.length });
  } catch (error) { next(error); }
});
app.get('/api/web-search/status', async (_req, res, next) => {
  try { const store = await readStore(); res.json({ status: store.webSearch || null }); } catch (error) { next(error); }
});
app.post('/api/jobs/:jobId/selection', async (req, res, next) => {
  try { const store = await readStore(); const job = store.jobs.find((item) => item.id === req.params.jobId); if (!job) return res.status(404).json({ error: 'Job not found.' }); job.selection = Boolean(req.body.selected); appendEvent(store, { type: job.selection ? 'JOB_SELECTED' : 'JOB_DESELECTED', entityType: 'job', entityId: job.id }); await saveStore(store); res.json({ job }); } catch (error) { next(error); }
});
app.post('/api/applications/prepare', async (req, res, next) => {
  try {
    const store = await readStore(); if (!store.profile) return res.status(400).json({ error: 'A reviewed profile is required.' });
    const requested = req.body?.jobIds || store.jobs.filter((job) => job.selection).map((job) => job.id);
    const created = [];
    for (const jobId of requested) {
      const job = store.jobs.find((item) => item.id === jobId); if (!job) continue;
      const existing = store.applications.find((item) => item.jobId === job.id && !['WITHDRAWN', 'FAILED'].includes(item.status));
      if (existing) continue;
      const missing = [];
      if (!store.profile.email) missing.push('Professional email address');
      if (!store.profile.fullName) missing.push('Legal/professional name');
      if (job.match?.missingRequiredSkills?.length) missing.push(`Review required-skill gaps: ${job.match.missingRequiredSkills.join(', ')}`);
      // Determine application method: if job has email in description or source meta, use EMAIL
      const emailMatch = job.description.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      const applicationEmail = emailMatch?.[0] || job.sourceMeta?.applicationEmail || null;
      const method = applicationEmail ? 'EMAIL' : 'OFFICIAL_HOSTED_FORM';
      const coverLetter = generateCoverLetter(store.profile, job, method);
      const application = {
        id: id('app'), jobId: job.id, createdAt: now(), updatedAt: now(), status: missing.length ? 'AWAITING_USER_INPUT' : 'AWAITING_APPROVAL', method,
        officialUrl: job.url, applicationEmail,
        packet: { resumeId: store.profile.primaryResumeId, profileSnapshotAt: now(), coverLetter, answers: [{ question: 'Name', answer: store.profile.fullName || null, source: store.profile.fullName ? 'USER_OR_RESUME' : 'MISSING' }, { question: 'Email', answer: store.profile.email || null, source: store.profile.email ? 'USER_OR_RESUME' : 'MISSING' }], missing }, approval: null, receipt: null
      };
      store.applications.push(application); created.push(application); appendEvent(store, { type: 'APPLICATION_PREPARED', entityType: 'application', entityId: application.id, details: { jobId: job.id, method } });
    }
    await saveStore(store); res.status(201).json({ applications: created, skippedDuplicates: requested.length - created.length });
  } catch (error) { next(error); }
});
app.get('/api/applications', async (_req, res, next) => {
  try { const store = await readStore(); const applications = store.applications.map((application) => ({ ...application, job: store.jobs.find((job) => job.id === application.jobId) || null })); res.json({ applications }); } catch (error) { next(error); }
});
app.post('/api/applications/:applicationId/approve', async (req, res, next) => {
  try {
    const store = await readStore(); const application = store.applications.find((item) => item.id === req.params.applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.status === 'AWAITING_USER_INPUT') return res.status(409).json({ error: 'Resolve the missing information before approval.' });
    if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required.' });
    const packetHash = hash(JSON.stringify(application.packet));
    application.approval = { id: id('approval'), approvedAt: now(), expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), packetHash, scope: 'ONE_JOB_OFFICIAL_HANDOFF' }; application.status = 'APPROVED'; application.updatedAt = now();
    appendEvent(store, { type: 'APPLICATION_APPROVED', entityType: 'application', entityId: application.id, details: { packetHash } }); await saveStore(store); res.json({ application });
  } catch (error) { next(error); }
});

// POST /api/applications/:applicationId/reprepare
// Re-run packet preparation using the current (updated) profile. Resets the
// application from AWAITING_USER_INPUT back to AWAITING_APPROVAL when the
// profile now satisfies all required fields.
app.post('/api/applications/:applicationId/reprepare', async (req, res, next) => {
  try {
    const store = await readStore();
    if (!store.profile) return res.status(400).json({ error: 'A reviewed profile is required.' });
    const application = store.applications.find((item) => item.id === req.params.applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    // Only allow re-prepare for stuck/incomplete states
    const reprepareableStatuses = ['AWAITING_USER_INPUT', 'AWAITING_APPROVAL', 'FAILED'];
    if (!reprepareableStatuses.includes(application.status)) {
      return res.status(409).json({ error: `Cannot re-prepare an application in status ${application.status}.` });
    }
    const job = store.jobs.find((item) => item.id === application.jobId);
    if (!job) return res.status(404).json({ error: 'Associated job not found.' });
    // Re-check missing fields against the current (possibly updated) profile
    const missing = [];
    if (!store.profile.email) missing.push('Professional email address');
    if (!store.profile.fullName) missing.push('Legal/professional name');
    if (job.match?.missingRequiredSkills?.length) missing.push(`Review required-skill gaps: ${job.match.missingRequiredSkills.join(', ')}`);
    // Re-generate cover letter with the latest profile
    const coverLetter = generateCoverLetter(store.profile, job, application.method);
    application.packet = {
      ...application.packet,
      resumeId: store.profile.primaryResumeId,
      profileSnapshotAt: now(),
      coverLetter,
      answers: [
        { question: 'Name', answer: store.profile.fullName || null, source: store.profile.fullName ? 'USER_OR_RESUME' : 'MISSING' },
        { question: 'Email', answer: store.profile.email || null, source: store.profile.email ? 'USER_OR_RESUME' : 'MISSING' },
      ],
      missing,
    };
    application.status = missing.length ? 'AWAITING_USER_INPUT' : 'AWAITING_APPROVAL';
    application.updatedAt = now();
    application.approval = null; // invalidate any previous approval
    appendEvent(store, { type: 'APPLICATION_REPREPARED', entityType: 'application', entityId: application.id, details: { missing, newStatus: application.status } });
    await saveStore(store);
    res.json({ application });
  } catch (error) { next(error); }
});

app.post('/api/applications/:applicationId/execute', async (req, res, next) => {
  try {
    const store = await readStore(); const application = store.applications.find((item) => item.id === req.params.applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.status !== 'APPROVED' || !application.approval || new Date(application.approval.expiresAt) < new Date()) return res.status(409).json({ error: 'A current job-specific approval is required.' });
    if (application.method === 'EMAIL' && application.applicationEmail) {
      const resume = store.resumes.find((item) => item.id === (application.packet?.resumeId || store.profile?.primaryResumeId));
      let resumeBuffer = null;
      let resumeFilename = 'resume.pdf';
      if (resume?.storageKey) {
        const candidate = path.join(RESUME_DIR, resume.storageKey);
        try { resumeBuffer = await fs.readFile(candidate); resumeFilename = resume.filename || 'resume.pdf'; } catch { /* file no longer present */ }
      }
      const result = await sendEmailApplication({
        to: application.applicationEmail,
        subject: `Application for ${store.jobs.find(j => j.id === application.jobId)?.title || 'Position'} - ${store.profile?.fullName || 'Candidate'}`,
        html: application.packet.coverLetter.replace(/\n/g, '<br>'),
        text: application.packet.coverLetter,
        attachments: resumeBuffer ? [{ filename: resumeFilename, content: resumeBuffer, contentType: 'application/pdf' }] : [],
      });
      application.status = 'EMAIL_SENT'; application.updatedAt = now(); application.receipt = `Email sent: ${result.messageId}`;
      appendEvent(store, { type: 'EMAIL_SENT', entityType: 'application', entityId: application.id, details: { messageId: result.messageId, to: application.applicationEmail } });
      await saveStore(store);
      return res.json({ application, sent: true, messageId: result.messageId });
    }
    application.status = 'MANUAL_ACTION_REQUIRED'; application.updatedAt = now(); application.manualSteps = ['Open the official employer application page.', 'Review each pre-filled/drafted answer against the job form.', 'Complete login, CAPTCHA, declarations, and any required fields yourself.', 'Submit only when satisfied, then record the receipt or confirmation here.'];
    appendEvent(store, { type: 'OFFICIAL_HANDOFF_OPENED', entityType: 'application', entityId: application.id, details: { url: application.officialUrl } }); await saveStore(store); res.json({ application, officialUrl: application.officialUrl });
  } catch (error) { next(error); }
});
app.post('/api/applications/:applicationId/assist', async (req, res, next) => {
  try {
    const store = await readStore(); const application = store.applications.find((item) => item.id === req.params.applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.status !== 'APPROVED' || !application.approval || new Date(application.approval.expiresAt) < new Date()) return res.status(409).json({ error: 'A current job-specific approval is required.' });
    if (application.method === 'EMAIL') {
      const job = store.jobs.find((j) => j.id === application.jobId);
      const emailContent = {
        to: application.applicationEmail,
        subject: `Application for ${job?.title || 'Position'} - ${store.profile?.fullName || 'Candidate'}`,
        body: application.packet.coverLetter,
      };
      application.status = 'MANUAL_ACTION_REQUIRED'; application.updatedAt = now();
      application.manualSteps = ['Review the email draft below.', 'Open your email client and compose a new message.', 'Copy the subject, recipient, and body from this draft.', 'Attach your resume.', 'Send the email and record the confirmation here.'];
      appendEvent(store, { type: 'EMAIL_DRAFT_READY', entityType: 'application', entityId: application.id, details: { email: emailContent } });
      await saveStore(store);
      return res.json({ application, emailDraft: emailContent });
    }
    const resume = store.resumes.find((item) => item.id === (application.packet?.resumeId || store.profile?.primaryResumeId));
    let resumePath = null;
    if (resume?.storageKey) {
      const candidate = path.join(RESUME_DIR, resume.storageKey);
      try { await fs.access(candidate); resumePath = candidate; } catch { /* file no longer present; skip upload assist */ }
    }
    const { assistApplication } = await import('./lib/web-agent.js');
    const result = await assistApplication({ officialUrl: application.officialUrl, packet: { ...application.packet, resumePath } });
    if (!result.opened) return res.status(502).json({ error: `Could not open the official form: ${result.error}` });
    application.status = 'MANUAL_ACTION_REQUIRED'; application.updatedAt = now();
    application.manualSteps = ['Review every pre-filled field on the official form now open in your browser.', 'Complete login, CAPTCHA, sensitive questions (authorization, EEO, salary), and any missing fields yourself.', 'Submit only when satisfied, then record the receipt or confirmation here.'];
    appendEvent(store, { type: 'OFFICIAL_HANDOFF_OPENED', entityType: 'application', entityId: application.id, details: { url: application.officialUrl, assisted: true, filled: result.filled, files: result.files } });
    await saveStore(store); res.json({ application, assist: result });
  } catch (error) { next(error); }
});

// POST /api/applications/:applicationId/auto-apply
// Headless form filling using autoApplyToJob â never auto-submits.
app.post('/api/applications/:applicationId/auto-apply', async (req, res, next) => {
  try {
    const store = await readStore();
    const application = store.applications.find((item) => item.id === req.params.applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.status !== 'APPROVED' || !application.approval || new Date(application.approval.expiresAt) < new Date()) {
      return res.status(409).json({ error: 'A current job-specific approval is required.' });
    }
    const resume = store.resumes.find((item) => item.id === (application.packet?.resumeId || store.profile?.primaryResumeId));
    let resumePath = null;
    if (resume?.storageKey) {
      const candidate = path.join(RESUME_DIR, resume.storageKey);
      try { await fs.access(candidate); resumePath = candidate; } catch { /* file no longer present */ }
    }
    const job = store.jobs.find((j) => j.id === application.jobId);
    const { autoApplyToJob } = await import('./lib/web-agent.js');
    const result = await autoApplyToJob({
      officialUrl: application.officialUrl,
      packet: {
        ...application.packet,
        resumePath,
        applicationEmail: application.applicationEmail,
        jobTitle: job?.title,
      },
      profile: store.profile,
      headless: true,
      onProgress: null,
    });
    application.status = 'MANUAL_ACTION_REQUIRED';
    application.updatedAt = now();
    application.manualSteps = result.emailDraft
      ? [
          'An email draft was prepared from your approved packet.',
          `To: ${result.emailDraft.to}`,
          `Subject: ${result.emailDraft.subject}`,
          'Open your email client, paste the subject and body, attach your resume, and send.',
          'Record the confirmation or receipt here once sent.',
        ]
      : [
          'The application form was pre-filled headlessly with your approved answers.',
          `Form URL: ${result.formUrl || application.officialUrl}`,
          'Open the link above in your browser.',
          'Review every pre-filled field carefully.',
          'Complete login, CAPTCHA, sensitive questions (EEO, salary, authorisation), and any missing fields yourself.',
          'Submit only when you are satisfied, then record the receipt or confirmation here.',
        ];
    appendEvent(store, {
      type: 'AUTO_APPLY_ATTEMPTED',
      entityType: 'application',
      entityId: application.id,
      details: {
        method: result.method,
        filled: result.filled,
        files: result.files,
        formUrl: result.formUrl,
        hasEmailDraft: Boolean(result.emailDraft),
        error: result.error || null,
      },
    });
    await saveStore(store);
    res.json({ application, autoApply: result });
  } catch (error) { next(error); }
});
app.patch('/api/applications/:applicationId/status', async (req, res, next) => {
  try {
    const allowed = ['APPLICATION_SUBMITTED', 'EMAIL_SENT', 'REJECTED', 'INTERVIEW', 'OFFER', 'WITHDRAWN'];
    if (!allowed.includes(req.body?.status)) return res.status(400).json({ error: 'Unsupported status update.' });
    const store = await readStore(); const application = store.applications.find((item) => item.id === req.params.applicationId); if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (req.body.status === 'APPLICATION_SUBMITTED' && !req.body.confirmedByUser) return res.status(400).json({ error: 'Confirm that you received employer-side submission confirmation.' });
    application.status = req.body.status; application.updatedAt = now(); application.receipt = req.body.receipt ? cleanText(req.body.receipt).slice(0, 500) : application.receipt; appendEvent(store, { type: req.body.status, entityType: 'application', entityId: application.id, details: { userConfirmed: Boolean(req.body.confirmedByUser) } }); await saveStore(store); res.json({ application });
  } catch (error) { next(error); }
});

// ---------------------------------------------------------------------------
// SSE live-progress web search  â streams events as the browser runs
// GET /api/web-search/stream        (headless, background)
// GET /api/web-search/stream?headful=true  (visible browser the user can watch)
// ---------------------------------------------------------------------------
app.get('/api/web-search/stream', async (req, res) => {
  const store = await readStore().catch(() => null);
  if (!store?.profile) {
    res.status(400).json({ error: 'Upload and review a resume before running a web search.' });
    return;
  }

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (data) => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch { /* client gone */ }
  };

  const headless = req.query.headful !== 'true';
  send({ type: 'started', headless, at: now() });

  let engine;
  try {
    const { runWebSearch, createPlaywrightEngine } = await import('./lib/web-agent.js');
    const rotation = store.webSearch?.runs || 0;

    engine = createPlaywrightEngine({
      headless,
      onProgress: (event) => send(event),
    });

    const summary = await runWebSearch({
      profile: store.profile,
      preferences: store.preferences,
      rotation,
      engine,
      onProgress: (event) => send(event),
    });

    // Persist results
    const freshStore = await readStore();
    const merged = mergeWebJobs(freshStore, summary.jobs);
    const status = {
      lastRunAt: now(), runs: rotation + 1,
      queries: summary.queries, boards: summary.boards,
      pages: summary.pages, created: merged.created,
      updated: merged.updated, errors: summary.errors,
    };
    freshStore.webSearch = status;
    appendEvent(freshStore, { type: 'WEB_SEARCH_COMPLETED', entityType: 'source', entityId: 'web', details: status });
    await saveStore(freshStore);

    send({ type: 'complete', ...status, received: summary.jobs.length });
  } catch (error) {
    send({ type: 'error', message: error.message });
  } finally {
    if (engine) await engine.close().catch(() => {});
    res.end();
  }
});

// ---------------------------------------------------------------------------
// Headful web search â same as web-search POST but browser is visible
// POST /api/web-search/headful
// ---------------------------------------------------------------------------
app.post('/api/web-search/headful', async (req, res, next) => {
  try {
    const store = await readStore();
    if (!store.profile) return res.status(400).json({ error: 'Upload and review a resume before running a web search.' });
    const { runWebSearch, createPlaywrightEngine } = await import('./lib/web-agent.js');
    const rotation = store.webSearch?.runs || 0;
    const engine = createPlaywrightEngine({ headless: false }); // USER SEES THE BROWSER
    let summary;
    try {
      const indiaState = store.preferences?.indiaState || null;
      const internationalCountry = store.preferences?.internationalCountry || null;
      summary = await runWebSearch({ profile: store.profile, preferences: store.preferences, rotation, engine, indiaState, internationalCountry });
    } finally {
      await engine.close();
    }
    const merged = mergeWebJobs(store, summary.jobs);
    const status = { lastRunAt: now(), runs: rotation + 1, queries: summary.queries, boards: summary.boards, pages: summary.pages, created: merged.created, updated: merged.updated, errors: summary.errors };
    store.webSearch = status;
    appendEvent(store, { type: 'WEB_SEARCH_COMPLETED', entityType: 'source', entityId: 'web:headful', details: status });
    await saveStore(store);
    res.json({ ...status, received: summary.jobs.length });
  } catch (error) { next(error); }
});

// POST /api/web-search/bigtech â scrape big-tech careers pages only
app.post('/api/web-search/bigtech', async (req, res, next) => {
  try {
    const store = await readStore();
    if (!store.profile) return res.status(400).json({ error: 'Upload and review a resume before running a big-tech search.' });
    const { runWebSearch, createPlaywrightEngine } = await import('./lib/web-agent.js');
    const engine = createPlaywrightEngine({ headless: true });
    let summary;
    try {
      const indiaState = store.preferences?.indiaState || null;
      const internationalCountry = store.preferences?.internationalCountry || null;
      summary = await runWebSearch({
        profile: store.profile,
        preferences: store.preferences,
        rotation: store.webSearch?.runs || 0,
        engine,
        bigTechOnly: true,
        indiaState,
        internationalCountry,
      });
    } finally {
      await engine.close();
    }
    const merged = mergeWebJobs(store, summary.jobs);
    const status = {
      lastRunAt: now(),
      runs: (store.webSearch?.runs || 0) + 1,
      queries: summary.queries,
      boards: summary.boards,
      pages: summary.pages,
      created: merged.created,
      updated: merged.updated,
      errors: summary.errors,
    };
    store.webSearch = status;
    appendEvent(store, { type: 'WEB_SEARCH_COMPLETED', entityType: 'source', entityId: 'web:bigtech', details: status });
    await saveStore(store);
    res.json({ ...status, received: summary.jobs.length });
  } catch (error) { next(error); }
});

// ---------------------------------------------------------------------------
// Computer-agent API â lets the frontend drive a real browser on this machine
// ---------------------------------------------------------------------------

// One shared computer-agent instance per server process (reused across calls)
let _computerAgent = null;
async function getComputerAgent(headless = false) {
  const { createComputerAgent } = await import('./lib/web-agent.js');
  if (!_computerAgent) _computerAgent = createComputerAgent({ headless });
  return _computerAgent;
}

// POST /api/computer-agent/goto  { url }
app.post('/api/computer-agent/goto', async (req, res, next) => {
  try {
    const { url } = req.body || {};
    if (!url || typeof url !== 'string') return res.status(400).json({ error: 'Provide a URL.' });
    const agent = await getComputerAgent();
    const result = await agent.goto(url);
    res.json(result);
  } catch (error) { next(error); }
});

// POST /api/computer-agent/click  { selector }
app.post('/api/computer-agent/click', async (req, res, next) => {
  try {
    const { selector } = req.body || {};
    if (!selector) return res.status(400).json({ error: 'Provide a selector or text.' });
    const agent = await getComputerAgent();
    res.json(await agent.click(selector));
  } catch (error) { next(error); }
});

// POST /api/computer-agent/type  { text, selector? }
app.post('/api/computer-agent/type', async (req, res, next) => {
  try {
    const { text, selector } = req.body || {};
    if (!text) return res.status(400).json({ error: 'Provide text to type.' });
    const agent = await getComputerAgent();
    res.json(await agent.type(text, selector || null));
  } catch (error) { next(error); }
});

// POST /api/computer-agent/press  { key }
app.post('/api/computer-agent/press', async (req, res, next) => {
  try {
    const { key } = req.body || {};
    if (!key) return res.status(400).json({ error: 'Provide a key name.' });
    const agent = await getComputerAgent();
    res.json(await agent.press(key));
  } catch (error) { next(error); }
});

// POST /api/computer-agent/scroll  { pixels }
app.post('/api/computer-agent/scroll', async (req, res, next) => {
  try {
    const agent = await getComputerAgent();
    res.json(await agent.scroll(Number(req.body?.pixels || 500)));
  } catch (error) { next(error); }
});

// GET /api/computer-agent/read  â returns current page text + URL + title
app.get('/api/computer-agent/read', async (_req, res, next) => {
  try {
    const agent = await getComputerAgent();
    res.json(await agent.readPage());
  } catch (error) { next(error); }
});

// GET /api/computer-agent/links  â returns all links on the current page
app.get('/api/computer-agent/links', async (_req, res, next) => {
  try {
    const agent = await getComputerAgent();
    res.json({ links: await agent.getLinks() });
  } catch (error) { next(error); }
});

// GET /api/computer-agent/screenshot  â returns base64 PNG of current view
app.get('/api/computer-agent/screenshot', async (_req, res, next) => {
  try {
    const agent = await getComputerAgent();
    const base64 = await agent.screenshot();
    res.json({ screenshot: base64 });
  } catch (error) { next(error); }
});

// POST /api/computer-agent/fill  { selector, value }
app.post('/api/computer-agent/fill', async (req, res, next) => {
  try {
    const { selector, value } = req.body || {};
    if (!selector || value === undefined) return res.status(400).json({ error: 'Provide selector and value.' });
    const agent = await getComputerAgent();
    res.json(await agent.fill(selector, String(value)));
  } catch (error) { next(error); }
});

// POST /api/computer-agent/search-jobs  { site, query }
// Drives the browser to search a site for jobs and returns result list
app.post('/api/computer-agent/search-jobs', async (req, res, next) => {
  try {
    const { site, query } = req.body || {};
    if (!query) return res.status(400).json({ error: 'Provide a job search query.' });
    const agent = await getComputerAgent();
    const results = await agent.searchJobsOn(site || 'linkedin.com', query);
    res.json({ results });
  } catch (error) { next(error); }
});

// POST /api/computer-agent/evaluate  { script }
app.post('/api/computer-agent/evaluate', async (req, res, next) => {
  try {
    const { script } = req.body || {};
    if (!script) return res.status(400).json({ error: 'Provide a JS script string.' });
    const agent = await getComputerAgent();
    res.json(await agent.evaluate(script));
  } catch (error) { next(error); }
});

// DELETE /api/computer-agent  â close the browser
app.delete('/api/computer-agent', async (_req, res, next) => {
  try {
    if (_computerAgent) { await _computerAgent.close(); _computerAgent = null; }
    res.json({ closed: true });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
  res.status(status).json({ error: error.message || 'Unexpected server error. No external action was taken.' });
});
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  app.listen(PORT, () => console.log(`Career Agent MVP running at http://localhost:${PORT}`));
  const intervalMinutes = Number(process.env.WEB_AGENT_INTERVAL_MINUTES || 360);
  if (intervalMinutes > 0) {
    setInterval(async () => {
      try {
        const store = await readStore();
        if (!store.profile) return;
        const { runWebSearch, createPlaywrightEngine } = await import('./lib/web-agent.js');
        if (!globalThis.__careerAgentEngine) globalThis.__careerAgentEngine = createPlaywrightEngine();
        const rotation = store.webSearch?.runs || 0;
        const indiaState = store.preferences?.indiaState || null;
        const internationalCountry = store.preferences?.internationalCountry || null;
        const summary = await runWebSearch({ profile: store.profile, preferences: store.preferences, rotation, engine: globalThis.__careerAgentEngine, indiaState, internationalCountry });
        const merged = mergeWebJobs(store, summary.jobs);
        store.webSearch = { lastRunAt: now(), runs: rotation + 1, queries: summary.queries, boards: summary.boards, pages: summary.pages, created: merged.created, updated: merged.updated, errors: summary.errors };
        appendEvent(store, { type: 'WEB_SEARCH_COMPLETED', entityType: 'source', entityId: 'web', details: { ...store.webSearch } });
        await saveStore(store);
        console.log(`Web agent cycle: ${summary.jobs.length} job(s) found, ${merged.created} new, ${merged.updated} updated.`);
      } catch (error) {
        console.error('Web agent cycle failed:', error.message);
      }
    }, intervalMinutes * 60_000);
  }
}

export {
  app,
  DATA_DIR,
  cleanText,
  normal,
  unique,
  hash,
  plainDescription,
  defaultPreferences,
  profileFromText,
  detectSkills,
  detectRoles,
  detectEducation,
  detectExperienceMonths,
  requiredSkillsFromDescription,
  classifyWorkMode,
  inferLevel,
  findPublishedDate,
  countriesIn,
  jobEligibilityHints,
  evaluateEligibility,
  canonicalJob,
  scoreJob,
  matchesFilters,
  discover,
  jobicyTagFor,
  remoteokTagFor,
  SEARCH_PROVIDERS,
};
