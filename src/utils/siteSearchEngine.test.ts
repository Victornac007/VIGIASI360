import test from 'node:test';
import assert from 'node:assert/strict';
import { AC_MONTELEC_STATE } from '../data/seedData';
import {
  formatSiteLabel,
  searchSitesSmart,
  suggestPrimaryCategoryForSite,
} from './siteSearchEngine';

test('searchSitesSmart prioritizes exact and partial store codes cleanly', () => {
  const sites = AC_MONTELEC_STATE.sites;
  const clients = AC_MONTELEC_STATE.clients;

  const exact = searchSitesSmart(sites, 'E643', clients);
  assert.ok(exact.length > 0);
  assert.equal(exact[0].site.storeCode, 'E643');

  const partial = searchSitesSmart(sites, 'easy-e512', clients);
  assert.ok(partial.length > 0);
  assert.equal(partial[0].site.code, 'EASY-E512');

  const numericOnly = searchSitesSmart(sites, '502', clients);
  assert.ok(numericOnly.length > 0);
  assert.equal(numericOnly[0].site.storeCode, 'E502');
});

test('searchSitesSmart matches accent-insensitive names, multi-token queries, and typos', () => {
  const sites = AC_MONTELEC_STATE.sites;
  const clients = AC_MONTELEC_STATE.clients;

  const noAccents = searchSitesSmart(sites, 'portal nunoa', clients);
  assert.ok(noAccents.length > 0);
  assert.match(noAccents[0].site.name, /Ñuñoa/);
  assert.equal(noAccents[0].site.storeCode, 'E775');

  const multiToken = searchSitesSmart(sites, 'cencosud san miguel', clients);
  assert.ok(multiToken.length > 0);
  assert.equal(multiToken[0].site.storeCode, 'E513');

  const typo = searchSitesSmart(sites, 'ochagabia', clients);
  assert.ok(typo.length > 0);
  assert.equal(typo[0].site.storeCode, 'E643');
});

test('AC MONTELEC includes all 43 Easy 2026 stores with unique SAP codes and valid Firestore IDs', () => {
  const easySites = AC_MONTELEC_STATE.sites.filter((s) => s.code.startsWith('EASY-'));
  assert.equal(easySites.length, 43);

  const ids = new Set(easySites.map((s) => s.id));
  const sapCodes = new Set(easySites.map((s) => s.storeCode));
  assert.equal(ids.size, 43);
  assert.equal(sapCodes.size, 43);

  for (const s of easySites) {
    assert.match(s.id, /^[a-zA-Z0-9_-]+$/);
    assert.equal(s.clientId, 'acm-cli-cencosud');
    assert.ok(s.contactEmail && s.contactEmail.includes('@cencosud.cl'));
  }

  const cdEasy = searchSitesSmart(AC_MONTELEC_STATE.sites, 'CD EASY', AC_MONTELEC_STATE.clients);
  assert.equal(cdEasy[0]?.site.storeCode, 'E599');
});

test('formatSiteLabel and suggestPrimaryCategoryForSite format labels and infer category', () => {
  const sites = AC_MONTELEC_STATE.sites;
  const assets = AC_MONTELEC_STATE.assets;

  const label = formatSiteLabel(sites[0]);
  assert.ok(label.includes(sites[0].name));

  const primaryCat = suggestPrimaryCategoryForSite(sites[0].id, assets);
  assert.ok(primaryCat.length > 0);
});
