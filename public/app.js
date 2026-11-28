import { matchesLocation, isIndiaLocation, officialPostingUrl } from './job-filters.js';
const state = {
  profile: null,
  preferences: null,
  jobs: [],
  applications: [],
  agentJobs: [], // jobs scraped by the computer agent
  filters: {
    experience: 'both',
    workModes: new Set(['remote', 'hybrid', 'on-site']),
    markets: new Set(['india', 'international']),
    locationScope: new Set(['anywhere']),
    search: '',
    minScore: 0,
    indiaState: '', // Selected Indian state/city
    internationalCountry: '', // Selected country for international onsite
  },
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = '') =>
  String(value).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

const api = async (url, options = {}) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
};

let toastTimer;
function toast(message, error = false) {
  const node = $('#toast');
  node.textContent = message;
  node.className = `toast visible${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = 'toast'; }, 4200);
}
function setStatus(selector, message) {
  const node = $(selector);
  if (!node) return;
  node.textContent = message;
  node.className = message ? 'status-text' : '';
}
function formatDate(value) {
  if (!value) return 'Date not published';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date not published' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function bandClass(band = '') { return band.toLowerCase().replace(/\s+/g, '-'); }

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
async function load() {
  try {
    const [profileData, jobsData, appsData] = await Promise.all([
      api('/api/profile'),
      api('/api/jobs'),
      api('/api/applications'),
    ]);
    state.profile = profileData.profile;
    state.preferences = profileData.preferences;
    state.jobs = jobsData.jobs;
    state.applications = appsData.applications;
    render();
  } catch (error) { toast(error.message, true); }
}

function render() {
  $('#upload-trigger').textContent = state.profile ? 'Replace resume' : 'Upload resume';
  renderNavigation();
  renderOverview();
  renderJobs();
  renderApplications();
  renderProfile();
}
function renderNavigation() {
  $('#jobs-count').textContent = state.jobs.length;
  $('#apps-count').textContent = state.applications.length;
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function renderOverview() {
  const onboarding = $('#empty-onboarding');
  const content = $('#overview-content');
  onboarding.hidden = Boolean(state.profile);
  content.hidden = !state.profile;
  if (!state.profile) return;
  $('#stat-jobs').textContent = state.jobs.length;
  $('#stat-strong').textContent = state.jobs.filter((j) => j.match?.band === 'Strong Match').length;
  $('#stat-selected').textContent = state.jobs.filter((j) => j.selection).length;
  $('#stat-apps').textContent = state.applications.length;
  $('#overview-name').textContent = state.profile.fullName || 'Candidate profile needs review';
  $('#overview-summary').textContent = state.profile.rawSummary || 'Review your extracted profile before preparing an application.';
  $('#auto-discovery-label').textContent = state.profile.targetRoles?.length
    ? `Uses your target role: ${state.profile.targetRoles[0]}`
    : 'Confirm at least one target role first.';
  $('#profile-warnings').innerHTML = (state.profile.warnings || [])
    .map((w) => `<div class="warning">${escapeHtml(w)}</div>`).join('');
  $('#overview-skills').innerHTML = (state.profile.skills || []).slice(0, 12)
    .map((s) => `<span class="chip">${escapeHtml(s.name)}</span>`).join('') || '<span class="muted">No skills confirmed yet.</span>';
  $('#recommended-jobs').innerHTML = renderJobCards(
    state.jobs.slice().sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0)).slice(0, 3),
    false,
  ) || '<p class="muted">No verified jobs yet. Import a public employer board to begin.</p>';
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------
function filteredJobs() {
  return state.jobs.filter((job) => {
    if (state.filters.experience !== 'both') {
      if (state.filters.experience === 'intern') {
        if (job.experienceLevel !== 'intern') return false;
      } else if (job.experienceLevel !== state.filters.experience) {
        return false;
      }
    }
    if (!state.filters.workModes.has(job.workMode)) return false;
    const inIndia = isIndiaLocation(job.location, state.filters.indiaState);
    if (!((state.filters.markets.has('india') && inIndia) || (state.filters.markets.has('international') && !inIndia))) return false;
    if (!matchesLocation(job, state.filters)) return false;

    if ((job.match?.score || 0) < state.filters.minScore) return false;
    const term = state.filters.search.toLowerCase().trim();
    return !term || `${job.title} ${job.company} ${job.location} ${(job.requiredSkills || []).join(' ')}`.toLowerCase().includes(term);
  });
}
function renderJobs() {
  const jobs = filteredJobs();
  const selected = state.jobs.filter((j) => j.selection).length;
  $('#selected-count').textContent = selected;
  $('#prepare-selected').disabled = selected === 0;
  $('#jobs-empty').hidden = jobs.length > 0;
  $('#jobs-list').innerHTML = renderJobCards(jobs, true);
}
function renderJobLink(job) {
  const url = officialPostingUrl(job);
  if (url) return `<a class="job-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Apply on employer portal ?</a>`;
  try {
    const source = new URL(job.url);
    if (source.protocol === 'https:') return `<a class="job-link" href="${escapeHtml(source.href)}" target="_blank" rel="noopener noreferrer">View source listing ?</a>`;
  } catch { /* Invalid URLs are not clickable. */ }
  return '<span class="muted">Application link unavailable</span>';
}
function renderJobCards(jobs, interactive) {
  return jobs.map((job) => {
    const match = job.match || {};
    const missing = match.missingRequiredSkills?.length
      ? ` Missing: ${escapeHtml(match.missingRequiredSkills.join(', '))}.` : '';
    const hints = job.eligibilityHints || {};
    const restrictedCountries = hints.restrictedCountries?.join(', ') || '';
    const methodBadge = job.sourceMeta?.applicationEmail
      ? '<span class="method-badge email">Email</span>'
      : '<span class="method-badge web">Web</span>';
    const deepBadge = job.sourceMeta?.deepScraped
      ? '<span class="method-badge scraped">Deep-scraped</span>' : '';
    return `<article class="job-card">
      ${interactive ? `<input type="checkbox" aria-label="Select ${escapeHtml(job.title)} at ${escapeHtml(job.company)}" data-select-job="${job.id}" ${job.selection ? 'checked' : ''} />` : '<span aria-hidden="true"></span>'}
      <div>
        <h3>${escapeHtml(job.title)}</h3>
        <div class="job-meta">${escapeHtml(job.company)} Â· ${escapeHtml(job.location)} Â· ${escapeHtml(job.workMode)} Â· ${escapeHtml(job.experienceLevel)} ${methodBadge}${deepBadge} Â· ${escapeHtml(match.eligibility?.status?.replaceAll('_', ' ') || 'eligibility needs review')} Â· Last checked ${formatDate(job.lastVerifiedAt)}</div>
        <div class="job-reasons">${(match.reasons || []).slice(0, 3).map((r) => `<span class="reason">${escapeHtml(r)}</span>`).join('')}</div>
        ${missing ? `<p class="job-meta">${missing}</p>` : ''}
        ${restrictedCountries ? `<p class="job-meta"><small>Remote restricted to: ${escapeHtml(restrictedCountries)}</small></p>` : ''}
      </div>
      <div class="job-side">
        <div class="score">${match.score ?? 'â'} <small>/100</small></div>
        <span class="band ${bandClass(match.band)}">${escapeHtml(match.band || 'Unscored')}</span>
        ${renderJobLink(job)}
      </div>
    </article>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------
function renderApplications() {
  const empty = $('#applications-empty');
  const list = $('#applications-list');
  empty.hidden = state.applications.length > 0;
  list.innerHTML = state.applications.map((application) => {
    const job = application.job || state.jobs.find((j) => j.id === application.jobId) || {};
    const packet = application.packet || {};
    const status = application.status || 'UNKNOWN';
    const statusLabel = status.replaceAll('_', ' ');
    const statusClass = status === 'APPROVED' ? 'approved'
      : status.includes('AWAITING') ? 'awaiting'
      : (status === 'APPLICATION_SUBMITTED' || status === 'EMAIL_SENT') ? 'approved'
      : '';
    const missing = packet.missing?.length
      ? `<div class="warning">\u26a0 Needs your input before this can be approved: <strong>${escapeHtml(packet.missing.join('; '))}</strong></div>` : '';
    let actions = '';
    if (status === 'AWAITING_USER_INPUT') {
      // Profile incomplete - guide user to fix it and re-prepare
      actions = `
        <p class="field-help fix-profile-note">Complete your profile with the missing information above, then re-prepare this application.</p>
        <button type="button" class="button button-primary" data-fix-profile="${application.id}">Go to Profile to fix issues</button>
        <button type="button" class="button button-quiet" data-reprepare="${application.id}">Re-prepare after fixing profile</button>
        <button type="button" class="button button-quiet" data-withdraw="${application.id}">Remove</button>
      `;
    } else if (status === 'AWAITING_APPROVAL') {
      actions = `<button type="button" class="button button-primary" data-approve="${application.id}">Review &amp; approve</button><button type="button" class="button button-quiet" data-withdraw="${application.id}">Withdraw</button>`;
    } else if (status === 'APPROVED') {
      if (application.method === 'EMAIL') {
        actions = `<button type="button" class="button button-primary" data-handoff="${application.id}">Send email application</button><button type="button" class="button button-quiet" data-assist="${application.id}">View email draft</button><button type="button" class="button button-quiet" data-withdraw="${application.id}">Withdraw</button>`;
      } else {
        actions = `<button type="button" class="button button-primary" data-handoff="${application.id}">Open official application</button><button type="button" class="button button-quiet" data-assist="${application.id}">Open assisted form</button><button type="button" class="button button-quiet" data-withdraw="${application.id}">Withdraw</button>`;
      }
    } else if (status === 'MANUAL_ACTION_REQUIRED') {
      if (application.method === 'EMAIL' && application.emailDraft) {
        actions = `<div class="email-draft"><strong>Email draft:</strong><pre>${escapeHtml(JSON.stringify(application.emailDraft, null, 2))}</pre></div><button type="button" class="button button-quiet" data-submitted="${application.id}">I sent the email</button>`;
      } else if (application.method === 'EMAIL') {
        actions = `<button type="button" class="button button-quiet" data-assist="${application.id}">View email draft</button><button type="button" class="button button-quiet" data-submitted="${application.id}">I sent the email</button>`;
      } else {
        actions = `<a class="button button-primary" href="${escapeHtml(application.officialUrl)}" target="_blank" rel="noopener noreferrer">Open official page \u2197</a><button type="button" class="button button-quiet" data-submitted="${application.id}">I received confirmation</button>`;
      }
    } else if (status === 'EMAIL_SENT') {
      actions = `<span class="success">\u2705 Email sent successfully</span>`;
    } else if (status === 'APPLICATION_SUBMITTED') {
      actions = `<span class="success">\u2705 Application submitted${application.receipt ? ` \u2014 receipt: ${escapeHtml(application.receipt)}` : ''}</span>`;
    } else if (status === 'REJECTED') {
      actions = `<span class="muted">Not selected. Remove and re-select this job to reapply.</span>`;
    } else if (status === 'INTERVIEW') {
      actions = `<span class="success">\ud83c\udf89 Interview stage!</span>`;
    } else if (status === 'OFFER') {
      actions = `<span class="success">\ud83c\udf89 Offer received!</span>`;
    } else if (status === 'WITHDRAWN') {
      actions = `<span class="muted">Withdrawn.</span>`;
    }
    return `<article class="application-card">
      <div class="application-head">
        <div><h3>${escapeHtml(job.title || 'Job no longer available')} <span class="muted">at ${escapeHtml(job.company || 'Unknown company')}</span></h3><p class="muted">${escapeHtml(application.method?.replaceAll('_', ' ') || '')} ? Prepared ${formatDate(application.createdAt)}</p></div>
        <span class="application-status ${statusClass}">${escapeHtml(statusLabel)}</span>
      </div>
      ${missing}
      ${packet.coverLetter ? `<div class="packet"><strong>Prepared cover letter</strong><pre>${escapeHtml(packet.coverLetter)}</pre></div>` : ''}
      ${application.manualSteps ? `<ol class="manual-steps">${application.manualSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>` : ''}
      <div class="app-actions">${actions}</div>
    </article>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
function renderProfile() {
  const form = $('#profile-form');
  const empty = $('#profile-empty');
  empty.hidden = Boolean(state.profile);
  form.hidden = !state.profile;
  if (!state.profile) return;
  const assign = (name, value) => { const input = $(`[name="${name}"]`, form); if (input) input.value = value ?? ''; };
  assign('fullName', state.profile.fullName);
  assign('email', state.profile.email);
  assign('phone', state.profile.phone);
  assign('headline', state.profile.headline);
  assign('location', state.profile.location);
  assign('experienceMonths', state.profile.experienceMonths);
  assign('targetRoles', (state.profile.targetRoles || []).join(', '));
  assign('skills', (state.profile.skills || []).map((s) => s.name).join(', '));
  assign('authorization', Object.entries(state.profile.workAuthorization || {}).map(([k, v]) => `${k}: ${v}`).join('; '));
  $('#preference-roles').value = (state.preferences?.targetRoles || []).join(', ');
  $('#preference-sponsorship').value = state.preferences?.sponsorship || 'any';
  $('#preference-min-score').value = state.preferences?.minScore || 0;
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function displayView(view) {
  $$('.view').forEach((n) => n.classList.toggle('active', n.id === view));
  $$('.nav-link').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
  $('#page-title').textContent = view === 'browser-agent' ? 'Browser Agent' : view[0].toUpperCase() + view.slice(1);
  window.location.hash = view;
}

// ---------------------------------------------------------------------------
// Resume upload
// ---------------------------------------------------------------------------
async function uploadResume(file) {
  if (!file) return;
  const form = new FormData();
  form.append('resume', file);
  $('#upload-trigger').disabled = true;
  $('#upload-trigger').textContent = 'Analyzingâ¦';
  try {
    const result = await api('/api/resumes', { method: 'POST', body: form });
    state.profile = result.profile || state.profile;
    if (result.reused) { toast('This exact resume is already saved. Your confirmed profile has been kept.'); render(); displayView('overview'); return; }
    if (result.recovered) { toast('Your original resume file is now saved. Your confirmed profile has been kept.'); render(); displayView('overview'); return; }
    state.jobs = [];
    state.applications = [];
    const profile = result.profile;
    const needsReview = profile.warnings?.some((w) => /email|phone|location|authoris/i.test(w)) || !profile.targetRoles?.length || !profile.skills?.length;
    if (needsReview) {
      toast(`Resume saved and analyzed. Review ${profile.warnings.length ? 'the flagged fields' : 'your profile'} next.`);
      render(); displayView('profile');
    } else {
      toast('Resume analyzed â automatically finding matching jobsâ¦');
      render(); displayView('overview');
      await runMultiDiscovery(profile.targetRoles[0]);
    }
  } catch (error) { toast(error.message, true); }
  finally { $('#upload-trigger').disabled = false; $('#upload-trigger').textContent = 'Upload resume'; $('#resume-file').value = ''; }
}

$$('[data-upload]').forEach((b) => b.addEventListener('click', () => $('#resume-file').click()));
$('#upload-trigger').addEventListener('click', () => $('#resume-file').click());
$('#resume-file').addEventListener('change', (e) => uploadResume(e.target.files[0]));
$$('.nav-link').forEach((l) => l.addEventListener('click', (e) => { e.preventDefault(); displayView(l.dataset.view); }));
$$('[data-view-link]').forEach((b) => b.addEventListener('click', () => displayView(b.dataset.viewLink)));

// ---------------------------------------------------------------------------
// Discovery helpers
// ---------------------------------------------------------------------------
async function runDiscovery(provider, board) {
  if (!state.profile) return toast('Upload and review a resume before discovery.', true);
  setStatus('#discovery-status', `Checking the current ${provider} boardâ¦`);
  try {
    const result = await api('/api/discovery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, board }) });
    const jobs = await api('/api/jobs');
    state.jobs = jobs.jobs;
    setStatus('#discovery-status', `Imported ${result.received} current job(s): ${result.created} new, ${result.updated} refreshed${result.closed ? `, ${result.closed} closed/removed` : ''}.`);
    toast(result.received ? 'Current jobs imported and matched.' : 'No current jobs were returned by this source. Try another source or role.');
    render();
  } catch (error) { setStatus('#discovery-status', ''); toast(error.message, true); }
}

async function runMultiDiscovery(term) {
  const providers = ['jobicy', 'arbeitnow', 'remotive', 'remoteok'];
  setStatus('#discovery-status', `Searching ${providers.length} job sources for "${term}"â¦`);
  let total = 0;
  for (const provider of providers) {
    try {
      const result = await api('/api/discovery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, board: term }) });
      total += result.received || 0;
    } catch { /* per-source errors are non-fatal */ }
  }
  const jobs = await api('/api/jobs');
  state.jobs = jobs.jobs;
  setStatus('#discovery-status', `Imported ${total} current job(s) across ${providers.length} sources for "${term}".`);
  toast(total ? 'Current jobs imported and matched.' : 'No current jobs were returned. Try "Search the web for jobs" for wider coverage.');
  render();
}

$('#discovery-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const provider = $('#provider').value;
  const board = $('#board').value.trim();
  if (!board) return;
  await runDiscovery(provider, board);
});

$('#automatic-discovery').addEventListener('click', async () => {
  const term = state.profile?.targetRoles?.[0] || state.profile?.headline;
  if (!term) return toast('Confirm a target role in Profile first.', true);
  try { await runMultiDiscovery(term); }
  catch (error) { setStatus('#discovery-status', ''); toast(error.message, true); }
});

// ---------------------------------------------------------------------------
// Background web search (headless)
// ---------------------------------------------------------------------------
$('#web-search-trigger').addEventListener('click', async () => {
  if (!state.profile) return toast('Upload and review a resume before searching the web.', true);
  $('#web-search-trigger').disabled = true;
  setStatus('#web-search-status', 'Searching the web for matching rolesâ¦ this can take a minute or two.');
  try {
    const result = await api('/api/web-search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ indiaState: state.filters.indiaState, internationalCountry: state.filters.internationalCountry, workModes: [...state.filters.workModes], markets: [...state.filters.markets] }) });
    const jobs = await api('/api/jobs');
    state.jobs = jobs.jobs;
    setStatus('#web-search-status', `Found ${result.received} current job(s) from ${result.boards.length} employer board(s) and ${result.pages.length} careers page(s): ${result.created} new, ${result.updated} refreshed.${result.errors.length ? ` ${result.errors.length} source(s) were skipped.` : ''}`);
    toast(result.received ? 'Web search complete â new jobs imported and matched.' : 'No new official listings were found this run.');
    render();
  } catch (error) { setStatus('#web-search-status', ''); toast(error.message, true); }
  finally { $('#web-search-trigger').disabled = false; }
});

// ---------------------------------------------------------------------------
// LIVE SSE web search with visible browser â "Watch browser search"
// ---------------------------------------------------------------------------
function appendLog(message, type = 'info') {
  const log = $('#live-log');
  if (!log) return;
  log.hidden = false;
  const line = document.createElement('div');
  line.className = `log-line log-${type}`;
  line.textContent = `${new Date().toLocaleTimeString()} â ${message}`;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}
function clearLog() {
  const log = $('#live-log');
  if (log) { log.innerHTML = ''; log.hidden = true; }
}

function startWatchBrowserSearch(headful = true) {
  if (!state.profile) return toast('Upload and review a resume before searching.', true);
  const btn = $('#watch-browser-trigger');
  if (btn) { btn.disabled = true; btn.textContent = 'â³ Browser is workingâ¦'; }
  clearLog();
  appendLog('Opening Chromium browser' + (headful ? ' (visible window)â¦' : 'â¦'), 'start');

  const url = `/api/web-search/stream${headful ? '?headful=true' : ''}`;
  const es = new EventSource(url);

  es.onmessage = async (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    switch (data.type) {
      case 'started':
        appendLog(`Search started â browser is ${data.headless ? 'headless' : 'visible'}`, 'start');
        break;
      case 'browser_launch':
        appendLog(`Chromium launched (${data.headless ? 'headless' : 'visible window'})`, 'info');
        break;
      case 'phase':
        appendLog(`Phase: ${data.phase}${data.queries ? ` â ${data.queries.length} queries` : ''}${data.count !== undefined ? ` â ${data.count} items` : ''}`, 'phase');
        break;
      case 'search_start':
        appendLog(`Searching: "${data.query}"`, 'search');
        break;
      case 'search_results':
        appendLog(`  â ${data.engine}: ${data.count} result(s)`, 'result');
        break;
      case 'board_fetch':
        appendLog(`Fetching ${data.provider} board: ${data.board}`, 'fetch');
        break;
      case 'board_done':
        appendLog(`  â ${data.provider}/${data.board}: ${data.count} jobs (total: ${data.total})`, 'result');
        break;
      case 'careers_page':
        appendLog(`Reading careers page: ${data.url}`, 'fetch');
        break;
      case 'careers_jobs_found':
        appendLog(`  â Careers page: ${data.count} job link(s) found`, 'result');
        break;
      case 'yc_fetch':
        appendLog(`Fetching YC Work at a Startup for: ${data.query}`, 'fetch');
        break;
      case 'feed_done':
        appendLog(`  â ${data.provider}/${data.role}: ${data.count} jobs (total: ${data.total})`, 'result');
        break;
      case 'complete': {
        es.close();
        appendLog(`â Done â ${data.received} job(s) found, ${data.created} new, ${data.updated} updated.`, 'done');
        if (data.errors?.length) appendLog(`â  ${data.errors.length} source(s) skipped.`, 'warn');
        setStatus('#web-search-status', `Web search complete â ${data.received} job(s) found, ${data.created} new.`);
        // Reload jobs
        const jobs = await api('/api/jobs').catch(() => null);
        if (jobs) { state.jobs = jobs.jobs; render(); }
        toast(data.received ? `Browser search complete: ${data.received} job(s) found.` : 'Browser search done â no new official listings found.');
        if (btn) { btn.disabled = false; btn.textContent = 'ð Watch browser search'; }
        break;
      }
      case 'error':
        appendLog(`â Error: ${data.message}`, 'error');
        es.close();
        toast(data.message, true);
        if (btn) { btn.disabled = false; btn.textContent = 'ð Watch browser search'; }
        break;
      default:
        break;
    }
  };

  es.onerror = () => {
    es.close();
    if (btn) { btn.disabled = false; btn.textContent = 'ð Watch browser search'; }
  };
}

$('#watch-browser-trigger')?.addEventListener('click', () => startWatchBrowserSearch(true));

// ---------------------------------------------------------------------------
// Big tech careers search
// ---------------------------------------------------------------------------
$('#bigtech-search-trigger')?.addEventListener('click', async () => {
  if (!state.profile) return toast('Upload and review a resume before searching big tech.', true);
  const btn = $('#bigtech-search-trigger');
  if (btn) { btn.disabled = true; btn.textContent = 'â³ Searching big techâ¦'; }
  setStatus('#web-search-status', 'Searching big tech careers pages (Google, Amazon, Meta, etc.)â¦ this can take a few minutes.');
  try {
    const result = await api('/api/web-search/bigtech', { method: 'POST' });
    const jobs = await api('/api/jobs');
    state.jobs = jobs.jobs;
    setStatus('#web-search-status', `Big tech search complete â found ${result.received} job(s): ${result.created} new, ${result.updated} refreshed.${result.errors?.length ? ` ${result.errors.length} source(s) skipped.` : ''}`);
    toast(result.received ? 'Big tech search complete â jobs imported.' : 'No jobs found from big tech careers pages this run.');
    render();
  } catch (error) { setStatus('#web-search-status', ''); toast(error.message, true); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'ð¢ Search big tech (Google, Amazon, Metaâ¦)'; } }
});

function updateSourceField() {
  const searchProviders = ['jobicy', 'arbeitnow', 'remotive', 'remoteok'];
  const isSearch = searchProviders.includes($('#provider').value);
  $('#board').placeholder = isSearch ? 'Role, e.g. AI Engineer' : 'Public ATS board identifier';
}
$('#provider').addEventListener('change', updateSourceField);
updateSourceField();

// ---------------------------------------------------------------------------
// Job filters
// ---------------------------------------------------------------------------
$('#experience-filter').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  state.filters.experience = button.dataset.value;
  $$('#experience-filter button').forEach((b) => b.classList.toggle('selected', b === button));
  renderJobs();
});
function bindToggle(container, key) {
  $(container).addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const values = state.filters[key];
    if (key === 'locationScope') {
      values.clear();
      values.add(button.dataset.value);
      $$(container + ' button').forEach((item) => item.classList.toggle('selected', item === button));
    } else {
      values.has(button.dataset.value) ? values.delete(button.dataset.value) : values.add(button.dataset.value);
      button.classList.toggle('selected', values.has(button.dataset.value));
    }
    updateLocationFiltersVisibility();
    renderJobs();
  });
}
bindToggle('#work-filter', 'workModes');
bindToggle('#market-filter', 'markets');
bindToggle('#location-scope-filter', 'locationScope');
$('#job-search').addEventListener('input', (e) => { state.filters.search = e.target.value; renderJobs(); });
$('#score-filter').addEventListener('input', (e) => { state.filters.minScore = Number(e.target.value); $('#score-output').textContent = e.target.value; renderJobs(); });

// India state filter
$('#india-state-select')?.addEventListener('change', (e) => {
  state.filters.indiaState = e.target.value;
  $('#india-location-custom').value = '';
  renderJobs();
});

$('#india-location-custom').addEventListener('input', (e) => {
  state.filters.indiaState = e.target.value.trim().toLowerCase();
  $('#india-state-select').value = '';
  renderJobs();
});

// International country filter
$('#international-country-select')?.addEventListener('input', (e) => {
  state.filters.internationalCountry = e.target.value;
  renderJobs();
});

// Show/hide location-specific filters based on market and work mode selection
function updateLocationFiltersVisibility() {
  const indiaSelected = state.filters.markets.has('india');
  const internationalSelected = state.filters.markets.has('international');
  const onsiteSelected = state.filters.workModes.has('on-site');
  const remoteSelected = state.filters.workModes.has('remote');

  const indiaStateFilter = $('#india-state-filter');
  const internationalCountryFilter = $('#international-country-filter');

  // Show India state filter when India market is selected AND on-site is selected
  if (indiaSelected && onsiteSelected) {
    indiaStateFilter.hidden = false;
  } else {
    indiaStateFilter.hidden = true;
    state.filters.indiaState = '';
    $('#india-state-select').value = '';
    $('#india-location-custom').value = '';
  }

  // Show international country filter when international market is selected AND on-site is selected
  if (internationalSelected && onsiteSelected) {
    internationalCountryFilter.hidden = false;
  } else {
    internationalCountryFilter.hidden = true;
    state.filters.internationalCountry = '';
    $('#international-country-select').value = '';
  }
}

$('#clear-filters').addEventListener('click', () => {
  state.filters.experience = 'both';
  state.filters.workModes = new Set(['remote', 'hybrid', 'on-site']);
  state.filters.markets = new Set(['india', 'international']);
  state.filters.locationScope = new Set(['anywhere']);
  state.filters.search = ''; state.filters.minScore = 0;
  state.filters.indiaState = '';
  state.filters.internationalCountry = '';
  $('#job-search').value = ''; $('#score-filter').value = 0; $('#score-output').textContent = '0';
  $('#india-state-select').value = '';
  $('#india-location-custom').value = '';
  $('#international-country-select').value = '';
  $$('#experience-filter button').forEach((b) => b.classList.toggle('selected', b.dataset.value === 'both'));
  $$('#work-filter button,#market-filter button').forEach((b) => b.classList.add('selected'));
  $$('#location-scope-filter button').forEach((b) => b.classList.toggle('selected', b.dataset.value === 'anywhere'));
  updateLocationFiltersVisibility();
  renderJobs();
});

$('#search-filtered-jobs').addEventListener('click', () => { $('#web-search-trigger').click(); toast('Search started using your selected locations.'); });

// Initial visibility update
updateLocationFiltersVisibility();
// ---------------------------------------------------------------------------
document.addEventListener('change', async (e) => {
  const checkbox = e.target.closest('[data-select-job]');
  if (!checkbox) return;
  try {
    await api(`/api/jobs/${checkbox.dataset.selectJob}/selection`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selected: checkbox.checked }) });
    const job = state.jobs.find((j) => j.id === checkbox.dataset.selectJob);
    if (job) job.selection = checkbox.checked;
    render();
  } catch (error) { checkbox.checked = !checkbox.checked; toast(error.message, true); }
});

$('#prepare-selected').addEventListener('click', async () => {
  const jobIds = state.jobs.filter((j) => j.selection).map((j) => j.id);
  try {
    const result = await api('/api/applications/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobIds }) });
    const apps = await api('/api/applications');
    state.applications = apps.applications;
    toast(`Prepared ${result.applications.length} application packet(s).`);
    render(); displayView('applications');
  } catch (error) { toast(error.message, true); }
});

// ---------------------------------------------------------------------------
// Profile form
// ---------------------------------------------------------------------------
$('#profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  const skills = String(data.get('skills') || '').split(',').map((n) => n.trim()).filter(Boolean).map((name) => ({ name, sourceType: 'user_confirmed', confidence: 1 }));
  const authorization = String(data.get('authorization') || '').split(';').map((p) => p.split(':').map((x) => x.trim())).filter((p) => p.length === 2);
  const workAuthorization = Object.fromEntries(authorization);
  try {
    const result = await api('/api/profile', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fullName: data.get('fullName')?.trim() || null, email: data.get('email')?.trim() || null, phone: data.get('phone')?.trim() || null, headline: data.get('headline')?.trim() || null, location: data.get('location')?.trim() || null, targetRoles: String(data.get('targetRoles') || '').split(',').map((x) => x.trim()).filter(Boolean), skills, experienceMonths: Number(data.get('experienceMonths') || 0), workAuthorization }),
    });
    state.profile = result.profile;
    $('#profile-save-status').textContent = 'Profile confirmed.';
    toast('Profile confirmed. Future matching uses your updated values.');
    render();
  } catch (error) { toast(error.message, true); }
});

$('#save-preferences').addEventListener('click', async () => {
  try {
    const result = await api('/api/preferences', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetRoles: $('#preference-roles').value.split(',').map((x) => x.trim()).filter(Boolean), sponsorship: $('#preference-sponsorship').value, minScore: Number($('#preference-min-score').value || 0) }),
    });
    state.preferences = result.preferences;
    $('#preferences-save-status').textContent = 'Preferences saved.';
    toast('Preferences saved. Re-import a source to re-score its jobs.');
  } catch (error) { toast(error.message, true); }
});

// ---------------------------------------------------------------------------
// Approval dialog
// ---------------------------------------------------------------------------
const dialog = $('#approval-dialog');
let pendingApproval = null;

document.addEventListener('click', async (e) => {
  const approve = e.target.closest('[data-approve]');
  const handoff = e.target.closest('[data-handoff]');
  const assist = e.target.closest('[data-assist]');
  const submitted = e.target.closest('[data-submitted]');
  const reprepare = e.target.closest('[data-reprepare]');
  const fixProfile = e.target.closest('[data-fix-profile]');
  const withdraw = e.target.closest('[data-withdraw]');

  if (approve) {
    const application = state.applications.find((a) => a.id === approve.dataset.approve);
    if (!application) return;
    pendingApproval = application.id;
    const job = application.job || {};
    const methodLabel = application.method === 'EMAIL' ? 'Email application' : 'Official hosted application form';
    $('#approval-title').textContent = `Approve: ${job.title || 'application'}`;
    $('#approval-body').innerHTML = `<p><strong>Employer:</strong> ${escapeHtml(job.company || 'Unknown')}</p><p><strong>Method:</strong> ${escapeHtml(methodLabel)}</p><p><strong>Information prepared:</strong> resume reference, contact answers, and the cover letter shown below.</p><div class="packet"><strong>Cover letter preview</strong><pre>${escapeHtml(application.packet?.coverLetter || '')}</pre></div>`;
    dialog.showModal();
  }
  if (handoff) {
    try {
      const result = await api(`/api/applications/${handoff.dataset.handoff}/execute`, { method: 'POST' });
      const apps = await api('/api/applications');
      state.applications = apps.applications;
      render();
      if (result.officialUrl) { window.open(result.officialUrl, '_blank', 'noopener'); toast('Official application page opened. Complete the final form yourself.'); }
      else if (result.sent) { toast(`Email application sent successfully! Message ID: ${result.messageId}`); }
    } catch (error) { toast(error.message, true); }
  }
  if (assist) {
    try {
      const result = await api(`/api/applications/${assist.dataset.assist}/assist`, { method: 'POST' });
      const apps = await api('/api/applications');
      state.applications = apps.applications;
      render();
      if (result.emailDraft) { toast('Email draft ready. Review and send from your email client.'); }
      else if (result.assist?.opened) { toast(`Assisted form opened: ${result.assist.filled} field(s) pre-filled, ${result.assist.files} file(s) attached. Complete the rest and submit yourself.`); }
      else { toast(result.assist?.error || 'Assisted open failed.', true); }
    } catch (error) { toast(error.message, true); }
  }
  if (submitted) {
    const receipt = window.prompt('Optional: paste a confirmation number or short receipt note.');
    if (receipt === null) return;
    try {
      await api(`/api/applications/${submitted.dataset.submitted}/status`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPLICATION_SUBMITTED', confirmedByUser: true, receipt }) });
      const apps = await api('/api/applications');
      state.applications = apps.applications;
      render(); toast('Submission recorded as user-confirmed.');
    } catch (error) { toast(error.message, true); }
  }
  if (reprepare) {
    try {
      toast('Re-preparing application with updated profile');
      await api(`/api/applications/${reprepare.dataset.reprepare}/reprepare`, { method: 'POST', headers: { 'content-type': 'application/json' } });
      const apps = await api('/api/applications');
      state.applications = apps.applications;
      render(); toast('Application re-prepared with your latest profile.');
    } catch (error) { toast(error.message, true); }
  }
  if (fixProfile) {
    // Navigate to profile view so the user can fix missing fields
    displayView('profile');
    toast('Fix the missing fields in your profile, confirm it, then come back and click "Re-prepare".');
  }
  if (withdraw) {
    if (!confirm('Remove this application? This cannot be undone.')) return;
    try {
      await api(`/api/applications/${withdraw.dataset.withdraw}/status`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'WITHDRAWN', confirmedByUser: true, receipt: '' }) });
      const apps = await api('/api/applications');
      state.applications = apps.applications;
      render(); toast('Application withdrawn.');
    } catch (error) { toast(error.message, true); }
  }
});

$('#approve-confirm').addEventListener('click', async (e) => {
  e.preventDefault();
  if (!pendingApproval) return;
  try {
    await api(`/api/applications/${pendingApproval}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmed: true }) });
    dialog.close();
    const apps = await api('/api/applications');
    state.applications = apps.applications;
    render(); toast('Application packet approved for a one-time official handoff.');
  } catch (error) { toast(error.message, true); }
  finally { pendingApproval = null; }
});

// ---------------------------------------------------------------------------
// Computer / Browser Agent panel
// ---------------------------------------------------------------------------

// Helper: call computer agent endpoint and display result
async function agentCall(endpoint, body = null, method = 'POST') {
  const opts = { method, headers: { 'content-type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const data = await api(endpoint, opts);
  return data;
}

function agentOutput(text) {
  const el = $('#agent-output');
  if (el) el.textContent = typeof text === 'object' ? JSON.stringify(text, null, 2) : String(text);
}

function agentAppend(text) {
  const el = $('#agent-output');
  if (!el) return;
  el.textContent += '\n' + (typeof text === 'object' ? JSON.stringify(text, null, 2) : String(text));
  el.scrollTop = el.scrollHeight;
}

// Watch browser search button inside the agent panel
$('#agent-watch-search')?.addEventListener('click', () => {
  displayView('overview');
  setTimeout(() => startWatchBrowserSearch(true), 100);
});

// Navigate to URL
$('#agent-goto')?.addEventListener('click', async () => {
  const url = $('#agent-url-input')?.value?.trim();
  if (!url) return;
  try {
    agentOutput(`Navigating to ${url}â¦`);
    const result = await agentCall('/api/computer-agent/goto', { url });
    agentOutput(`â Navigated to: ${result.url}\nTitle: ${result.title}`);
    toast(`Opened: ${result.title}`);
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Web job search
$('#agent-search-web')?.addEventListener('click', async () => {
  const query = $('#agent-search-query')?.value?.trim();
  if (!query) return;
  try {
    agentOutput(`Searching Bing for: "${query}"â¦`);
    const result = await agentCall('/api/computer-agent/search-jobs', { query });
    if (!result.results?.length) { agentOutput('No results found.'); return; }
    agentOutput(`Found ${result.results.length} result(s):\n\n` + result.results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet || ''}`).join('\n\n'));
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Type text
$('#agent-type-btn')?.addEventListener('click', async () => {
  const text = $('#agent-type-input')?.value;
  if (!text) return;
  try {
    await agentCall('/api/computer-agent/type', { text });
    agentAppend(`Typed: "${text}"`);
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Keyboard keys
$$('.key-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      await agentCall('/api/computer-agent/press', { key: btn.dataset.key });
      agentAppend(`Pressed: ${btn.dataset.key}`);
    } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
  });
});

// Scroll
$('#agent-scroll-down')?.addEventListener('click', async () => {
  try { await agentCall('/api/computer-agent/scroll', { pixels: 500 }); agentAppend('Scrolled down 500px'); }
  catch (error) { toast(error.message, true); }
});
$('#agent-scroll-up')?.addEventListener('click', async () => {
  try { await agentCall('/api/computer-agent/scroll', { pixels: -500 }); agentAppend('Scrolled up 500px'); }
  catch (error) { toast(error.message, true); }
});

// Screenshot
$('#agent-screenshot')?.addEventListener('click', async () => {
  try {
    agentOutput('Taking screenshotâ¦');
    const result = await agentCall('/api/computer-agent/screenshot', null, 'GET');
    if (result.screenshot) {
      const container = $('#agent-screenshot-container');
      const img = $('#agent-screenshot-img');
      if (img) { img.src = `data:image/png;base64,${result.screenshot}`; }
      if (container) container.hidden = false;
      agentOutput('Screenshot captured (shown above)');
    }
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Read page
$('#agent-read-page')?.addEventListener('click', async () => {
  try {
    agentOutput('Reading current pageâ¦');
    const result = await agentCall('/api/computer-agent/read', null, 'GET');
    agentOutput(`URL: ${result.url}\nTitle: ${result.title}\n\n${result.text}`);
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Get links
$('#agent-get-links')?.addEventListener('click', async () => {
  try {
    agentOutput('Reading page linksâ¦');
    const result = await agentCall('/api/computer-agent/links', null, 'GET');
    const links = (result.links || []).slice(0, 40);
    agentOutput(`${links.length} link(s):\n\n` + links.map((l) => `${l.text}\n  ${l.href}`).join('\n\n'));
  } catch (error) { agentOutput(`Error: ${error.message}`); toast(error.message, true); }
});

// Clear output
$('#agent-clear-output')?.addEventListener('click', () => {
  agentOutput('Agent output will appear hereâ¦');
  const container = $('#agent-screenshot-container');
  if (container) container.hidden = true;
});

// Close browser
$('#agent-close-browser')?.addEventListener('click', async () => {
  try {
    await agentCall('/api/computer-agent', null, 'DELETE');
    agentOutput('Browser closed.');
    toast('Browser agent closed.');
  } catch (error) { toast(error.message, true); }
});

// Import scraped jobs
$('#agent-import-jobs')?.addEventListener('click', async () => {
  if (!state.agentJobs.length) return;
  toast(`Importing ${state.agentJobs.length} job(s)â¦`);
  // Use web-search endpoint to merge â just reload jobs
  const jobs = await api('/api/jobs').catch(() => null);
  if (jobs) { state.jobs = jobs.jobs; render(); }
  displayView('jobs');
  toast(`Jobs view updated.`);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
displayView(window.location.hash.slice(1) || 'overview');
load();
