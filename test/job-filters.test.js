import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isIndiaLocation, matchesLocation, officialPostingUrl } from '../public/job-filters.js';

describe('Location filters and application destinations', () => {
  const filters = { locationScope: new Set(['anywhere']), indiaState: 'karnataka', internationalCountry: '' };
  it('recognizes Indian cities and matches state aliases', () => {
    assert.equal(isIndiaLocation('Bengaluru'), true);
    assert.equal(matchesLocation({ workMode: 'on-site', location: 'Bengaluru' }, filters), true);
    assert.equal(matchesLocation({ workMode: 'on-site', location: 'Hyderabad, India' }, filters), false);
    assert.equal(matchesLocation({ workMode: 'on-site', location: 'Patna' }, { ...filters, indiaState: 'patna' }), true);
  });
  it('does not call unknown remote restrictions worldwide', () => {
    const scoped = { ...filters, locationScope: new Set(['remote-worldwide']) };
    assert.equal(matchesLocation({ workMode: 'remote', eligibilityHints: { remotePolicy: 'COUNTRY_RESTRICTED' } }, scoped), false);
    assert.equal(matchesLocation({ workMode: 'remote', eligibilityHints: { remotePolicy: 'RESTRICTIONS_UNCLEAR' } }, scoped), true);
  });
  it('matches country aliases without substring false positives', () => {
    const scoped = { ...filters, indiaState: '', internationalCountry: 'usa' };
    assert.equal(matchesLocation({ workMode: 'on-site', location: 'New York, United States' }, scoped), true);
    assert.equal(matchesLocation({ workMode: 'on-site', location: 'Lausanne, Switzerland' }, scoped), false);
  });
  it('only labels recognized HTTPS employer-hosted posting links as Apply', () => {
    assert.ok(officialPostingUrl({ provider: 'greenhouse', url: 'https://boards.greenhouse.io/acme/jobs/123' }));
    assert.ok(officialPostingUrl({ provider: 'greenhouse', externalId: '123', sourceMeta: { board: 'stripe' }, url: 'https://stripe.com/jobs/search?gh_jid=123' }));
    assert.equal(officialPostingUrl({ provider: 'greenhouse', externalId: '123', sourceMeta: { board: 'stripe' }, url: 'https://stripe.com/jobs/search?gh_jid=999' }), null);
    assert.equal(officialPostingUrl({ provider: 'greenhouse', url: 'https://boards.greenhouse.io.evil.test/acme/jobs/123' }), null);
    assert.equal(officialPostingUrl({ provider: 'jobicy', url: 'https://jobicy.com/jobs/123' }), null);
    assert.equal(officialPostingUrl({ provider: 'greenhouse', url: 'javascript:alert(1)' }), null);
  });
});
