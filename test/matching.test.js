import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectSkills,
  requiredSkillsFromDescription,
  plainDescription,
  evaluateEligibility,
  scoreJob,
  matchesFilters,
  classifyWorkMode,
  inferLevel,
} from '../server.js';

const strongProfile = {
  location: 'Bengaluru, India',
  workAuthorization: { India: 'authorised' },
  skills: [
    { name: 'Python', sourceType: 'explicit', confidence: 0.9 },
    { name: 'SQL', sourceType: 'explicit', confidence: 0.9 },
    { name: 'Tableau', sourceType: 'explicit', confidence: 0.9 },
    { name: 'Excel', sourceType: 'explicit', confidence: 0.9 },
  ],
  targetRoles: ['Data Analyst'],
  education: [{ text: 'B.Tech', sourceType: 'explicit' }],
  experienceMonths: 12,
  warnings: [],
};
const preferences = { targetRoles: [], workModes: ['remote', 'hybrid', 'on-site'], minScore: 0 };
const analystJob = {
  title: 'Data Analyst',
  requiredSkills: ['python', 'sql', 'tableau'],
  preferredSkills: [],
  workMode: 'remote',
  experienceLevel: 'entry',
  eligibilityHints: { remotePolicy: 'RESTRICTIONS_UNCLEAR', restrictedCountries: [], workAuthorizationRequired: false, sponsorship: 'UNKNOWN' },
  lastVerifiedAt: new Date().toISOString(),
};

describe('Skill and requirement parsing', () => {
  it('detects skills with word boundaries and no false substring matches', () => {
    const names = detectSkills('Python programming with SQL. Also know Tableau and nodejs.').map((skill) => skill.name);
    assert.ok(names.includes('python'));
    assert.ok(names.includes('sql'));
    assert.ok(names.includes('tableau'));
    assert.ok(names.includes('node.js'), 'nodejs alias must normalize to node.js');
    assert.ok(!names.includes('statistics'), 'must not match inside unrelated words');
  });

  it('separates required from preferred skills using the preferred section', () => {
    const { required, preferred } = requiredSkillsFromDescription('We need Python, SQL and Excel.\nPreferred qualifications: Tableau, Power BI.');
    assert.deepEqual(required.sort(), ['excel', 'python', 'sql']);
    assert.deepEqual(preferred.sort(), ['power bi', 'tableau']);
  });

  it('strips markup from descriptions', () => {
    const text = plainDescription('<p>Hello <b>world</b></p><script>alert(1)</script> &amp; more');
    assert.ok(text.includes('Hello world'));
    assert.ok(text.includes('& more'));
    assert.ok(!text.includes('<script>'));
  });

  it('classifies work mode and seniority from text', () => {
    assert.equal(classifyWorkMode('', 'Fully remote role'), 'remote');
    assert.equal(classifyWorkMode('Hybrid', ''), 'hybrid');
    assert.equal(classifyWorkMode('', 'No location given'), 'on-site');
    assert.equal(inferLevel('Junior Data Analyst', ''), 'entry');
    assert.equal(inferLevel('Senior Engineer', ''), 'experienced');
    assert.equal(inferLevel('Data Analyst', ''), 'unspecified');
  });
});

describe('Eligibility policy', () => {
  const restrictions = { remotePolicy: 'COUNTRY_RESTRICTED', restrictedCountries: ['United States'], workAuthorizationRequired: false, sponsorship: 'UNKNOWN' };

  it('marks country-restricted remote as Not Eligible when the candidate has no right to work there', () => {
    const result = evaluateEligibility(strongProfile, { workMode: 'remote', eligibilityHints: restrictions });
    assert.equal(result.status, 'NOT_ELIGIBLE');
  });

  it('only requires a check when the candidate is located in an allowed country', () => {
    const result = evaluateEligibility({ ...strongProfile, location: 'New York, USA' }, { workMode: 'remote', eligibilityHints: restrictions });
    assert.equal(result.status, 'CHECK_REQUIRED');
  });

  it('treats missing candidate location/authorization as unknown, never as a hard rejection', () => {
    const result = evaluateEligibility({ location: null, workAuthorization: {} }, { workMode: 'remote', eligibilityHints: restrictions });
    assert.equal(result.status, 'CHECK_REQUIRED');
  });

  it('flags listings that mention work authorization for review', () => {
    const result = evaluateEligibility(strongProfile, { workMode: 'remote', eligibilityHints: { ...restrictions, remotePolicy: 'RESTRICTIONS_UNCLEAR', restrictedCountries: [], workAuthorizationRequired: true } });
    assert.equal(result.status, 'CHECK_REQUIRED');
    assert.match(result.reason, /work authorisation/i);
  });

  it('never assumes remote means worldwide eligibility', () => {
    const result = evaluateEligibility(strongProfile, { workMode: 'remote', eligibilityHints: { remotePolicy: 'RESTRICTIONS_UNCLEAR', restrictedCountries: [], workAuthorizationRequired: false, sponsorship: 'UNKNOWN' } });
    assert.equal(result.status, 'UNKNOWN');
  });
});

describe('Scoring and bands', () => {
  it('scores a strong match when required skills and title align', () => {
    const result = scoreJob(strongProfile, preferences, analystJob);
    assert.ok(result.score >= 80, `expected score >= 80, got ${result.score}`);
    assert.ok(result.confidence >= 0.75);
    assert.equal(result.band, 'Strong Match');
    assert.equal(result.eligibility.status, 'UNKNOWN');
    assert.deepEqual(result.missingRequiredSkills, []);
  });

  it('lists missing required skills and reduces the score without rejecting', () => {
    const gapJob = { ...analystJob, requiredSkills: ['python', 'sql', 'spark'] };
    const result = scoreJob(strongProfile, preferences, gapJob);
    assert.ok(result.score < 80, `gap job scored too high: ${result.score}`);
    assert.deepEqual(result.missingRequiredSkills, ['spark']);
    assert.ok(result.reasons.some((reason) => reason.includes('Matches 2 of 3')));
    assert.equal(result.scoringVersion, 'mvp-1.1');
  });

  it('keeps the score capped at 100', () => {
    const perfect = scoreJob(strongProfile, preferences, analystJob);
    assert.ok(perfect.score <= 100);
  });

  it('produces a hard Not Eligible band when eligibility is blocked', () => {
    const blocked = scoreJob(strongProfile, preferences, { ...analystJob, workMode: 'remote', eligibilityHints: { remotePolicy: 'COUNTRY_RESTRICTED', restrictedCountries: ['United States'], workAuthorizationRequired: false, sponsorship: 'UNKNOWN' } });
    assert.equal(blocked.band, 'Not Eligible');
    assert.equal(blocked.eligibility.status, 'NOT_ELIGIBLE');
  });
});

describe('Filters', () => {
  const job = {
    title: 'Data Analyst',
    company: 'Acme',
    location: 'Bengaluru, India',
    workMode: 'remote',
    experienceLevel: 'entry',
    requiredSkills: ['python', 'sql'],
    match: { score: 80 },
  };

  it('composes filters with AND semantics', () => {
    assert.equal(matchesFilters(job, { workModes: 'remote', levels: 'entry', markets: 'india', minScore: 70, search: 'python' }), true);
    assert.equal(matchesFilters(job, { workModes: 'remote', levels: 'entry', markets: 'india', minScore: 70, search: 'spark' }), false);
    assert.equal(matchesFilters(job, { workModes: 'remote', levels: 'entry', markets: 'india', minScore: 90 }), false);
    assert.equal(matchesFilters(job, { workModes: 'hybrid' }), false);
    assert.equal(matchesFilters(job, { markets: 'international' }), false);
    assert.equal(matchesFilters(job, { levels: 'experienced' }), false);
  });
});