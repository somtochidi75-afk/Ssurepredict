// Multi-provider Basketball fixture, standings, odds, and box-score fetcher.
// Supports:
//  1. sportapi.ai (when process.env.SPORTAPI_KEY is configured, via X-Api-Key)
//  2. AllSportsAPI (when process.env.ALLSPORTS_API_KEY is configured)
//  3. Live public ESPN Basketball scoreboards & team schedules (always active, zero API key required)
// Bounded timeouts & caching prevent Render HTTP 502s.

import {
  getBasketballRegionLabel,
  type BasketballMatch,
  type BasketballOddsSnapshot,
  type BasketballStandingStats,
} from './basketballEngine.ts';
import type { KeyPlayerAbsence, MatchStatus } from './analyticsEngine.ts';

const DISPLAY_TIMEZONE = 'Africa/Lagos';

export const BASKETBALL_ESPN_LEAGUES: { slug: string; name: string; fetchDates?: boolean }[] = [
  { slug: 'nba', name: 'NBA', fetchDates: true },
  { slug: 'mens-college-basketball', name: "NCAA Men's Basketball", fetchDates: true },
  { slug: 'nba-development', name: 'NBA G League', fetchDates: true },
  { slug: 'wnba', name: 'WNBA', fetchDates: false },
  { slug: 'womens-college-basketball', name: "NCAA Women's Basketball", fetchDates: false },
  { slug: 'nbl', name: 'NBL Australia', fetchDates: false },
  { slug: 'euroleague', name: 'EuroLeague', fetchDates: false },
  { slug: 'fiba', name: 'FIBA International', fetchDates: false },
  { slug: 'mens-olympics-basketball', name: "Olympics Men's Basketball", fetchDates: false },
];

export interface BasketballDatabase {
  matches: BasketballMatch[];
  standingsByLeague: Record<string, Record<string, BasketballStandingStats>>;
  lastSync: string | null;
  activeProviders: string[];
}

function toLagosParts(isoOrDate: string | Date): { date: string; time: string } {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return { date: '', time: 'TBD' };
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: DISPLAY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: DISPLAY_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return { date: dateFmt.format(d), time: timeFmt.format(d) };
}

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string> = {}, timeoutMs = 4200): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SurePredict-Basketball/1.0',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapStatus(stateRaw: string, detailRaw: string): { status: MatchStatus; detail: string; minute: string | null } {
  const st = String(stateRaw || '').toLowerCase();
  const detail = String(detailRaw || '');
  const dLower = detail.toLowerCase();
  if (dLower.includes('postponed') || dLower.includes('ppd')) return { status: 'POSTPONED', detail: 'Postponed', minute: null };
  if (dLower.includes('canceled') || dLower.includes('cancelled')) return { status: 'CANCELLED', detail: 'Cancelled', minute: null };
  if (st === 'in' || dLower.includes('qtr') || dLower.includes('halftime') || dLower.includes('ot')) {
    return { status: 'LIVE', detail: detail || 'Live', minute: detail || 'LIVE' };
  }
  if (st === 'post' || dLower.includes('final')) {
    return { status: 'FINISHED', detail: detail || 'Final', minute: 'FT' };
  }
  return { status: 'UPCOMING', detail: detail || 'Scheduled', minute: null };
}

function parseEspnBasketballOdds(oddsArr: any[], isLive: boolean, timestamp: string): BasketballOddsSnapshot | null {
  if (!Array.isArray(oddsArr) || oddsArr.length === 0) return null;
  const o = oddsArr[0];
  if (!o) return null;
  const provider = String(o?.provider?.name || 'ESPN Odds');
  const spreadNum = typeof o?.spread === 'number' && Number.isFinite(o.spread) ? o.spread : null;
  const overUnderNum = typeof o?.overUnder === 'number' && Number.isFinite(o.overUnder) ? o.overUnder : null;

  const homeMl =
    o?.moneyline?.home?.close?.odds ??
    o?.moneyline?.home?.open?.odds ??
    o?.homeTeamOdds?.moneyLine ??
    null;
  const awayMl =
    o?.moneyline?.away?.close?.odds ??
    o?.moneyline?.away?.open?.odds ??
    o?.awayTeamOdds?.moneyLine ??
    null;

  const spHomeOdds =
    o?.pointSpread?.home?.close?.odds ?? o?.homeTeamOdds?.spreadOdds ?? null;
  const spAwayOdds =
    o?.pointSpread?.away?.close?.odds ?? o?.awayTeamOdds?.spreadOdds ?? null;
  const overOdds = o?.total?.over?.close?.odds ?? o?.overOdds ?? null;
  const underOdds = o?.total?.under?.close?.odds ?? o?.underOdds ?? null;

  if (spreadNum === null && overUnderNum === null && homeMl === null && awayMl === null) {
    return null;
  }

  return {
    provider,
    updatedAt: timestamp,
    isLive,
    spreadLine: spreadNum,
    overUnderLine: overUnderNum,
    homeMoneyline: homeMl,
    awayMoneyline: awayMl,
    spreadHomeOdds: spHomeOdds,
    spreadAwayOdds: spAwayOdds,
    overOdds,
    underOdds,
  };
}

function parseEspnBasketballEvent(
  event: any,
  slug: string,
  leagueName: string,
  leagueLogo: string | null,
  timestamp: string
): BasketballMatch | null {
  const comp = event?.competitions?.[0];
  const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
  if (competitors.length < 2) return null;

  const home = competitors.find((c: any) => c?.homeAway === 'home') || competitors[0];
  const away = competitors.find((c: any) => c?.homeAway === 'away') || competitors[1];
  const homeTeam = String(home?.team?.displayName || home?.team?.name || '').trim();
  const awayTeam = String(away?.team?.displayName || away?.team?.name || '').trim();
  if (!homeTeam || !awayTeam) return null;

  const mapped = mapStatus(event?.status?.type?.state || '', event?.status?.type?.shortDetail || event?.status?.type?.detail || '');
  const isoStr = String(event?.date || '');
  const lagos = toLagosParts(isoStr);
  if (!lagos.date) return null;

  const hasScore = mapped.status === 'LIVE' || mapped.status === 'FINISHED';
  const homeScore = hasScore && home?.score !== undefined && home?.score !== '' ? Number(home.score) : null;
  const awayScore = hasScore && away?.score !== undefined && away?.score !== '' ? Number(away.score) : null;

  const getRec = (c: any): string | null => {
    const recs = Array.isArray(c?.records) ? c.records : [];
    const total = recs.find((r: any) => r?.name === 'overall' || r?.type === 'total') || recs[0];
    return total?.summary ? String(total.summary) : null;
  };

  return {
    id: `espn-bball-${event.id}`,
    sport: 'basketball',
    competitionId: slug,
    competition: leagueName,
    region: getBasketballRegionLabel(slug, leagueName),
    competitionLogo: leagueLogo,
    date: lagos.date,
    kickoff: lagos.time,
    timezone: 'WAT (Africa/Lagos)',
    isoTimestamp: isoStr || null,
    homeTeam,
    awayTeam,
    homeLogo: home?.team?.logo || home?.team?.logos?.[0]?.href || null,
    awayLogo: away?.team?.logo || away?.team?.logos?.[0]?.href || null,
    homeScore: Number.isFinite(homeScore) ? homeScore : null,
    awayScore: Number.isFinite(awayScore) ? awayScore : null,
    status: mapped.status,
    statusDetail: mapped.detail,
    minute: mapped.minute,
    homeRecord: getRec(home),
    awayRecord: getRec(away),
    rawOdds: parseEspnBasketballOdds(comp?.odds || [], mapped.status === 'LIVE', timestamp),
    sourceProvider: 'ESPN',
    lastUpdated: timestamp,
  };
}

async function fetchEspnBasketballScoreboard(
  slug: string,
  fallbackName: string,
  dateYYYYMMDD?: string
): Promise<BasketballMatch[]> {
  const qs = new URLSearchParams({ limit: '60' });
  if (dateYYYYMMDD) qs.set('dates', dateYYYYMMDD);
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/${encodeURIComponent(slug)}/scoreboard?${qs.toString()}`;
  const json = await fetchJsonWithTimeout(url, {}, 4000);
  if (!json) return [];
  const leagueObj = json?.leagues?.[0];
  const leagueName = String(leagueObj?.shortName || leagueObj?.name || fallbackName);
  const leagueLogo = leagueObj?.logos?.[0]?.href || null;
  const events = Array.isArray(json?.events) ? json.events : [];
  const ts = new Date().toISOString();
  const out: BasketballMatch[] = [];
  for (const ev of events) {
    const m = parseEspnBasketballEvent(ev, slug, leagueName, leagueLogo, ts);
    if (m) out.push(m);
  }
  return out;
}

// Optional sportapi.ai integration (activated automatically when SPORTAPI_KEY is set in env)
async function fetchSportApiBasketball(dates: string[]): Promise<BasketballMatch[]> {
  const apiKey = process.env.SPORTAPI_KEY?.trim();
  if (!apiKey) return [];
  const out: BasketballMatch[] = [];
  const ts = new Date().toISOString();
  const headers = { 'X-Api-Key': apiKey };

  // Fetch today/tomorrow date boards + live games from sportapi.ai basketball endpoints
  const endpoints = [
    ...dates.slice(0, 3).map((d) => `https://sportapi.ai/api/v1/basketball/fixtures/date/${encodeURIComponent(d)}`),
    'https://sportapi.ai/api/v1/basketball/fixtures/live',
  ];

  const payloads = await Promise.all(endpoints.map((u) => fetchJsonWithTimeout(u, headers, 3800)));
  for (const data of payloads) {
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.response) ? data.response : Array.isArray(data?.events) ? data.events : [];
    for (const item of list) {
      const id = item?.id ?? item?.fixtureId;
      const homeTeam = String(item?.homeTeam?.name || item?.teams?.home?.name || '').trim();
      const awayTeam = String(item?.awayTeam?.name || item?.teams?.away?.name || '').trim();
      if (!id || !homeTeam || !awayTeam) continue;
      const leagueName = String(item?.league?.name || item?.tournament?.name || 'Basketball');
      const leagueSlug = String(item?.league?.slug || item?.league?.id || 'sportapi-bball').toLowerCase();
      const isoStr = String(item?.startTime || item?.date || '');
      const lagos = toLagosParts(isoStr || new Date());
      const stRaw = String(item?.status?.type || item?.status || '').toLowerCase();
      const mapped = mapStatus(
        stRaw.includes('live') || stRaw.includes('in') ? 'in' : stRaw.includes('fin') || stRaw.includes('ft') ? 'post' : 'pre',
        String(item?.status?.description || item?.status || '')
      );
      const hScore = item?.scores?.home?.total ?? item?.homeScore ?? null;
      const aScore = item?.scores?.away?.total ?? item?.awayScore ?? null;
      out.push({
        id: `sportapi-bball-${id}`,
        sport: 'basketball',
        competitionId: leagueSlug,
        competition: leagueName,
        region: getBasketballRegionLabel(leagueSlug, leagueName),
        competitionLogo: item?.league?.logo || null,
        date: lagos.date,
        kickoff: lagos.time,
        timezone: 'WAT (Africa/Lagos)',
        isoTimestamp: isoStr || null,
        homeTeam,
        awayTeam,
        homeLogo: item?.homeTeam?.logo || item?.teams?.home?.logo || null,
        awayLogo: item?.awayTeam?.logo || item?.teams?.away?.logo || null,
        homeScore: typeof hScore === 'number' ? hScore : null,
        awayScore: typeof aScore === 'number' ? aScore : null,
        status: mapped.status,
        statusDetail: mapped.detail,
        minute: mapped.minute,
        homeRecord: item?.homeTeam?.record || null,
        awayRecord: item?.awayTeam?.record || null,
        rawOdds: null,
        sourceProvider: 'sportapi.ai',
        lastUpdated: ts,
      });
    }
  }
  return out;
}

// Optional AllSportsAPI integration (activated automatically when ALLSPORTS_API_KEY is set in env)
async function fetchAllSportsBasketball(fromDate: string, toDate: string): Promise<BasketballMatch[]> {
  const apiKey = process.env.ALLSPORTS_API_KEY?.trim();
  if (!apiKey) return [];
  const url = `https://apiv2.allsportsapi.com/basketball/?met=Fixtures&APIkey=${encodeURIComponent(apiKey)}&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;
  const liveUrl = `https://apiv2.allsportsapi.com/basketball/?met=Livescore&APIkey=${encodeURIComponent(apiKey)}`;
  const ts = new Date().toISOString();

  const [fixturesJson, liveJson] = await Promise.all([
    fetchJsonWithTimeout(url, {}, 3800),
    fetchJsonWithTimeout(liveUrl, {}, 3800),
  ]);

  const rows = [
    ...(Array.isArray(liveJson?.result) ? liveJson.result : []),
    ...(Array.isArray(fixturesJson?.result) ? fixturesJson.result : []),
  ];

  const out: BasketballMatch[] = [];
  for (const r of rows) {
    const id = r?.event_key;
    const homeTeam = String(r?.event_home_team || '').trim();
    const awayTeam = String(r?.event_away_team || '').trim();
    if (!id || !homeTeam || !awayTeam) continue;
    const leagueName = String(r?.league_name || 'Basketball');
    const leagueSlug = String(r?.league_key || leagueName).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateStr = String(r?.event_date || fromDate);
    const timeStr = String(r?.event_time || 'TBD');
    const isoCandidate = `${dateStr}T${/^\d{2}:\d{2}/.test(timeStr) ? timeStr.slice(0, 5) : '00:00'}:00Z`;
    const lagos = toLagosParts(isoCandidate);
    const stRaw = String(r?.event_status || '').toLowerCase();
    const isLive = String(r?.event_live || '0') === '1';
    const mapped = mapStatus(isLive ? 'in' : stRaw.includes('fin') ? 'post' : 'pre', String(r?.event_status || ''));

    let hScore: number | null = null;
    let aScore: number | null = null;
    const finalRes = String(r?.event_final_result || '');
    const m = finalRes.match(/(\d+)\s*-\s*(\d+)/);
    if (m) {
      hScore = Number(m[1]);
      aScore = Number(m[2]);
    }

    out.push({
      id: `allsports-bball-${id}`,
      sport: 'basketball',
      competitionId: leagueSlug,
      competition: leagueName,
      region: getBasketballRegionLabel(leagueSlug, leagueName),
      competitionLogo: r?.league_logo || null,
      date: lagos.date || dateStr,
      kickoff: lagos.time || timeStr,
      timezone: 'WAT (Africa/Lagos)',
      isoTimestamp: isoCandidate,
      homeTeam,
      awayTeam,
      homeLogo: r?.home_team_logo || null,
      awayLogo: r?.away_team_logo || null,
      homeScore: hScore,
      awayScore: aScore,
      status: mapped.status,
      statusDetail: mapped.detail,
      minute: mapped.minute,
      homeRecord: null,
      awayRecord: null,
      rawOdds: null,
      sourceProvider: 'AllSportsAPI',
      lastUpdated: ts,
    });
  }
  return out;
}

export async function syncBasketballMatches(lagosToday: string): Promise<{
  matches: BasketballMatch[];
  activeProviders: string[];
}> {
  const dateOffsets = [-1, 0, 1, 2, 3, 4, 5, 6];
  const dateStrings = dateOffsets.map((o) => addDays(lagosToday, o));
  const yyyymmddList = dateStrings.slice(1, 7).map((d) => d.replace(/-/g, '')); // today through +5 days

  const activeProviders: string[] = [];
  const tasks: Promise<BasketballMatch[]>[] = [];

  // 1. Optional sportapi.ai (X-Api-Key)
  if (process.env.SPORTAPI_KEY?.trim()) {
    activeProviders.push('sportapi.ai');
    tasks.push(fetchSportApiBasketball(dateStrings.slice(1, 4)));
  }

  // 2. Optional AllSportsAPI
  if (process.env.ALLSPORTS_API_KEY?.trim()) {
    activeProviders.push('AllSportsAPI');
    tasks.push(fetchAllSportsBasketball(dateStrings[0], dateStrings[dateStrings.length - 1]));
  }

  // 3. Always-on live ESPN public basketball feeds (NBA, WNBA, G League, NCAA D1, NBL, EuroLeague, FIBA)
  activeProviders.push('ESPN');
  for (const league of BASKETBALL_ESPN_LEAGUES) {
    tasks.push(fetchEspnBasketballScoreboard(league.slug, league.name));
    if (league.fetchDates) {
      for (const d of yyyymmddList) {
        tasks.push(fetchEspnBasketballScoreboard(league.slug, league.name, d));
      }
    }
  }

  const results = await Promise.all(tasks);
  const byId = new Map<string, BasketballMatch>();
  for (const list of results) {
    for (const m of list) {
      const existing = byId.get(m.id);
      if (!existing) {
        byId.set(m.id, m);
      } else {
        // Keep richer odds/record record
        byId.set(m.id, {
          ...existing,
          ...m,
          rawOdds: m.rawOdds || existing.rawOdds || null,
          homeRecord: m.homeRecord || existing.homeRecord || null,
          awayRecord: m.awayRecord || existing.awayRecord || null,
        });
      }
    }
  }

  const matches = Array.from(byId.values()).sort((a, b) => {
    const sw = (s: MatchStatus) => (s === 'LIVE' ? 0 : s === 'UPCOMING' ? 1 : 2);
    const diff = sw(a.status) - sw(b.status);
    if (diff !== 0) return diff;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.kickoff.localeCompare(b.kickoff);
  });

  return { matches, activeProviders };
}

export async function enrichEspnBasketballMatchSummary(match: BasketballMatch): Promise<BasketballMatch> {
  if (!match.id.startsWith('espn-bball-')) return match;
  const eventId = match.id.replace(/^espn-bball-/, '');
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/${encodeURIComponent(match.competitionId)}/summary?event=${encodeURIComponent(eventId)}`;
  const json = await fetchJsonWithTimeout(url, {}, 2600);
  if (!json) return match;

  const ts = new Date().toISOString();
  const nextAbsences: KeyPlayerAbsence[] = [];
  try {
    const injGroups = Array.isArray(json?.injuries) ? json.injuries : [];
    for (const grp of injGroups) {
      const teamName = String(grp?.team?.displayName || '').toLowerCase();
      const side: 'home' | 'away' = teamName.includes(match.homeTeam.toLowerCase().split(' ').pop() || '___')
        ? 'home'
        : 'away';
      const list = Array.isArray(grp?.injuries) ? grp.injuries : [];
      for (const inj of list) {
        const statusRaw = String(inj?.status || '');
        const sLower = statusRaw.toLowerCase();
        if (!sLower.includes('out') && !sLower.includes('suspend') && !sLower.includes('doubtful')) continue;
        const playerName = String(inj?.athlete?.displayName || inj?.athlete?.shortName || '').trim();
        if (!playerName) continue;
        const pos = inj?.athlete?.position?.abbreviation ? String(inj.athlete.position.abbreviation) : null;
        nextAbsences.push({
          teamSide: side,
          teamName: side === 'home' ? match.homeTeam : match.awayTeam,
          playerName,
          position: pos,
          role: sLower.includes('out') ? 'top_scorer' : 'midfielder',
          reason: sLower.includes('suspend') ? 'suspension' : 'injury',
          statusText: statusRaw || 'Out',
          source: 'injuries',
        });
      }
    }
  } catch {
    // gracefully ignore injury shape variations
  }

  const pickcenterOdds = parseEspnBasketballOdds(json?.pickcenter || json?.odds || [], match.status === 'LIVE', ts);
  return {
    ...match,
    rawOdds: match.rawOdds || pickcenterOdds || null,
    keyPlayerAbsences: nextAbsences.length > 0 ? nextAbsences.slice(0, 8) : match.keyPlayerAbsences,
  };
}
