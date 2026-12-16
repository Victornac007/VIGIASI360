import type { AssetCategory, ClientAccount, SiteAsset, SiteLocation } from '../types/logistics';

export interface SiteSearchMatch {
  site: SiteLocation;
  client?: ClientAccount;
  score: number;
  matchReason: string;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCodeToken(value: string): string {
  return normalizeSearchText(value).replace(/[^a-z0-9]/g, '');
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }
  return prev[b.length];
}

function bestWordFuzzyScore(token: string, words: string[]): number {
  if (token.length < 2) return 0;
  let best = 0;
  for (const w of words) {
    if (!w) continue;
    if (w === token) return 100;
    if (w.startsWith(token)) {
      best = Math.max(best, 85);
      continue;
    }
    if (w.includes(token)) {
      best = Math.max(best, 72);
      continue;
    }
    if (token.length >= 3 && w.length >= 3) {
      const maxDist = token.length >= 6 ? 2 : 1;
      const dist = levenshteinDistance(token, w.slice(0, Math.max(token.length + maxDist, w.length)));
      const fullDist = levenshteinDistance(token, w);
      const minDist = Math.min(dist, fullDist);
      if (minDist <= maxDist) {
        best = Math.max(best, minDist === 1 ? 62 : 48);
      }
    }
  }
  return best;
}

export function scoreSiteMatch(
  site: SiteLocation,
  rawQuery: string,
  client?: ClientAccount
): SiteSearchMatch | null {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return {
      site,
      client,
      score: 1,
      matchReason: 'Disponible',
    };
  }

  const queryCode = normalizeCodeToken(rawQuery);
  const storeCode = normalizeCodeToken(site.storeCode ?? '');
  const siteCode = normalizeCodeToken(site.code ?? '');
  const normName = normalizeSearchText(site.name);
  const normClient = normalizeSearchText(client?.name ?? '');
  const normClientCode = normalizeCodeToken(client?.code ?? '');
  const normSector = normalizeSearchText(site.sector ?? '');
  const normAddress = normalizeSearchText(site.address ?? '');
  const normVenue = normalizeSearchText(site.venueType ?? '');

  // 1. Exact store/site code match (e.g. "E643" or "EASY-E643")
  if (queryCode && ((storeCode && storeCode === queryCode) || (siteCode && siteCode === queryCode))) {
    return {
      site,
      client,
      score: 1000,
      matchReason: `Código exacto (${site.storeCode || site.code})`,
    };
  }

  // 2. Prefix match on storeCode or siteCode (e.g. "E64" -> "E643", "EASY-E" -> "EASY-E643")
  if (
    queryCode.length >= 2 &&
    ((storeCode && storeCode.startsWith(queryCode)) || (siteCode && siteCode.startsWith(queryCode)))
  ) {
    return {
      site,
      client,
      score: 900,
      matchReason: `Código ${site.storeCode || site.code}`,
    };
  }

  // 3. Exact or prefix match on site name
  if (normName === query) {
    return {
      site,
      client,
      score: 950,
      matchReason: 'Nombre exacto',
    };
  }
  if (normName.startsWith(query)) {
    return {
      site,
      client,
      score: 840,
      matchReason: 'Nombre del local',
    };
  }

  // 4. Partial code match inside storeCode / siteCode (e.g. "643" -> "E643")
  if (
    queryCode.length >= 2 &&
    ((storeCode && storeCode.includes(queryCode)) || (siteCode && siteCode.includes(queryCode)))
  ) {
    return {
      site,
      client,
      score: 780,
      matchReason: `Código ${site.storeCode || site.code}`,
    };
  }

  // 5. Multi-token intelligent matching across all local fields
  const combinedText = `${normName} ${normalizeSearchText(site.code)} ${normalizeSearchText(
    site.storeCode ?? ''
  )} ${normClient} ${normClientCode} ${normSector} ${normAddress} ${normVenue}`;
  const combinedWords = combinedText.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = query.split(/\s+/).filter(Boolean);

  if (tokens.length > 0) {
    let totalTokenScore = 0;
    let matchedAllTokens = true;
    let matchedViaFuzzy = false;

    for (const token of tokens) {
      const tokenCode = normalizeCodeToken(token);
      if (
        (storeCode && tokenCode && storeCode.includes(tokenCode)) ||
        (siteCode && tokenCode && siteCode.includes(tokenCode))
      ) {
        totalTokenScore += 110;
        continue;
      }
      if (normName.includes(token)) {
        totalTokenScore += 95;
        continue;
      }
      if (normClient.includes(token) || normClientCode === tokenCode) {
        totalTokenScore += 80;
        continue;
      }
      if (normSector.includes(token) || normAddress.includes(token) || normVenue.includes(token)) {
        totalTokenScore += 65;
        continue;
      }
      const fuzzy = bestWordFuzzyScore(token, combinedWords);
      if (fuzzy > 0) {
        totalTokenScore += fuzzy;
        matchedViaFuzzy = true;
      } else {
        matchedAllTokens = false;
        break;
      }
    }

    if (matchedAllTokens && totalTokenScore > 0) {
      const avgScore = Math.round(totalTokenScore / tokens.length);
      const bonus = matchedViaFuzzy ? 320 : 600;
      return {
        site,
        client,
        score: bonus + avgScore,
        matchReason: matchedViaFuzzy
          ? 'Coincidencia aproximada'
          : normClient && tokens.some((t) => normClient.includes(t))
          ? `Cliente ${client?.name}`
          : 'Nombre / ubicación',
      };
    }
  }

  // 6. Full-string fuzzy fallback against name words
  if (query.length >= 4) {
    const nameWords = normName.split(/[^a-z0-9]+/).filter(Boolean);
    const fuzzy = bestWordFuzzyScore(queryCode || query, nameWords);
    if (fuzzy >= 55) {
      return {
        site,
        client,
        score: 260 + fuzzy,
        matchReason: 'Sugerencia cercana',
      };
    }
  }

  return null;
}

export function searchSitesSmart(
  sites: SiteLocation[],
  query: string,
  clients: ClientAccount[] = []
): SiteSearchMatch[] {
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const matches: SiteSearchMatch[] = [];

  for (const site of sites) {
    const client = site.clientId ? clientById.get(site.clientId) : undefined;
    const match = scoreSiteMatch(site, query, client);
    if (match) {
      matches.push(match);
    }
  }

  return matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.site.name.localeCompare(b.site.name);
  });
}

export function formatSiteLabel(site: SiteLocation): string {
  const primaryCode = site.storeCode?.trim() || site.code?.trim();
  if (!primaryCode) return site.name;
  const upperName = site.name.toUpperCase();
  if (upperName.includes(primaryCode.toUpperCase())) {
    return `${site.name} (${site.code})`;
  }
  return `[${primaryCode}] ${site.name}`;
}

export function suggestPrimaryCategoryForSite(
  siteId: string,
  assets: SiteAsset[],
  fallback: AssetCategory = 'Cortina Metálica'
): AssetCategory {
  const siteAssets = assets.filter((a) => a.siteId === siteId);
  if (siteAssets.length === 0) return fallback;
  const counts = new Map<AssetCategory, number>();
  for (const a of siteAssets) {
    counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
  }
  let topCategory = fallback;
  let topCount = -1;
  for (const [cat, count] of counts.entries()) {
    if (count > topCount) {
      topCount = count;
      topCategory = cat;
    }
  }
  return topCategory;
}
