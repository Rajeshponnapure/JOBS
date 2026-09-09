const state = { profile: null, preferences: null, jobs: [], applications: [], filters: { experience: 'both', workModes: new Set(['remote', 'hybrid', 'on-site']), markets: new Set(['india', 'international']), search: '', minScore: 0 } };
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const api = async (url, options = {}) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
};
let toastTimer;
function toast(message, error = false) { const node = $('#toast'); node.textContent = message; node.className = `toast visible${error ? ' error' : ''}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => { node.className = 'toast'; }, 4200); }
function setStatus(selector, message) { const node = $(selector); node.textContent = message; node.className = message ? 'status-text' : ''; }
function formatDate(value) { if (!value) return 'Date not published'; const date = new Date(value); return Number.isNaN(date) ? 'Date not published' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
function bandClass(band = '') { return band.toLowerCase().replace(' ', '-'); }

async function load() {
  try {
    const profileData = await api('/api/profile'); state.profile = profileData.profile; state.preferences = profileData.preferences;
    const jobsData = await api('/api/jobs'); state.jobs = jobsData.jobs;
    const appsData = await api('/api/applications'); state.applications = appsData.applications;
    render();
  } catch (error) { toast(error.message, true); }
}
function render() { $('#upload-trigger').textContent = state.profile ? 'Replace resume' : 'Upload resume'; renderNavigation(); renderOverview(); renderJobs(); renderApplications(); renderProfile(); }
function renderNavigation() { $('#jobs-count').textContent = state.jobs.length; $('#apps-count').textContent = state.applications.length; }
function renderOverview() {
  const onboarding = $('#empty-onboarding'); const content = $('#overview-content');
  onboarding.hidden = Boolean(state.profile); content.hidden = !state.profile;
  if (!state.profile) return;
  $('#stat-jobs').textContent = state.jobs.length;
  $('#stat-strong').textContent = state.jobs.filter((job) => job.match?.band === 'Strong Match').length;
  $('#stat-selected').textContent = state.jobs.filter((job) => job.selection).length;
  $('#stat-apps').textContent = state.applications.length;
  $('#overview-name').textContent = state.profile.fullName || 'Candidate profile needs review';
  $('#overview-summary').textContent = state.profile.rawSummary || 'Review your extracted profile before preparing an application.';
  $('#auto-discovery-label').textContent = state.profile.targetRoles?.length ? `Uses your target role: ${state.profile.targetRoles[0]}` : 'Confirm at least one target role first.';
  $('#profile-warnings').innerHTML = (state.profile.warnings || []).map((warning) => `<div class="warning">${escapeHtml(warning)}</div>`).join('');
  $('#overview-skills').innerHTML = (state.profile.skills || []).slice(0, 12).map((skill) => `<span class="chip">${escapeHtml(skill.name)}</span>`).join('') || '<span class="muted">No skills confirmed yet.</span>';
  $('#recommended-jobs').innerHTML = renderJobCards(state.jobs.slice().sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0)).slice(0, 3), false) || '<p class="muted">No verified jobs yet. Import a public employer board to begin.</p>';
}
function filteredJobs() {
  return state.jobs.filter((job) => {
    if (state.filters.experience !== 'both' && job.experienceLevel !== state.filters.experience) return false;
    if (!state.filters.workModes.has(job.workMode)) return false;
    const inIndia = /\bindia\b/i.test(job.location || '');
    if (!((state.filters.markets.has('india') && inIndia) || (state.filters.markets.has('international') && !inIndia))) return false;
    if ((job.match?.score || 0) < state.filters.minScore) return false;
    const term = state.filters.search.toLowerCase().trim();
    return !term || `${job.title} ${job.company} ${job.location} ${(job.requiredSkills || []).join(' ')}`.toLowerCase().includes(term);
  });
}
function renderJobs() {
  const jobs = filteredJobs(); const selected = state.jobs.filter((job) => job.selection).length;
  $('#selected-count').textContent = selected; $('#prepare-selected').disabled = selected === 0;
  $('#jobs-empty').hidden = jobs.length > 0; $('#jobs-list').innerHTML = renderJobCards(jobs, true);
}
function renderJobCards(jobs, interactive) {
  return jobs.map((job) => {
    const match = job.match || {}; const missing = match.missingRequiredSkills?.length ? ` Missing: ${escapeHtml(match.missingRequiredSkills.join(', '))}.` : '';
    return `<article class="job-card">
      ${interactive ? `<input type="checkbox" aria-label="Select ${escapeHtml(job.title)} at ${escapeHtml(job.company)}" data-select-job="${job.id}" ${job.selection ? 'checked' : ''} />` : '<span aria-hidden="true"></span>'}
      <div><h3>${escapeHtml(job.title)}</h3><div class="job-meta">${escapeHtml(job.company)} · ${escapeHtml(job.location)} · ${escapeHtml(job.workMode)} · ${escapeHtml(job.experienceLevel)} · ${escapeHtml(match.eligibility?.status?.replaceAll('_', ' ') || 'eligibility needs review')} · Verified ${formatDate(job.lastVerifiedAt)}</div><div class="job-reasons">${(match.reasons || []).slice(0, 3).map((reason) => `<span class="reason">${escapeHtml(reason)}</span>`).join('')}</div>${missing ? `<p class="job-meta">${missing}</p>` : ''}</div>
      <div class="job-side"><div class="score">${match.score ?? '—'} <small>/100</small></div><span class="band ${bandClass(match.band)}">${escapeHtml(match.band || 'Unscored')}</span><a class="job-link" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Open source listing ↗</a></div>
    </article>`;
  }).join('');
}
function renderApplications() {
  const empty = $('#applications-empty'); const list = $('#applications-list'); empty.hidden = state.applications.length > 0;
  list.innerHTML = state.applications.map((application) => {
    const job = application.job || state.jobs.find((item) => item.id === application.jobId) || {}; const packet = application.packet || {}; const statusClass = application.status === 'APPROVED' ? 'approved' : application.status.includes('AWAITING') ? 'awaiting' : '';
    const missing = packet.missing?.length ? `<div class="warning">Needs your input: ${escapeHtml(packet.missing.join('; '))}</div>` : '';
    const actions = application.status === 'AWAITING_APPROVAL' ? `<button class="button button-primary" data-approve="${application.id}">Review & approve</button>` : application.status === 'APPROVED' ? `<button class="button button-primary" data-handoff="${application.id}">Open official application</button>` : application.status === 'MANUAL_ACTION_REQUIRED' ? `<a class="button button-primary" href="${escapeHtml(application.officialUrl)}" target="_blank" rel="noopener noreferrer">Open official page ↗</a><button class="button button-quiet" data-submitted="${application.id}">I received confirmation</button>` : '';
    return `<article class="application-card"><div class="application-head"><div><h3>${escapeHtml(job.title || 'Job no longer available')} <span class="muted">at ${escapeHtml(job.company || 'Unknown company')}</span></h3><p class="muted">${escapeHtml(application.method?.replaceAll('_', ' ') || '')} · Prepared ${formatDate(application.createdAt)}</p></div><span class="application-status ${statusClass}">${escapeHtml(application.status.replaceAll('_', ' '))}</span></div>${missing}<div class="packet"><strong>Prepared cover letter</strong><pre>${escapeHtml(packet.coverLetter || 'No packet content')}</pre></div>${application.manualSteps ? `<ol class="manual-steps">${application.manualSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>` : ''}<div class="app-actions">${actions}</div></article>`;
  }).join('');
}
function renderProfile() {
  const form = $('#profile-form'); const empty = $('#profile-empty'); empty.hidden = Boolean(state.profile); form.hidden = !state.profile; if (!state.profile) return;
  const assign = (name, value) => { const input = $(`[name="${name}"]`, form); if (input) input.value = value ?? ''; };
  assign('fullName', state.profile.fullName); assign('email', state.profile.email); assign('phone', state.profile.phone); assign('headline', state.profile.headline); assign('location', state.profile.location); assign('experienceMonths', state.profile.experienceMonths);
  assign('targetRoles', (state.profile.targetRoles || []).join(', ')); assign('skills', (state.profile.skills || []).map((skill) => skill.name).join(', ')); assign('authorization', Object.entries(state.profile.workAuthorization || {}).map(([key, value]) => `${key}: ${value}`).join('; '));
  $('#preference-roles').value = (state.preferences?.targetRoles || []).join(', '); $('#preference-sponsorship').value = state.preferences?.sponsorship || 'any'; $('#preference-min-score').value = state.preferences?.minScore || 0;
}
function displayView(view) { $$('.view').forEach((node) => node.classList.toggle('active', node.id === view)); $$('.nav-link').forEach((node) => node.classList.toggle('active', node.dataset.view === view)); $('#page-title').textContent = view[0].toUpperCase() + view.slice(1); window.location.hash = view; }

async function uploadResume(file) {
  if (!file) return; const form = new FormData(); form.append('resume', file); $('#upload-trigger').disabled = true; $('#upload-trigger').textContent = 'Analyzing…';
  try { const result = await api('/api/resumes', { method: 'POST', body: form }); state.profile = result.profile || state.profile; if (result.reused) toast('This exact resume is already saved. Your confirmed profile has been kept.'); else if (result.recovered) toast('Your original resume file is now saved. Your confirmed profile has been kept.'); else { state.jobs = []; state.applications = []; toast(`Resume saved and analyzed. Review ${result.profile.warnings.length ? 'the flagged fields' : 'your profile'} next.`); } render(); displayView('profile'); }
  catch (error) { toast(error.message, true); } finally { $('#upload-trigger').disabled = false; $('#upload-trigger').textContent = 'Upload resume'; $('#resume-file').value = ''; }
}

$$('[data-upload]').forEach((button) => button.addEventListener('click', () => $('#resume-file').click()));
$('#upload-trigger').addEventListener('click', () => $('#resume-file').click());
$('#resume-file').addEventListener('change', (event) => uploadResume(event.target.files[0]));
$$('.nav-link').forEach((link) => link.addEventListener('click', (event) => { event.preventDefault(); displayView(link.dataset.view); }));
$$('[data-view-link]').forEach((button) => button.addEventListener('click', () => displayView(button.dataset.viewLink)));

async function runDiscovery(provider, board) {
  if (!state.profile) return toast('Upload and review a resume before discovery.', true);
  setStatus('#discovery-status', `Checking the current ${provider} board…`);
  try { const result = await api('/api/discovery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, board }) }); const jobs = await api('/api/jobs'); state.jobs = jobs.jobs; setStatus('#discovery-status', `Imported ${result.received} current job(s): ${result.created} new, ${result.updated} refreshed${result.closed ? `, ${result.closed} closed/removed` : ''}.`); toast(result.received ? 'Current jobs imported and matched.' : 'No current jobs were returned by this source. Try another source or role.'); render(); }
  catch (error) { setStatus('#discovery-status', ''); toast(error.message, true); }
}
$('#discovery-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const provider = $('#provider').value; const board = $('#board').value.trim(); if (!board) return; await runDiscovery(provider, board);
});
$('#automatic-discovery').addEventListener('click', async () => { const term = state.profile?.targetRoles?.[0] || state.profile?.headline; if (!term) return toast('Confirm a target role in Profile first.', true); await runDiscovery('jobicy', term); });
function updateSourceField() { const jobicy = $('#provider').value === 'jobicy'; $('#board').placeholder = jobicy ? 'Role, e.g. AI Engineer' : 'Public ATS board identifier'; }
$('#provider').addEventListener('change', updateSourceField); updateSourceField();

$('#experience-filter').addEventListener('click', (event) => { const button = event.target.closest('button'); if (!button) return; state.filters.experience = button.dataset.value; $$('#experience-filter button').forEach((item) => item.classList.toggle('selected', item === button)); renderJobs(); });
function bindToggle(container, set) { $(container).addEventListener('click', (event) => { const button = event.target.closest('button'); if (!button) return; set.has(button.dataset.value) ? set.delete(button.dataset.value) : set.add(button.dataset.value); button.classList.toggle('selected', set.has(button.dataset.value)); renderJobs(); }); }
bindToggle('#work-filter', state.filters.workModes); bindToggle('#market-filter', state.filters.markets);
$('#job-search').addEventListener('input', (event) => { state.filters.search = event.target.value; renderJobs(); });
$('#score-filter').addEventListener('input', (event) => { state.filters.minScore = Number(event.target.value); $('#score-output').textContent = event.target.value; renderJobs(); });
$('#clear-filters').addEventListener('click', () => { state.filters.experience = 'both'; state.filters.workModes = new Set(['remote', 'hybrid', 'on-site']); state.filters.markets = new Set(['india', 'international']); state.filters.search = ''; state.filters.minScore = 0; $('#job-search').value = ''; $('#score-filter').value = 0; $('#score-output').textContent = '0'; $$('#experience-filter button').forEach((button) => button.classList.toggle('selected', button.dataset.value === 'both')); $$('#work-filter button,#market-filter button').forEach((button) => button.classList.add('selected')); renderJobs(); });

document.addEventListener('change', async (event) => { const checkbox = event.target.closest('[data-select-job]'); if (!checkbox) return; try { await api(`/api/jobs/${checkbox.dataset.selectJob}/selection`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selected: checkbox.checked }) }); const job = state.jobs.find((item) => item.id === checkbox.dataset.selectJob); if (job) job.selection = checkbox.checked; render(); } catch (error) { checkbox.checked = !checkbox.checked; toast(error.message, true); } });
$('#prepare-selected').addEventListener('click', async () => { const jobIds = state.jobs.filter((job) => job.selection).map((job) => job.id); try { const result = await api('/api/applications/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jobIds }) }); const apps = await api('/api/applications'); state.applications = apps.applications; toast(`Prepared ${result.applications.length} application packet(s).`); render(); displayView('applications'); } catch (error) { toast(error.message, true); } });

$('#profile-form').addEventListener('submit', async (event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const skills = String(data.get('skills') || '').split(',').map((name) => name.trim()).filter(Boolean).map((name) => ({ name, sourceType: 'user_confirmed', confidence: 1 })); const authorization = String(data.get('authorization') || '').split(';').map((part) => part.split(':').map((item) => item.trim())).filter((parts) => parts.length === 2); const workAuthorization = Object.fromEntries(authorization); try { const result = await api('/api/profile', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName: data.get('fullName')?.trim() || null, email: data.get('email')?.trim() || null, phone: data.get('phone')?.trim() || null, headline: data.get('headline')?.trim() || null, location: data.get('location')?.trim() || null, targetRoles: String(data.get('targetRoles') || '').split(',').map((item) => item.trim()).filter(Boolean), skills, experienceMonths: Number(data.get('experienceMonths') || 0), workAuthorization }) }); state.profile = result.profile; $('#profile-save-status').textContent = 'Profile confirmed.'; toast('Profile confirmed. Future matching uses your updated values.'); render(); } catch (error) { toast(error.message, true); } });
$('#save-preferences').addEventListener('click', async () => { try { const result = await api('/api/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetRoles: $('#preference-roles').value.split(',').map((item) => item.trim()).filter(Boolean), sponsorship: $('#preference-sponsorship').value, minScore: Number($('#preference-min-score').value || 0) }) }); state.preferences = result.preferences; $('#preferences-save-status').textContent = 'Preferences saved.'; toast('Preferences saved. Re-import a source to re-score its jobs.'); } catch (error) { toast(error.message, true); } });

const dialog = $('#approval-dialog'); let pendingApproval = null;
document.addEventListener('click', async (event) => {
  const approve = event.target.closest('[data-approve]'); const handoff = event.target.closest('[data-handoff]'); const submitted = event.target.closest('[data-submitted]');
  if (approve) { const application = state.applications.find((item) => item.id === approve.dataset.approve); if (!application) return; pendingApproval = application.id; const job = application.job || {}; $('#approval-title').textContent = `Approve: ${job.title || 'application'}`; $('#approval-body').innerHTML = `<p><strong>Employer:</strong> ${escapeHtml(job.company || 'Unknown')}</p><p><strong>Method:</strong> Official hosted application form</p><p><strong>Information prepared:</strong> resume reference, contact answers, and the cover letter shown below.</p><div class="packet"><strong>Cover letter preview</strong><pre>${escapeHtml(application.packet?.coverLetter || '')}</pre></div>`; dialog.showModal(); }
  if (handoff) { try { const result = await api(`/api/applications/${handoff.dataset.handoff}/execute`, { method: 'POST' }); const apps = await api('/api/applications'); state.applications = apps.applications; render(); window.open(result.officialUrl, '_blank', 'noopener'); toast('Official application page opened. Complete the final form yourself.'); } catch (error) { toast(error.message, true); } }
  if (submitted) { const receipt = window.prompt('Optional: paste a confirmation number or short receipt note.'); if (receipt === null) return; try { await api(`/api/applications/${submitted.dataset.submitted}/status`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPLICATION_SUBMITTED', confirmedByUser: true, receipt }) }); const apps = await api('/api/applications'); state.applications = apps.applications; render(); toast('Submission recorded as user-confirmed.'); } catch (error) { toast(error.message, true); } }
});
$('#approve-confirm').addEventListener('click', async (event) => { event.preventDefault(); if (!pendingApproval) return; try { await api(`/api/applications/${pendingApproval}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmed: true }) }); dialog.close(); const apps = await api('/api/applications'); state.applications = apps.applications; render(); toast('Application packet approved for a one-time official handoff.'); } catch (error) { toast(error.message, true); } finally { pendingApproval = null; } });

displayView(window.location.hash.slice(1) || 'overview');
load();
