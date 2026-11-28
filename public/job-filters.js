// Match locations conservatively: an unstated location is not evidence of a match.
const indiaAreas = {
  karnataka: ['karnataka', 'bengaluru', 'bangalore', 'mysuru', 'mysore'],
  telangana: ['telangana', 'hyderabad'],
  'tamil nadu': ['tamil nadu', 'chennai', 'coimbatore', 'madurai'],
  maharashtra: ['maharashtra', 'mumbai', 'pune', 'navi mumbai', 'thane', 'nagpur'],
  delhi: ['delhi', 'new delhi', 'ncr', 'gurgaon', 'gurugram', 'noida', 'faridabad'],
  haryana: ['haryana', 'gurgaon', 'gurugram', 'faridabad'],
  'uttar pradesh': ['uttar pradesh', 'noida', 'lucknow', 'ghaziabad'],
  'west bengal': ['west bengal', 'kolkata', 'calcutta'],
  gujarat: ['gujarat', 'ahmedabad', 'surat', 'vadodara'],
  kerala: ['kerala', 'kochi', 'cochin', 'thiruvananthapuram', 'trivandrum'],
  'andhra pradesh': ['andhra pradesh', 'visakhapatnam', 'vizag', 'vijayawada'],
  odisha: ['odisha', 'orissa', 'bhubaneswar'],
  rajasthan: ['rajasthan', 'jaipur'],
  'madhya pradesh': ['madhya pradesh', 'indore', 'bhopal'],
  punjab: ['punjab', 'mohali', 'ludhiana'],
  goa: ['goa', 'panaji'],
  bangalore: ['bangalore', 'bengaluru'], hyderabad: ['hyderabad'],
  chennai: ['chennai'], mumbai: ['mumbai'], pune: ['pune'],
  gurgaon: ['gurgaon', 'gurugram'], noida: ['noida'], kolkata: ['kolkata', 'calcutta'],
};
const countryAliases = {
  'united states': ['united states', 'usa', 'u.s.', 'us'],
  'united kingdom': ['united kingdom', 'uk', 'u.k.'],
  'united arab emirates': ['united arab emirates', 'uae'],
  uae: ['united arab emirates', 'uae'], uk: ['united kingdom', 'uk', 'u.k.'],
  usa: ['united states', 'usa', 'u.s.', 'us'],
};
function contains(location, term) {
  const text = String(location || '').toLowerCase();
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z])${escaped}($|[^a-z])`, 'i').test(text);
}
export function isIndiaLocation(location, selectedIndiaLocation = '') {
  return contains(location, 'india') || Object.values(indiaAreas).some((terms) => terms.some((term) => contains(location, term))) ||
    Boolean(selectedIndiaLocation && contains(location, selectedIndiaLocation.toLowerCase()));
}
export function matchesLocation(job, filters) {
  const remote = job.workMode === 'remote';
  const scope = filters.locationScope;
  if (!scope.has('anywhere')) {
    if (!remote) return false;
    if (scope.has('remote-worldwide') && job.eligibilityHints?.remotePolicy !== 'RESTRICTIONS_UNCLEAR') return false;
    if (scope.has('remote-country') && job.eligibilityHints?.remotePolicy !== 'COUNTRY_RESTRICTED') return false;
  }
  const inIndia = isIndiaLocation(job.location, filters.indiaState);
  if (!remote && inIndia && filters.indiaState) {
    const terms = indiaAreas[filters.indiaState] || [filters.indiaState];
    if (!terms.some((term) => contains(job.location, term))) return false;
  }
  if (!remote && !inIndia && filters.internationalCountry) {
    const country = filters.internationalCountry.trim().toLowerCase();
    if (country && !(countryAliases[country] || [country]).some((term) => contains(job.location, term))) return false;
  }
  return true;
}
export function officialPostingUrl(job) {
  const hosts = { greenhouse: 'boards.greenhouse.io', lever: 'jobs.lever.co', ashby: 'jobs.ashbyhq.com', smartrecruiters: 'jobs.smartrecruiters.com' };
  try {
    const url = new URL(job.url);
    const parts = url.pathname.split('/').filter(Boolean);
    // Stripe's Greenhouse feed publishes employer-hosted URLs with the job ID.
    if (job.provider === 'greenhouse' && job.sourceMeta?.board === 'stripe' &&
        url.protocol === 'https:' && url.hostname === 'stripe.com' &&
        url.pathname === '/jobs/search' && url.searchParams.get('gh_jid') === String(job.externalId)) return url.href;
    return url.protocol === 'https:' && url.hostname === hosts[job.provider] && parts.length >= 2 ? url.href : null;
  } catch { return null; }
}
