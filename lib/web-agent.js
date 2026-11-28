import { chromium } from 'playwright';
import { discover, canonicalJob, cleanText, unique, hash, plainDescription } from '../server.js';
import { COMPANY_REGISTRY, INDIA_BOARDS, CAREERS_PAGES } from './company-registry.js';

// ---------------------------------------------------------------------------
// Query building
// ---------------------------------------------------------------------------

/** Build web-search queries from the confirmed profile and preferences. */
export function buildSearchQueries(profile = {}, preferences = {}) {
  const roles = unique([...(profile.targetRoles || []), ...(preferences.targetRoles || [])].map(cleanText).filter(Boolean));
  if (!roles.length) return [];
  const markets = preferences.markets || [];
  const country = markets.includes('india') ? ' India' : '';
  const experience = profile.experienceMonths != null && Number(profile.experienceMonths) <= 24 ? 'entry level ' : '';
  const topSkills = (profile.skills || []).map((s) => cleanText(s.name || s)).filter(Boolean).slice(0, 3);
  const skillHint = topSkills.length ? ` ${topSkills.join(' ')}` : '';
  const queries = [];
  for (const role of roles) {
    // Put selected locations first so they survive the per-run query limit.
    if (preferences.indiaState && markets.includes('india')) queries.push(`"${role}" jobs ${cleanText(preferences.indiaState)} India`);
    if (preferences.internationalCountry && markets.includes('international')) queries.push(`"${role}" jobs ${cleanText(preferences.internationalCountry)}`);
    // Site-restricted queries first: they surface official employer listings
    // whose URLs identify the ATS board to read through its public API.
    queries.push(`"${role}" site:boards.greenhouse.io`);
    queries.push(`"${role}" site:jobs.lever.co`);
    queries.push(`"${role}" site:jobs.ashbyhq.com`);
    queries.push(`"${role}" site:jobs.smartrecruiters.com`);
    queries.push(`"${role}"${skillHint} jobs${country}`);
    queries.push(`"${role}" ${experience}jobs`);
    queries.push(`"${role}" remote jobs`);
  }
  return unique(queries);
}

// ---------------------------------------------------------------------------
// Source classification
// ---------------------------------------------------------------------------

/**
 * Decide what a search-result URL is:
 *  - an ATS board we can read through its public API  -> { provider, board }
 *  - an official employer careers page                -> { type: 'careers', url }
 *  - nothing we can legitimately use                  -> null
 */
const PROHIBITED_HOSTS = /(^|\.)(linkedin\.com|naukri\.com|internshala\.com|indeed\.com|glassdoor\.com|monster\.com|timesjobs\.com|foundit\.in|shine\.com|cutshort\.io|wellfound\.com|hirect\.in)$/i;

export function classifySource(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  const first = parts[0];
  if (host === 'boards.greenhouse.io' && first) return { provider: 'greenhouse', board: first };
  if (host === 'jobs.lever.co' && first) return { provider: 'lever', board: first };
  if ((host === 'jobs.ashbyhq.com' || host.endsWith('.jobs.ashbyhq.com')) && first) return { provider: 'ashby', board: first };
  if (host === 'jobs.smartrecruiters.com' && first) return { provider: 'smartrecruiters', board: first };
  if (host.endsWith('.smartrecruiters.com') && first) return { provider: 'smartrecruiters', board: host.split('.')[0] };
  if (host === 'workatastartup.com' && url.pathname.includes('/jobs/')) return { provider: 'yc', board: 'workatastartup' };
  if (PROHIBITED_HOSTS.test(host)) return null;
  const looksLikeCareers = /(^|\.)careers?(\.|$)/.test(host) || /^jobs?\b/.test(host.split('.')[0]) ||
    /\/(careers|jobs|positions?|openings?)(\/|$)/.test(url.pathname);
  if (looksLikeCareers) return { type: 'careers', url: url.href };
  return null;
}

/** Human label for a classified source (used in the run summary). */
export function sourceLabel(source) {
  if (!source) return 'unusable';
  return source.provider ? `${source.provider}:${source.board}` : `careers:${source.url}`;
}

// ---------------------------------------------------------------------------
// Y Combinator Work at a Startup public API
// ---------------------------------------------------------------------------

async function fetchYCJobs(query = '') {
  try {
    const params = new URLSearchParams();
    if (query) params.set('query', query);
    params.set('page', '1');
    params.set('per_page', '50');
    const response = await fetch(`https://api.workatastartup.com/api/v1/jobs?${params.toString()}`, {
      headers: { accept: 'application/json', 'user-agent': 'CareerAgentMVP/0.1 (respectful public-feed client)' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`YC API returned ${response.status}`);
    const data = await response.json();
    const jobs = data.jobs || data.data || [];
    return jobs.map((job) => canonicalJob({
      provider: 'yc',
      externalId: job.id || job.slug,
      title: job.title,
      company: job.company_name,
      location: job.location || 'Remote',
      description: job.description || job.description_plain || '',
      url: job.url || `https://workatastartup.com/companies/${job.company_slug}/jobs/${job.slug}`,
      postedAt: job.published_at || job.created_at,
      employmentType: job.job_type,
      sourceMeta: { sourceType: 'yc_api', companySlug: job.company_slug },
    }));
  } catch (error) {
    throw new Error(`YC jobs fetch failed: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dedupeUrls(urls) {
  return unique(urls.filter(Boolean).map((item) => {
    try { return new URL(item).href; } catch { return null; }
  }));
}

/** Bing wraps result links in /ck/a redirects; the real URL is base64 in `u`. */
function decodeBingUrl(href) {
  try {
    const parsed = new URL(href);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/a')) {
      const encoded = (parsed.searchParams.get('u') || '').replace(/^a1/, '');
      if (encoded) return Buffer.from(encoded, 'base64url').toString('utf8');
    }
    return href;
  } catch {
    return href;
  }
}

/** Extract the real URL from a Google /url?q= redirect. */
function decodeGoogleUrl(href) {
  try {
    const parsed = new URL(href);
    if (parsed.hostname.endsWith('google.com') && parsed.pathname === '/url') {
      return parsed.searchParams.get('q') || href;
    }
    return href;
  } catch {
    return href;
  }
}

// ---------------------------------------------------------------------------
// Deep job-page scraping: extract full JD from an individual ATS listing page
// ---------------------------------------------------------------------------

/**
 * When we land on an individual job listing page (e.g. boards.greenhouse.io/acme/jobs/123),
 * extract the full description directly from the DOM so we get richer content
 * than the board-level API truncation.
 */
async function scrapeJobPage(page, url) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    await page.waitForTimeout(800);

    const data = await page.evaluate(() => {
      // Try structured data first (JSON-LD JobPosting)
      const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
      for (const script of scripts) {
        try {
          const obj = JSON.parse(script.textContent);
          const posting = obj['@type'] === 'JobPosting' ? obj
            : (Array.isArray(obj['@graph']) ? obj['@graph'].find((n) => n['@type'] === 'JobPosting') : null);
          if (posting) {
            return {
              title: posting.title || '',
              company: posting.hiringOrganization?.name || '',
              location: posting.jobLocation?.address?.addressLocality || posting.jobLocation?.address?.addressRegion || '',
              description: posting.description || '',
              postedAt: posting.datePosted || null,
              employmentType: posting.employmentType || null,
              structuredData: true,
            };
          }
        } catch { /* skip */ }
      }

      // Fallback: scrape visible DOM
      const title = (document.querySelector('h1')?.textContent || document.title || '').trim();
      const bodyEl = document.querySelector('[data-qa="job-description"], .job-description, #content, main, article, .content');
      const body = bodyEl ? bodyEl.innerText : document.body?.innerText || '';
      return { title, company: '', location: '', description: body.slice(0, 8000), postedAt: null, employmentType: null, structuredData: false };
    }).catch(() => null);

    return data;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// NOTE: no bulk scrapers for prohibited boards (LinkedIn, Internshala, Naukri,
// Indeed, Glassdoor, etc.). CAREER_AGENT_SPEC.md section 6 + section 14 forbid
// unauthorised scraping/bot actions; classifySource() above returns null for
// those hosts. Fresher/India coverage comes from permitted feeds (Jobicy,
// Arbeitnow, Remotive, RemoteOK, YC, ATS boards, official careers pages).
// ponytail: if a licensed API path is contracted later, add it here.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// LinkedIn public job scraper (REMOVED - see note above)
// ---------------------------------------------------------------------------

// (removed - see note above)

// ---------------------------------------------------------------------------
// Big-tech careers page scraper
// ---------------------------------------------------------------------------

/**
 * Scrape big-tech/enterprise careers pages for jobs matching the role.
 * Uses CAREERS_PAGES from company-registry.js.
 * Rate-limited: 2s delay between pages.
 *
 * @param {string} role - target role / query
 * @param {object} engine - Playwright engine
 * @param {function} onProgress - optional progress callback
 * @param {object} options - additional options
 * @param {string} options.indiaState - Indian state/city to filter by
 * @param {string} options.internationalCountry - International country to filter by
 * @returns {Promise<object[]>}
 */
export async function scrapeBigTechCareers(role, engine, onProgress = null, options = {}) {
  const jobs = [];
  const query = encodeURIComponent(role);
  const { indiaState, internationalCountry } = options;

  for (const entry of CAREERS_PAGES) {
    try {
      // Construct a role-specific URL (some use query params, some hash fragments)
      let url;
      if (entry.url.includes('#')) {
        // Hash-fragment based (e.g. Microsoft)
        url = `${entry.url}${query}`;
      } else {
        url = `${entry.url}${query}`;
      }

      // Add location filters to URL if supported
      if (indiaState) {
        // Many career sites support location parameter
        const locationParam = encodeURIComponent(indiaState);
        if (url.includes('?')) {
          url += `&location=${locationParam}`;
        } else {
          url += `?location=${locationParam}`;
        }
      }
      if (internationalCountry) {
        const locationParam = encodeURIComponent(internationalCountry);
        if (url.includes('?')) {
          url += `&location=${locationParam}`;
        } else {
          url += `?location=${locationParam}`;
        }
      }

      if (typeof onProgress === 'function') {
        onProgress({ type: 'bigtech_fetch', company: entry.name, url, at: new Date().toISOString() });
      }

      try {
        const fetched = await engine.careersJobs(url);
        jobs.push(...fetched);
        if (typeof onProgress === 'function') {
          onProgress({ type: 'bigtech_done', company: entry.name, count: fetched.length, total: jobs.length, at: new Date().toISOString() });
        }
      } catch (err) {
        if (typeof onProgress === 'function') {
          onProgress({ type: 'bigtech_error', company: entry.name, error: err.message, at: new Date().toISOString() });
        }
      }

      // Rate limit: 2 second delay between pages
      if (engine._getBrowser) await new Promise((r) => setTimeout(r, 2000));
    } catch {
      // Per-entry failures are non-fatal
    }
  }

  return jobs;
}

// ---------------------------------------------------------------------------
// Playwright-backed engine
// ---------------------------------------------------------------------------

/**
 * Create a Playwright engine.
 * @param {object} options
 * @param {boolean} options.headless   - true = invisible; false = user can watch
 * @param {function} options.onProgress - optional callback(event) for live status
 */
export function createPlaywrightEngine({ headless = true, onProgress = null } = {}) {
  let browserPromise = null;

  function emit(type, data = {}) {
    if (typeof onProgress === 'function') {
      try { onProgress({ type, ...data, at: new Date().toISOString() }); } catch { /* never crash on progress */ }
    }
  }

  async function getBrowser() {
    if (!browserPromise) {
      emit('browser_launch', { headless });
      browserPromise = chromium.launch({
        headless,
        // When headless=false give the window a visible title and useful size
        args: headless ? [] : ['--start-maximized'],
      });
    }
    return browserPromise;
  }

  const engine = {
    headless,

    // Expose _getBrowser for scrapers that need direct browser access
    _getBrowser: getBrowser,

    async search(query) {
      const browser = await getBrowser();
      const page = await browser.newPage();
      emit('search_start', { query });
      try {
        // 1. Try Bing
        try {
          await page.goto(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
          const bing = await page.$$eval('li.b_algo h2 a', (anchors) => anchors.map((a) => a.href)).catch(() => []);
          if (bing.length) {
            const decoded = dedupeUrls(bing.map(decodeBingUrl));
            emit('search_results', { query, engine: 'bing', count: decoded.length });
            return decoded;
          }
        } catch { /* fall through */ }

        // 2. Try DuckDuckGo
        try {
          await page.goto(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
          const ddg = await page.$$eval('a.result__a', (anchors) => anchors.map((a) => a.href)).catch(() => []);
          if (ddg.length) {
            const decoded = dedupeUrls(ddg);
            emit('search_results', { query, engine: 'duckduckgo', count: decoded.length });
            return decoded;
          }
        } catch { /* fall through */ }

        // 3. Google fallback
        try {
          await page.goto(`https://www.google.com/search?q=${encodeURIComponent(query)}&num=20`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
          const google = await page.$$eval('a[href]', (anchors) =>
            anchors
              .map((a) => a.href)
              .filter((h) => h.startsWith('http') && !h.includes('google.com'))
          ).catch(() => []);
          const decoded = dedupeUrls(google.map(decodeGoogleUrl));
          emit('search_results', { query, engine: 'google', count: decoded.length });
          return decoded;
        } catch { /* fall through */ }

        emit('search_results', { query, engine: 'none', count: 0 });
        return [];
      } finally {
        await page.close().catch(() => {});
      }
    },

    /** Read a live official careers page; its job links become candidate postings. */
    async careersJobs(pageUrl) {
      const browser = await getBrowser();
      const page = await browser.newPage();
      emit('careers_page', { url: pageUrl });
      try {
        await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 25_000 });
        // Scroll to trigger lazy loading
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
        await page.waitForTimeout(1200);

        const title = (await page.title().catch(() => '')) || '';
        const host = new URL(page.url()).hostname.replace(/^www\./, '');
        const h1 = await page.$eval('h1', (el) => el.textContent.trim()).catch(() => '');
        const meta = await page.$eval('meta[name="description"]', (el) => el.content).catch(() => '');
        const body = await page.evaluate(() => (document.body ? document.body.innerText.slice(0, 5000) : '')).catch(() => '');

        const jobLinks = await page.$$eval('a[href]', (anchors) =>
          anchors
            .map((a) => ({ href: a.href, text: (a.textContent || '').trim().replace(/\s+/g, ' ') }))
            .filter((link) => /job|career|position|opening|vacanc|role|hiring/i.test(`${link.text} ${link.href}`))
            .filter((link) => link.text.length >= 4 && link.text.length <= 160)
            .slice(0, 20)
        ).catch(() => []);

        const description = plainDescription(body || meta || 'Listed on the employer careers page.');
        emit('careers_jobs_found', { url: pageUrl, count: jobLinks.length });

        // A search page or generic careers link is not a job posting.
        if (!jobLinks.length) return [];

        const jobs = [];
        for (const href of dedupeUrls(jobLinks.map((link) => link.href))) {
          // Attempt deep scrape of each individual job page for richer JD
          let deepData = null;
          try {
            const jobPage = await browser.newPage();
            deepData = await scrapeJobPage(jobPage, href);
            await jobPage.close().catch(() => {});
          } catch { /* use fallback */ }

          // Require actual JobPosting structured data and stay on the source host.
          // A generic navigation link or a redirected third-party page is not verified.
          if (!deepData?.structuredData || new URL(href).hostname !== new URL(page.url()).hostname) continue;
          const linkText = cleanText(jobLinks.find((link) => link.href === href)?.text || title);
          jobs.push(canonicalJob({
            provider: 'web',
            externalId: hash(href),
            title: cleanText(deepData?.title || linkText),
            company: cleanText(deepData?.company || host),
            location: cleanText(deepData?.location || 'Not stated'),
            description: deepData?.description ? plainDescription(deepData.description) : description,
            url: href,
            postedAt: deepData?.postedAt || null,
            employmentType: deepData?.employmentType || null,
            sourceMeta: { sourceType: 'employer_careers_page', searchUrl: pageUrl, deepScraped: Boolean(deepData?.structuredData) },
          }));
        }
        return jobs;
      } finally {
        await page.close().catch(() => {});
      }
    },

    boardJobs(provider, board) {
      emit('board_fetch', { provider, board });
      return discover(provider, board);
    },

    async ycJobs(query = '') {
      emit('yc_fetch', { query });
      return fetchYCJobs(query);
    },

    async close() {
      if (browserPromise) {
        const browser = await browserPromise;
        await browser.close().catch(() => {});
        browserPromise = null;
      }
    },
  };

  return engine;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

/**
 * Run one background search cycle: search the web for the candidate's roles,
 * resolve results to approved official sources, and return canonical jobs.
 *
 * @param {object} opts
 * @param {function} opts.onProgress - live SSE callback(event)
 * @param {boolean} opts.bigTechOnly - if true, only run big-tech careers scraping
 * @param {string} opts.indiaState - Indian state/city to filter by
 * @param {string} opts.internationalCountry - International country to filter by
 */
export async function runWebSearch({
  profile = {},
  preferences = {},
  engine = createPlaywrightEngine(),
  registry = COMPANY_REGISTRY,
  rotation = 0,
  maxQueries = 8,
  maxUrls = 50,
  maxCareersPages = 8,
  maxBoards = 12,
  maxJobs = 200,
  maxJobsPerBoard = 10,
  onProgress = null,
  bigTechOnly = false,
  indiaState = null,
  internationalCountry = null,
} = {}) {
  // Wire onProgress into engine if not already wired
  if (onProgress && !engine.onProgress) {
    engine.onProgress = onProgress;
  }

  const errors = [];
  const jobs = [];
  const boardsUsed = [];
  const pages = [];

  const targetRoles = unique([...(profile.targetRoles || []), ...(preferences.targetRoles || [])].map(cleanText).filter(Boolean));

  // If bigTechOnly, run only the big-tech careers scraper
  if (bigTechOnly) {
    if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'bigtech_careers', roles: targetRoles.slice(0, 3), at: new Date().toISOString() });
    for (const role of targetRoles.slice(0, 3)) {
      if (jobs.length >= maxJobs) break;
      try {
        const fetched = await scrapeBigTechCareers(role, engine, onProgress);
        jobs.push(...fetched);
      } catch (err) {
        errors.push(`bigtech ${role}: ${err.message}`);
      }
    }
    if (typeof onProgress === 'function') onProgress({ type: 'done', total: jobs.length, boards: boardsUsed, errors, at: new Date().toISOString() });
    return { queries: [], boards: boardsUsed, pages, jobs: jobs.slice(0, maxJobs), errors };
  }

  const queries = buildSearchQueries(profile, preferences).slice(0, maxQueries);
  const collected = [];

  if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'searching', queries, at: new Date().toISOString() });

  for (const query of queries) {
    try {
      collected.push(...(await engine.search(query)));
    } catch (error) {
      errors.push(`search "${query}": ${error.message}`);
    }
  }

  const boards = new Map();
  for (const url of dedupeUrls(collected).slice(0, maxUrls)) {
    const source = classifySource(url);
    if (!source) continue;
    if (source.provider) {
      if (!boards.has(source.provider)) boards.set(source.provider, new Set());
      boards.get(source.provider).add(source.board);
    } else {
      pages.push(source.url);
    }
  }

  // Rotate through the verified employer registry; India boards always first.
  const india = registry.filter((entry) => INDIA_BOARDS.has(entry.board));
  const rest = registry.filter((entry) => !INDIA_BOARDS.has(entry.board));
  const ordered = [...india, ...rest];
  const start = (rotation * maxBoards) % Math.max(1, ordered.length);
  const selected = [];
  for (let i = 0; i < maxBoards && selected.length < ordered.length; i++) {
    selected.push(ordered[(start + i) % ordered.length]);
  }
  for (const entry of selected) {
    if (!boards.has(entry.provider)) boards.set(entry.provider, new Set());
    boards.get(entry.provider).add(entry.board);
  }

  if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'fetching_boards', count: [...boards.values()].reduce((n, s) => n + s.size, 0), at: new Date().toISOString() });

  for (const [provider, boardSet] of boards) {
    for (const board of [...boardSet]) {
      if (jobs.length >= maxJobs) break;
      try {
        const fetched = await engine.boardJobs(provider, board);
        const ranked = [...fetched].sort((a, b) => {
          const relevance = (job) => {
            const title = (job.title || '').toLowerCase();
            const location = (job.location || '').toLowerCase();
            const roleMatch = targetRoles.some((role) => title.includes(role.toLowerCase()));
            const locationMatch = [indiaState, internationalCountry].filter(Boolean).some((place) => location.includes(place.toLowerCase()));
            return Number(roleMatch) * 2 + Number(locationMatch);
          };
          return relevance(b) - relevance(a) || (Date.parse(b.postedAt) || 0) - (Date.parse(a.postedAt) || 0);
        });
        jobs.push(...ranked.slice(0, maxJobsPerBoard));
        boardsUsed.push(`${provider}:${board}`);
        if (typeof onProgress === 'function') onProgress({ type: 'board_done', provider, board, count: fetched.length, total: jobs.length, at: new Date().toISOString() });
      } catch (error) {
        errors.push(`${provider}/${board}: ${error.message}`);
      }
    }
  }

  if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'scraping_careers_pages', count: pages.length, at: new Date().toISOString() });

  for (const pageUrl of pages.slice(0, maxCareersPages)) {
    if (jobs.length >= maxJobs) break;
    try {
      const fetched = await engine.careersJobs(pageUrl);
      jobs.push(...fetched);
      if (typeof onProgress === 'function') onProgress({ type: 'careers_done', url: pageUrl, count: fetched.length, total: jobs.length, at: new Date().toISOString() });
    } catch (error) {
      errors.push(`careers ${pageUrl}: ${error.message}`);
    }
  }

  // Fetch role-based public job-board APIs directly from the resume roles.
  const searchProviders = ['jobicy', 'arbeitnow', 'remotive', 'remoteok'];

  if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'public_feeds', roles: targetRoles.slice(0, 3), at: new Date().toISOString() });

  for (const role of targetRoles.slice(0, 3)) {
    if (jobs.length >= maxJobs) break;
    for (const provider of searchProviders) {
      if (jobs.length >= maxJobs) break;
      try {
        const fetched = await engine.boardJobs(provider, role);
        jobs.push(...fetched);
        boardsUsed.push(`${provider}:${role}`);
        if (typeof onProgress === 'function') onProgress({ type: 'feed_done', provider, role, count: fetched.length, total: jobs.length, at: new Date().toISOString() });
      } catch (error) {
        errors.push(`${provider}/${role}: ${error.message}`);
      }
    }
    if (jobs.length >= maxJobs) break;
    try {
      if (typeof engine.ycJobs === 'function') {
        const ycJobs = await engine.ycJobs(role);
        jobs.push(...ycJobs);
      }
    } catch (error) {
      errors.push(`yc ${role}: ${error.message}`);
    }
  }

  // Scrape big-tech careers pages in parallel with board fetching
  if (targetRoles.length > 0 && jobs.length < maxJobs) {
    if (typeof onProgress === 'function') onProgress({ type: 'phase', phase: 'bigtech_careers', roles: targetRoles.slice(0, 1), at: new Date().toISOString() });
    try {
      // Pass location filters from function parameters
      const fetched = await scrapeBigTechCareers(targetRoles[0], engine, onProgress, { indiaState, internationalCountry });
      jobs.push(...fetched);
    } catch (error) {
      errors.push(`bigtech: ${error.message}`);
    }
  }

  if (typeof onProgress === 'function') onProgress({ type: 'done', total: jobs.length, boards: boardsUsed, errors, at: new Date().toISOString() });

  // Permanent guard: prohibited-board URLs must never appear in results,
  // even if a search engine returns them (see PROHIBITED_HOSTS above).
  const filteredJobs = jobs.filter((j) => { try { const url = new URL(j.url); return url.protocol === 'https:' && !PROHIBITED_HOSTS.test(url.hostname); } catch { return false; } });

  return {
    queries,
    boards: boardsUsed,
    pages,
    jobs: filteredJobs.slice(0, maxJobs),
    errors,
  };
}

// ---------------------------------------------------------------------------
// Computer-control agent
// ---------------------------------------------------------------------------

/**
 * A powerful computer-control interface backed by Playwright.
 * Lets the agent open any URL, click, type, take screenshots, scroll,
 * read the DOM, and return structured data — just like a human would.
 */
export function createComputerAgent({ headless = false } = {}) {
  let browserRef = null;
  let pageRef = null;

  async function ensureBrowser() {
    if (!browserRef) {
      browserRef = await chromium.launch({
        headless,
        args: ['--start-maximized'],
      });
    }
    if (!pageRef || pageRef.isClosed()) {
      pageRef = await browserRef.newPage();
      await pageRef.setViewportSize({ width: 1280, height: 900 });
    }
    return { browser: browserRef, page: pageRef };
  }

  return {
    /** Navigate to any URL. */
    async goto(url, { waitUntil = 'domcontentloaded', timeout = 30_000 } = {}) {
      const { page } = await ensureBrowser();
      await page.goto(url, { waitUntil, timeout });
      return { url: page.url(), title: await page.title() };
    },

    /** Take a screenshot; returns base64 PNG. */
    async screenshot() {
      const { page } = await ensureBrowser();
      const buf = await page.screenshot({ type: 'png', fullPage: false });
      return buf.toString('base64');
    },

    /** Click an element matching a CSS selector or visible text. */
    async click(selector) {
      const { page } = await ensureBrowser();
      // Try CSS selector first, then text
      try {
        await page.click(selector, { timeout: 8_000 });
      } catch {
        await page.getByText(selector, { exact: false }).first().click({ timeout: 8_000 });
      }
      return { clicked: selector };
    },

    /** Type text into the currently focused element or a selector. */
    async type(text, selector = null) {
      const { page } = await ensureBrowser();
      if (selector) await page.click(selector, { timeout: 8_000 });
      await page.keyboard.type(text, { delay: 40 });
      return { typed: text };
    },

    /** Press a key (e.g. "Enter", "Tab", "Escape"). */
    async press(key) {
      const { page } = await ensureBrowser();
      await page.keyboard.press(key);
      return { pressed: key };
    },

    /** Scroll the page down by pixels (negative = up). */
    async scroll(pixels = 500) {
      const { page } = await ensureBrowser();
      await page.evaluate((px) => window.scrollBy(0, px), pixels);
      return { scrolled: pixels };
    },

    /** Read visible text content of the page (truncated to 8000 chars). */
    async readPage() {
      const { page } = await ensureBrowser();
      const text = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
      const url = page.url();
      const title = await page.title().catch(() => '');
      return { url, title, text: text.slice(0, 8000) };
    },

    /** Extract all text and hrefs from links on the current page. */
    async getLinks() {
      const { page } = await ensureBrowser();
      return page.$$eval('a[href]', (anchors) =>
        anchors.map((a) => ({ text: (a.textContent || '').trim().slice(0, 120), href: a.href })).filter((l) => l.href.startsWith('http'))
      ).catch(() => []);
    },

    /** Fill a form field identified by selector, name, label, or placeholder. */
    async fill(selectorOrLabel, value) {
      const { page } = await ensureBrowser();
      // Try direct selector
      try {
        await page.fill(selectorOrLabel, value, { timeout: 6_000 });
        return { filled: selectorOrLabel, value };
      } catch { /* try label */ }
      // Try by label text
      try {
        await page.getByLabel(selectorOrLabel, { exact: false }).fill(value, { timeout: 6_000 });
        return { filled: `label:${selectorOrLabel}`, value };
      } catch { /* try placeholder */ }
      // Try by placeholder
      await page.getByPlaceholder(selectorOrLabel, { exact: false }).fill(value, { timeout: 6_000 });
      return { filled: `placeholder:${selectorOrLabel}`, value };
    },

    /** Select an option from a <select> element. */
    async select(selector, value) {
      const { page } = await ensureBrowser();
      await page.selectOption(selector, value, { timeout: 6_000 });
      return { selected: value, in: selector };
    },

    /** Upload a file to an <input type="file"> element. */
    async uploadFile(selector, filePath) {
      const { page } = await ensureBrowser();
      await page.setInputFiles(selector, filePath, { timeout: 10_000 });
      return { uploaded: filePath };
    },

    /**
     * Search for jobs on a site by navigating and scraping results.
     * Returns an array of { title, company, location, url } objects.
     */
    async searchJobsOn(site, query) {
      const { page } = await ensureBrowser();
      const urls = {
        google: `https://www.google.com/search?q=${encodeURIComponent(query + ' jobs site:' + site)}`,
        bing: `https://www.bing.com/search?q=${encodeURIComponent(query + ' jobs site:' + site)}`,
      };
      await page.goto(urls.bing, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      await page.waitForTimeout(1000);
      const results = await page.$$eval('li.b_algo', (items) =>
        items.map((item) => ({
          title: item.querySelector('h2')?.textContent?.trim() || '',
          url: item.querySelector('h2 a')?.href || '',
          snippet: item.querySelector('.b_caption p')?.textContent?.trim() || '',
        }))
      ).catch(() => []);
      return results.filter((r) => r.url && !r.url.includes('bing.com'));
    },

    /** Run an arbitrary JS snippet in the current page context. */
    async evaluate(script) {
      const { page } = await ensureBrowser();
      const result = await page.evaluate(script).catch((err) => ({ error: err.message }));
      return { result };
    },

    /** Wait for a selector to appear (useful after navigation or clicks). */
    async waitFor(selector, timeout = 10_000) {
      const { page } = await ensureBrowser();
      await page.waitForSelector(selector, { timeout });
      return { visible: selector };
    },

    /** Close the controlled browser. */
    async close() {
      if (browserRef) {
        await browserRef.close().catch(() => {});
        browserRef = null;
        pageRef = null;
      }
    },

    /** Get the current page URL. */
    get currentUrl() {
      return pageRef ? pageRef.url() : null;
    },
  };
}

// ---------------------------------------------------------------------------
// Assisted application: prefill planning and execution
// ---------------------------------------------------------------------------

const FIELD_RULES = [
  { key: 'fullName', matchers: [/full\s*name/, /your\s*name/, /^name$/, /first\s*name/, /last\s*name/, /candidate\s*name/, /legal\s*name/] },
  { key: 'email', matchers: [/e-?mail/, /email address/] },
  { key: 'phone', matchers: [/phone/, /mobile/, /contact\s*number/, /telephone/, /\bcell\b/] },
  { key: 'coverLetter', matchers: [/cover\s*letter/, /^message$/, /introduction/, /\bpitch\b/, /why (?:do )?you/, /tell us about/, /additional (?:info|information|comments)/] },
];
const FILE_RULES = [/resume/, /\bcv\b/, /attach/, /upload/, /^file$/];
const SENSITIVE = /authori[sz]|sponsor|salary|compensation|disabilit|gender|race|ethnic|veteran|eeo|self-?identif|consent|agree|signature|date of birth|password|captcha|verification|legal (?:name|status)|citizenship|visa/;

/** Which fields can be truthfully pre-filled, and with what. Pure and testable. */
export function collectFillPlan(fields, packet = {}) {
  const plan = [];
  const used = new Set();
  const labelOf = (field) => [field.ariaLabel, field.placeholder, field.name, field.id, field.labelText].filter(Boolean).join(' ').toLowerCase();
  for (const field of fields || []) {
    const label = labelOf(field);
    if (SENSITIVE.test(label)) continue;
    if (field.inputType === 'file') {
      if (packet.resumePath && FILE_RULES.some((re) => re.test(label))) plan.push({ kind: 'file', field, value: packet.resumePath });
      continue;
    }
    if (['checkbox', 'radio', 'select', 'hidden', 'submit', 'button', 'password'].includes(field.inputType)) continue;
    for (const rule of FIELD_RULES) {
      if (used.has(rule.key)) continue;
      if (rule.matchers.some((re) => re.test(label))) {
        const value = packet[rule.key];
        if (value) { plan.push({ kind: 'fill', field, value }); used.add(rule.key); }
        break;
      }
    }
  }
  return plan;
}

/**
 * Execute a fill plan inside a live page. Returns counts; never clicks submit
 * and never touches sensitive fields — those stay with the candidate.
 */
export async function executeFillPlan(page, plan) {
  let filled = 0;
  let files = 0;
  const fillItems = plan.filter((item) => item.kind === 'fill');
  if (fillItems.length) {
    await page.evaluate((items) => {
      const all = [...document.querySelectorAll('input, textarea')];
      for (const item of items) {
        const el = all[item.idx];
        if (!el) continue;
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, item.value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, fillItems.map((item) => ({ idx: item.field.idx, value: item.value })));
    filled = fillItems.length;
  }
  const fileItems = plan.filter((item) => item.kind === 'file');
  for (const item of fileItems) {
    await page.locator('input[type="file"]').nth(item.field.fileIndex).setInputFiles(item.value);
    files += 1;
  }
  return { filled, files };
}

/**
 * Open the official employer form in a visible browser, pre-fill only the
 * permitted fields from the approved packet, and stop. The candidate reviews
 * and submits. Returns a summary; leaves the browser open for the candidate.
 */
export async function assistApplication({ officialUrl, packet, browser, headless = false }) {
  const ownsBrowser = !browser;
  const browserRef = browser || (await chromium.launch({ headless }));
  try {
    const page = await browserRef.newPage();
    await page.goto(officialUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(1500);
    const fields = await page.evaluate(() => {
      const fileInputs = [...document.querySelectorAll('input[type="file"]')];
      return [...document.querySelectorAll('input, textarea')].map((el) => {
        const label = el.closest('label');
        const tag = el.tagName.toLowerCase();
        return {
          idx: [...document.querySelectorAll('input, textarea')].indexOf(el),
          fileIndex: el.type === 'file' ? fileInputs.indexOf(el) : -1,
          tag,
          inputType: tag === 'textarea' ? 'textarea' : (el.type || 'text'),
          name: el.name || '',
          id: el.id || '',
          placeholder: el.placeholder || '',
          ariaLabel: el.getAttribute('aria-label') || '',
          labelText: label ? label.textContent.trim().replace(/\s+/g, ' ') : '',
          visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
        };
      });
    }).catch(() => []);
    const plan = collectFillPlan(fields.filter((field) => field.visible), packet);
    const { filled, files } = await executeFillPlan(page, plan);
    return {
      opened: true,
      url: page.url(),
      filled,
      files,
      skippedSensitive: plan.length ? 0 : fields.filter((field) => field.visible && SENSITIVE.test([field.ariaLabel, field.placeholder, field.name, field.id, field.labelText].join(' ').toLowerCase())).length,
      note: 'The official form is open and pre-filled with approved answers. Review every field, complete login/CAPTCHA or sensitive questions yourself, then submit. Do not submit until you are satisfied.',
      browserLeftOpen: ownsBrowser,
    };
  } catch (error) {
    if (ownsBrowser) await browserRef.close().catch(() => {});
    return { opened: false, error: error.message };
  }
}

// ---------------------------------------------------------------------------
// Auto-apply: headless form detection + filling (NEVER auto-submits)
// ---------------------------------------------------------------------------

/**
 * Detect and fill an application form headlessly. Always returns
 * `requiresManualSubmit: true` — the candidate must submit themselves.
 *
 * Supports:
 *  - Greenhouse forms (boards.greenhouse.io)
 *  - Lever forms (jobs.lever.co)
 *  - Generic HTML forms
 *  - Email applications (returns an email draft)
 *
 * @param {object} opts
 * @param {string}  opts.officialUrl  - The employer's application page URL
 * @param {object}  opts.packet       - Application packet (coverLetter, resumeId, answers…)
 * @param {object}  opts.profile      - Candidate profile (fullName, email, phone, resumePath…)
 * @param {boolean} opts.headless     - Run browser headlessly (default: true)
 * @param {function} opts.onProgress  - Optional progress callback
 * @returns {Promise<object>} Result with method, filled, files, formUrl, emailDraft, note, requiresManualSubmit
 */
export async function autoApplyToJob({ officialUrl, packet, profile, headless = true, onProgress = null }) {
  const emit = (type, data = {}) => {
    if (typeof onProgress === 'function') {
      try { onProgress({ type, ...data, at: new Date().toISOString() }); } catch { /* ignore */ }
    }
  };

  // Detect email application (from packet or description)
  if (packet?.applicationEmail) {
    emit('autoapply_email_draft', { to: packet.applicationEmail });
    const emailDraft = {
      to: packet.applicationEmail,
      subject: `Application for ${packet.jobTitle || 'Position'} - ${profile?.fullName || 'Candidate'}`,
      body: packet.coverLetter || '',
    };
    return {
      method: 'EMAIL',
      filled: 0,
      files: 0,
      formUrl: null,
      emailDraft,
      note: 'An email draft has been prepared. Review and send from your email client; attach your resume before sending.',
      requiresManualSubmit: true,
    };
  }

  let browserRef = null;
  try {
    browserRef = await chromium.launch({ headless });
    const page = await browserRef.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });

    emit('autoapply_navigate', { url: officialUrl });
    await page.goto(officialUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(1500);

    const currentUrl = page.url();
    const host = new URL(currentUrl).hostname.toLowerCase();

    let filled = 0;
    let files = 0;
    let method = 'GENERIC_FORM';

    // Detect form type by host
    if (host.includes('boards.greenhouse.io')) {
      method = 'GREENHOUSE';
      emit('autoapply_form_detected', { method, url: currentUrl });

      // Greenhouse-specific field mapping
      const greenhouseFields = [
        { selector: '#first_name', value: profile?.fullName?.split(' ')[0] || '' },
        { selector: '#last_name', value: profile?.fullName?.split(' ').slice(1).join(' ') || '' },
        { selector: '#email', value: profile?.email || '' },
        { selector: '#phone', value: profile?.phone || '' },
      ];

      for (const { selector, value } of greenhouseFields) {
        if (!value) continue;
        try {
          await page.fill(selector, value, { timeout: 4_000 });
          filled++;
        } catch { /* field may not exist on this form */ }
      }

      // Cover letter field
      if (packet?.coverLetter) {
        for (const coverSelector of ['#cover_letter', '[data-field="cover_letter"] textarea', 'textarea[name="cover_letter"]']) {
          try {
            await page.fill(coverSelector, packet.coverLetter, { timeout: 4_000 });
            filled++;
            break;
          } catch { /* try next selector */ }
        }
      }

      // Resume upload
      if (packet?.resumePath) {
        for (const fileSelector of ['#resume', 'input[type="file"][name="resume"]', 'input[type="file"]']) {
          try {
            await page.setInputFiles(fileSelector, packet.resumePath, { timeout: 8_000 });
            files++;
            break;
          } catch { /* try next selector */ }
        }
      }

    } else if (host.includes('jobs.lever.co')) {
      method = 'LEVER';
      emit('autoapply_form_detected', { method, url: currentUrl });

      // Lever-specific field mapping
      const leverFields = [
        { selector: 'input[name="name"]', value: profile?.fullName || '' },
        { selector: 'input[name="email"]', value: profile?.email || '' },
        { selector: 'input[name="phone"]', value: profile?.phone || '' },
      ];

      for (const { selector, value } of leverFields) {
        if (!value) continue;
        try {
          await page.fill(selector, value, { timeout: 4_000 });
          filled++;
        } catch { /* field may not exist */ }
      }

      // Cover letter
      if (packet?.coverLetter) {
        try {
          await page.fill('textarea[name="comments"]', packet.coverLetter, { timeout: 4_000 });
          filled++;
        } catch { /* ignore */ }
      }

      // Resume upload
      if (packet?.resumePath) {
        try {
          await page.setInputFiles('input[type="file"]', packet.resumePath, { timeout: 8_000 });
          files++;
        } catch { /* ignore */ }
      }

    } else {
      // Generic form: use collectFillPlan + executeFillPlan
      method = 'GENERIC_FORM';
      emit('autoapply_form_detected', { method, url: currentUrl });

      const fields = await page.evaluate(() => {
        const fileInputs = [...document.querySelectorAll('input[type="file"]')];
        return [...document.querySelectorAll('input, textarea')].map((el) => {
          const label = el.closest('label');
          const tag = el.tagName.toLowerCase();
          return {
            idx: [...document.querySelectorAll('input, textarea')].indexOf(el),
            fileIndex: el.type === 'file' ? fileInputs.indexOf(el) : -1,
            tag,
            inputType: tag === 'textarea' ? 'textarea' : (el.type || 'text'),
            name: el.name || '',
            id: el.id || '',
            placeholder: el.placeholder || '',
            ariaLabel: el.getAttribute('aria-label') || '',
            labelText: label ? label.textContent.trim().replace(/\s+/g, ' ') : '',
            visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
          };
        });
      }).catch(() => []);

      const planPacket = {
        fullName: profile?.fullName || '',
        email: profile?.email || '',
        phone: profile?.phone || '',
        coverLetter: packet?.coverLetter || '',
        resumePath: packet?.resumePath || null,
      };

      const plan = collectFillPlan(fields.filter((f) => f.visible), planPacket);
      const result = await executeFillPlan(page, plan);
      filled = result.filled;
      files = result.files;
    }

    emit('autoapply_done', { filled, files, url: currentUrl });

    return {
      method,
      filled,
      files,
      formUrl: currentUrl,
      emailDraft: null,
      note: 'The form has been pre-filled with permitted fields. Open the browser, review every field, complete any remaining questions (login, CAPTCHA, sensitive fields), then submit yourself.',
      requiresManualSubmit: true,
      opened: true,
    };

  } catch (error) {
    emit('autoapply_error', { error: error.message });
    return {
      method: 'UNKNOWN',
      filled: 0,
      files: 0,
      formUrl: officialUrl,
      emailDraft: null,
      note: `Could not open or fill the form: ${error.message}`,
      requiresManualSubmit: true,
      opened: false,
      error: error.message,
    };
  } finally {
    if (browserRef) {
      await browserRef.close().catch(() => {});
    }
  }
}
