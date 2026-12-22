// Typo-tolerant fuzzy & alias search helper shared by frontend and backend
// for matching football clubs, fixtures ("Team A vs Team B"), and leagues.

export interface SearchableMatchLike {
  id: string;
  competitionId: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  date?: string;
  status?: string;
}

const CLUB_AND_LEAGUE_ALIASES: Record<string, string[]> = {
  'man u': ['manchester united'],
  'man utd': ['manchester united'],
  manu: ['manchester united'],
  'man c': ['manchester city'],
  'man city': ['manchester city'],
  mancity: ['manchester city'],
  barca: ['barcelona'],
  fcb: ['barcelona', 'bayern munich'],
  rm: ['real madrid'],
  rma: ['real madrid'],
  atm: ['atletico madrid'],
  atleti: ['atletico madrid'],
  psg: ['paris saint germain'],
  spurs: ['tottenham hotspur'],
  juve: ['juventus'],
  inter: ['internazionale', 'inter milan'],
  milan: ['ac milan'],
  bayern: ['bayern munich'],
  bvb: ['borussia dortmund'],
  dortmund: ['borussia dortmund'],
  wolves: ['wolverhampton wanderers'],
  brighton: ['brighton hove albion'],
  nottm: ['nottingham forest'],
  forest: ['nottingham forest'],
  'newcastle utd': ['newcastle united'],
  'west ham': ['west ham united'],
  'al nasr': ['al nassr'],
  alnasr: ['al nassr'],
  alnasar: ['al nassr'],
  alnassr: ['al nassr'],
  'al hihl': ['al hilal'],
  alhihl: ['al hilal'],
  alhilal: ['al hilal'],
  alittihad: ['al ittihad'],
  alahli: ['al ahli'],
  alshabab: ['al shabab'],
  saudi: ['saudi pro league'],
  'saudi pro': ['saudi pro league'],
  spl: ['saudi pro league'],
  epl: ['english premier league', 'premier league'],
  ucl: ['uefa champions league', 'champions league'],
  uel: ['uefa europa league', 'europa league'],
  uecl: ['uefa conference league', 'europa conference'],
  laliga: ['spanish laliga', 'la liga'],
  'la liga': ['spanish laliga', 'laliga'],
  seriea: ['italian serie a', 'serie a'],
  'serie a': ['italian serie a'],
  bundes: ['german bundesliga', 'bundesliga'],
  ligue1: ['french ligue 1', 'ligue 1'],
  efl: ['english championship', 'english league one', 'english league two', 'efl'],
  mls: ['major league soccer'],
  afcon: ['africa cup of nations'],
  caf: ['caf champions league'],
  afc: ['afc champions league'],
};

const LEAGUE_SLUG_KEYWORDS: { slug: string; keywords: string[] }[] = [
  { slug: 'ksa.1', keywords: ['saudi', 'saudi pro', 'spl', 'al nassr', 'al hilal', 'al ittihad', 'al ahli', 'alnasar', 'alhihl'] },
  { slug: 'eng.1', keywords: ['premier league', 'epl', 'english premier', 'arsenal', 'liverpool', 'manchester', 'chelsea', 'tottenham', 'spurs'] },
  { slug: 'eng.2', keywords: ['championship', 'efl championship', 'leeds', 'burnley', 'sheffield'] },
  { slug: 'eng.fa', keywords: ['fa cup'] },
  { slug: 'eng.league_cup', keywords: ['carabao', 'efl cup', 'league cup'] },
  { slug: 'esp.1', keywords: ['laliga', 'la liga', 'spanish', 'barcelona', 'barca', 'real madrid', 'atletico'] },
  { slug: 'esp.copa_del_rey', keywords: ['copa del rey'] },
  { slug: 'ita.1', keywords: ['serie a', 'italian', 'juventus', 'juve', 'milan', 'inter', 'napoli', 'roma'] },
  { slug: 'ger.1', keywords: ['bundesliga', 'german', 'bayern', 'dortmund', 'bvb', 'leverkusen'] },
  { slug: 'fra.1', keywords: ['ligue 1', 'french', 'psg', 'paris saint', 'marseille', 'lyon'] },
  { slug: 'ned.1', keywords: ['eredivisie', 'dutch', 'ajax', 'psv', 'feyenoord'] },
  { slug: 'por.1', keywords: ['primeira', 'liga portugal', 'benfica', 'porto', 'sporting'] },
  { slug: 'tur.1', keywords: ['super lig', 'turkish', 'galatasaray', 'fenerbahce', 'besiktas'] },
  { slug: 'sco.1', keywords: ['scottish', 'celtic', 'rangers'] },
  { slug: 'bel.1', keywords: ['belgian', 'pro league', 'club brugge', 'anderlecht'] },
  { slug: 'uefa.champions', keywords: ['champions league', 'ucl', 'uefa champions'] },
  { slug: 'uefa.europa', keywords: ['europa league', 'uel'] },
  { slug: 'uefa.europa.conf', keywords: ['conference league', 'uecl'] },
  { slug: 'usa.1', keywords: ['mls', 'inter miami', 'la galaxy', 'lafc'] },
  { slug: 'mex.1', keywords: ['liga mx', 'america', 'chivas', 'monterrey'] },
  { slug: 'bra.1', keywords: ['brasileirao', 'brazil', 'flamengo', 'palmeiras', 'corinthians'] },
  { slug: 'arg.1', keywords: ['argentina', 'boca juniors', 'river plate'] },
  { slug: 'caf.champions', keywords: ['caf champions', 'africa'] },
  { slug: 'afc.champions', keywords: ['afc champions', 'asia'] },
];

export function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`.]/g, '')
    .replace(/[-_/&+]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function compactSearchText(raw: string): string {
  return normalizeSearchText(raw).replace(/\s+/g, '');
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 4) return Math.abs(m - n);

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function fuzzySimilarity(queryNorm: string, targetNorm: string): number {
  if (!queryNorm || !targetNorm) return 0;
  if (targetNorm === queryNorm) return 1.0;
  if (targetNorm.includes(queryNorm)) {
    const ratio = queryNorm.length / targetNorm.length;
    return 0.85 + Math.min(0.14, ratio * 0.14);
  }
  const qComp = queryNorm.replace(/\s+/g, '');
  const tComp = targetNorm.replace(/\s+/g, '');
  if (qComp.length >= 3 && tComp.includes(qComp)) {
    const ratio = qComp.length / tComp.length;
    return 0.82 + Math.min(0.12, ratio * 0.12);
  }

  // Compare full compacted strings for short/joined typos like "alnasar" vs "alnassr"
  const fullDist = levenshteinDistance(qComp, tComp);
  const maxLen = Math.max(qComp.length, tComp.length);
  const fullSim = maxLen > 0 ? 1 - fullDist / maxLen : 0;

  // Token-level best fuzzy matching
  const qTokens = queryNorm.split(' ').filter(Boolean);
  const tTokens = targetNorm.split(' ').filter(Boolean);
  if (qTokens.length === 0 || tTokens.length === 0) return Math.max(0, fullSim);

  let tokenSum = 0;
  let minToken = 1;
  for (const qt of qTokens) {
    let best = 0;
    for (const tt of tTokens) {
      if (tt === qt) {
        best = 1;
        break;
      }
      if (tt.startsWith(qt) && qt.length >= 2) {
        best = Math.max(best, 0.88);
        continue;
      }
      if (tt.includes(qt) && qt.length >= 3) {
        best = Math.max(best, 0.8);
        continue;
      }
      const d = levenshteinDistance(qt, tt);
      const len = Math.max(qt.length, tt.length);
      const maxAllowed = len <= 4 ? 1 : len <= 7 ? 2 : 3;
      if (d <= maxAllowed) {
        best = Math.max(best, 1 - d / len);
      }
    }
    tokenSum += best;
    if (best < minToken) minToken = best;
  }
  const tokenAvg = tokenSum / qTokens.length;
  // For multi-word club names (e.g. "manchester united" vs "manchester city"), don't let full-string edit distance rescue an unmatched distinguishing word.
  if (qTokens.length >= 2 && minToken < 0.45) {
    return tokenAvg * 0.8;
  }
  return Math.max(fullSim, tokenAvg);
}

export function expandQueryAliases(raw: string): string[] {
  const norm = normalizeSearchText(raw);
  const compact = norm.replace(/\s+/g, '');
  const out = new Set<string>();
  if (norm) out.add(norm);

  if (CLUB_AND_LEAGUE_ALIASES[norm]) {
    for (const alias of CLUB_AND_LEAGUE_ALIASES[norm]) out.add(alias);
  }
  if (CLUB_AND_LEAGUE_ALIASES[compact]) {
    for (const alias of CLUB_AND_LEAGUE_ALIASES[compact]) out.add(alias);
  }

  for (const [key, aliases] of Object.entries(CLUB_AND_LEAGUE_ALIASES)) {
    const keyComp = key.replace(/\s+/g, '');
    if (key.length >= 4 && (norm === key || compact === keyComp)) {
      for (const a of aliases) out.add(a);
    } else if (compact.length >= 6 && keyComp.length >= 6 && levenshteinDistance(compact, keyComp) <= 1) {
      for (const a of aliases) out.add(a);
    }
  }
  return Array.from(out);
}

export function splitFixtureQuery(raw: string): [string, string] | null {
  const cleaned = String(raw || '').trim();
  const match = cleaned.split(/\s+(?:vs\.?|v\.?|@|x)\s+|\s+-\s+/i);
  if (match.length === 2 && match[0].trim().length >= 2 && match[1].trim().length >= 2) {
    return [match[0].trim(), match[1].trim()];
  }
  return null;
}

export function suggestLeagueSlugsForQuery(raw: string, maxSlugs = 3): string[] {
  const norm = normalizeSearchText(raw);
  const compact = norm.replace(/\s+/g, '');
  if (norm.length < 2) return [];

  const scored: { slug: string; score: number }[] = [];
  for (const entry of LEAGUE_SLUG_KEYWORDS) {
    let best = 0;
    for (const kw of entry.keywords) {
      const kwNorm = normalizeSearchText(kw);
      const kwComp = kwNorm.replace(/\s+/g, '');
      if (norm.includes(kwNorm) || compact.includes(kwComp)) {
        best = Math.max(best, 0.95);
      } else {
        best = Math.max(best, fuzzySimilarity(kwNorm, norm) * 0.85, fuzzySimilarity(norm, kwNorm) * 0.85);
      }
    }
    if (best >= 0.72) {
      scored.push({ slug: entry.slug, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxSlugs).map((s) => s.slug);
}

function bestVariantScore(variants: string[], targetNorm: string): number {
  let best = 0;
  for (const v of variants) {
    const s = fuzzySimilarity(v, targetNorm);
    if (s > best) best = s;
  }
  return best;
}

export function scoreMatchAgainstQuery(match: SearchableMatchLike, rawQuery: string): number {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return 1;

  const homeNorm = normalizeSearchText(match.homeTeam);
  const awayNorm = normalizeSearchText(match.awayTeam);
  const compNorm = normalizeSearchText(match.competition);
  const fixtureNorm = `${homeNorm} ${awayNorm}`;

  // Fixture "Team A vs Team B" query
  const pair = splitFixtureQuery(rawQuery);
  if (pair) {
    const [aRaw, bRaw] = pair;
    const aVars = expandQueryAliases(aRaw);
    const bVars = expandQueryAliases(bRaw);

    const directScore = (bestVariantScore(aVars, homeNorm) + bestVariantScore(bVars, awayNorm)) / 2;
    const reverseScore = (bestVariantScore(aVars, awayNorm) + bestVariantScore(bVars, homeNorm)) / 2;
    const bestPair = Math.max(directScore, reverseScore);
    const minSide = Math.max(
      Math.min(bestVariantScore(aVars, homeNorm), bestVariantScore(bVars, awayNorm)),
      Math.min(bestVariantScore(aVars, awayNorm), bestVariantScore(bVars, homeNorm))
    );

    if (minSide >= 0.56 && bestPair >= 0.64) {
      return Math.min(1, bestPair * 1.05);
    }
    // Partial fallback if only one side matches strongly (e.g. second club fixture not loaded yet)
    const singleMax = Math.max(
      bestVariantScore(aVars, homeNorm),
      bestVariantScore(aVars, awayNorm),
      bestVariantScore(bVars, homeNorm),
      bestVariantScore(bVars, awayNorm)
    );
    return singleMax >= 0.78 ? singleMax * 0.65 : 0;
  }

  // Single club, partial name, or league search (avoid cross-team token blending like "Newcastle United" + "Manchester City" matching "Manchester United")
  const variants = expandQueryAliases(rawQuery);
  const scoreHome = bestVariantScore(variants, homeNorm);
  const scoreAway = bestVariantScore(variants, awayNorm);
  const scoreComp = bestVariantScore(variants, compNorm);
  const hasDirectSubstringInFixture = variants.some(
    (v) => v.length >= 4 && (fixtureNorm.includes(v) || fixtureNorm.replace(/\s+/g, '').includes(v.replace(/\s+/g, '')))
  );
  const scoreFixture = hasDirectSubstringInFixture ? 0.9 : 0;

  const top = Math.max(scoreHome, scoreAway, scoreComp * 0.96, scoreFixture);
  return top >= 0.58 ? top : 0;
}

export function filterAndRankMatches<T extends SearchableMatchLike>(
  matches: T[],
  rawQuery: string,
  limit = 25
): T[] {
  const qNorm = normalizeSearchText(rawQuery);
  const statusWeight = (status?: string) => {
    if (status === 'LIVE') return 3;
    if (status === 'UPCOMING') return 2;
    if (status === 'FINISHED') return 1;
    return 0;
  };

  if (!qNorm) {
    return [...matches]
      .sort((a, b) => {
        const sw = statusWeight(b.status) - statusWeight(a.status);
        if (sw !== 0) return sw;
        return String(a.date || '').localeCompare(String(b.date || ''));
      })
      .slice(0, limit);
  }

  const scored: { match: T; score: number }[] = [];
  for (const m of matches) {
    const score = scoreMatchAgainstQuery(m, rawQuery);
    if (score >= 0.58) {
      scored.push({ match: m, score });
    }
  }

  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.04) return b.score - a.score;
    const sw = statusWeight(b.match.status) - statusWeight(a.match.status);
    if (sw !== 0) return sw;
    return String(a.match.date || '').localeCompare(String(b.match.date || ''));
  });

  return scored.slice(0, limit).map((s) => s.match);
}
