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

  const partial = searchSitesSmart(sites, 'easy-e51', clients);
  assert.ok(partial.length > 0);
  assert.equal(partial[0].site.code, 'EASY-E512');
});

test('searchSitesSmart matches accent-insensitive names, multi-token queries, and typos', () => {
  const sites = AC_MONTELEC_STATE.sites;
  const clients = AC_MONTELEC_STATE.clients;

  const noAccents = searchSitesSmart(sites, 'portal nunoa', clients);
  assert.ok(noAccents.length > 0);
  assert.match(noAccents[0].site.name, /Ñuñoa/);

  const multiToken = searchSitesSmart(sites, 'cencosud san miguel', clients);
  assert.ok(multiToken.length > 0);
  assert.equal(multiToken[0].site.storeCode, 'E512');

  const typo = searchSitesSmart(sites, 'ochagabia', clients);
  assert.ok(typo.length > 0);
  assert.equal(typo[0].site.storeCode, 'E643');
});

test('formatSiteLabel and suggestPrimaryCategoryForSite format labels and infer category', () => {
  const sites = AC_MONTELEC_STATE.sites;
  const assets = AC_MONTELEC_STATE.assets;

  const label = formatSiteLabel(sites[0]);
  assert.ok(label.includes(sites[0].name));

  const primaryCat = suggestPrimaryCategoryForSite(sites[0].id, assets);
  assert.ok(primaryCat.length > 0);
});
