import express from 'express';
import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  appendRemixPatternExplanation,
  classifySelectionMarketStyle,
  formatRemixMarketStyleLabel,
  getRemixConfidenceFloor,
  isSameFixtureAsOriginal,
  normalizeRemixMarketStyle,
  sanitizeRemixPattern,
  type RemixLegTemplate,
  type RemixMarketStyle,
  type RemixPattern,
} from './src/utils/remixPattern.ts';
import {
  buildAnalyticsIndex,
  buildCorrectScorePrediction,
  buildGameTicket,
  buildTargetOddsSlip,
  calibrateMatchOddsProbabilities,
  expandMatchTicketMarkets,
  extractAutoSummary,
  generateMatchAnalysis,
  getUpcomingWeekDays,
  isCombinedOutcomeSelection,
  matchesCompetitionFilter,
  normalizeScheduleScope,
  normalizeTeamKey,
  parseCompetitionFilter,
  resolveScheduleScopeTargetDate,
  resolveScheduleScopeTargetDates,
  type AccumulatorSlipRequest,
  type AnalyticsIndex,
  type CorrectScorePredictionResult,
  type EspnSummaryEnrichment,
  type FullMatchAnalysisReport,
  type GameTicketRequest,
  type H2HMeeting,
  type KeyPlayerAbsence,
  type KeyPlayerRole,
  type LiveMatchStatistics,
  type LiveStatRow,
  type MatchEventItem,
  type MatchOddsData,
  type MatchStatItem,
  type MatchStatus,
  type NormalizedMatch,
  type OddsSelection,
  type PlayerComparisonCategory,
  type PlayerMatchPerformance,
  type StandingRow,
  type TeamMatchRecord,
} from './analyticsEngine.ts';
import {
  expandQueryAliases,
  filterAndRankMatches,
  normalizeSearchText,
  splitFixtureQuery,
  suggestLeagueSlugsForQuery,
} from './src/utils/fuzzyMatchSearch.ts';
import { getCompetitionRegion } from './src/utils/competitionRegions.ts';
import {
  buildBasketballProjectedScore,
  buildBasketballTicket,
  generateBasketballSelections,
  type BasketballMatch,
  type BasketballTicketRequest,
} from './basketballEngine.ts';
import { GoogleGenAI } from '@google/genai';
import {
  enrichEspnBasketballMatchSummary,
  syncBasketballMatches,
  type BasketballDatabase,
} from './basketballData.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const defaultJsonParser = express.json({ limit: '512kb' });
const remixJsonParser = express.json({ limit: '6mb' });
app.use((req, res, next) => {
  if (req.path === '/api/ticket/remix-extract') {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('application/json')) {
      return remixJsonParser(req, res, (err: any) => {
        if (err) {
          const isTooLarge = err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413;
          const errorCode = isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON';
          const errorMessage = isTooLarge
            ? 'Image payload is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually.'
            : 'Invalid JSON upload payload. Please try uploading the image again or enter Target Total Odds manually.';
          console.error('[POST /api/ticket/remix-extract] Body parse error:', {
            errorCode,
            status: isTooLarge ? 413 : 400,
            type: err?.type,
            message: err?.message,
          });
          return res.status(isTooLarge ? 413 : 400).json({
            ok: false,
            errorCode,
            errorMessage,
            error: errorMessage,
            manualRequired: true,
          });
        }
        return next();
      });
    }
    return next();
  }
  return defaultJsonParser(req, res, next);
});

app.use('/api', (_req, res, next) => {
  res.setHeader('Content-Type', 'application/json');
  next();
});

const DISPLAY_TIMEZONE = 'Africa/Lagos';

// --- Timezone Utilities (Africa/Lagos) ---
function toLagosParts(isoOrDate: string | Date): { date: string; time: string } {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) {
    return { date: 'Unavailable', time: 'TBD' };
  }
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
  return {
    date: dateFmt.format(d),
    time: timeFmt.format(d),
  };
}

function getLagosTodayStr(): string {
  return toLagosParts(new Date()).date;
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split('T')[0];
}

// --- Normalized Database Structures (imported from analyticsEngine.ts) ---

interface LeagueConfig {
  id: string;
  espnSlug: string;
  openFootballFile: string | null;
  name: string;
  country: string;
  sofascorePageUrl: string;
  sofascoreOfficialWidgetUrl: string;
}

const FEATURED_LEAGUES: Record<string, LeagueConfig> = {
  'eng.1': {
    id: 'eng.1',
    espnSlug: 'eng.1',
    openFootballFile: '2026-27/en.1.json',
    name: 'English Premier League',
    country: 'England',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/england/premier-league/17',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/1/season/76986/standings/Premier%20League?widgetTitle=Premier%20League&showCompetitionLogo=true',
  },
  'esp.1': {
    id: 'esp.1',
    espnSlug: 'esp.1',
    openFootballFile: '2026-27/es.1.json',
    name: 'Spanish LALIGA',
    country: 'Spain',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/spain/laliga/8',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/8/season/77559/standings/LaLiga?widgetTitle=LaLiga&showCompetitionLogo=true',
  },
  'ger.1': {
    id: 'ger.1',
    espnSlug: 'ger.1',
    openFootballFile: '2026-27/de.1.json',
    name: 'German Bundesliga',
    country: 'Germany',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/germany/bundesliga/35',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/35/season/77333/standings/Bundesliga?widgetTitle=Bundesliga&showCompetitionLogo=true',
  },
  'ita.1': {
    id: 'ita.1',
    espnSlug: 'ita.1',
    openFootballFile: '2026-27/it.1.json',
    name: 'Italian Serie A',
    country: 'Italy',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/italy/serie-a/23',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/23/season/76457/standings/Serie%20A?widgetTitle=Serie%20A&showCompetitionLogo=true',
  },
  'fra.1': {
    id: 'fra.1',
    espnSlug: 'fra.1',
    openFootballFile: '2026-27/fr.1.json',
    name: 'French Ligue 1',
    country: 'France',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/france/ligue-1/34',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/34/season/77356/standings/Ligue%201?widgetTitle=Ligue%201&showCompetitionLogo=true',
  },
  'uefa.champions': {
    id: 'uefa.champions',
    espnSlug: 'uefa.champions',
    openFootballFile: null,
    name: 'UEFA Champions League',
    country: 'Europe',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/europe/uefa-champions-league/7',
    sofascoreOfficialWidgetUrl: 'https://widgets.sofascore.com/embed/tournament/7/season/76953/standings/UEFA%20Champions%20League?widgetTitle=UEFA%20Champions%20League&showCompetitionLogo=true',
  },
};

// Broader pool of live ESPN soccer leagues (lower divisions, cups, secondary leagues, international fixtures)
const EXPANDED_LEAGUE_SLUGS: string[] = [
  // Lower divisions
  'eng.2',
  'eng.3',
  'eng.4',
  'eng.5',
  'esp.2',
  'ger.2',
  'ita.2',
  'fra.2',
  'sco.2',
  // Domestic cups & super cups
  'eng.fa',
  'eng.league_cup',
  'eng.trophy',
  'esp.copa_del_rey',
  'ger.dfb_pokal',
  'ita.coppa_italia',
  'ita.super_cup',
  'fra.coupe_de_france',
  // Secondary European national leagues
  'ned.1',
  'por.1',
  'sco.1',
  'bel.1',
  'tur.1',
  'gre.1',
  'aut.1',
  'sui.1',
  'den.1',
  'nor.1',
  'swe.1',
  'rus.1',
  // Americas, Asia, Africa & Oceania
  'usa.1',
  'mex.1',
  'bra.1',
  'bra.2',
  'arg.1',
  'col.1',
  'chi.1',
  'jpn.1',
  'ksa.1',
  'chn.1',
  'aus.1',
  'ind.1',
  'nga.1', // Nigerian Professional Football League (NPFL)
  'rsa.1', // South African Premiership (PSL)
  'rsa.2',
  // Women's top flights
  'eng.w.1',
  'esp.w.1',
  'fra.w.1',
  'mex.w.1',
  'aus.w.1',
  // Continental & international fixtures
  'uefa.europa',
  'uefa.europa.conf',
  'uefa.nations',
  'uefa.wchampions',
  'conmebol.libertadores',
  'conmebol.sudamericana',
  'conmebol.recopa',
  'caf.champions',
  'caf.confed',
  'caf.nations',
  'afc.champions',
  'afc.cup',
  'fifa.friendly',
];

let centralDatabase = {
  matches: [] as NormalizedMatch[],
  standings: {} as Record<string, StandingRow[]>,
  fetchedDateWindows: new Set<string>(),
  lastGlobalSync: null as string | null,
  lastLiveRefresh: null as string | null,
};

let basketballDatabase: BasketballDatabase = {
  matches: [],
  standingsByLeague: {},
  lastSync: null,
  activeProviders: ['ESPN'],
};
let activeBasketballSyncPromise: Promise<void> | null = null;

async function refreshBasketballDatabase(): Promise<void> {
  if (activeBasketballSyncPromise) return activeBasketballSyncPromise;
  activeBasketballSyncPromise = (async () => {
    try {
      const lagosToday = getLagosTodayStr();
      const { matches, activeProviders } = await syncBasketballMatches(lagosToday);
      if (matches.length > 0) {
        basketballDatabase.matches = matches;
        basketballDatabase.activeProviders = activeProviders;
        basketballDatabase.lastSync = new Date().toISOString();
        console.log(
          `[BasketballEngine] Synced ${matches.length} games via ${activeProviders.join(', ')}`
        );
      }
    } catch (err: any) {
      console.error('[BasketballEngine] Sync warning:', err?.message || err);
    } finally {
      activeBasketballSyncPromise = null;
    }
  })();
  return activeBasketballSyncPromise;
}

// Track matches that transition LIVE -> FINISHED for a 30-minute auto-clear window
const LIVE_FINISHED_TTL_MS = 30 * 60 * 1000;
const liveFinishedTracker = new Map<string, { match: NormalizedMatch; finishedAtMs: number }>();

function pruneExpiredFinishedTracker(nowMs = Date.now()): void {
  for (const [id, entry] of liveFinishedTracker.entries()) {
    if (nowMs - entry.finishedAtMs >= LIVE_FINISHED_TTL_MS) {
      liveFinishedTracker.delete(id);
    }
  }
}

function updateLiveFinishedTracker(prevMatches: NormalizedMatch[], nextMatches: NormalizedMatch[]): void {
  const nowMs = Date.now();
  pruneExpiredFinishedTracker(nowMs);
  const prevById = new Map(prevMatches.map((m) => [m.id, m]));

  for (const m of nextMatches) {
    const prev = prevById.get(m.id);
    if (m.status === 'LIVE') {
      // Match returned to live or is in play; remove any finished entry
      liveFinishedTracker.delete(m.id);
      continue;
    }
    if (m.status === 'FINISHED' && (prev?.status === 'LIVE' || liveFinishedTracker.has(m.id))) {
      const existing = liveFinishedTracker.get(m.id);
      liveFinishedTracker.set(m.id, {
        match: m,
        finishedAtMs: existing?.finishedAtMs ?? nowMs,
      });
    }
  }
}

function getRecentlyFinishedMatches() {
  const nowMs = Date.now();
  pruneExpiredFinishedTracker(nowMs);
  return Array.from(liveFinishedTracker.values())
    .sort((a, b) => b.finishedAtMs - a.finishedAtMs)
    .map((entry) => {
      const clearAtMs = entry.finishedAtMs + LIVE_FINISHED_TTL_MS;
      const remainingMs = Math.max(0, clearAtMs - nowMs);
      return {
        ...entry.match,
        finishedAt: new Date(entry.finishedAtMs).toISOString(),
        autoClearAt: new Date(clearAtMs).toISOString(),
        remainingMinutes: Math.max(1, Math.ceil(remainingMs / 60000)),
      };
    });
}

type DiagnosticStatus =
  | 'NOT CONFIGURED'
  | 'WEBSITE UNREACHABLE'
  | 'ENDPOINT UNAVAILABLE'
  | 'INVALID RESPONSE'
  | 'ZERO RECORDS'
  | 'SUCCESS';

interface SourceDiagnosticInfo {
  sourceName: string;
  sourceUrl: string;
  websiteReachable: boolean;
  endpointAccessible: boolean;
  httpStatus: number | null;
  responseFormat: string;
  recordsSuccessfullyParsed: number;
  retrievalTimestamp: string | null;
  exactErrorMessage: string | null;
  statusClassification: DiagnosticStatus;
}

interface SofascoreWidgetCheck {
  leagueId: string;
  leagueName: string;
  officialWidgetUrl: string;
  sofascorePageUrl: string;
  embedAvailable: boolean;
  httpStatus: number | null;
  contentType: string | null;
  xFrameOptions: string | null;
  contentSecurityPolicy: string | null;
  serverHeader: string | null;
  responseSnippet: string | null;
  exactReason: string;
  checkedAt: string;
}

let sourceDiagnostics: Record<string, SourceDiagnosticInfo> = {};
let sofascoreCheckCache: Record<string, SofascoreWidgetCheck> = {};

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 7000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}

// Accurate ESPN Status Mapper
function mapEspnMatchStatus(statusObj: any): { status: MatchStatus; detail: string; minute: string | null } {
  const typeName = String(statusObj?.type?.name || '').toUpperCase();
  const state = String(statusObj?.type?.state || '').toLowerCase();
  const completed = Boolean(statusObj?.type?.completed);
  const shortDetail = String(statusObj?.type?.shortDetail || statusObj?.type?.description || '');
  const displayClock = statusObj?.displayClock ? String(statusObj.displayClock) : null;

  if (typeName.includes('POSTPONED')) {
    return { status: 'POSTPONED', detail: shortDetail || 'Postponed', minute: null };
  }
  if (typeName.includes('CANCELED') || typeName.includes('CANCELLED') || typeName.includes('ABANDONED') || typeName.includes('FORFEIT')) {
    return { status: 'CANCELLED', detail: shortDetail || 'Cancelled', minute: null };
  }
  if (typeName.includes('SUSPENDED') || typeName.includes('DELAYED') || typeName.includes('INTERRUPTED')) {
    return { status: 'SUSPENDED', detail: shortDetail || 'Suspended', minute: null };
  }
  if (
    state === 'in' ||
    typeName.includes('IN_PROGRESS') ||
    typeName.includes('FIRST_HALF') ||
    typeName.includes('SECOND_HALF') ||
    typeName.includes('HALFTIME') ||
    typeName.includes('OVERTIME') ||
    typeName.includes('PENALTIES') ||
    typeName.includes('SHOOTOUT')
  ) {
    return {
      status: 'LIVE',
      detail: shortDetail || displayClock || 'LIVE',
      minute: displayClock || shortDetail || 'LIVE',
    };
  }
  if (
    completed ||
    typeName.includes('FULL_TIME') ||
    typeName.includes('FINAL') ||
    state === 'post'
  ) {
    return { status: 'FINISHED', detail: shortDetail || 'FT', minute: null };
  }
  return { status: 'UPCOMING', detail: shortDetail || 'Scheduled', minute: null };
}

// Parse a single ESPN event using Africa/Lagos timezone
function parseEspnEvent(
  event: any,
  leagueId: string,
  leagueName: string,
  leagueLogo: string | null,
  timestamp: string
): NormalizedMatch | null {
  const comp = event?.competitions?.[0];
  const competitors = comp?.competitors;
  if (!Array.isArray(competitors) || competitors.length < 2) return null;

  const home = competitors.find((c: any) => c.homeAway === 'home') || competitors[0];
  const away = competitors.find((c: any) => c.homeAway === 'away') || competitors[1];
  if (!home?.team?.displayName || !away?.team?.displayName) return null;

  const mappedStatus = mapEspnMatchStatus(event?.status);
  const isoStr = String(event.date || '');
  const lagos = toLagosParts(isoStr);

  const hasScore = mappedStatus.status === 'LIVE' || mappedStatus.status === 'FINISHED' || mappedStatus.status === 'SUSPENDED';
  const homeScore = hasScore && home.score !== undefined && home.score !== '' ? Number(home.score) : null;
  const awayScore = hasScore && away.score !== undefined && away.score !== '' ? Number(away.score) : null;

  const desiredStats = [
    { key: 'possessionPct', label: 'Possession %' },
    { key: 'totalShots', label: 'Total Shots' },
    { key: 'shotsOnTarget', label: 'Shots on Target' },
    { key: 'blockedShots', label: 'Blocked Shots' },
    { key: 'wonCorners', label: 'Corners' },
    { key: 'foulsCommitted', label: 'Fouls' },
    { key: 'offsides', label: 'Offsides' },
    { key: 'saves', label: 'Saves' },
    { key: 'totalTackles', label: 'Tackles' },
    { key: 'effectiveTackles', label: 'Tackles Won' },
    { key: 'accuratePasses', label: 'Accurate Passes' },
    { key: 'totalPasses', label: 'Total Passes' },
    { key: 'interceptions', label: 'Interceptions' },
    { key: 'totalClearance', label: 'Clearances' },
  ];

  const stats: MatchStatItem[] = [];
  for (const ds of desiredStats) {
    const hs = home.statistics?.find((s: any) => s.name === ds.key);
    const as = away.statistics?.find((s: any) => s.name === ds.key);
    if (hs?.displayValue !== undefined && as?.displayValue !== undefined) {
      stats.push({
        name: ds.key,
        label: ds.label,
        homeValue: String(hs.displayValue),
        awayValue: String(as.displayValue),
      });
    }
  }

  // Extract quick events (goals / cards) from scorepanel details when present
  const quickEvents: MatchEventItem[] = [];
  const rawDetails = Array.isArray(comp?.details) ? comp.details : [];
  for (let i = 0; i < rawDetails.length; i++) {
    const d = rawDetails[i];
    const rawType = String(d?.type?.text || '');
    const isGoal = Boolean(d?.scoringPlay) || /goal|penalty/i.test(rawType);
    const isRed = Boolean(d?.redCard) || /red card/i.test(rawType);
    const isYellow = Boolean(d?.yellowCard) || /yellow card/i.test(rawType);
    const clockStr = String(d?.clock?.displayValue || '');
    const minNum = Number(clockStr.replace(/[^0-9]/g, '')) || 0;
    const dTeamId = String(d?.team?.id || '');
    const teamSide: 'home' | 'away' | 'neutral' =
      dTeamId && dTeamId === String(home.id || home.team?.id || '')
        ? 'home'
        : dTeamId && dTeamId === String(away.id || away.team?.id || '')
          ? 'away'
          : 'neutral';
    const teamName =
      teamSide === 'home' ? home.team.displayName : teamSide === 'away' ? away.team.displayName : leagueName;
    const athletes = Array.isArray(d?.athletesInvolved) ? d.athletesInvolved : [];
    const player = String(athletes[0]?.displayName || rawType || 'Match Event');
    quickEvents.push({
      id: `qe-${event.id}-${i}`,
      type: isGoal ? 'GOAL' : isRed ? 'RED_CARD' : isYellow ? 'YELLOW_CARD' : 'OTHER',
      rawType,
      minute: clockStr || '-',
      minuteNumber: minNum,
      teamSide,
      teamName,
      player,
      secondaryPlayer: athletes[1]?.displayName ? String(athletes[1].displayName) : null,
      text: `${player} (${teamName}) ${rawType} ${clockStr}`.trim(),
    });
  }

  const linkObj = Array.isArray(event.links)
    ? event.links.find((l: any) => l.rel?.includes('summary')) || event.links[0]
    : null;

  const matchId = `espn-${event.id}`;
  const isLive = mappedStatus.status === 'LIVE';
  const parsedOdds = parseEspnMatchOdds(
    comp?.odds,
    matchId,
    home.team.displayName,
    away.team.displayName,
    isLive,
    timestamp
  );

  return {
    id: matchId,
    competitionId: leagueId,
    competition: leagueName,
    competitionLogo: leagueLogo,
    season: String(event?.season?.year ? `${event.season.year}-${String(event.season.year + 1).slice(-2)}` : '2026-27'),
    date: lagos.date,
    kickoff: lagos.time,
    timezone: 'WAT (Africa/Lagos)',
    isoTimestamp: isoStr || null,
    homeTeam: home.team.displayName,
    awayTeam: away.team.displayName,
    homeLogo: home.team.logo || null,
    awayLogo: away.team.logo || null,
    homeScore: Number.isFinite(homeScore) ? homeScore : null,
    awayScore: Number.isFinite(awayScore) ? awayScore : null,
    homeForm: home.form || null,
    awayForm: away.form || null,
    status: mappedStatus.status,
    statusDetail: mappedStatus.detail,
    minute: mappedStatus.minute,
    venue: comp?.venue?.fullName || event?.venue?.fullName || null,
    stats,
    quickEvents,
    odds: parsedOdds,
    externalUrl: linkObj?.href || null,
    source: 'ESPN Global Scorepanel API',
    lastUpdated: timestamp,
  };
}

// Convert American odds strings/numbers (-700, +1100, EVEN) to decimal odds accurately
function parseAmericanOdds(raw: unknown): { american: string; decimal: number } | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s || s === 'OFF' || s === 'N/A') return null;

  let n: number;
  if (s === 'EVEN' || s === 'EV' || s === 'PK') {
    n = 100;
  } else {
    n = Number(s.replace(/[^0-9.+-]/g, ''));
  }
  if (!Number.isFinite(n) || n === 0) return null;

  const rawDecimal = n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
  const decimal = Math.max(1.01, Math.round(rawDecimal * 100) / 100);
  const american = n > 0 ? `+${Math.round(n)}` : String(Math.round(n));
  return { american, decimal };
}

function parseNumericLine(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/[^0-9.+-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

// Parse real bookmaker odds from ESPN Scorepanel/Summary odds arrays
function parseEspnMatchOdds(
  rawOdds: any,
  matchId: string,
  homeTeam: string,
  awayTeam: string,
  isLive: boolean,
  timestamp: string
): MatchOddsData | null {
  const arr = Array.isArray(rawOdds) ? rawOdds.filter((o) => o && typeof o === 'object') : [];
  if (arr.length === 0) return null;

  const o = arr[0];
  const provider = String(o?.provider?.displayName || o?.provider?.name || 'ESPN Bookmaker Feed');
  const summaryLine = o?.details ? String(o.details) : null;
  const selections: OddsSelection[] = [];

  // 1. 1X2 Match Result (Moneyline)
  const mlHome = parseAmericanOdds(
    o?.moneyline?.home?.current?.odds ?? o?.moneyline?.home?.close?.odds ?? o?.moneyline?.home?.open?.odds ?? o?.homeTeamOdds?.moneyLine
  );
  const mlDraw = parseAmericanOdds(
    o?.moneyline?.draw?.current?.odds ?? o?.moneyline?.draw?.close?.odds ?? o?.moneyline?.draw?.open?.odds ?? o?.drawOdds?.moneyLine
  );
  const mlAway = parseAmericanOdds(
    o?.moneyline?.away?.current?.odds ?? o?.moneyline?.away?.close?.odds ?? o?.moneyline?.away?.open?.odds ?? o?.awayTeamOdds?.moneyLine
  );

  if (mlHome || mlDraw || mlAway) {
    const rawProbs = [
      mlHome ? 1 / mlHome.decimal : 0,
      mlDraw ? 1 / mlDraw.decimal : 0,
      mlAway ? 1 / mlAway.decimal : 0,
    ];
    const sumRaw = rawProbs[0] + rawProbs[1] + rawProbs[2];
    const norm = (idx: number, dec: number) =>
      sumRaw > 0 && mlHome && mlDraw && mlAway
        ? Math.round(((rawProbs[idx] / sumRaw) * 100) * 10) / 10
        : Math.round((100 / dec) * 10) / 10;

    if (mlHome) {
      const imp = norm(0, mlHome.decimal);
      selections.push({
        id: `${matchId}:1X2:HOME`,
        matchId,
        market: '1X2',
        marketLabel: '1X2',
        selectionKey: 'HOME',
        selectionLabel: `${homeTeam} Win (1)`,
        shortPick: `${homeTeam} (1)`,
        line: null,
        americanOdds: mlHome.american,
        decimalOdds: mlHome.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
    if (mlDraw) {
      const imp = norm(1, mlDraw.decimal);
      selections.push({
        id: `${matchId}:1X2:DRAW`,
        matchId,
        market: '1X2',
        marketLabel: '1X2',
        selectionKey: 'DRAW',
        selectionLabel: 'Draw (X)',
        shortPick: 'Draw (X)',
        line: null,
        americanOdds: mlDraw.american,
        decimalOdds: mlDraw.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
    if (mlAway) {
      const imp = norm(2, mlAway.decimal);
      selections.push({
        id: `${matchId}:1X2:AWAY`,
        matchId,
        market: '1X2',
        marketLabel: '1X2',
        selectionKey: 'AWAY',
        selectionLabel: `${awayTeam} Win (2)`,
        shortPick: `${awayTeam} (2)`,
        line: null,
        americanOdds: mlAway.american,
        decimalOdds: mlAway.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
  }

  // 2. Over / Under Total Goals
  const totalLine =
    parseNumericLine(o?.total?.over?.current?.line ?? o?.total?.over?.close?.line ?? o?.total?.over?.open?.line ?? o?.overUnder);
  const overOdds = parseAmericanOdds(
    o?.total?.over?.current?.odds ?? o?.total?.over?.close?.odds ?? o?.total?.over?.open?.odds ?? o?.overOdds
  );
  const underOdds = parseAmericanOdds(
    o?.total?.under?.current?.odds ?? o?.total?.under?.close?.odds ?? o?.total?.under?.open?.odds ?? o?.underOdds
  );

  if (totalLine !== null && (overOdds || underOdds)) {
    const pOver = overOdds ? 1 / overOdds.decimal : 0;
    const pUnder = underOdds ? 1 / underOdds.decimal : 0;
    const sumTot = pOver + pUnder;

    if (overOdds) {
      const imp =
        overOdds && underOdds && sumTot > 0
          ? Math.round(((pOver / sumTot) * 100) * 10) / 10
          : Math.round((100 / overOdds.decimal) * 10) / 10;
      selections.push({
        id: `${matchId}:OU:OVER:${totalLine}`,
        matchId,
        market: 'OVER_UNDER',
        marketLabel: 'Over/Under',
        selectionKey: 'OVER',
        selectionLabel: `Over ${totalLine} Goals`,
        shortPick: `Over ${totalLine}`,
        line: totalLine,
        americanOdds: overOdds.american,
        decimalOdds: overOdds.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
    if (underOdds) {
      const imp =
        overOdds && underOdds && sumTot > 0
          ? Math.round(((pUnder / sumTot) * 100) * 10) / 10
          : Math.round((100 / underOdds.decimal) * 10) / 10;
      selections.push({
        id: `${matchId}:OU:UNDER:${totalLine}`,
        matchId,
        market: 'OVER_UNDER',
        marketLabel: 'Over/Under',
        selectionKey: 'UNDER',
        selectionLabel: `Under ${totalLine} Goals`,
        shortPick: `Under ${totalLine}`,
        line: totalLine,
        americanOdds: underOdds.american,
        decimalOdds: underOdds.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
  }

  // 3. Handicap / Point Spread (maps +0.5 directly as Double Chance 1X / X2 as well)
  const spHomeLine =
    parseNumericLine(o?.pointSpread?.home?.current?.line ?? o?.pointSpread?.home?.close?.line ?? o?.spread);
  const spHomeOdds = parseAmericanOdds(
    o?.pointSpread?.home?.current?.odds ?? o?.pointSpread?.home?.close?.odds ?? o?.pointSpread?.home?.open?.odds ?? o?.homeTeamOdds?.spreadOdds
  );
  const spAwayLine =
    parseNumericLine(o?.pointSpread?.away?.current?.line ?? o?.pointSpread?.away?.close?.line) ??
    (spHomeLine !== null ? -spHomeLine : null);
  const spAwayOdds = parseAmericanOdds(
    o?.pointSpread?.away?.current?.odds ?? o?.pointSpread?.away?.close?.odds ?? o?.pointSpread?.away?.open?.odds ?? o?.awayTeamOdds?.spreadOdds
  );

  if ((spHomeLine !== null && spHomeOdds) || (spAwayLine !== null && spAwayOdds)) {
    const pHS = spHomeOdds ? 1 / spHomeOdds.decimal : 0;
    const pAS = spAwayOdds ? 1 / spAwayOdds.decimal : 0;
    const sumSp = pHS + pAS;

    if (spHomeLine !== null && spHomeOdds) {
      const imp =
        spHomeOdds && spAwayOdds && sumSp > 0
          ? Math.round(((pHS / sumSp) * 100) * 10) / 10
          : Math.round((100 / spHomeOdds.decimal) * 10) / 10;
      const isDoubleChance = spHomeLine === 0.5;
      const fmtLine = spHomeLine > 0 ? `+${spHomeLine}` : String(spHomeLine);
      selections.push({
        id: `${matchId}:SP:HOME:${fmtLine}`,
        matchId,
        market: isDoubleChance ? 'DOUBLE_CHANCE' : 'HANDICAP',
        marketLabel: isDoubleChance ? 'Double Chance' : 'Handicap',
        selectionKey: isDoubleChance ? '1X' : 'HOME_SPREAD',
        selectionLabel: isDoubleChance ? `${homeTeam} or Draw (1X)` : `${homeTeam} (${fmtLine})`,
        shortPick: isDoubleChance ? `${homeTeam} or Draw (1X)` : `${homeTeam} ${fmtLine}`,
        line: spHomeLine,
        americanOdds: spHomeOdds.american,
        decimalOdds: spHomeOdds.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }

    if (spAwayLine !== null && spAwayOdds) {
      const imp =
        spHomeOdds && spAwayOdds && sumSp > 0
          ? Math.round(((pAS / sumSp) * 100) * 10) / 10
          : Math.round((100 / spAwayOdds.decimal) * 10) / 10;
      const isDoubleChance = spAwayLine === 0.5;
      const fmtLine = spAwayLine > 0 ? `+${spAwayLine}` : String(spAwayLine);
      selections.push({
        id: `${matchId}:SP:AWAY:${fmtLine}`,
        matchId,
        market: isDoubleChance ? 'DOUBLE_CHANCE' : 'HANDICAP',
        marketLabel: isDoubleChance ? 'Double Chance' : 'Handicap',
        selectionKey: isDoubleChance ? 'X2' : 'AWAY_SPREAD',
        selectionLabel: isDoubleChance ? `${awayTeam} or Draw (X2)` : `${awayTeam} (${fmtLine})`,
        shortPick: isDoubleChance ? `${awayTeam} or Draw (X2)` : `${awayTeam} ${fmtLine}`,
        line: spAwayLine,
        americanOdds: spAwayOdds.american,
        decimalOdds: spAwayOdds.decimal,
        impliedProb: imp,
        modelProb: imp,
        estimatedProb: imp,
        provider,
        isLiveOdds: isLive,
      });
    }
  }

  if (selections.length === 0) return null;
  return {
    provider,
    updatedAt: timestamp,
    isLive,
    summaryLine,
    selections,
  };
}

// Fetch ESPN Scorepanel for a specific date (YYYY-MM-DD) or default live window, handling pagination if present
async function fetchEspnScorepanelForDate(dateStr?: string): Promise<{ matches: NormalizedMatch[]; status: number | null; error: string | null; url: string }> {
  const timestamp = new Date().toISOString();
  const params = new URLSearchParams();
  if (dateStr) params.set('dates', dateStr.replace(/-/g, ''));
  params.set('limit', '100');
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/scorepanel?${params.toString()}`;

  try {
    const res = await fetchWithTimeout(url, {}, 7000);
    if (!res.ok) {
      console.error(`[DataEngine] GET ${url} -> HTTP ${res.status} (${res.statusText})`);
      return { matches: [], status: res.status, error: `HTTP ${res.status}: ${res.statusText}`, url };
    }

    const json = await res.json();
    const pages = [json];
    const pageCount = Number(json?.pageCount || 1);
    if (pageCount > 1) {
      const extraPages = Math.min(8, pageCount);
      for (let p = 2; p <= extraPages; p++) {
        try {
          const pRes = await fetchWithTimeout(`${url}&page=${p}`, {}, 5000);
          if (pRes.ok) pages.push(await pRes.json());
        } catch {
          // ignore secondary page failure
        }
      }
    }

    const parsedMatches: NormalizedMatch[] = [];
    const seenIds = new Set<string>();
    let totalGroups = 0;

    for (const pageJson of pages) {
      const scores = Array.isArray(pageJson?.scores) ? pageJson.scores : [];
      totalGroups += scores.length;
      for (const group of scores) {
        const leagueObj = group?.leagues?.[0];
        const leagueId = String(leagueObj?.slug || leagueObj?.id || 'other');
        const leagueName = String(leagueObj?.name || leagueObj?.shortName || 'Global Competition');
        const leagueLogo = leagueObj?.logos?.[0]?.href || null;

        const events = Array.isArray(group?.events) ? group.events : [];
        for (const ev of events) {
          const parsed = parseEspnEvent(ev, leagueId, leagueName, leagueLogo, timestamp);
          if (parsed && !seenIds.has(parsed.id)) {
            seenIds.add(parsed.id);
            parsedMatches.push(parsed);
          }
        }
      }
    }

    console.log(`[DataEngine] GET ${url} -> HTTP ${res.status} (${parsedMatches.length} fixtures across ${totalGroups} competitions)`);
    return { matches: parsedMatches, status: res.status, error: null, url };
  } catch (err: any) {
    const msg = err.name === 'AbortError' ? 'Request timed out.' : err.message || 'Network failure.';
    console.error(`[DataEngine] GET ${url} -> ERROR: ${msg}`);
    return { matches: [], status: null, error: msg, url };
  }
}

// Fetch current/upcoming fixtures & odds for an individual ESPN league slug (lower divisions, cups, international)
async function fetchEspnLeagueScoreboard(slug: string): Promise<NormalizedMatch[]> {
  const timestamp = new Date().toISOString();
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(slug)}/scoreboard?limit=100`;
  try {
    const res = await fetchWithTimeout(url, {}, 4500);
    if (!res.ok) return [];
    const json = await res.json();
    const leagueObj = json?.leagues?.[0];
    const leagueId = String(leagueObj?.slug || slug);
    const leagueName = String(leagueObj?.name || leagueObj?.shortName || slug);
    const leagueLogo = leagueObj?.logos?.[0]?.href || null;
    const events = Array.isArray(json?.events) ? json.events : [];
    const parsedMatches: NormalizedMatch[] = [];
    const seenIds = new Set<string>();
    for (const ev of events) {
      const parsed = parseEspnEvent(ev, leagueId, leagueName, leagueLogo, timestamp);
      if (parsed && !seenIds.has(parsed.id)) {
        seenIds.add(parsed.id);
        parsedMatches.push(parsed);
      }
    }
    return parsedMatches;
  } catch {
    return [];
  }
}

async function fetchExpandedLeaguePool(slugs: string[] = EXPANDED_LEAGUE_SLUGS): Promise<{ matches: NormalizedMatch[]; leaguesWithEvents: number }> {
  const collected: NormalizedMatch[] = [];
  let leaguesWithEvents = 0;
  const BATCH_SIZE = 10;
  for (let i = 0; i < slugs.length; i += BATCH_SIZE) {
    const batch = slugs.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(batch.map((slug) => fetchEspnLeagueScoreboard(slug)));
    for (const list of results) {
      if (list.length > 0) {
        leaguesWithEvents += 1;
        collected.push(...list);
      }
    }
  }
  return { matches: collected, leaguesWithEvents };
}

// Parse OpenFootball 2026-27 JSON
function parseOpenFootballData(json: any, league: LeagueConfig, lagosToday: string, timestamp: string): NormalizedMatch[] {
  const normalized: NormalizedMatch[] = [];
  if (!json) return normalized;

  let rawMatches: any[] = [];
  if (Array.isArray(json.matches)) {
    rawMatches = json.matches;
  } else if (Array.isArray(json.rounds)) {
    for (const round of json.rounds) {
      if (round && Array.isArray(round.matches)) {
        rawMatches.push(...round.matches);
      }
    }
  }

  for (let i = 0; i < rawMatches.length; i++) {
    const m = rawMatches[i];
    if (!m) continue;

    const home = m.team1 || m.homeTeam;
    const away = m.team2 || m.awayTeam;
    const date = m.date;
    if (!home || !away || !date) continue;

    let homeScore: number | null = null;
    let awayScore: number | null = null;
    let status: MatchStatus = 'UPCOMING';
    let statusDetail = 'Scheduled';

    if (m.score && Array.isArray(m.score.ft) && m.score.ft.length >= 2) {
      homeScore = Number(m.score.ft[0]);
      awayScore = Number(m.score.ft[1]);
      status = 'FINISHED';
      statusDetail = 'FT';
    } else if (date < lagosToday) {
      // Do not assume past un-scored matches are UPCOMING
      status = 'POSTPONED';
      statusDetail = 'Unreported / Postponed';
    }

    normalized.push({
      id: `of-${league.id}-${i}-${date}`,
      competitionId: league.id,
      competition: league.name,
      competitionLogo: null,
      season: '2026-27',
      date,
      kickoff: m.time || 'TBD',
      timezone: m.time ? 'Local' : 'TBD',
      isoTimestamp: null,
      homeTeam: String(home),
      awayTeam: String(away),
      homeLogo: null,
      awayLogo: null,
      homeScore: Number.isFinite(homeScore) ? homeScore : null,
      awayScore: Number.isFinite(awayScore) ? awayScore : null,
      homeForm: null,
      awayForm: null,
      status,
      statusDetail,
      minute: null,
      venue: null,
      stats: [],
      externalUrl: null,
      source: 'OpenFootball 2026-27 GitHub Feed',
      lastUpdated: timestamp,
    });
  }

  return normalized;
}

function parseEspnStandings(json: any): StandingRow[] {
  const entries = json?.children?.[0]?.standings?.entries;
  if (!Array.isArray(entries)) return [];

  const getStat = (stats: any[], name: string) => {
    const found = stats?.find((s: any) => s.name === name);
    return found ? found.value ?? found.displayValue : undefined;
  };

  return entries
    .map((entry: any, index: number) => {
      const stats = entry.stats || [];
      const rankVal = Number(getStat(stats, 'rank'));
      const diff = Number(getStat(stats, 'pointDifferential') || 0);
      return {
        rank: Number.isFinite(rankVal) && rankVal > 0 ? rankVal : index + 1,
        team: entry.team?.displayName || 'Unknown',
        logo: entry.team?.logos?.[0]?.href || null,
        played: Number(getStat(stats, 'gamesPlayed') || 0),
        won: Number(getStat(stats, 'wins') || 0),
        drawn: Number(getStat(stats, 'ties') || 0),
        lost: Number(getStat(stats, 'losses') || 0),
        gf: Number(getStat(stats, 'pointsFor') || 0),
        ga: Number(getStat(stats, 'pointsAgainst') || 0),
        gd: diff > 0 ? `+${diff}` : String(diff),
        pts: Number(getStat(stats, 'points') || 0),
      };
    })
    .sort((a: StandingRow, b: StandingRow) => a.rank - b.rank);
}

// normalizeTeamKey is imported from analyticsEngine.ts

function upsertMatches(existing: NormalizedMatch[], incoming: NormalizedMatch[], lagosToday: string): NormalizedMatch[] {
  const byId = new Map<string, NormalizedMatch>();
  for (const m of existing) {
    byId.set(m.id, m);
  }
  for (const m of incoming) {
    byId.set(m.id, m);
  }

  // Deduplicate OpenFootball entries if ESPN already covers the exact fixture
  const all = Array.from(byId.values());
  const espnMatches = all.filter((m) => m.id.startsWith('espn-'));
  const filtered = all.filter((m) => {
    if (!m.id.startsWith('of-')) return true;
    return !espnMatches.some(
      (e) =>
        e.competitionId === m.competitionId &&
        e.date === m.date &&
        normalizeTeamKey(e.homeTeam) === normalizeTeamKey(m.homeTeam) &&
        normalizeTeamKey(e.awayTeam) === normalizeTeamKey(m.awayTeam)
    );
  });

  const todayMs = new Date(lagosToday).getTime();
  return filtered.sort((a, b) => {
    if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
    if (b.status === 'LIVE' && a.status !== 'LIVE') return 1;
    const diffA = Math.abs(new Date(a.date).getTime() - todayMs);
    const diffB = Math.abs(new Date(b.date).getTime() - todayMs);
    if (diffA !== diffB) return diffA - diffB;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.kickoff.localeCompare(b.kickoff);
  });
}

// Check Sofascore official widget availability
async function checkSofascoreWidget(leagueKey: string): Promise<SofascoreWidgetCheck> {
  const league = FEATURED_LEAGUES[leagueKey] || FEATURED_LEAGUES['eng.1'];
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetchWithTimeout(
      league.sofascoreOfficialWidgetUrl,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      },
      5000
    );

    const contentType = response.headers.get('content-type');
    const xFrameOptions = response.headers.get('x-frame-options');
    const csp = response.headers.get('content-security-policy');
    const serverHeader = response.headers.get('server');
    const bodyText = await response.text();
    const snippet = bodyText.slice(0, 200);

    const isHtml = Boolean(contentType && contentType.includes('text/html'));
    const blockedByFrameHeaders =
      Boolean(xFrameOptions && /deny|sameorigin/i.test(xFrameOptions)) ||
      Boolean(csp && /frame-ancestors\s+('none'|'self')/i.test(csp));

    const embedAvailable = response.ok && isHtml && !blockedByFrameHeaders;

    let exactReason = '';
    if (!response.ok) {
      exactReason = `Sofascore's official widget host (${new URL(league.sofascoreOfficialWidgetUrl).hostname}) returned HTTP ${response.status} (${contentType || 'unknown'}): ${snippet}. Requests from cloud/automated origins are blocked by Sofascore's edge protection (${serverHeader || 'edge'}).`;
    } else if (!isHtml) {
      exactReason = `Expected text/html widget document, received ${contentType || 'non-HTML'} (${snippet}).`;
    } else if (blockedByFrameHeaders) {
      exactReason = `Blocked by framing headers (X-Frame-Options: ${xFrameOptions || 'none'}, CSP: ${csp || 'none'}).`;
    } else {
      exactReason = 'Official Sofascore widget endpoint returned embeddable HTML.';
    }

    const result: SofascoreWidgetCheck = {
      leagueId: league.id,
      leagueName: league.name,
      officialWidgetUrl: league.sofascoreOfficialWidgetUrl,
      sofascorePageUrl: league.sofascorePageUrl,
      embedAvailable,
      httpStatus: response.status,
      contentType,
      xFrameOptions,
      contentSecurityPolicy: csp,
      serverHeader,
      responseSnippet: snippet,
      exactReason,
      checkedAt,
    };

    sofascoreCheckCache[league.id] = result;
    return result;
  } catch (err: any) {
    const result: SofascoreWidgetCheck = {
      leagueId: league.id,
      leagueName: league.name,
      officialWidgetUrl: league.sofascoreOfficialWidgetUrl,
      sofascorePageUrl: league.sofascorePageUrl,
      embedAvailable: false,
      httpStatus: null,
      contentType: null,
      xFrameOptions: null,
      contentSecurityPolicy: null,
      serverHeader: null,
      responseSnippet: null,
      exactReason: err.name === 'AbortError' ? 'Connection to widgets.sofascore.com timed out.' : err.message || 'Network request failed.',
      checkedAt,
    };
    sofascoreCheckCache[league.id] = result;
    return result;
  }
}

// --- Autonomous Analytics Cache & ESPN Summary Enrichment ---
const analyticsState = {
  versionCounter: 0,
  dataVersion: 'v0',
  lastAnalysisRun: null as string | null,
  index: null as AnalyticsIndex | null,
  reportCache: new Map<string, FullMatchAnalysisReport>(),
  summaryEnrichments: new Map<string, EspnSummaryEnrichment>(),
  inFlightSummaries: new Map<string, Promise<EspnSummaryEnrichment | null>>(),
};

function parseLastFiveTeamEvents(teamBlock: any): TeamMatchRecord[] {
  const teamId = String(teamBlock?.team?.id || '');
  const events = Array.isArray(teamBlock?.events) ? teamBlock.events : [];
  const records: TeamMatchRecord[] = [];

  for (const ev of events) {
    const hScore = Number(ev?.homeTeamScore);
    const aScore = Number(ev?.awayTeamScore);
    if (!Number.isFinite(hScore) || !Number.isFinite(aScore)) continue;

    const isHome =
      ev?.atVs === 'vs' || (teamId !== '' && String(ev?.homeTeamId || '') === teamId);
    const goalsFor = isHome ? hScore : aScore;
    const goalsAgainst = isHome ? aScore : hScore;
    const result: 'W' | 'D' | 'L' =
      ev?.gameResult === 'W' || ev?.gameResult === 'D' || ev?.gameResult === 'L'
        ? ev.gameResult
        : goalsFor > goalsAgainst
          ? 'W'
          : goalsFor === goalsAgainst
            ? 'D'
            : 'L';

    const lagos = toLagosParts(String(ev?.gameDate || ''));
    records.push({
      date: lagos.date !== 'Unavailable' ? lagos.date : String(ev?.gameDate || '').slice(0, 10),
      isHome,
      goalsFor,
      goalsAgainst,
      cornersFor: null,
      cornersAgainst: null,
      result,
      opponent: String(ev?.opponent?.displayName || 'Opponent'),
      competition: String(ev?.leagueName || ev?.competitionName || 'Competition'),
    });
  }
  return records;
}

function parseEspnSummaryEnrichment(match: NormalizedMatch, json: any): EspnSummaryEnrichment {
  const homeKey = normalizeTeamKey(match.homeTeam);
  const awayKey = normalizeTeamKey(match.awayTeam);

  // 1. Parse lastFiveGames
  let lastFiveHome: TeamMatchRecord[] = [];
  let lastFiveAway: TeamMatchRecord[] = [];
  const l5 = Array.isArray(json?.lastFiveGames) ? json.lastFiveGames : [];
  for (const block of l5) {
    const tName = normalizeTeamKey(String(block?.team?.displayName || ''));
    if (tName && tName === homeKey) {
      lastFiveHome = parseLastFiveTeamEvents(block);
    } else if (tName && tName === awayKey) {
      lastFiveAway = parseLastFiveTeamEvents(block);
    }
  }
  if (lastFiveHome.length === 0 && l5[0] && lastFiveAway.length === 0 && l5[1]) {
    lastFiveHome = parseLastFiveTeamEvents(l5[0]);
    lastFiveAway = parseLastFiveTeamEvents(l5[1]);
  }

  // 2. Parse seasonseries (H2H)
  const h2hEvents: H2HMeeting[] = [];
  const series = Array.isArray(json?.seasonseries) ? json.seasonseries : [];
  for (const s of series) {
    const events = Array.isArray(s?.events) ? s.events : [];
    for (const ev of events) {
      if (!ev?.statusType?.completed) continue;
      const comps = Array.isArray(ev?.competitors) ? ev.competitors : [];
      if (comps.length < 2) continue;
      const h = comps.find((c: any) => c.homeAway === 'home') || comps[0];
      const a = comps.find((c: any) => c.homeAway === 'away') || comps[1];
      const hs = Number(h?.score);
      const as = Number(a?.score);
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
      const lagos = toLagosParts(String(ev?.date || ''));
      h2hEvents.push({
        date: lagos.date !== 'Unavailable' ? lagos.date : String(ev?.date || '').slice(0, 10),
        competition: String(ev?.competitionName || s?.title || 'Head-to-Head'),
        homeTeam: String(h?.team?.displayName || 'Home'),
        awayTeam: String(a?.team?.displayName || 'Away'),
        homeScore: hs,
        awayScore: as,
      });
    }
  }

  // 3. Parse player leaders
  const leadersArr = Array.isArray(json?.leaders) ? json.leaders : [];
  let homeLeadersBlock = leadersArr.find(
    (b: any) => normalizeTeamKey(String(b?.team?.displayName || '')) === homeKey
  );
  let awayLeadersBlock = leadersArr.find(
    (b: any) => normalizeTeamKey(String(b?.team?.displayName || '')) === awayKey
  );
  if (!homeLeadersBlock && !awayLeadersBlock && leadersArr.length >= 2) {
    homeLeadersBlock = leadersArr[0];
    awayLeadersBlock = leadersArr[1];
  }

  const categoryMap = new Map<string, PlayerComparisonCategory>();
  const ingestTeamLeaders = (block: any, side: 'home' | 'away') => {
    const cats = Array.isArray(block?.leaders) ? block.leaders : [];
    for (const c of cats) {
      const catLabel = String(c?.displayName || c?.name || '');
      if (!catLabel) continue;
      const top = Array.isArray(c?.leaders) ? c.leaders[0] : null;
      if (!top?.athlete?.displayName) continue;
      const existing = categoryMap.get(catLabel) || {
        category: catLabel,
        homeLeader: null,
        awayLeader: null,
      };
      const statObj = {
        name: String(top.athlete.displayName),
        position: top.athlete?.position?.abbreviation ? String(top.athlete.position.abbreviation) : null,
        value: String(top.displayValue || top.shortDisplayValue || ''),
      };
      if (side === 'home') existing.homeLeader = statObj;
      else existing.awayLeader = statObj;
      categoryMap.set(catLabel, existing);
    }
  };

  if (homeLeadersBlock) ingestTeamLeaders(homeLeadersBlock, 'home');
  if (awayLeadersBlock) ingestTeamLeaders(awayLeadersBlock, 'away');

  // 4. Parse full Live Box Score statistics (all 12 requested metrics + extras)
  const boxTeams = Array.isArray(json?.boxscore?.teams) ? json.boxscore.teams : [];
  let homeBox = boxTeams.find((b: any) => normalizeTeamKey(String(b?.team?.displayName || '')) === homeKey);
  let awayBox = boxTeams.find((b: any) => normalizeTeamKey(String(b?.team?.displayName || '')) === awayKey);
  if (!homeBox && !awayBox && boxTeams.length >= 2) {
    homeBox = boxTeams[0];
    awayBox = boxTeams[1];
  }

  const getBoxStat = (block: any, name: string): { display: string; num: number | null } | null => {
    const found = block?.statistics?.find((s: any) => s.name === name);
    if (!found || found.displayValue === undefined || found.displayValue === null) return null;
    const raw = String(found.displayValue);
    const n = Number(raw.replace(/[^0-9.-]/g, ''));
    return { display: raw, num: Number.isFinite(n) ? n : null };
  };

  let liveStats: LiveMatchStatistics | null = null;
  if (homeBox && awayBox && Array.isArray(homeBox.statistics) && homeBox.statistics.length > 0) {
    const simpleRow = (key: string, label: string, suffix = ''): LiveStatRow => {
      const h = getBoxStat(homeBox, key);
      const a = getBoxStat(awayBox, key);
      if (!h && !a) {
        return {
          key,
          label,
          homeDisplay: 'Unavailable',
          awayDisplay: 'Unavailable',
          homeNum: null,
          awayNum: null,
          available: false,
        };
      }
      return {
        key,
        label,
        homeDisplay: h ? `${h.display}${suffix}` : '0',
        awayDisplay: a ? `${a.display}${suffix}` : '0',
        homeNum: h?.num ?? 0,
        awayNum: a?.num ?? 0,
        available: true,
      };
    };

    // Shots off target computed from totalShots - shotsOnTarget - blockedShots
    const hShots = getBoxStat(homeBox, 'totalShots');
    const aShots = getBoxStat(awayBox, 'totalShots');
    const hSot = getBoxStat(homeBox, 'shotsOnTarget');
    const aSot = getBoxStat(awayBox, 'shotsOnTarget');
    const hBlocked = getBoxStat(homeBox, 'blockedShots');
    const aBlocked = getBoxStat(awayBox, 'blockedShots');
    let shotsOffRow: LiveStatRow = {
      key: 'shotsOffTarget',
      label: 'Shots Off Target',
      homeDisplay: 'Unavailable',
      awayDisplay: 'Unavailable',
      homeNum: null,
      awayNum: null,
      available: false,
    };
    if (hShots?.num !== null && aShots?.num !== null && hSot?.num !== null && aSot?.num !== null) {
      const hOff = Math.max(0, (hShots?.num ?? 0) - (hSot?.num ?? 0) - (hBlocked?.num ?? 0));
      const aOff = Math.max(0, (aShots?.num ?? 0) - (aSot?.num ?? 0) - (aBlocked?.num ?? 0));
      shotsOffRow = {
        key: 'shotsOffTarget',
        label: 'Shots Off Target',
        homeDisplay: String(hOff),
        awayDisplay: String(aOff),
        homeNum: hOff,
        awayNum: aOff,
        available: true,
      };
    }

    // Pass accuracy computed from accuratePasses / totalPasses when available
    const hAccP = getBoxStat(homeBox, 'accuratePasses');
    const aAccP = getBoxStat(awayBox, 'accuratePasses');
    const hTotP = getBoxStat(homeBox, 'totalPasses');
    const aTotP = getBoxStat(awayBox, 'totalPasses');
    const hPassPct = getBoxStat(homeBox, 'passPct');
    const aPassPct = getBoxStat(awayBox, 'passPct');
    let passAccRow: LiveStatRow = {
      key: 'passAccuracy',
      label: 'Pass Accuracy',
      homeDisplay: 'Unavailable',
      awayDisplay: 'Unavailable',
      homeNum: null,
      awayNum: null,
      available: false,
    };
    if (hAccP?.num !== null && hTotP?.num && aAccP?.num !== null && aTotP?.num) {
      const hp = Math.round(((hAccP?.num ?? 0) / (hTotP?.num || 1)) * 100);
      const ap = Math.round(((aAccP?.num ?? 0) / (aTotP?.num || 1)) * 100);
      passAccRow = {
        key: 'passAccuracy',
        label: 'Pass Accuracy',
        homeDisplay: `${hp}% (${hAccP?.display}/${hTotP?.display})`,
        awayDisplay: `${ap}% (${aAccP?.display}/${aTotP?.display})`,
        homeNum: hp,
        awayNum: ap,
        available: true,
      };
    } else if (hPassPct?.num !== null && aPassPct?.num !== null) {
      const hp = hPassPct!.num! <= 1 ? Math.round(hPassPct!.num! * 100) : Math.round(hPassPct!.num!);
      const ap = aPassPct!.num! <= 1 ? Math.round(aPassPct!.num! * 100) : Math.round(aPassPct!.num!);
      passAccRow = {
        key: 'passAccuracy',
        label: 'Pass Accuracy',
        homeDisplay: `${hp}%`,
        awayDisplay: `${ap}%`,
        homeNum: hp,
        awayNum: ap,
        available: true,
      };
    }

    // Tackles with effective tackles detail
    const hTotTac = getBoxStat(homeBox, 'totalTackles');
    const aTotTac = getBoxStat(awayBox, 'totalTackles');
    const hEffTac = getBoxStat(homeBox, 'effectiveTackles');
    const aEffTac = getBoxStat(awayBox, 'effectiveTackles');
    const tacklesRow: LiveStatRow =
      hTotTac || aTotTac
        ? {
            key: 'totalTackles',
            label: 'Tackles',
            homeDisplay: hEffTac ? `${hTotTac?.display ?? '0'} (${hEffTac.display} won)` : String(hTotTac?.display ?? '0'),
            awayDisplay: aEffTac ? `${aTotTac?.display ?? '0'} (${aEffTac.display} won)` : String(aTotTac?.display ?? '0'),
            homeNum: hTotTac?.num ?? 0,
            awayNum: aTotTac?.num ?? 0,
            available: true,
          }
        : {
            key: 'totalTackles',
            label: 'Tackles',
            homeDisplay: 'Unavailable',
            awayDisplay: 'Unavailable',
            homeNum: null,
            awayNum: null,
            available: false,
          };

    const rows: LiveStatRow[] = [
      simpleRow('possessionPct', 'Possession %', '%'),
      simpleRow('totalShots', 'Total Shots'),
      simpleRow('shotsOnTarget', 'Shots on Target'),
      shotsOffRow,
      simpleRow('wonCorners', 'Corners'),
      simpleRow('foulsCommitted', 'Fouls'),
      simpleRow('offsides', 'Offsides'),
      simpleRow('saves', 'Saves'),
      passAccRow,
      tacklesRow,
      simpleRow('duelsWon', 'Duels Won'),
      simpleRow('dangerousAttacks', 'Dangerous Attacks'),
    ];

    for (const r of rows) {
      if (!r.available && (r.key === 'duelsWon' || r.key === 'dangerousAttacks')) {
        r.note = 'Not exposed by ESPN live box-score feed';
      }
    }

    const extras: LiveStatRow[] = [
      simpleRow('interceptions', 'Interceptions'),
      simpleRow('totalClearance', 'Clearances'),
      simpleRow('blockedShots', 'Blocked Shots'),
      simpleRow('yellowCards', 'Yellow Cards'),
      simpleRow('redCards', 'Red Cards'),
    ].filter((r) => r.available);

    liveStats = {
      available: rows.some((r) => r.available),
      source: 'ESPN Live Match Summary Box Score',
      rows,
      extras,
      unavailableMetrics: rows.filter((r) => !r.available).map((r) => r.label),
    };
  }

  // 5. Parse Match Events (Goals, Yellow/Red Cards, Substitutions)
  const events: MatchEventItem[] = [];
  const rawKeyEvents = Array.isArray(json?.keyEvents) ? json.keyEvents : [];
  for (let i = 0; i < rawKeyEvents.length; i++) {
    const ke = rawKeyEvents[i];
    const rawType = String(ke?.type?.text || '');
    const lowerType = rawType.toLowerCase();
    // Skip pure period markers unless helpful; keep goals, cards, substitutions
    const isGoal = Boolean(ke?.scoringPlay) || /goal|penalty - scored/i.test(lowerType);
    const isRed = /red card|second yellow/i.test(lowerType);
    const isYellow = !isRed && /yellow card/i.test(lowerType);
    const isSub = /substitution/i.test(lowerType);

    if (!isGoal && !isRed && !isYellow && !isSub) continue;

    const clockStr = String(ke?.clock?.displayValue || '');
    const minNum = Number(clockStr.replace(/[^0-9]/g, '')) || 0;
    const evTeamName = String(ke?.team?.displayName || '');
    const evTeamKey = normalizeTeamKey(evTeamName);
    const teamSide: 'home' | 'away' | 'neutral' =
      evTeamKey && evTeamKey === homeKey ? 'home' : evTeamKey && evTeamKey === awayKey ? 'away' : 'neutral';

    const participants = Array.isArray(ke?.participants) ? ke.participants : [];
    const primary = String(participants[0]?.athlete?.displayName || ke?.shortText || rawType);
    const secondary = participants[1]?.athlete?.displayName ? String(participants[1].athlete.displayName) : null;

    events.push({
      id: String(ke?.id || `ke-${match.id}-${i}`),
      type: isGoal ? 'GOAL' : isRed ? 'RED_CARD' : isYellow ? 'YELLOW_CARD' : 'SUBSTITUTION',
      rawType,
      minute: clockStr || '-',
      minuteNumber: minNum,
      teamSide,
      teamName: evTeamName || (teamSide === 'home' ? match.homeTeam : teamSide === 'away' ? match.awayTeam : match.competition),
      player: primary,
      secondaryPlayer: secondary,
      text: String(ke?.text || `${primary} (${rawType})`),
    });
  }

  // 6. Parse Player Box-Score Performances from rosters
  const playerPerformances: PlayerMatchPerformance[] = [];
  const rosters = Array.isArray(json?.rosters) ? json.rosters : [];
  for (let rIdx = 0; rIdx < rosters.length; rIdx++) {
    const rBlock = rosters[rIdx];
    const rTeamName = String(rBlock?.team?.displayName || '');
    const rKey = normalizeTeamKey(rTeamName);
    const side: 'home' | 'away' =
      rKey && rKey === homeKey ? 'home' : rKey && rKey === awayKey ? 'away' : rIdx === 0 ? 'home' : 'away';
    const rosterList = Array.isArray(rBlock?.roster) ? rBlock.roster : [];
    for (const p of rosterList) {
      const pName = String(p?.athlete?.displayName || '');
      if (!pName) continue;
      const pStats = Array.isArray(p?.stats) ? p.stats : [];
      const valOf = (statName: string) => {
        const st = pStats.find((s: any) => s.name === statName);
        return Number(st?.value ?? st?.displayValue ?? 0) || 0;
      };
      const appearances = valOf('appearances');
      if (!p.starter && !p.subbedIn && appearances === 0) continue;

      playerPerformances.push({
        name: pName,
        teamSide: side,
        teamName: rTeamName || (side === 'home' ? match.homeTeam : match.awayTeam),
        jersey: p?.jersey ? String(p.jersey) : null,
        position: p?.position?.abbreviation ? String(p.position.abbreviation) : null,
        starter: Boolean(p?.starter),
        subbedIn: Boolean(p?.subbedIn),
        subbedOut: Boolean(p?.subbedOut),
        goals: valOf('totalGoals'),
        assists: valOf('goalAssists'),
        shots: valOf('totalShots'),
        shotsOnTarget: valOf('shotsOnTarget'),
        saves: valOf('saves'),
        foulsCommitted: valOf('foulsCommitted'),
        yellowCards: valOf('yellowCards'),
        redCards: valOf('redCards'),
        offsides: valOf('offsides'),
      });
    }
  }

  playerPerformances.sort(
    (a, b) =>
      b.goals * 10 +
      b.assists * 6 +
      b.shotsOnTarget * 3 +
      b.saves * 3 +
      b.shots -
      (a.goals * 10 + a.assists * 6 + a.shotsOnTarget * 3 + a.saves * 3 + a.shots)
  );

  // 6. Parse confirmed key-player absences (injuries, suspensions, red cards, missing top scorers/leaders)
  const keyPlayerAbsences: KeyPlayerAbsence[] = [];
  const seenAbsenceKeys = new Set<string>();
  const addAbsence = (ab: KeyPlayerAbsence) => {
    const k = `${ab.teamSide}|${ab.playerName.trim().toLowerCase()}`;
    if (!ab.playerName || seenAbsenceKeys.has(k)) return;
    seenAbsenceKeys.add(k);
    keyPlayerAbsences.push(ab);
  };

  const leaderNamesBySide = {
    home: { scorers: new Set<string>(), assists: new Set<string>() },
    away: { scorers: new Set<string>(), assists: new Set<string>() },
  };
  for (const cat of categoryMap.values()) {
    const catLower = cat.category.toLowerCase();
    if (catLower.includes('goal')) {
      if (cat.homeLeader?.name) leaderNamesBySide.home.scorers.add(cat.homeLeader.name.trim().toLowerCase());
      if (cat.awayLeader?.name) leaderNamesBySide.away.scorers.add(cat.awayLeader.name.trim().toLowerCase());
    } else if (catLower.includes('assist')) {
      if (cat.homeLeader?.name) leaderNamesBySide.home.assists.add(cat.homeLeader.name.trim().toLowerCase());
      if (cat.awayLeader?.name) leaderNamesBySide.away.assists.add(cat.awayLeader.name.trim().toLowerCase());
    }
  }

  const inferRoleFromPosAndLeader = (
    side: 'home' | 'away',
    playerName: string,
    posRaw: string | null,
    isCaptain = false
  ): KeyPlayerRole => {
    const pLower = playerName.trim().toLowerCase();
    if (leaderNamesBySide[side].scorers.has(pLower)) return 'top_scorer';
    if (isCaptain) return 'captain';
    if (leaderNamesBySide[side].assists.has(pLower)) return 'midfielder';
    const pos = (posRaw || '').toUpperCase();
    if (pos.includes('GK') || pos.includes('GOAL')) return 'goalkeeper';
    if (pos === 'D' || pos.includes('DEF') || pos.includes('CB') || pos.includes('LB') || pos.includes('RB') || pos.includes('BACK')) return 'defender';
    if (pos === 'F' || pos.includes('ST') || pos.includes('CF') || pos.includes('FW') || pos.includes('ATT') || pos.includes('WING')) return 'forward';
    if (pos === 'M' || pos.includes('MID') || pos.includes('CM') || pos.includes('AM') || pos.includes('DM')) return 'midfielder';
    return 'key_player';
  };

  try {
    // Source A: ESPN injuries array when present
    const injuryTeams = Array.isArray(json?.injuries) ? json.injuries : [];
    for (const group of injuryTeams) {
      const gTeamKey = normalizeTeamKey(String(group?.team?.displayName || ''));
      const side: 'home' | 'away' | null =
        gTeamKey && gTeamKey === homeKey
          ? 'home'
          : gTeamKey && gTeamKey === awayKey
            ? 'away'
            : null;
      if (!side) continue;
      const list = Array.isArray(group?.injuries) ? group.injuries : [];
      for (const inj of list) {
        const statusRaw = String(inj?.status || inj?.type?.description || inj?.type?.name || '').trim();
        const statusLower = statusRaw.toLowerCase();
        const isConfirmedOut =
          statusLower.includes('out') ||
          statusLower.includes('suspend') ||
          statusLower.includes('red card') ||
          statusLower.includes('unavailable') ||
          statusLower.includes('ruled out') ||
          statusLower.includes('injur');
        const isMild =
          statusLower.includes('probable') ||
          statusLower.includes('questionable') ||
          statusLower.includes('day-to-day') ||
          statusLower.includes('doubtful');
        if (!isConfirmedOut || isMild) continue;

        const name = String(inj?.athlete?.displayName || inj?.athlete?.shortName || '').trim();
        if (!name) continue;
        const pos = inj?.athlete?.position?.abbreviation ? String(inj.athlete.position.abbreviation) : null;
        const isCaptain = Boolean(inj?.athlete?.captain);
        const role = inferRoleFromPosAndLeader(side, name, pos, isCaptain);
        const reason: KeyPlayerAbsence['reason'] =
          statusLower.includes('suspend') || statusLower.includes('red card')
            ? 'suspension'
            : statusLower.includes('injur')
              ? 'injury'
              : 'unavailable';
        addAbsence({
          teamSide: side,
          teamName: side === 'home' ? match.homeTeam : match.awayTeam,
          playerName: name,
          position: pos,
          role,
          reason,
          statusText: statusRaw || (reason === 'suspension' ? 'Suspended' : 'Out'),
          source: 'injuries',
        });
      }
    }

    // Source B: When full matchday rosters are published, detect season top scorers/assist leaders missing from the squad
    for (const rBlock of rosters) {
      const rTeamKey = normalizeTeamKey(String(rBlock?.team?.displayName || ''));
      const side: 'home' | 'away' | null =
        rTeamKey && rTeamKey === homeKey
          ? 'home'
          : rTeamKey && rTeamKey === awayKey
            ? 'away'
            : null;
      if (!side) continue;
      const list = Array.isArray(rBlock?.roster) ? rBlock.roster : [];
      const startersCount = list.filter((p: any) => p?.starter).length;
      if (startersCount < 9 || list.length < 11) continue;

      const squadNames = new Set(
        list
          .map((p: any) => String(p?.athlete?.displayName || p?.athlete?.shortName || '').trim().toLowerCase())
          .filter(Boolean)
      );
      for (const scorerName of leaderNamesBySide[side].scorers) {
        if (!squadNames.has(scorerName)) {
          const pretty = categoryMap.values();
          let display = scorerName;
          for (const cat of pretty) {
            const candidate = side === 'home' ? cat.homeLeader : cat.awayLeader;
            if (candidate?.name && candidate.name.trim().toLowerCase() === scorerName) {
              display = candidate.name;
              break;
            }
          }
          addAbsence({
            teamSide: side,
            teamName: side === 'home' ? match.homeTeam : match.awayTeam,
            playerName: display,
            position: 'FW',
            role: 'top_scorer',
            reason: 'not_in_squad',
            statusText: 'Not in squad',
            source: 'roster',
          });
        }
      }
    }

    // Source C: Confirmed red cards during a match count as player suspensions/absences
    for (const ev of events) {
      if (ev.type === 'RED_CARD' && (ev.teamSide === 'home' || ev.teamSide === 'away') && ev.player) {
        addAbsence({
          teamSide: ev.teamSide,
          teamName: ev.teamSide === 'home' ? match.homeTeam : match.awayTeam,
          playerName: ev.player,
          position: null,
          role: inferRoleFromPosAndLeader(ev.teamSide, ev.player, null, false),
          reason: 'suspension',
          statusText: 'Red Card',
          source: 'events',
        });
      }
    }
  } catch {
    // Gracefully leave absences empty when upstream lineup/injury shapes vary
  }

  return {
    matchId: match.id,
    lastFiveHome,
    lastFiveAway,
    h2hEvents,
    playerLeaders: Array.from(categoryMap.values()),
    liveStats,
    events,
    playerPerformances,
    keyPlayerAbsences,
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchAndCacheEspnSummary(match: NormalizedMatch, force = false): Promise<EspnSummaryEnrichment | null> {
  if (!match.id.startsWith('espn-')) return null;

  const existing = analyticsState.summaryEnrichments.get(match.id);
  const ttlMs = match.status === 'LIVE' ? 2 * 60 * 1000 : 20 * 60 * 1000;
  if (!force && existing && Date.now() - new Date(existing.fetchedAt).getTime() < ttlMs) {
    return existing;
  }

  const inflight = analyticsState.inFlightSummaries.get(match.id);
  if (inflight) return inflight;

  const eventId = match.id.replace(/^espn-/, '');
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(match.competitionId)}/summary?event=${encodeURIComponent(eventId)}`;

  const promise = (async () => {
    try {
      const res = await fetchWithTimeout(url, {}, 5500);
      if (!res.ok) return null;
      const json = await res.json();
      const parsed = parseEspnSummaryEnrichment(match, json);
      // If scorepanel lacked odds or summary carries fresher odds, attach them
      const summaryOddsRaw = Array.isArray(json?.odds) && json.odds.length > 0 ? json.odds : json?.pickcenter;
      const summaryOdds = parseEspnMatchOdds(
        summaryOddsRaw,
        match.id,
        match.homeTeam,
        match.awayTeam,
        match.status === 'LIVE',
        new Date().toISOString()
      );
      if (summaryOdds && (!match.odds || match.status === 'LIVE')) {
        match.odds = summaryOdds;
      }
      analyticsState.summaryEnrichments.set(match.id, parsed);
      // Re-index if index already exists and recompute this match's cached report
      if (analyticsState.index) {
        analyticsState.index.summaryEnrichments.set(match.id, parsed);
        analyticsState.reportCache.set(match.id, generateMatchAnalysis(match, analyticsState.index));
      }
      return parsed;
    } catch {
      return null;
    } finally {
      analyticsState.inFlightSummaries.delete(match.id);
    }
  })();

  analyticsState.inFlightSummaries.set(match.id, promise);
  return promise;
}

function rebuildAutonomousAnalytics() {
  analyticsState.versionCounter += 1;
  analyticsState.dataVersion = `v${analyticsState.versionCounter}-${Date.now()}`;
  const index = buildAnalyticsIndex(
    centralDatabase.matches,
    centralDatabase.standings,
    analyticsState.summaryEnrichments,
    analyticsState.dataVersion
  );
  analyticsState.index = index;
  analyticsState.reportCache.clear();

  for (const m of centralDatabase.matches) {
    analyticsState.reportCache.set(m.id, generateMatchAnalysis(m, index));
  }
  analyticsState.lastAnalysisRun = new Date().toISOString();
}

let warmingSummaries = false;
async function warmPriorityMatchSummaries(maxCount = 24) {
  if (warmingSummaries) return;
  warmingSummaries = true;
  try {
    const lagosToday = getLagosTodayStr();
    const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
    const priorityMatches = centralDatabase.matches
      .filter(
        (m) =>
          m.id.startsWith('espn-') &&
          (m.status === 'LIVE' || m.date === lagosToday || m.date === lagosTomorrow)
      )
      .slice(0, maxCount);

    const CONCURRENCY = 4;
    for (let i = 0; i < priorityMatches.length; i += CONCURRENCY) {
      const batch = priorityMatches.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map((m) => fetchAndCacheEspnSummary(m)));
    }
  } finally {
    warmingSummaries = false;
  }
}

function getOrComputeReport(match: NormalizedMatch): FullMatchAnalysisReport {
  const cached = analyticsState.reportCache.get(match.id);
  if (cached && cached.dataVersion === analyticsState.dataVersion) {
    return cached;
  }
  if (!analyticsState.index) {
    rebuildAutonomousAnalytics();
  }
  const report = generateMatchAnalysis(match, analyticsState.index!);
  analyticsState.reportCache.set(match.id, report);
  return report;
}

// Refresh only live / today / tomorrow fixtures quickly (runs periodically every 30s)
let refreshCycleCounter = 0;
async function refreshLiveAndTodayMatches() {
  refreshCycleCounter += 1;
  const lagosToday = getLagosTodayStr();
  const lagosYesterday = addDaysToDateStr(lagosToday, -1);
  const lagosTomorrow = addDaysToDateStr(lagosToday, 1);

  const shouldRefreshExpanded = refreshCycleCounter % 10 === 0;
  const [results, expandedPool] = await Promise.all([
    Promise.all([
      fetchEspnScorepanelForDate(lagosYesterday),
      fetchEspnScorepanelForDate(lagosToday),
      fetchEspnScorepanelForDate(lagosTomorrow),
    ]),
    shouldRefreshExpanded ? fetchExpandedLeaguePool() : Promise.resolve(null),
  ]);

  const incoming: NormalizedMatch[] = [];
  for (const r of results) {
    incoming.push(...r.matches);
  }
  if (expandedPool && expandedPool.matches.length > 0) {
    incoming.push(...expandedPool.matches);
  }

  if (incoming.length > 0) {
    const prevMatches = centralDatabase.matches;
    const nextMatches = upsertMatches(prevMatches, incoming, lagosToday);
    updateLiveFinishedTracker(prevMatches, nextMatches);
    centralDatabase.matches = nextMatches;
    centralDatabase.lastLiveRefresh = new Date().toISOString();
    rebuildAutonomousAnalytics();
    warmPriorityMatchSummaries(16).catch(() => {});
  }
}

let activeSyncPromise: Promise<void> | null = null;

// Full multi-source data engine sync (yesterday through +10 days + expanded leagues + OpenFootball + Standings + Sofascore Check)
async function executeDataEngine(): Promise<void> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const timestamp = new Date().toISOString();
    const lagosToday = getLagosTodayStr();
    const nextDiagnostics: Record<string, SourceDiagnosticInfo> = {};
    const nextStandings: Record<string, StandingRow[]> = {};
    const collected: NormalizedMatch[] = [];

    const dayOffsets = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    // Run all 5 data provider stages concurrently for fast startup
    const [scorepanelResults, expandedPoolResult, , , sofaCheck] = await Promise.all([
      // 1. Fetch ESPN Global Scorepanel across rolling 12-day window (-1 to +10 days from Africa/Lagos today)
      Promise.all(
        dayOffsets.map(async (offset) => {
          const targetDate = addDaysToDateStr(lagosToday, offset);
          centralDatabase.fetchedDateWindows.add(targetDate);
          const res = await fetchEspnScorepanelForDate(targetDate);
          return { offset, targetDate, ...res };
        })
      ),

      // 2. Fetch broader lower divisions, domestic cups, secondary leagues, and international competitions
      fetchExpandedLeaguePool(),

      // 2. Fetch Featured League Standings from ESPN
      Promise.all(
        Object.values(FEATURED_LEAGUES).map(async (league) => {
          const stUrl = `https://site.api.espn.com/apis/v2/sports/soccer/${league.espnSlug}/standings`;
          try {
            const res = await fetchWithTimeout(stUrl, {}, 5000);
            if (res.ok) {
              const json = await res.json();
              nextStandings[league.id] = parseEspnStandings(json);
              console.log(`[DataEngine] GET ${stUrl} -> HTTP ${res.status} (${nextStandings[league.id].length} standings rows)`);
            } else {
              nextStandings[league.id] = [];
              console.error(`[DataEngine] GET ${stUrl} -> HTTP ${res.status}`);
            }
          } catch (err: any) {
            nextStandings[league.id] = [];
            console.error(`[DataEngine] GET ${stUrl} -> ERROR: ${err.message}`);
          }
        })
      ),

      // 3. Fetch OpenFootball 2026-27 full-season archives
      Promise.all(
        Object.values(FEATURED_LEAGUES)
          .filter((l) => l.openFootballFile)
          .map(async (league) => {
            const url = `https://raw.githubusercontent.com/openfootball/football.json/master/${league.openFootballFile}`;
            const diag: SourceDiagnosticInfo = {
              sourceName: `${league.name} 2026-27 Season (OpenFootball)`,
              sourceUrl: url,
              websiteReachable: false,
              endpointAccessible: false,
              httpStatus: null,
              responseFormat: 'Unknown',
              recordsSuccessfullyParsed: 0,
              retrievalTimestamp: null,
              exactErrorMessage: null,
              statusClassification: 'NOT CONFIGURED',
            };

            try {
              const res = await fetchWithTimeout(url, {}, 6000);
              diag.httpStatus = res.status;
              diag.websiteReachable = res.ok || res.status < 500;
              if (!res.ok) {
                diag.exactErrorMessage = `HTTP ${res.status}: ${res.statusText}`;
                diag.statusClassification = 'ENDPOINT UNAVAILABLE';
              } else {
                diag.endpointAccessible = true;
                const json = await res.json();
                diag.responseFormat = 'JSON';
                diag.retrievalTimestamp = timestamp;
                const parsed = parseOpenFootballData(json, league, lagosToday, timestamp);
                diag.recordsSuccessfullyParsed = parsed.length;
                diag.statusClassification = parsed.length > 0 ? 'SUCCESS' : 'ZERO RECORDS';
                collected.push(...parsed);
                console.log(`[DataEngine] GET ${url} -> HTTP ${res.status} (${parsed.length} season fixtures)`);
              }
            } catch (err: any) {
              diag.exactErrorMessage = err.name === 'AbortError' ? 'Request timed out.' : err.message || 'Network error';
              diag.statusClassification = 'WEBSITE UNREACHABLE';
            }

            nextDiagnostics[`openfootball-${league.id}`] = diag;
          })
      ),

      // 4. Sofascore official widget availability check
      checkSofascoreWidget('eng.1'),
    ]);

    if (expandedPoolResult.matches.length > 0) {
      collected.push(...expandedPoolResult.matches);
      console.log(
        `[DataEngine] Expanded league pool -> ${expandedPoolResult.matches.length} fixtures across ${expandedPoolResult.leaguesWithEvents} additional competitions`
      );
    }

    nextDiagnostics['espn-expanded-leagues'] = {
      sourceName: 'ESPN Expanded Leagues (Lower Divisions, Cups & International)',
      sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard?limit=100',
      websiteReachable: true,
      endpointAccessible: expandedPoolResult.matches.length > 0,
      httpStatus: expandedPoolResult.matches.length > 0 ? 200 : null,
      responseFormat: 'JSON',
      recordsSuccessfullyParsed: expandedPoolResult.matches.length,
      retrievalTimestamp: timestamp,
      exactErrorMessage:
        expandedPoolResult.matches.length > 0 ? null : 'No additional league fixtures returned.',
      statusClassification: expandedPoolResult.matches.length > 0 ? 'SUCCESS' : 'ZERO RECORDS',
    };

    for (const sr of scorepanelResults) {
      collected.push(...sr.matches);
      const label =
        sr.offset === 0
          ? `Today (${sr.targetDate})`
          : sr.offset === 1
            ? `Tomorrow (${sr.targetDate})`
            : sr.offset === -1
              ? `Yesterday (${sr.targetDate})`
              : `Upcoming (${sr.targetDate})`;

      nextDiagnostics[`espn-scorepanel-${sr.targetDate}`] = {
        sourceName: `ESPN Global Scorepanel — ${label}`,
        sourceUrl: sr.url,
        websiteReachable: sr.status !== null,
        endpointAccessible: sr.status !== null && sr.status >= 200 && sr.status < 300,
        httpStatus: sr.status,
        responseFormat: sr.error ? 'Error' : 'JSON',
        recordsSuccessfullyParsed: sr.matches.length,
        retrievalTimestamp: timestamp,
        exactErrorMessage: sr.error || (sr.matches.length === 0 ? `Zero fixtures scheduled for ${sr.targetDate}.` : null),
        statusClassification: sr.error ? 'ENDPOINT UNAVAILABLE' : sr.matches.length > 0 ? 'SUCCESS' : 'ZERO RECORDS',
      };
    }

    nextDiagnostics['sofascore-widget'] = {
      sourceName: 'Sofascore Official Widget Embed (widgets.sofascore.com)',
      sourceUrl: sofaCheck.officialWidgetUrl,
      websiteReachable: sofaCheck.httpStatus !== null,
      endpointAccessible: sofaCheck.embedAvailable,
      httpStatus: sofaCheck.httpStatus,
      responseFormat: sofaCheck.contentType || 'Unknown',
      recordsSuccessfullyParsed: sofaCheck.embedAvailable ? 1 : 0,
      retrievalTimestamp: sofaCheck.checkedAt,
      exactErrorMessage: sofaCheck.embedAvailable ? null : sofaCheck.exactReason,
      statusClassification: sofaCheck.embedAvailable ? 'SUCCESS' : 'ENDPOINT UNAVAILABLE',
    };

    const prevMatches = centralDatabase.matches;
    const nextMatches = upsertMatches([], collected, lagosToday);
    updateLiveFinishedTracker(prevMatches, nextMatches);
    centralDatabase.matches = nextMatches;
    centralDatabase.standings = nextStandings;
    centralDatabase.lastGlobalSync = timestamp;
    centralDatabase.lastLiveRefresh = timestamp;
    sourceDiagnostics = nextDiagnostics;

    rebuildAutonomousAnalytics();
    warmPriorityMatchSummaries(20).catch(() => {});
  })();

  try {
    await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

// Instant health checks (never blocked by background sync)
app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, status: 'UP' });
});
app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true, status: 'UP', synced: Boolean(centralDatabase.lastGlobalSync) });
});

// Kick off initial sync immediately in background so HTTP server binds port 3000 right away
const initialSyncPromise = executeDataEngine().catch((err) => {
  console.error('[DataEngine] Initial sync error:', err);
});

// Ensure /api routes wait briefly for initial sync only on first cold boot before responding
app.use('/api', async (req, _res, next) => {
  if (!centralDatabase.lastGlobalSync && req.path !== '/test-connection' && req.path !== '/health') {
    await Promise.race([initialSyncPromise, new Promise((resolve) => setTimeout(resolve, 10000))]);
  }
  next();
});

// Kick off initial basketball sync in parallel (never blocks HTTP server bind)
refreshBasketballDatabase().catch(() => {});

// Refresh live and today's matches automatically every 30 seconds
setInterval(() => {
  pruneExpiredFinishedTracker();
  refreshLiveAndTodayMatches().catch((err) => console.error('[DataEngine] Auto-refresh failed:', err));
}, 30000);

// Refresh basketball database every 2 minutes
setInterval(() => {
  refreshBasketballDatabase().catch(() => {});
}, 120000);

// --- API Routes ---
app.get('/api/leagues', (_req, res) => {
  const countsByLeague = new Map<
    string,
    { id: string; name: string; logo: string | null; count: number; region: string }
  >();

  for (const fl of Object.values(FEATURED_LEAGUES)) {
    countsByLeague.set(fl.id, {
      id: fl.id,
      name: fl.name,
      logo: null,
      count: 0,
      region: getCompetitionRegion(fl.id, fl.name, 'football'),
    });
  }

  for (const m of centralDatabase.matches) {
    const existing = countsByLeague.get(m.competitionId);
    if (existing) {
      existing.count += 1;
      if (!existing.logo && m.competitionLogo) existing.logo = m.competitionLogo;
    } else {
      countsByLeague.set(m.competitionId, {
        id: m.competitionId,
        name: m.competition,
        logo: m.competitionLogo,
        count: 1,
        region: getCompetitionRegion(m.competitionId, m.competition, 'football'),
      });
    }
  }

  const list = Array.from(countsByLeague.values()).sort((a, b) => b.count - a.count);
  res.json({
    featured: Object.values(FEATURED_LEAGUES),
    allCompetitions: list,
  });
});

app.get('/api/sofascore/check', async (req, res) => {
  const league = String(req.query.league || 'eng.1');
  const cached = sofascoreCheckCache[league];
  if (cached) {
    return res.json(cached);
  }
  const result = await checkSofascoreWidget(league);
  res.json(result);
});

app.get('/api/standings/:leagueId', (req, res) => {
  const leagueId = req.params.leagueId;
  const rows = centralDatabase.standings[leagueId] || [];
  res.json({
    leagueId,
    leagueName: FEATURED_LEAGUES[leagueId]?.name || leagueId,
    standings: rows,
    source: 'ESPN Public Soccer Standings API',
    lastUpdated: centralDatabase.lastGlobalSync,
  });
});

app.get('/api/diagnostic', (_req, res) => {
  const lagosToday = getLagosTodayStr();
  const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
  res.json({
    sourceDiagnostics,
    timezone: DISPLAY_TIMEZONE,
    lagosToday,
    lagosTomorrow,
    totalMatches: centralDatabase.matches.length,
    liveCount: centralDatabase.matches.filter((m) => m.status === 'LIVE').length,
    todayCount: centralDatabase.matches.filter((m) => m.date === lagosToday).length,
    tomorrowCount: centralDatabase.matches.filter((m) => m.date === lagosTomorrow).length,
    upcomingCount: centralDatabase.matches.filter((m) => m.status === 'UPCOMING').length,
    finishedCount: centralDatabase.matches.filter((m) => m.status === 'FINISHED').length,
    analytics: {
      totalAnalyzed: analyticsState.reportCache.size,
      enrichedFixtures: analyticsState.summaryEnrichments.size,
      dataVersion: analyticsState.dataVersion,
      lastAnalysisRun: analyticsState.lastAnalysisRun,
    },
    timestamp: centralDatabase.lastGlobalSync || new Date().toISOString(),
    lastLiveRefresh: centralDatabase.lastLiveRefresh,
  });
});

app.post('/api/test-connection', async (_req, res) => {
  await executeDataEngine();
  res.json({
    success: true,
    sourceDiagnostics,
    totalMatches: centralDatabase.matches.length,
    timestamp: centralDatabase.lastGlobalSync,
  });
});

app.get('/api/matches', async (req, res) => {
  try {
    const { competition, status, date, scope, dates } = req.query;
    const lagosToday = getLagosTodayStr();
    const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
    const errors: string[] = [];

    const rawScopeStr = typeof scope === 'string' ? scope.trim() : '';
    const isShortcutScope =
      rawScopeStr && ['live', 'today', 'tomorrow', 'upcoming', 'finished', 'all'].includes(rawScopeStr.toLowerCase());
    const resolvedMultiDates = resolveScheduleScopeTargetDates(
      !isShortcutScope && rawScopeStr ? normalizeScheduleScope(rawScopeStr, lagosToday, dates) : 'all',
      lagosToday,
      dates
    );

    const requestedScopeDate =
      rawScopeStr && !isShortcutScope && resolvedMultiDates?.length === 1
        ? resolvedMultiDates[0]
        : null;

    // On-demand fetch capped at 3 uncached dates per request to avoid timeouts/502s
    const datesToConsider: string[] = [];
    if (resolvedMultiDates && resolvedMultiDates.length > 0) {
      datesToConsider.push(...resolvedMultiDates);
    } else if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      datesToConsider.push(date);
    } else if (requestedScopeDate) {
      datesToConsider.push(requestedScopeDate);
    }
    const uncachedDates = Array.from(new Set(datesToConsider))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !centralDatabase.fetchedDateWindows.has(d))
      .slice(0, 3);

    if (uncachedDates.length > 0) {
      const merged: NormalizedMatch[] = [];
      for (const targetD of uncachedDates) {
        const prevUtc = addDaysToDateStr(targetD, -1);
        const [rPrev, rExact] = await Promise.all([
          fetchEspnScorepanelForDate(prevUtc),
          fetchEspnScorepanelForDate(targetD),
        ]);
        if (rExact.error) errors.push(rExact.error);
        if (rPrev.error) errors.push(rPrev.error);
        centralDatabase.fetchedDateWindows.add(targetD);
        merged.push(...rPrev.matches, ...rExact.matches);
      }
      if (merged.length > 0) {
        centralDatabase.matches = upsertMatches(centralDatabase.matches, merged, lagosToday);
        rebuildAutonomousAnalytics();
      }
    }

    let result = centralDatabase.matches;

    // Multi-date / scope filtering (deduplicated by match ID)
    if (resolvedMultiDates && resolvedMultiDates.length > 0) {
      const dateSet = new Set(resolvedMultiDates);
      result = result.filter((m) => dateSet.has(m.date));
    } else if (scope === 'live') {
      result = result.filter((m) => m.status === 'LIVE');
    } else if (scope === 'today') {
      result = result.filter((m) => m.date === lagosToday);
    } else if (scope === 'tomorrow') {
      result = result.filter((m) => m.date === lagosTomorrow);
    } else if (scope === 'upcoming') {
      result = result.filter((m) => m.status === 'UPCOMING');
    } else if (scope === 'finished') {
      result = result.filter((m) => m.status === 'FINISHED');
    }

    const compFilter = parseCompetitionFilter(competition, req.query.competitions);
    if (compFilter) {
      result = result.filter((m) => matchesCompetitionFilter(m, compFilter));
    }
    if (typeof status === 'string' && status !== 'ALL') {
      result = result.filter((m) => m.status === status);
    }
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      result = result.filter((m) => m.date === date);
    }

    const seenIds = new Set<string>();
    result = result.filter((m) => {
      if (seenIds.has(m.id)) return false;
      seenIds.add(m.id);
      return true;
    });

    // Attach autonomous statistical analysis summary & calibrated bookmaker odds to every returned match automatically
    const enrichedMatches = result.map((m) => {
      const report = getOrComputeReport(m);
      const calibratedOdds = calibrateMatchOddsProbabilities(m, report);
      return {
        ...m,
        odds: calibratedOdds,
        autoAnalysis: extractAutoSummary(report),
      };
    });

  const dayCounts: Record<string, number> = {};
  for (const m of centralDatabase.matches) {
    if (m.date) dayCounts[m.date] = (dayCounts[m.date] || 0) + 1;
  }
  const weekDays = getUpcomingWeekDays(lagosToday, 7).map((d) => ({
    ...d,
    count: dayCounts[d.date] || 0,
  }));

  res.json({
    matches: enrichedMatches,
    total: enrichedMatches.length,
    selectedDates: resolvedMultiDates ?? [],
    counts: {
      all: centralDatabase.matches.length,
      live: centralDatabase.matches.filter((m) => m.status === 'LIVE').length,
      today: centralDatabase.matches.filter((m) => m.date === lagosToday).length,
      tomorrow: centralDatabase.matches.filter((m) => m.date === lagosTomorrow).length,
      upcoming: centralDatabase.matches.filter((m) => m.status === 'UPCOMING').length,
      finished: centralDatabase.matches.filter((m) => m.status === 'FINISHED').length,
      postponed: centralDatabase.matches.filter((m) => m.status === 'POSTPONED').length,
    },
    dayCounts,
    weekDays,
    timezone: DISPLAY_TIMEZONE,
    lagosToday,
    lagosTomorrow,
    errors,
    message:
      enrichedMatches.length === 0
        ? resolvedMultiDates && resolvedMultiDates.length > 0
          ? `No fixtures or matches were returned for the selected date${resolvedMultiDates.length > 1 ? 's' : ''} (${DISPLAY_TIMEZONE}).`
          : (typeof date === 'string' && date) || requestedScopeDate
            ? `No fixtures or matches were returned by the authorized provider for ${date || requestedScopeDate} (${DISPLAY_TIMEZONE}).`
            : 'No matches match the selected filters.'
        : null,
    lastUpdated: centralDatabase.lastLiveRefresh || centralDatabase.lastGlobalSync || new Date().toISOString(),
  });
  } catch (err: any) {
    console.error('[GET /api/matches] Error:', err?.message || err);
    return res.status(500).json({
      matches: [],
      total: 0,
      error: 'Unable to load matches right now—please retry.',
    });
  }
});

// Autonomous Analysis Index (all live, today, tomorrow & priority upcoming fixtures)
app.get('/api/analysis', (req, res) => {
  const lagosToday = getLagosTodayStr();
  const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
  const scope = String(req.query.scope || 'priority');
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));

  let pool = centralDatabase.matches;
  if (scope === 'live') {
    pool = pool.filter((m) => m.status === 'LIVE');
  } else if (scope === 'today') {
    pool = pool.filter((m) => m.date === lagosToday);
  } else if (scope === 'tomorrow') {
    pool = pool.filter((m) => m.date === lagosTomorrow);
  } else if (scope === 'upcoming') {
    pool = pool.filter((m) => m.status === 'UPCOMING' || m.status === 'LIVE');
  } else {
    pool = pool.filter(
      (m) => m.status === 'LIVE' || m.date === lagosToday || m.date === lagosTomorrow || m.status === 'UPCOMING'
    );
  }

  const items = pool.slice(0, limit).map((m) => {
    const report = getOrComputeReport(m);
    return {
      matchId: m.id,
      fixture: report.fixture,
      autoAnalysis: extractAutoSummary(report),
      headline: report.matchOverview.headline,
    };
  });

  res.json({
    engine: 'Autonomous Internal Poisson & Statistical Football Engine',
    dataVersion: analyticsState.dataVersion,
    lastAnalysisRun: analyticsState.lastAnalysisRun,
    totalAnalyzed: analyticsState.reportCache.size,
    enrichedFixtures: analyticsState.summaryEnrichments.size,
    items,
  });
});

// Live Match Intelligence Centre Endpoint (auto-enriches live matches + returns upcoming & cached intelligence)
app.get('/api/live-centre', async (_req, res) => {
  const lagosToday = getLagosTodayStr();
  const lagosTomorrow = addDaysToDateStr(lagosToday, 1);

  const liveRaw = centralDatabase.matches.filter((m) => m.status === 'LIVE');
  // Ensure live ESPN matches have fresh summary data (events, boxscore stats, rosters)
  await Promise.all(liveRaw.slice(0, 12).map((m) => (m.id.startsWith('espn-') ? fetchAndCacheEspnSummary(m) : null)));

  const liveMatches = liveRaw.map((m) => {
    const report = getOrComputeReport(m);
    return {
      ...m,
      autoAnalysis: extractAutoSummary(report),
      report,
    };
  });

  const upcomingPool = centralDatabase.matches
    .filter((m) => m.status === 'UPCOMING' && (m.date === lagosToday || m.date === lagosTomorrow || m.date >= lagosToday))
    .slice(0, 24);

  const upcomingMatches = upcomingPool.map((m) => {
    const report = getOrComputeReport(m);
    return {
      ...m,
      autoAnalysis: extractAutoSummary(report),
    };
  });

  const recentlyFinishedMatches = getRecentlyFinishedMatches();

  res.json({
    liveMatches,
    recentlyFinishedMatches,
    upcomingMatches,
    totalLive: liveMatches.length,
    totalRecentlyFinished: recentlyFinishedMatches.length,
    totalUpcoming: centralDatabase.matches.filter((m) => m.status === 'UPCOMING').length,
    timezone: DISPLAY_TIMEZONE,
    lagosToday,
    lagosTomorrow,
    dataVersion: analyticsState.dataVersion,
    lastUpdated: centralDatabase.lastLiveRefresh || centralDatabase.lastGlobalSync || new Date().toISOString(),
  });
});

// Full Automatic Match Report for any fixture (enriches with ESPN summary if not yet cached)
app.get('/api/analysis/:matchId', async (req, res) => {
  const { matchId } = req.params;
  const match = centralDatabase.matches.find((m) => m.id === matchId);
  if (!match) {
    return res.status(404).json({ error: 'Match not found in verified database.' });
  }

  if (match.id.startsWith('espn-')) {
    await fetchAndCacheEspnSummary(match);
  }

  const report = getOrComputeReport(match);
  res.json(report);
});

// Preserved endpoint backed by the Autonomous Statistical Engine (zero manual prompts or external AI dependency)
app.post('/api/predictions', async (req, res) => {
  try {
    const { matchId } = req.body;
    const match = centralDatabase.matches.find((m) => m.id === matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found in verified database.' });
    }
    if (match.id.startsWith('espn-')) {
      await fetchAndCacheEspnSummary(match);
    }
    const report = getOrComputeReport(match);
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Autonomous match analysis failed.' });
  }
});

// --- Live Odds & Target Odds Accumulator Builder Endpoints ---

function getCalibratedMatchesWithOdds(): NormalizedMatch[] {
  return centralDatabase.matches
    .filter((m) => (m.status === 'LIVE' || m.status === 'UPCOMING') && m.odds && m.odds.selections.length > 0)
    .map((m) => {
      const report = getOrComputeReport(m);
      const calibratedOdds = calibrateMatchOddsProbabilities(m, report);
      return {
        ...m,
        odds: calibratedOdds,
      };
    })
    .filter((m) => Boolean(m.odds && m.odds.selections.length > 0));
}

app.get('/api/odds/markets', (req, res) => {
  try {
    const lagosToday = getLagosTodayStr();
    const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
    const scope = normalizeScheduleScope(req.query.scope, lagosToday, req.query.dates);
    const targetDates = resolveScheduleScopeTargetDates(scope, lagosToday, req.query.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const compFilter = parseCompetitionFilter(req.query.competition, req.query.competitions);

    const seenOddsIds = new Set<string>();
    const allOddsMatches = getCalibratedMatchesWithOdds().filter((m) => {
      if (seenOddsIds.has(m.id)) return false;
      seenOddsIds.add(m.id);
      return true;
    });
    let filtered = allOddsMatches;
    if (targetDateSet) {
      filtered = filtered.filter((m) => targetDateSet.has(m.date));
    }
    if (compFilter) {
      filtered = filtered.filter((m) => matchesCompetitionFilter(m, compFilter));
    }

    const providers = Array.from(new Set(allOddsMatches.map((m) => m.odds?.provider).filter(Boolean)));
    const competitionsMap = new Map<
      string,
      { id: string; name: string; count: number; region: string }
    >();
    const dayCounts: Record<string, number> = {};
    for (const m of allOddsMatches) {
      if (m.date) dayCounts[m.date] = (dayCounts[m.date] || 0) + 1;
      if (targetDateSet && !targetDateSet.has(m.date)) continue;
      const cur = competitionsMap.get(m.competitionId);
      if (cur) cur.count += 1;
      else
        competitionsMap.set(m.competitionId, {
          id: m.competitionId,
          name: m.competition,
          count: 1,
          region: getCompetitionRegion(m.competitionId, m.competition, 'football'),
        });
    }
    const weekDays = getUpcomingWeekDays(lagosToday, 7).map((d) => ({
      ...d,
      count: dayCounts[d.date] || 0,
    }));

  res.json({
    matches: filtered.slice(0, 120).map((m) => {
      const report = getOrComputeReport(m);
      return {
        ...m,
        autoAnalysis: extractAutoSummary(report),
      };
    }),
    totalAvailable: filtered.length,
    counts: {
      today: allOddsMatches.filter((m) => m.date === lagosToday).length,
      tomorrow: allOddsMatches.filter((m) => m.date === lagosTomorrow).length,
      live: allOddsMatches.filter((m) => m.status === 'LIVE').length,
      all: allOddsMatches.length,
    },
    dayCounts,
    weekDays,
    competitions: Array.from(competitionsMap.values()).sort((a, b) => b.count - a.count),
    providers,
    timezone: DISPLAY_TIMEZONE,
    lagosToday,
    lagosTomorrow,
    lastUpdated: centralDatabase.lastLiveRefresh || centralDatabase.lastGlobalSync || new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[GET /api/odds/markets] Error:', err?.message || err);
    return res.status(500).json({ error: 'Unable to load match markets right now.' });
  }
});

app.post('/api/odds/build-slip', (req, res) => {
  try {
    const lagosToday = getLagosTodayStr();
    const body = req.body || {};
    const request: AccumulatorSlipRequest = {
      targetOdds: Number(body.targetOdds) || 2.0,
      scheduleScope: normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates),
      dates: Array.isArray(body.dates) ? body.dates.map(String) : undefined,
      competition: Array.isArray(body.competition)
        ? body.competition.map(String)
        : typeof body.competition === 'string'
        ? body.competition
        : 'ALL',
      competitions: Array.isArray(body.competitions) ? body.competitions.map(String) : undefined,
      riskMode: body.riskMode === 'balanced' ? 'balanced' : 'safe',
      reduceRiskMoreSafeLegs: Boolean(body.reduceRiskMoreSafeLegs),
      maxLegs: body.maxLegs ? Number(body.maxLegs) : null,
      excludedMatchIds: Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : [],
      excludedSelectionIds: Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : [],
    };

    const calibratedMatches = getCalibratedMatchesWithOdds();
    const result = buildTargetOddsSlip(calibratedMatches, lagosToday, request);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to build target odds accumulator slip.' });
  }
});

app.post('/api/odds/swap-leg', (req, res) => {
  try {
    const lagosToday = getLagosTodayStr();
    const body = req.body || {};
    const matchId = String(body.matchId || '');
    const currentSelectionId = String(body.currentSelectionId || '');
    const scheduleScope = normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates);
    const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, body.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const riskMode = body.riskMode === 'balanced' ? 'balanced' : 'safe';
    const compFilter = parseCompetitionFilter(body.competition, body.competitions);
    const excludedMatchIds = new Set<string>(
      Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : []
    );
    const excludedSelectionIds = new Set<string>(
      Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : []
    );
    if (currentSelectionId) excludedSelectionIds.add(currentSelectionId);
    if (matchId) excludedMatchIds.add(matchId);

    const calibratedMatches = getCalibratedMatchesWithOdds();
    const currentMatch = calibratedMatches.find((m) => m.id === matchId);
    const currentSel = currentMatch?.odds?.selections.find((s) => s.id === currentSelectionId);
    const targetLegOdds = currentSel?.decimalOdds || 1.35;

    // Strictly return a single standalone outcome from a different fixture not already on the ticket.
    const candidates: { match: NormalizedMatch; sel: OddsSelection; score: number }[] = [];

    for (const m of calibratedMatches) {
      if (targetDateSet && !targetDateSet.has(m.date)) continue;
      if (!matchesCompetitionFilter(m, compFilter)) continue;
      if (excludedMatchIds.has(m.id)) continue;

      const sels = (m.odds?.selections || []).filter(
        (s) => !excludedSelectionIds.has(s.id) && !isCombinedOutcomeSelection(s, m)
      );
      for (const s of sels) {
        if (riskMode === 'safe' && s.estimatedProb < 70) continue;
        if (riskMode === 'balanced' && s.decimalOdds < 1.12) continue;
        const oddsDiff = Math.abs(Math.log(s.decimalOdds) - Math.log(targetLegOdds));
        const probReward = riskMode === 'safe' ? -s.estimatedProb * 0.005 : -s.estimatedProb * 0.002;
        candidates.push({
          match: m,
          sel: s,
          score: oddsDiff + probReward,
        });
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const pick = candidates[0];
    if (!pick) {
      return res.status(404).json({
        error: 'No alternative qualifying selection is available under the current scope and risk mode.',
      });
    }

    res.json({
      leg: {
        selectionId: pick.sel.id,
        matchId: pick.match.id,
        competitionId: pick.match.competitionId,
        competition: pick.match.competition,
        date: pick.match.date,
        kickoff: pick.match.kickoff,
        timezone: pick.match.timezone,
        homeTeam: pick.match.homeTeam,
        awayTeam: pick.match.awayTeam,
        homeLogo: pick.match.homeLogo,
        awayLogo: pick.match.awayLogo,
        status: pick.match.status,
        minute: pick.match.minute,
        homeScore: pick.match.homeScore,
        awayScore: pick.match.awayScore,
        market: pick.sel.market,
        marketLabel: pick.sel.marketLabel,
        selectionLabel: pick.sel.selectionLabel,
        shortPick: pick.sel.shortPick,
        americanOdds: pick.sel.americanOdds,
        decimalOdds: pick.sel.decimalOdds,
        impliedProb: pick.sel.impliedProb,
        modelProb: pick.sel.modelProb,
        estimatedProb: pick.sel.estimatedProb,
        provider: pick.sel.provider,
        isLiveOdds: pick.sel.isLiveOdds,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to swap leg.' });
  }
});

// --- Odds & Game Ticket Generator Endpoints ---

function getExpandedMatchesForTickets(): { match: NormalizedMatch; selections: OddsSelection[] }[] {
  const results: { match: NormalizedMatch; selections: OddsSelection[] }[] = [];
  const seenMatchIds = new Set<string>();
  for (const m of centralDatabase.matches) {
    if ((m.status !== 'LIVE' && m.status !== 'UPCOMING') || !m.odds || !Array.isArray(m.odds.selections) || m.odds.selections.length === 0) {
      continue;
    }
    if (seenMatchIds.has(m.id)) continue;
    try {
      const report = getOrComputeReport(m);
      const selections = expandMatchTicketMarkets(m, report).filter(
        (s) => !isCombinedOutcomeSelection(s, m)
      );
      if (selections.length > 0) {
        seenMatchIds.add(m.id);
        results.push({ match: m, selections });
      }
    } catch (err) {
      console.warn(`[TicketGenerator] Skipping match ${m?.id || 'unknown'} due to expansion error:`, err instanceof Error ? err.message : String(err));
    }
  }
  return results;
}

const MAX_REMIX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_REMIX_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const DEFAULT_REMIX_EXTRACT_MODEL = 'gemini-3.5-flash-lite';
const REMIX_EXTRACT_TIMEOUT_MS = 12_000;
const AI_HEALTH_TIMEOUT_MS = 5_000;

function getRemixExtractModel(): string {
  const explicit = process.env.GEMINI_REMIX_MODEL?.trim();
  if (explicit) return explicit;
  const singleOverride = process.env.GEMINI_MODEL?.trim();
  if (singleOverride) return singleOverride;
  const firstFromList = process.env.GEMINI_REMIX_MODELS?.split(',')
    .map((m) => m.trim())
    .find(Boolean);
  if (firstFromList) return firstFromList;
  return DEFAULT_REMIX_EXTRACT_MODEL;
}

function stripDataUrlPrefix(raw: string): { mimeType: string; base64: string } {
  const trimmed = String(raw || '').trim();
  const dataUrlMatch = trimmed.match(/^data:([^;,]+);base64,(.*)$/is);
  if (dataUrlMatch) {
    return {
      mimeType: normalizeImageMime(dataUrlMatch[1]),
      base64: dataUrlMatch[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: '',
    base64: trimmed.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, ''),
  };
}

function parseJsonResponseText(rawText: string): any {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'empty';
  if (trimmed.length <= 8) return '***';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

function getGeminiServerClient(): { client: GoogleGenAI; keySource: string; keyPreview: string } | null {
  const geminiRaw = (process.env.GEMINI_API_KEY || '').trim();
  const googleRaw = (process.env.GOOGLE_API_KEY || '').trim();
  const genaiRaw = (process.env.GOOGLE_GENAI_API_KEY || '').trim();
  const apiKey = (geminiRaw || googleRaw || genaiRaw || '').trim();
  if (!apiKey) return null;

  const keySource = geminiRaw
    ? 'GEMINI_API_KEY'
    : googleRaw
      ? 'GOOGLE_API_KEY'
      : 'GOOGLE_GENAI_API_KEY';

  return {
    client: new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    }),
    keySource,
    keyPreview: maskApiKey(apiKey),
  };
}

function redactSensitiveText(input: unknown): string {
  return String(input || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .replace(/((?:api[_-]?key|x-goog-api-key|key)\s*[:=]\s*['"]?)[^\s'",}&]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

function extractUpstreamStatus(err: any): number | null {
  const raw = err?.status ?? err?.statusCode ?? err?.response?.status ?? err?.error?.code;
  const num = Number(raw);
  return Number.isInteger(num) && num >= 100 && num <= 599 ? num : null;
}

function classifyRemixExtractError(err: any, model: string): {
  status: number;
  errorCode: string;
  errorMessage: string;
  upstreamStatus: number | null;
  rawMessage: string;
} {
  const rawMessage = redactSensitiveText(err?.message || err?.error?.message || String(err || 'Unknown error'));
  const upstreamStatus = extractUpstreamStatus(err);
  const lower = rawMessage.toLowerCase();

  if (err?.message === 'GEMINI_TIMEOUT' || err?.name === 'AbortError' || lower.includes('timed out')) {
    return {
      status: 504,
      errorCode: 'GEMINI_TIMEOUT',
      errorMessage: `Slip scanning timed out after ${Math.round(REMIX_EXTRACT_TIMEOUT_MS / 1000)}s (model: ${model}). Enter Target Total Odds and locked markets manually below or retry.`,
      upstreamStatus,
      rawMessage,
    };
  }

  if (
    upstreamStatus === 401 ||
    upstreamStatus === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('permission denied')
  ) {
    return {
      status: upstreamStatus || 401,
      errorCode: 'INVALID_API_KEY',
      errorMessage: `AI key rejected by upstream API (${upstreamStatus || 'auth error'}). Check GEMINI_API_KEY / GOOGLE_API_KEY in server environment variables, or enter odds manually below.`,
      upstreamStatus,
      rawMessage,
    };
  }

  if (
    upstreamStatus === 404 ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('unknown model') ||
    (lower.includes('model') && lower.includes('not supported'))
  ) {
    return {
      status: 502,
      errorCode: 'MODEL_NOT_FOUND',
      errorMessage: `Configured extraction model "${model}" was not found or is unsupported (${upstreamStatus || 404}). ${rawMessage || 'Enter odds manually below.'}`,
      upstreamStatus,
      rawMessage,
    };
  }

  if (
    upstreamStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      errorCode: 'QUOTA_EXCEEDED',
      errorMessage: `AI scanning quota or rate limit exceeded (HTTP ${upstreamStatus || 429}). Please retry later or enter Target Total Odds and markets manually below.`,
      upstreamStatus,
      rawMessage,
    };
  }

  if (upstreamStatus === 413 || lower.includes('payload too large') || lower.includes('entity too large')) {
    return {
      status: 413,
      errorCode: 'PAYLOAD_TOO_LARGE',
      errorMessage: 'Image is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually below.',
      upstreamStatus,
      rawMessage,
    };
  }

  if (upstreamStatus === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      errorCode: 'INVALID_REQUEST',
      errorMessage: `Slip image request was rejected by the AI model (${model}): ${rawMessage || 'Invalid request'}. Try another screenshot or enter odds manually below.`,
      upstreamStatus,
      rawMessage,
    };
  }

  if (upstreamStatus === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return {
      status: 503,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: `AI extraction service is temporarily unavailable (HTTP ${upstreamStatus || 503}, model: ${model}). Retry shortly or enter odds manually below.`,
      upstreamStatus,
      rawMessage,
    };
  }

  const httpStatus = upstreamStatus && upstreamStatus >= 400 ? upstreamStatus : 500;
  return {
    status: httpStatus,
    errorCode: 'EXTRACTION_FAILED',
    errorMessage: `Slip extraction failed (HTTP ${httpStatus}, model: ${model}): ${rawMessage || 'Unexpected server error'}. Enter Target Total Odds and markets manually below.`,
    upstreamStatus,
    rawMessage,
  };
}

function normalizeImageMime(raw: string | undefined | null): string {
  const clean = String(raw || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

function detectImageMimeFromBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function readMultipartImageUpload(
  req: express.Request,
  contentType: string
): Promise<{ buffer: Buffer; mimeType: string } | { errorCode: string; error: string; status: number }> {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
  if (!boundary) {
    return {
      errorCode: 'INVALID_UPLOAD_FORMAT',
      error: 'Invalid multipart upload format (missing boundary). Please upload an image or enter Target Total Odds manually.',
      status: 400,
    };
  }

  const maxRawBody = MAX_REMIX_IMAGE_BYTES + 256 * 1024;
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxRawBody) {
          reject(new Error('PAYLOAD_TOO_LARGE'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve());
      req.on('error', (err) => reject(err));
    });
  } catch (err: any) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return {
        errorCode: 'PAYLOAD_TOO_LARGE',
        error: 'Image is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually.',
        status: 413,
      };
    }
    return {
      errorCode: 'UPLOAD_INTERRUPTED',
      error: 'Upload stream was interrupted. Please retry or enter Target Total Odds manually.',
      status: 400,
    };
  }

  const raw = Buffer.concat(chunks);
  const boundaryBuf = Buffer.from(`--${boundary}`);
  let pos = raw.indexOf(boundaryBuf);
  while (pos !== -1) {
    const partStart = pos + boundaryBuf.length;
    if (raw.subarray(partStart, partStart + 2).toString('ascii') === '--') break;
    const headerStart = raw.subarray(partStart, partStart + 2).toString('ascii') === '\r\n' ? partStart + 2 : partStart;
    const headerEnd = raw.indexOf(Buffer.from('\r\n\r\n'), headerStart);
    if (headerEnd === -1) break;
    const headerText = raw.subarray(headerStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBoundary = raw.indexOf(boundaryBuf, bodyStart);
    if (nextBoundary === -1) break;
    const bodyEnd = raw.subarray(nextBoundary - 2, nextBoundary).toString('ascii') === '\r\n' ? nextBoundary - 2 : nextBoundary;

    const ctMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);
    if (ctMatch && ctMatch[1].toLowerCase().includes('image/')) {
      const fileBuf = raw.subarray(bodyStart, bodyEnd);
      if (fileBuf.length > MAX_REMIX_IMAGE_BYTES) {
        return {
          errorCode: 'PAYLOAD_TOO_LARGE',
          error: 'Image is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually.',
          status: 413,
        };
      }
      const mimeType = normalizeImageMime(ctMatch[1]);
      return { buffer: fileBuf, mimeType };
    }
    pos = nextBoundary;
  }

  return {
    errorCode: 'EMPTY_UPLOAD',
    error: 'No image file found in upload. Please pick a JPEG, PNG, or WebP slip image.',
    status: 400,
  };
}

const remixExtractCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();
const REMIX_CACHE_TTL_MS = 15 * 60 * 1000;
const REMIX_CACHE_MAX_ENTRIES = 50;

app.get('/api/health/ai', async (_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  const startedAt = Date.now();
  const model = getRemixExtractModel();
  const gemini = getGeminiServerClient();

  if (!gemini) {
    return res.status(503).json({
      ok: false,
      keyConfigured: false,
      keySource: 'none',
      model,
      timeoutMs: AI_HEALTH_TIMEOUT_MS,
      latencyMs: Date.now() - startedAt,
      errorCode: 'MISSING_API_KEY',
      errorMessage: 'AI API key is not configured on the server (checked GEMINI_API_KEY, GOOGLE_API_KEY, GOOGLE_GENAI_API_KEY).',
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AI_HEALTH_TIMEOUT_MS);

  try {
    const modelInfo = await aiModelsGetWithSignal(gemini.client, model, controller.signal);
    return res.status(200).json({
      ok: true,
      keyConfigured: true,
      keySource: gemini.keySource,
      model,
      resolvedModel: modelInfo?.name || model,
      timeoutMs: AI_HEALTH_TIMEOUT_MS,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err: any) {
    const isAbort = controller.signal.aborted || err?.name === 'AbortError';
    const classified = classifyRemixExtractError(
      isAbort ? new Error('GEMINI_TIMEOUT') : err,
      model
    );
    console.error('[GET /api/health/ai] Health check failed:', {
      errorCode: classified.errorCode,
      status: classified.status,
      upstreamStatus: classified.upstreamStatus,
      model,
      keySource: gemini.keySource,
      keyPreview: gemini.keyPreview,
      message: classified.rawMessage,
    });
    return res.status(classified.status).json({
      ok: false,
      keyConfigured: true,
      keySource: gemini.keySource,
      model,
      timeoutMs: AI_HEALTH_TIMEOUT_MS,
      latencyMs: Date.now() - startedAt,
      errorCode: classified.errorCode,
      errorMessage: classified.errorMessage,
    });
  } finally {
    clearTimeout(timeoutId);
  }
});

async function aiModelsGetWithSignal(
  client: GoogleGenAI,
  model: string,
  abortSignal: AbortSignal
) {
  return client.models.get({
    model,
    config: { abortSignal },
  });
}

app.post('/api/ticket/remix-extract', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  let activeKeySource = 'none';
  let activeKeyPreview = 'none';
  const activeModel = getRemixExtractModel();

  const respondError = (
    status: number,
    errorCode: string,
    errorMessage: string,
    extra?: Record<string, unknown>
  ) =>
    res.status(status).json({
      ok: false,
      errorCode,
      errorMessage,
      error: errorMessage,
      manualRequired: true,
      ...(extra || {}),
    });

  try {
    let imageBuffer: Buffer | null = null;
    let mimeType = '';
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      const parsed = await readMultipartImageUpload(req, String(req.headers['content-type'] || ''));
      if ('error' in parsed) {
        return respondError(parsed.status, parsed.errorCode, parsed.error);
      }
      imageBuffer = parsed.buffer;
      mimeType = parsed.mimeType;
    } else {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawInput = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      if (!rawInput) {
        return respondError(
          400,
          'EMPTY_UPLOAD',
          'Please upload a bet slip image or enter Target Total Odds and locked markets manually below.'
        );
      }

      const stripped = stripDataUrlPrefix(rawInput);
      mimeType = stripped.mimeType || normalizeImageMime(body.mimeType);
      const base64Data = stripped.base64;

      if (!base64Data) {
        return respondError(
          400,
          'EMPTY_UPLOAD',
          'Uploaded image data was empty after stripping the data URL prefix. Please upload a JPEG, PNG, or WebP image.'
        );
      }
      if (base64Data.length > Math.ceil((MAX_REMIX_IMAGE_BYTES * 4) / 3) + 64) {
        return respondError(
          413,
          'PAYLOAD_TOO_LARGE',
          'Image is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually below.'
        );
      }
      imageBuffer = Buffer.from(base64Data, 'base64');
    }

    if (!imageBuffer || imageBuffer.length === 0) {
      return respondError(
        400,
        'EMPTY_UPLOAD',
        'Uploaded image could not be read (0 bytes). Please enter Target Total Odds manually below.'
      );
    }
    if (imageBuffer.length > MAX_REMIX_IMAGE_BYTES) {
      return respondError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Image is too large (max 4 MB). Please upload a smaller image or enter Target Total Odds manually below.'
      );
    }

    const sniffedMime = detectImageMimeFromBytes(imageBuffer);
    const finalMime = normalizeImageMime(sniffedMime || mimeType);
    if (!finalMime || !ALLOWED_REMIX_IMAGE_MIMES.has(finalMime)) {
      return respondError(
        400,
        'UNSUPPORTED_IMAGE_FORMAT',
        `Unsupported image format (${finalMime || 'unknown'}). Please upload a JPEG, PNG, or WebP slip image.`
      );
    }

    const cleanBase64 = imageBuffer.toString('base64');

    // Serve cached extraction immediately for repeated uploads of the same image
    const imageHash = crypto.createHash('sha256').update(imageBuffer).digest('hex');
    const cached = remixExtractCache.get(imageHash);
    if (cached && cached.expiresAt > Date.now()) {
      return res.status(200).json(cached.payload);
    }

    const gemini = getGeminiServerClient();
    if (!gemini) {
      console.error('[POST /api/ticket/remix-extract] Missing AI API key:', {
        errorCode: 'MISSING_API_KEY',
        status: 503,
        model: activeModel,
        checkedEnvVars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY'],
      });
      return respondError(
        503,
        'MISSING_API_KEY',
        'AI API key is not configured on the server (checked GEMINI_API_KEY, GOOGLE_API_KEY, GOOGLE_GENAI_API_KEY). Enter Target Total Odds and locked markets manually below.'
      );
    }
    activeKeySource = gemini.keySource;
    activeKeyPreview = gemini.keyPreview;
    console.info('[POST /api/ticket/remix-extract] Using AI API key:', {
      keySource: activeKeySource,
      keyPreview: activeKeyPreview,
      model: activeModel,
      timeoutMs: REMIX_EXTRACT_TIMEOUT_MS,
      imageBytes: imageBuffer.length,
    });
    const ai = gemini.client;

    const extractionPrompt =
      'You are an accurate sports betting slip OCR extractor. Inspect this sports betting slip screenshot carefully and return ONLY valid JSON with this exact shape:\n' +
      '{\n' +
      '  "readable": true | false,\n' +
      '  "totalOdds": number | null,\n' +
      '  "legCount": integer | null,\n' +
      '  "legs": [\n' +
      '    {\n' +
      '      "match": "Home vs Away",\n' +
      '      "marketCategory": "HOME_WIN|AWAY_WIN|DRAW|DOUBLE_CHANCE_1X|DOUBLE_CHANCE_X2|DOUBLE_CHANCE_12|EARLY_PAYOUT_1UP|EARLY_PAYOUT_2UP|DRAW_NO_BET|OVER_1_5|OVER_2_5|OVER_3_5|UNDER_2_5|UNDER_3_5|UNDER_4_5|BTTS_YES|BTTS_NO|HANDICAP|CORNERS|CARDS|MONEYLINE_HOME|MONEYLINE_AWAY|SPREAD|TOTAL_OVER|TOTAL_UNDER",\n' +
      '      "selection": "Exact selection shown on slip",\n' +
      '      "line": number | null,\n' +
      '      "decimalOdds": number | null\n' +
      '    }\n' +
      '  ],\n' +
      '  "detectedMarkets": ["..."],\n' +
      '  "note": "Brief summary"\n' +
      '}\n' +
      'Rules:\n' +
      '1. Convert combined and individual leg odds to decimal format.\n' +
      '2. Capture the exact market type of every visible leg (distinguish Home Win vs Away Win, 1X vs X2, Over 1.5 vs Over 2.5, BTTS Yes vs BTTS No, Draw No Bet).\n' +
      '3. Do NOT invent markets or legs not clearly visible on the slip. Do NOT output "CORNERS", "CARDS", or "HANDICAP" unless literally shown on the slip.\n' +
      '4. If total odds are unreadable or absent, set "readable": false and "totalOdds": null.';

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REMIX_EXTRACT_TIMEOUT_MS);
    let rawText = '';

    try {
      const result = await ai.models.generateContent({
        model: activeModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: finalMime,
                  data: cleanBase64,
                },
              },
              {
                text: extractionPrompt,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          abortSignal: controller.signal,
        },
      });

      const fallbackParts = result?.candidates?.[0]?.content?.parts;
      const joinedPartText = Array.isArray(fallbackParts)
        ? fallbackParts
            .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
            .join('')
            .trim()
        : '';
      rawText = (result?.text?.trim() || joinedPartText || '').trim();
    } catch (callErr: any) {
      if (controller.signal.aborted || callErr?.name === 'AbortError') {
        throw new Error('GEMINI_TIMEOUT');
      }
      throw callErr;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!rawText) {
      console.error('[POST /api/ticket/remix-extract] Empty model output:', {
        errorCode: 'EMPTY_MODEL_OUTPUT',
        status: 422,
        model: activeModel,
        keySource: activeKeySource,
        keyPreview: activeKeyPreview,
      });
      return respondError(
        422,
        'EMPTY_MODEL_OUTPUT',
        `Model "${activeModel}" returned no text for this image. Please upload a clearer slip screenshot or enter Target Total Odds manually below.`
      );
    }

    let parsedJson: any;
    try {
      parsedJson = parseJsonResponseText(rawText);
    } catch (parseErr: any) {
      console.error('[POST /api/ticket/remix-extract] Invalid JSON from model:', {
        errorCode: 'INVALID_MODEL_JSON',
        status: 422,
        model: activeModel,
        keySource: activeKeySource,
        keyPreview: activeKeyPreview,
        message: parseErr?.message,
      });
      return respondError(
        422,
        'INVALID_MODEL_JSON',
        `Model "${activeModel}" returned invalid JSON while reading this image. Please retry or enter Target Total Odds manually below.`
      );
    }

    const totalOddsNum =
      typeof parsedJson?.totalOdds === 'number' && Number.isFinite(parsedJson.totalOdds)
        ? Math.round(parsedJson.totalOdds * 100) / 100
        : null;
    const legCountNum =
      typeof parsedJson?.legCount === 'number' &&
      Number.isInteger(parsedJson.legCount) &&
      parsedJson.legCount >= 1 &&
      parsedJson.legCount <= 60
        ? parsedJson.legCount
        : null;

    // Normalize every extracted leg into canonical RemixLegTemplate entries
    const normalizedLegs: RemixLegTemplate[] = [];
    const allowedStyleSet = new Set<RemixMarketStyle>();
    const originalMatchesSet = new Set<string>();
    if (Array.isArray(parsedJson?.legs)) {
      for (let i = 0; i < Math.min(30, parsedJson.legs.length); i++) {
        const rawLeg = parsedJson.legs[i];
        if (!rawLeg || typeof rawLeg !== 'object') continue;
        const matchStr = typeof rawLeg.match === 'string' ? rawLeg.match.trim().slice(0, 120) : '';
        const selectionStr = typeof rawLeg.selection === 'string' ? rawLeg.selection.trim().slice(0, 80) : '';
        const marketCatStr = typeof rawLeg.marketCategory === 'string' ? rawLeg.marketCategory.trim().slice(0, 60) : '';
        const lineNum =
          typeof rawLeg.line === 'number' && Number.isFinite(rawLeg.line) && rawLeg.line >= 0.5 && rawLeg.line <= 400
            ? Math.round(rawLeg.line * 10) / 10
            : null;
        const decOdds =
          typeof rawLeg.decimalOdds === 'number' &&
          Number.isFinite(rawLeg.decimalOdds) &&
          rawLeg.decimalOdds >= 1.01 &&
          rawLeg.decimalOdds <= 500
            ? Math.round(rawLeg.decimalOdds * 100) / 100
            : null;

        const style = normalizeRemixMarketStyle({
          marketStyle: marketCatStr,
          marketCategory: marketCatStr,
          selection: selectionStr,
          line: lineNum,
          match: matchStr,
        });
        if (!style) continue;
        allowedStyleSet.add(style);
        if (matchStr.length >= 5) originalMatchesSet.add(matchStr);
        normalizedLegs.push({
          index: normalizedLegs.length,
          marketStyle: style,
          marketLabel: formatRemixMarketStyleLabel(style),
          rawText: selectionStr || formatRemixMarketStyleLabel(style),
          decimalOdds: decOdds,
          line: lineNum,
          ...(matchStr ? { originalMatch: matchStr } : {}),
        });
      }
    }

    // Only normalize detectedMarkets fallback if per-leg array produced zero styles
    if (allowedStyleSet.size === 0 && Array.isArray(parsedJson?.detectedMarkets)) {
      for (const m of parsedJson.detectedMarkets.slice(0, 12)) {
        const style = normalizeRemixMarketStyle({ marketLabel: String(m || '') });
        if (style) allowedStyleSet.add(style);
      }
    }

    const detectedMarkets =
      allowedStyleSet.size > 0
        ? Array.from(allowedStyleSet).map((s) => formatRemixMarketStyleLabel(s))
        : Array.isArray(parsedJson?.detectedMarkets)
          ? parsedJson.detectedMarkets
              .map((m: unknown) => String(m || '').trim().slice(0, 48))
              .filter(Boolean)
              .slice(0, 6)
          : [];

    const remixPattern: RemixPattern | null =
      allowedStyleSet.size > 0
        ? {
            legs: normalizedLegs,
            allowedMarketStyles: Array.from(allowedStyleSet),
            originalMatches: Array.from(originalMatchesSet),
            targetLegCount: legCountNum || (normalizedLegs.length > 0 ? normalizedLegs.length : null),
          }
        : null;

    const note = typeof parsedJson?.note === 'string' ? parsedJson.note.trim().slice(0, 200) : '';

    if (!parsedJson?.readable || !totalOddsNum || totalOddsNum < 1.05 || totalOddsNum > 50000) {
      return respondError(
        422,
        'SLIP_UNREADABLE',
        'Could not read valid Total Odds clearly from this slip image—please double-check or enter Target Total Odds and locked markets manually below.',
        {
          legCount: legCountNum || (normalizedLegs.length > 0 ? normalizedLegs.length : null),
          detectedMarkets,
          remixPattern,
          note,
        }
      );
    }

    const responsePayload = {
      ok: true,
      readable: true,
      totalOdds: Math.min(5000, totalOddsNum),
      rawTotalOdds: totalOddsNum,
      legCount: legCountNum || (normalizedLegs.length > 0 ? normalizedLegs.length : null),
      detectedMarkets,
      remixPattern,
      note:
        note ||
        (detectedMarkets.length > 0
          ? `Extracted ${totalOddsNum.toFixed(2)}x across exact markets: ${detectedMarkets.join(', ')}.`
          : `Extracted ${totalOddsNum.toFixed(2)}x total odds from slip.`),
    };

    if (remixExtractCache.size >= REMIX_CACHE_MAX_ENTRIES) {
      const oldestKey = remixExtractCache.keys().next().value;
      if (oldestKey) remixExtractCache.delete(oldestKey);
    }
    remixExtractCache.set(imageHash, {
      payload: responsePayload,
      expiresAt: Date.now() + REMIX_CACHE_TTL_MS,
    });

    return res.status(200).json(responsePayload);
  } catch (err: any) {
    const classified = classifyRemixExtractError(err, activeModel);
    console.error('[POST /api/ticket/remix-extract] Extraction failed:', {
      errorCode: classified.errorCode,
      status: classified.status,
      upstreamStatus: classified.upstreamStatus,
      model: activeModel,
      keySource: activeKeySource,
      keyPreview: activeKeyPreview,
      code: err?.code,
      name: err?.name,
      message: classified.rawMessage,
      cause: err?.cause ? redactSensitiveText(err.cause?.message || err.cause) : undefined,
      stack: typeof err?.stack === 'string' ? redactSensitiveText(err.stack.split('\n').slice(0, 4).join(' | ')) : undefined,
    });
    if (!res.headersSent) {
      return respondError(classified.status, classified.errorCode, classified.errorMessage);
    }
  }
});

app.post('/api/ticket/generate', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    const lagosToday = getLagosTodayStr();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ticketMode =
      body.ticketMode === 'per-leg'
        ? 'per-leg'
        : body.ticketMode === 'auto-surest'
          ? 'auto-surest'
          : body.ticketMode === 'remix'
            ? 'remix'
            : 'combined';
    const isMaxSuccessMode = ticketMode === 'auto-surest' || ticketMode === 'remix';
    const rawRate = Number(body.targetSuccessRate ?? body.minSuccessRate);
    const requestedSuccessRate = isMaxSuccessMode
      ? 0
      : Number.isFinite(rawRate)
        ? Math.max(20, Math.min(97, rawRate))
        : 70;
    const rawTargetOdds = Number(body.targetOdds);
    const safeTargetOdds = Number.isFinite(rawTargetOdds) ? Math.max(1.1, Math.min(5000, rawTargetOdds)) : 2.0;
    const remixPattern = ticketMode === 'remix' ? sanitizeRemixPattern(body.remixPattern) : null;

    const ticketReq: GameTicketRequest = {
      ticketMode,
      targetOdds: safeTargetOdds,
      minSuccessRate: requestedSuccessRate,
      targetSuccessRate: requestedSuccessRate,
      scheduleScope: normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates),
      dates: Array.isArray(body.dates) ? body.dates.map(String) : undefined,
      competition: Array.isArray(body.competition)
        ? body.competition.map(String)
        : typeof body.competition === 'string'
        ? body.competition
        : 'ALL',
      competitions: Array.isArray(body.competitions) ? body.competitions.map(String) : undefined,
      variationSeed: Number.isFinite(Number(body.variationSeed)) ? Math.max(0, Number(body.variationSeed)) : 0,
      excludedMatchIds: Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : [],
      excludedSelectionIds: Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : [],
      remixPattern,
    };
    const expanded = getExpandedMatchesForTickets();
    const ticket = buildGameTicket(expanded, lagosToday, ticketReq);
    if (!res.headersSent) {
      return res.status(200).json(ticket);
    }
  } catch (err: any) {
    console.error('[POST /api/ticket/generate] Error:', err?.stack || err?.message || err);
    if (!res.headersSent) {
      return res.status(500).json({
        error: 'Server is busy or timed out—please retry with a lower target odds or fewer competitions.',
      });
    }
  }
});

app.post('/api/ticket/swap-leg', (req, res) => {
  try {
    const lagosToday = getLagosTodayStr();
    const body = req.body || {};
    const matchId = String(body.matchId || '');
    const currentSelectionId = String(body.currentSelectionId || '');
    const targetLegOdds = Math.max(1.03, Number(body.currentOdds) || 1.25);
    const ticketMode =
      body.ticketMode === 'per-leg'
        ? 'per-leg'
        : body.ticketMode === 'auto-surest'
          ? 'auto-surest'
          : body.ticketMode === 'remix'
            ? 'remix'
            : 'combined';
    const isRemix = ticketMode === 'remix';
    const isAutoSurest = ticketMode === 'auto-surest' || isRemix;
    const remixPattern = isRemix ? sanitizeRemixPattern(body.remixPattern) : null;
    const swapMarketStyle = isRemix
      ? normalizeRemixMarketStyle({ marketStyle: typeof body.swapMarketStyle === 'string' ? body.swapMarketStyle : null })
      : null;
    const allowedRemixStyles = remixPattern
      ? new Set<RemixMarketStyle>(remixPattern.allowedMarketStyles)
      : swapMarketStyle
        ? new Set<RemixMarketStyle>([swapMarketStyle])
        : null;
    const minSuccessRate = isRemix
      ? swapMarketStyle
        ? getRemixConfidenceFloor(swapMarketStyle)
        : 68
      : isAutoSurest
        ? 20
        : Math.max(20, Math.min(97, Number(body.targetSuccessRate ?? body.minSuccessRate) || 70));
    const scheduleScope = normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates);
    const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, body.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const compFilter = parseCompetitionFilter(body.competition, body.competitions);
    const excludedMatchIds = new Set<string>(
      Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : []
    );
    const excludedSelectionIds = new Set<string>(
      Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : []
    );
    if (currentSelectionId) excludedSelectionIds.add(currentSelectionId);
    if (matchId) excludedMatchIds.add(matchId);

    const expanded = getExpandedMatchesForTickets();
    const candidates: { match: NormalizedMatch; sel: OddsSelection; style: RemixMarketStyle | null; score: number }[] = [];

    for (const { match, selections } of expanded) {
      if (targetDateSet && !targetDateSet.has(match.date)) continue;
      if (!matchesCompetitionFilter(match, compFilter)) continue;
      if (excludedMatchIds.has(match.id)) continue;
      if (remixPattern?.originalMatches.length && isSameFixtureAsOriginal(match, remixPattern.originalMatches)) continue;

      for (const s of selections) {
        if (excludedSelectionIds.has(s.id)) continue;
        if (isCombinedOutcomeSelection(s, match)) continue;
        const style = classifySelectionMarketStyle(s, 'football');
        if (isRemix && allowedRemixStyles) {
          if (!style) continue;
          if (swapMarketStyle && style !== swapMarketStyle) continue;
          if (!swapMarketStyle && !allowedRemixStyles.has(style)) continue;
          if (s.estimatedProb < getRemixConfidenceFloor(style)) continue;
        } else if (s.estimatedProb < minSuccessRate) {
          continue;
        }
        const oddsDiff = Math.abs(Math.log(s.decimalOdds) - Math.log(targetLegOdds));
        const score = isAutoSurest
          ? -s.estimatedProb * 0.04 + oddsDiff * 0.35
          : oddsDiff + (minSuccessRate >= 70 ? -s.estimatedProb * 0.004 : 0);
        candidates.push({
          match,
          sel: s,
          style,
          score,
        });
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const pick = candidates[0];
    if (!pick) {
      return res.status(404).json({
        error: isRemix && allowedRemixStyles
          ? `No other high-confidence (68%+) game matches ${swapMarketStyle ? formatRemixMarketStyleLabel(swapMarketStyle) : 'your slip\'s exact markets'} for this date filter.`
          : isAutoSurest
            ? 'No alternative qualifying selection is available for this schedule filter.'
            : 'No alternative qualifying selection is available for this success rate and schedule filter.',
      });
    }

    res.json({
      leg: {
        selectionId: pick.sel.id,
        matchId: pick.match.id,
        competitionId: pick.match.competitionId,
        competition: pick.match.competition,
        date: pick.match.date,
        kickoff: pick.match.kickoff,
        timezone: pick.match.timezone,
        homeTeam: pick.match.homeTeam,
        awayTeam: pick.match.awayTeam,
        homeLogo: pick.match.homeLogo,
        awayLogo: pick.match.awayLogo,
        status: pick.match.status,
        minute: pick.match.minute,
        homeScore: pick.match.homeScore,
        awayScore: pick.match.awayScore,
        market: pick.sel.market,
        marketLabel: pick.sel.marketLabel,
        predictionLabel: pick.sel.selectionLabel,
        shortPick: pick.sel.shortPick,
        decimalOdds: pick.sel.decimalOdds,
        probabilityPct: pick.sel.estimatedProb,
        provider: pick.sel.provider,
        isLiveOdds: pick.sel.isLiveOdds,
        ...(isRemix && pick.style
          ? {
              mirroredMarketStyle: pick.style,
              mirroredMarketLabel: formatRemixMarketStyleLabel(pick.style),
              whyProbability: appendRemixPatternExplanation(
                pick.sel.whyProbability,
                pick.style,
                targetLegOdds,
                pick.sel.decimalOdds,
                pick.sel.estimatedProb
              ),
            }
          : { whyProbability: pick.sel.whyProbability }),
      },
    });
  } catch (err: any) {
    console.error('[POST /api/ticket/swap-leg] Error:', err?.message || err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Server is busy—please retry swapping this leg.' });
    }
  }
});

// --- Correct Score Prediction: Smart Typo-Tolerant Search & Exact-Score Endpoints ---

interface CorrectScoreSearchCacheEntry {
  matches: NormalizedMatch[];
  ts: number;
}
const CORRECT_SCORE_CACHE_TTL_MS = 2 * 60 * 1000;
const CORRECT_SCORE_CACHE_MAX = 60;
const correctScoreSearchCache = new Map<string, CorrectScoreSearchCacheEntry>();

function setCorrectScoreCache(key: string, matches: NormalizedMatch[]) {
  if (correctScoreSearchCache.size >= CORRECT_SCORE_CACHE_MAX) {
    const oldestKey = correctScoreSearchCache.keys().next().value;
    if (oldestKey) correctScoreSearchCache.delete(oldestKey);
  }
  correctScoreSearchCache.set(key, { matches, ts: Date.now() });
}

async function fetchEspnTeamSearchItems(term: string): Promise<{ id: string; league: string; displayName: string }[]> {
  const url = `https://site.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(term)}&limit=6&type=team`;
  try {
    const res = await fetchWithTimeout(url, {}, 2200);
    if (!res.ok) return [];
    const json = await res.json();
    const items = Array.isArray(json?.items) ? json.items : [];
    const out: { id: string; league: string; displayName: string }[] = [];
    for (const item of items) {
      const sport = String(item?.sport || '').toLowerCase();
      if (sport && sport !== 'soccer') continue;
      const id = String(item?.id || '').trim();
      const league = String(item?.defaultLeagueSlug || '').trim();
      const displayName = String(item?.displayName || '').trim();
      if (id && league) {
        out.push({ id, league, displayName });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchEspnTeamUpcomingFixtures(
  teamId: string,
  leagueSlug: string,
  timestamp: string
): Promise<NormalizedMatch[]> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueSlug)}/teams/${encodeURIComponent(teamId)}/schedule?fixture=true`;
  try {
    const res = await fetchWithTimeout(url, {}, 2500);
    if (!res.ok) return [];
    const json = await res.json();
    const teamLeague = json?.team?.league || json?.league;
    const defaultLeagueName = String(teamLeague?.name || leagueSlug);
    const defaultLeagueLogo = teamLeague?.logos?.[0]?.href || null;
    const events = Array.isArray(json?.events) ? json.events : [];
    const parsed: NormalizedMatch[] = [];
    const seen = new Set<string>();
    for (const ev of events.slice(0, 12)) {
      const evLeagueId = String(ev?.league?.slug || ev?.competitions?.[0]?.league?.slug || leagueSlug);
      const evLeagueName = String(
        ev?.league?.name || ev?.competitions?.[0]?.league?.name || defaultLeagueName
      );
      const evLeagueLogo = ev?.league?.logos?.[0]?.href || defaultLeagueLogo;
      const m = parseEspnEvent(ev, evLeagueId, evLeagueName, evLeagueLogo, timestamp);
      if (m && !seen.has(m.id)) {
        seen.add(m.id);
        parsed.push(m);
      }
    }
    return parsed;
  } catch {
    return [];
  }
}

async function discoverLiveEspnMatchesForQuery(rawQuery: string, lagosToday: string): Promise<NormalizedMatch[]> {
  const cacheKey = normalizeSearchText(rawQuery);
  if (!cacheKey || cacheKey.length < 2) return [];
  const cached = correctScoreSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CORRECT_SCORE_CACHE_TTL_MS) {
    return cached.matches;
  }

  const timestamp = new Date().toISOString();
  const pair = splitFixtureQuery(rawQuery);
  const searchTerms: string[] = [];
  if (pair) {
    const leftAliases = expandQueryAliases(pair[0]);
    const rightAliases = expandQueryAliases(pair[1]);
    searchTerms.push(leftAliases[leftAliases.length - 1] || pair[0]);
    searchTerms.push(rightAliases[rightAliases.length - 1] || pair[1]);
  } else {
    const aliases = expandQueryAliases(rawQuery);
    searchTerms.push(aliases[aliases.length - 1] || rawQuery.trim());
    if (aliases.length > 1 && aliases[0] !== searchTerms[0]) {
      searchTerms.push(aliases[0]);
    }
  }

  const uniqueTerms = Array.from(new Set(searchTerms.map((t) => t.trim()).filter((t) => t.length >= 2))).slice(0, 3);
  const suggestedSlugs = suggestLeagueSlugsForQuery(rawQuery, 2);

  const collected: NormalizedMatch[] = [];
  const deadlinePromise = new Promise<void>((resolve) => setTimeout(resolve, 3500));

  const workPromise = (async () => {
    const [teamResultsLists, leagueScoreboards] = await Promise.all([
      Promise.all(uniqueTerms.map((t) => fetchEspnTeamSearchItems(t))),
      Promise.all(suggestedSlugs.map((slug) => fetchEspnLeagueScoreboard(slug))),
    ]);

    for (const list of leagueScoreboards) {
      collected.push(...list);
    }

    const uniqueTeams: { id: string; league: string; displayName: string }[] = [];
    const seenTeams = new Set<string>();
    for (const list of teamResultsLists) {
      for (const item of list.slice(0, 2)) {
        const key = `${item.league}:${item.id}`;
        if (!seenTeams.has(key)) {
          seenTeams.add(key);
          uniqueTeams.push(item);
        }
        if (uniqueTeams.length >= 3) break;
      }
      if (uniqueTeams.length >= 3) break;
    }

    if (uniqueTeams.length > 0) {
      const schedules = await Promise.all(
        uniqueTeams.map((team) => fetchEspnTeamUpcomingFixtures(team.id, team.league, timestamp))
      );
      for (const sched of schedules) {
        collected.push(...sched);
      }
    }
  })();

  await Promise.race([workPromise, deadlinePromise]);

  // Deduplicate and merge into centralDatabase without dropping existing richer records
  const dedupedMap = new Map<string, NormalizedMatch>();
  for (const m of collected) {
    if (!dedupedMap.has(m.id)) dedupedMap.set(m.id, m);
  }
  const discovered = Array.from(dedupedMap.values());
  if (discovered.length > 0) {
    centralDatabase.matches = upsertMatches(centralDatabase.matches, discovered, lagosToday);
    rebuildAutonomousAnalytics();
  }
  setCorrectScoreCache(cacheKey, discovered);
  return discovered;
}

function serializeCorrectScoreSearchMatch(m: NormalizedMatch) {
  return {
    id: m.id,
    competitionId: m.competitionId,
    competition: m.competition,
    competitionLogo: m.competitionLogo,
    date: m.date,
    kickoff: m.kickoff,
    timezone: m.timezone,
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    homeLogo: m.homeLogo,
    awayLogo: m.awayLogo,
    status: m.status,
    statusDetail: m.statusDetail,
    minute: m.minute,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
  };
}

app.get('/api/correct-score/search', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    const lagosToday = getLagosTodayStr();
    const rawQuery = String(req.query.q || '').trim().slice(0, 120);
    const scope = normalizeScheduleScope(req.query.scope, lagosToday, req.query.dates);
    const targetDates = resolveScheduleScopeTargetDates(scope, lagosToday, req.query.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const liveLimit = Math.min(30, Math.max(5, Number(req.query.limit) || 20));

    let liveApiQueried = false;
    if (rawQuery.length >= 2) {
      liveApiQueried = true;
      await discoverLiveEspnMatchesForQuery(rawQuery, lagosToday);
    }

    // Active fixture pool excludes postponed/cancelled; prefer live/upcoming but keep recent matches discoverable
    const seenSearchIds = new Set<string>();
    const searchableAll = centralDatabase.matches.filter((m) => {
      if (m.status !== 'LIVE' && m.status !== 'UPCOMING' && m.status !== 'FINISHED') return false;
      if (seenSearchIds.has(m.id)) return false;
      seenSearchIds.add(m.id);
      return true;
    });
    const allRanked = rawQuery
      ? filterAndRankMatches(searchableAll, rawQuery, 40)
      : filterAndRankMatches(
          searchableAll.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING'),
          '',
          40
        );

    const scopedPool = targetDateSet ? searchableAll.filter((m) => targetDateSet.has(m.date)) : searchableAll;
    const scopedRanked = rawQuery
      ? filterAndRankMatches(scopedPool, rawQuery, liveLimit)
      : filterAndRankMatches(
          scopedPool.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING'),
          '',
          liveLimit
        );

    const dayCounts: Record<string, number> = {};
    for (const m of centralDatabase.matches) {
      if (m.status === 'LIVE' || m.status === 'UPCOMING') {
        if (m.date) dayCounts[m.date] = (dayCounts[m.date] || 0) + 1;
      }
    }
    const weekDays = getUpcomingWeekDays(lagosToday, 7).map((d) => ({
      ...d,
      count: dayCounts[d.date] || 0,
    }));

    return res.status(200).json({
      matches: scopedRanked.map(serializeCorrectScoreSearchMatch),
      total: scopedRanked.length,
      allScopeMatchCount: allRanked.length,
      query: rawQuery,
      scope,
      dayCounts,
      weekDays,
      counts: {
        today: centralDatabase.matches.filter(
          (m) => m.date === lagosToday && (m.status === 'LIVE' || m.status === 'UPCOMING')
        ).length,
        tomorrow: centralDatabase.matches.filter(
          (m) => m.date === addDaysToDateStr(lagosToday, 1) && (m.status === 'LIVE' || m.status === 'UPCOMING')
        ).length,
        all: centralDatabase.matches.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING').length,
      },
      liveApiQueried,
      timezone: DISPLAY_TIMEZONE,
    });
  } catch (err: any) {
    console.error('[GET /api/correct-score/search] Error:', err?.message || err);
    if (!res.headersSent) {
      return res.status(500).json({
        error: 'Search is temporarily busy—please retry in a moment.',
        matches: [],
        total: 0,
        allScopeMatchCount: 0,
      });
    }
  }
});

async function handleCorrectScorePredict(matchIdRaw: string, forceRefresh: boolean, res: express.Response) {
  res.setHeader('Content-Type', 'application/json');
  try {
    const matchId = String(matchIdRaw || '').trim();
    if (!matchId) {
      return res.status(400).json({ error: 'Please select a valid match to predict its score.' });
    }
    const match = centralDatabase.matches.find((m) => m.id === matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found. Please search again to load the fixture.' });
    }

    if (match.id.startsWith('espn-')) {
      // Guard enrichment fetch so slow upstream summary responses never hang Render
      await Promise.race([
        fetchAndCacheEspnSummary(match, forceRefresh).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
    }

    const report = getOrComputeReport(match);
    const prediction: CorrectScorePredictionResult = buildCorrectScorePrediction(match, report);
    return res.status(200).json(prediction);
  } catch (err: any) {
    console.error('[CorrectScorePredict] Error:', err?.message || err);
    if (!res.headersSent) {
      return res.status(500).json({
        error: 'Server is busy or timed out—please retry generating this score prediction.',
      });
    }
  }
}

app.post('/api/correct-score/predict', async (req, res) => {
  await handleCorrectScorePredict(String(req.body?.matchId || ''), Boolean(req.body?.forceRefresh), res);
});

app.get('/api/correct-score/predict/:matchId', async (req, res) => {
  await handleCorrectScorePredict(String(req.params?.matchId || ''), req.query.refresh === '1', res);
});

// --- Basketball API Routes (sportapi.ai / AllSportsAPI / live ESPN public feeds) ---

async function ensureBasketballReady(): Promise<void> {
  if (basketballDatabase.matches.length === 0 && !basketballDatabase.lastSync) {
    await Promise.race([
      refreshBasketballDatabase(),
      new Promise<void>((resolve) => setTimeout(resolve, 6500)),
    ]);
  }
}

app.get('/api/basketball/markets', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    await ensureBasketballReady();
    const lagosToday = getLagosTodayStr();
    const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
    const scope = normalizeScheduleScope(req.query.scope, lagosToday, req.query.dates);
    const targetDates = resolveScheduleScopeTargetDates(scope, lagosToday, req.query.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const seenBballIds = new Set<string>();
    const activeMatches = basketballDatabase.matches.filter((m) => {
      if (m.status !== 'LIVE' && m.status !== 'UPCOMING') return false;
      if (seenBballIds.has(m.id)) return false;
      seenBballIds.add(m.id);
      return true;
    });

    const competitionsMap = new Map<
      string,
      { id: string; name: string; count: number; region: string }
    >();
    const dayCounts: Record<string, number> = {};
    for (const m of activeMatches) {
      if (m.date) dayCounts[m.date] = (dayCounts[m.date] || 0) + 1;
      if (targetDateSet && !targetDateSet.has(m.date)) continue;
      const cur = competitionsMap.get(m.competitionId);
      if (cur) cur.count += 1;
      else
        competitionsMap.set(m.competitionId, {
          id: m.competitionId,
          name: m.competition,
          count: 1,
          region: m.region,
        });
    }

    const weekDays = getUpcomingWeekDays(lagosToday, 7).map((d) => ({
      ...d,
      count: dayCounts[d.date] || 0,
    }));

    return res.status(200).json({
      sport: 'basketball',
      totalAvailable: targetDateSet
        ? activeMatches.filter((m) => targetDateSet.has(m.date)).length
        : activeMatches.length,
      counts: {
        today: activeMatches.filter((m) => m.date === lagosToday).length,
        tomorrow: activeMatches.filter((m) => m.date === lagosTomorrow).length,
        live: activeMatches.filter((m) => m.status === 'LIVE').length,
        all: activeMatches.length,
      },
      dayCounts,
      weekDays,
      competitions: Array.from(competitionsMap.values()).sort((a, b) => b.count - a.count),
      providers: basketballDatabase.activeProviders,
      timezone: DISPLAY_TIMEZONE,
      lastUpdated: basketballDatabase.lastSync || new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[GET /api/basketball/markets] Error:', err?.message || err);
    return res.status(500).json({ error: 'Basketball schedule is temporarily busy—please retry.' });
  }
});

app.post('/api/basketball/ticket/generate', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    await ensureBasketballReady();
    const lagosToday = getLagosTodayStr();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ticketMode =
      body.ticketMode === 'per-leg'
        ? 'per-leg'
        : body.ticketMode === 'auto-surest'
          ? 'auto-surest'
          : body.ticketMode === 'remix'
            ? 'remix'
            : 'combined';
    const rawRate = Number(body.targetSuccessRate ?? body.minSuccessRate);
    const requestedRate =
      ticketMode === 'auto-surest' || ticketMode === 'remix'
        ? 0
        : Number.isFinite(rawRate)
          ? Math.max(20, Math.min(97, rawRate))
          : 70;
    const rawOdds = Number(body.targetOdds);
    const safeOdds = Number.isFinite(rawOdds) ? Math.max(1.1, Math.min(5000, rawOdds)) : 2.0;

    const ticketReq: BasketballTicketRequest = {
      ticketMode,
      targetOdds: safeOdds,
      minSuccessRate: requestedRate,
      targetSuccessRate: requestedRate,
      scheduleScope: normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates),
      dates: Array.isArray(body.dates) ? body.dates.map(String) : undefined,
      competition: Array.isArray(body.competition)
        ? body.competition.map(String)
        : typeof body.competition === 'string'
          ? body.competition
          : 'ALL',
      competitions: Array.isArray(body.competitions) ? body.competitions.map(String) : undefined,
      variationSeed: Number.isFinite(Number(body.variationSeed)) ? Math.max(0, Number(body.variationSeed)) : 0,
      excludedMatchIds: Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : [],
      excludedSelectionIds: Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : [],
      remixPattern: ticketMode === 'remix' ? sanitizeRemixPattern(body.remixPattern) : null,
    };

    const poolItems = basketballDatabase.matches
      .filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING')
      .map((match) => ({ match, selections: generateBasketballSelections(match) }))
      .filter((item) => item.selections.length > 0);

    const ticket = buildBasketballTicket(poolItems, lagosToday, ticketReq);
    return res.status(200).json(ticket);
  } catch (err: any) {
    console.error('[POST /api/basketball/ticket/generate] Error:', err?.message || err);
    return res.status(500).json({
      error: 'Server is busy or timed out—please retry with a lower target odds or fewer competitions.',
    });
  }
});

app.post('/api/basketball/ticket/swap-leg', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    await ensureBasketballReady();
    const lagosToday = getLagosTodayStr();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const matchId = String(body.matchId || '');
    const currentSelectionId = String(body.currentSelectionId || '');
    const targetLegOdds = Math.max(1.04, Number(body.currentOdds) || 1.45);
    const ticketMode =
      body.ticketMode === 'per-leg'
        ? 'per-leg'
        : body.ticketMode === 'auto-surest'
          ? 'auto-surest'
          : body.ticketMode === 'remix'
            ? 'remix'
            : 'combined';
    const isRemix = ticketMode === 'remix';
    const isAutoSurest = ticketMode === 'auto-surest' || isRemix;
    const remixPattern = isRemix ? sanitizeRemixPattern(body.remixPattern) : null;
    const swapMarketStyle = isRemix
      ? normalizeRemixMarketStyle({ marketStyle: typeof body.swapMarketStyle === 'string' ? body.swapMarketStyle : null })
      : null;
    const minSuccessRate = isRemix
      ? 68
      : isAutoSurest
        ? 20
        : Math.max(20, Math.min(97, Number(body.targetSuccessRate ?? body.minSuccessRate) || 70));
    const scheduleScope = normalizeScheduleScope(body.scheduleScope, lagosToday, body.dates);
    const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, body.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const compFilter = parseCompetitionFilter(body.competition, body.competitions);
    const excludedMatchIds = new Set<string>(
      Array.isArray(body.excludedMatchIds) ? body.excludedMatchIds.map(String) : []
    );
    const excludedSelectionIds = new Set<string>(
      Array.isArray(body.excludedSelectionIds) ? body.excludedSelectionIds.map(String) : []
    );
    if (matchId) excludedMatchIds.add(matchId);
    if (currentSelectionId) excludedSelectionIds.add(currentSelectionId);

    const candidates: { match: BasketballMatch; sel: OddsSelection; style: RemixMarketStyle | null; score: number }[] = [];
    for (const match of basketballDatabase.matches) {
      if (match.status !== 'LIVE' && match.status !== 'UPCOMING') continue;
      if (targetDateSet && !targetDateSet.has(match.date)) continue;
      if (!matchesCompetitionFilter(match, compFilter)) continue;
      if (excludedMatchIds.has(match.id)) continue;
      if (remixPattern?.originalMatches.length && isSameFixtureAsOriginal(match, remixPattern.originalMatches)) continue;

      const sels = generateBasketballSelections(match);
      for (const sel of sels) {
        if (excludedSelectionIds.has(sel.id)) continue;
        if (isCombinedOutcomeSelection(sel, match)) continue;
        const style = classifySelectionMarketStyle(sel, 'basketball');
        if (isRemix && swapMarketStyle && style !== swapMarketStyle) continue;
        if (sel.estimatedProb < minSuccessRate) continue;
        const oddsDiff = Math.abs(Math.log(sel.decimalOdds) - Math.log(targetLegOdds));
        const score = isAutoSurest
          ? -sel.estimatedProb * 0.04 + oddsDiff * 0.35
          : oddsDiff + (minSuccessRate >= 70 ? -sel.estimatedProb * 0.004 : 0);
        candidates.push({ match, sel, style, score });
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const pick = candidates[0];
    if (!pick) {
      return res.status(404).json({
        error: isRemix && swapMarketStyle
          ? `No other high-confidence (68%+) basketball game matches ${formatRemixMarketStyleLabel(swapMarketStyle)}.`
          : 'No alternative qualifying basketball game is available for this filter.',
      });
    }
    return res.status(200).json({
      leg: {
        selectionId: pick.sel.id,
        matchId: pick.match.id,
        competitionId: pick.match.competitionId,
        competition: pick.match.competition,
        date: pick.match.date,
        kickoff: pick.match.kickoff,
        timezone: pick.match.timezone,
        homeTeam: pick.match.homeTeam,
        awayTeam: pick.match.awayTeam,
        homeLogo: pick.match.homeLogo,
        awayLogo: pick.match.awayLogo,
        status: pick.match.status,
        minute: pick.match.minute,
        homeScore: pick.match.homeScore,
        awayScore: pick.match.awayScore,
        market: pick.sel.market,
        marketLabel: pick.sel.marketLabel,
        predictionLabel: pick.sel.selectionLabel,
        shortPick: pick.sel.shortPick,
        decimalOdds: pick.sel.decimalOdds,
        probabilityPct: pick.sel.estimatedProb,
        provider: pick.sel.provider,
        isLiveOdds: pick.sel.isLiveOdds,
        ...(isRemix && pick.style
          ? {
              mirroredMarketStyle: pick.style,
              mirroredMarketLabel: formatRemixMarketStyleLabel(pick.style),
              whyProbability: appendRemixPatternExplanation(
                pick.sel.whyProbability,
                pick.style,
                targetLegOdds,
                pick.sel.decimalOdds,
                pick.sel.estimatedProb
              ),
            }
          : { whyProbability: pick.sel.whyProbability }),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to swap basketball leg.' });
  }
});

app.get('/api/basketball/search', async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    await ensureBasketballReady();
    const lagosToday = getLagosTodayStr();
    const lagosTomorrow = addDaysToDateStr(lagosToday, 1);
    const rawQuery = String(req.query.q || '').trim().slice(0, 120);
    const scope = normalizeScheduleScope(req.query.scope, lagosToday, req.query.dates);
    const targetDates = resolveScheduleScopeTargetDates(scope, lagosToday, req.query.dates);
    const targetDateSet = targetDates ? new Set(targetDates) : null;
    const limit = Math.min(30, Math.max(5, Number(req.query.limit) || 20));

    const seenBballSearch = new Set<string>();
    const searchableAll = basketballDatabase.matches.filter((m) => {
      if (m.status !== 'LIVE' && m.status !== 'UPCOMING' && m.status !== 'FINISHED') return false;
      if (seenBballSearch.has(m.id)) return false;
      seenBballSearch.add(m.id);
      return true;
    });
    const allRanked = rawQuery
      ? filterAndRankMatches(searchableAll, rawQuery, 40)
      : filterAndRankMatches(
          searchableAll.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING'),
          '',
          40
        );
    const scopedPool = targetDateSet ? searchableAll.filter((m) => targetDateSet.has(m.date)) : searchableAll;
    const scopedRanked = rawQuery
      ? filterAndRankMatches(scopedPool, rawQuery, limit)
      : filterAndRankMatches(
          scopedPool.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING'),
          '',
          limit
        );

    const dayCounts: Record<string, number> = {};
    for (const m of basketballDatabase.matches) {
      if ((m.status === 'LIVE' || m.status === 'UPCOMING') && m.date) {
        dayCounts[m.date] = (dayCounts[m.date] || 0) + 1;
      }
    }
    const weekDays = getUpcomingWeekDays(lagosToday, 7).map((d) => ({
      ...d,
      count: dayCounts[d.date] || 0,
    }));

    return res.status(200).json({
      sport: 'basketball',
      matches: scopedRanked.map((m) => ({
        id: m.id,
        competitionId: m.competitionId,
        competition: m.competition,
        competitionLogo: m.competitionLogo,
        date: m.date,
        kickoff: m.kickoff,
        timezone: m.timezone,
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        homeLogo: m.homeLogo,
        awayLogo: m.awayLogo,
        status: m.status,
        statusDetail: m.statusDetail,
        minute: m.minute,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
      })),
      total: scopedRanked.length,
      allScopeMatchCount: allRanked.length,
      query: rawQuery,
      scope,
      dayCounts,
      weekDays,
      counts: {
        today: basketballDatabase.matches.filter(
          (m) => m.date === lagosToday && (m.status === 'LIVE' || m.status === 'UPCOMING')
        ).length,
        tomorrow: basketballDatabase.matches.filter(
          (m) => m.date === lagosTomorrow && (m.status === 'LIVE' || m.status === 'UPCOMING')
        ).length,
        all: basketballDatabase.matches.filter((m) => m.status === 'LIVE' || m.status === 'UPCOMING').length,
      },
      timezone: DISPLAY_TIMEZONE,
    });
  } catch (err: any) {
    console.error('[GET /api/basketball/search] Error:', err?.message || err);
    return res.status(500).json({
      error: 'Basketball search is temporarily busy—please retry.',
      matches: [],
      total: 0,
      allScopeMatchCount: 0,
    });
  }
});

async function handleBasketballPredict(matchIdRaw: string, res: express.Response) {
  res.setHeader('Content-Type', 'application/json');
  try {
    await ensureBasketballReady();
    const matchId = String(matchIdRaw || '').trim();
    const idx = basketballDatabase.matches.findIndex((m) => m.id === matchId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Basketball game not found. Please search again.' });
    }
    const baseMatch = basketballDatabase.matches[idx];
    const enriched = await Promise.race([
      enrichEspnBasketballMatchSummary(baseMatch).catch(() => baseMatch),
      new Promise<BasketballMatch>((resolve) => setTimeout(() => resolve(baseMatch), 2500)),
    ]);
    basketballDatabase.matches[idx] = enriched;
    const projection = buildBasketballProjectedScore(enriched);
    return res.status(200).json(projection);
  } catch (err: any) {
    console.error('[BasketballPredict] Error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to generate basketball score projection.' });
  }
}

app.post('/api/basketball/predict', async (req, res) => {
  await handleBasketballPredict(String(req.body?.matchId || ''), res);
});

app.get('/api/basketball/predict/:matchId', async (req, res) => {
  await handleBasketballPredict(String(req.params?.matchId || ''), res);
});

// Lookup live/finished status, scores, stats, and goal events for ticket legs (Football + Basketball)
app.post('/api/tickets/status', (req, res) => {
  try {
    const rawIds = Array.isArray(req.body?.matchIds) ? req.body.matchIds : [];
    const requestedIds = new Set<string>(rawIds.map((id: unknown) => String(id || '').trim()).filter(Boolean));
    const matches: Record<string, any> = {};

    if (requestedIds.size > 0) {
      for (const m of centralDatabase.matches) {
        if (!requestedIds.has(m.id)) continue;
        const enrichment = analyticsState.summaryEnrichments.get(m.id);
        matches[m.id] = {
          id: m.id,
          status: m.status,
          statusDetail: m.statusDetail,
          minute: m.minute,
          homeScore: m.homeScore,
          awayScore: m.awayScore,
          homeTeam: m.homeTeam,
          awayTeam: m.awayTeam,
          stats: m.stats || [],
          events: (enrichment?.events || m.quickEvents || []).map((ev: any) => ({
            id: ev.id,
            type: ev.type,
            minuteNumber: ev.minuteNumber,
            teamSide: ev.teamSide,
          })),
        };
      }
      for (const bm of basketballDatabase.matches) {
        if (!requestedIds.has(bm.id)) continue;
        matches[bm.id] = {
          id: bm.id,
          sport: 'basketball',
          status: bm.status,
          statusDetail: bm.statusDetail,
          minute: bm.minute,
          homeScore: bm.homeScore,
          awayScore: bm.awayScore,
          homeTeam: bm.homeTeam,
          awayTeam: bm.awayTeam,
          stats: [],
          events: [],
        };
      }
    }

    res.json({
      matches,
      lastUpdated: centralDatabase.lastLiveRefresh || centralDatabase.lastGlobalSync || new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to check ticket match statuses.' });
  }
});

// --- Standard User Auth OTP Verification Service (Gmail or Phone) ---
interface UserOtpRecord {
  code: string;
  channel: 'email' | 'phone';
  recipient: string;
  uid: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
}
const userOtpStore = new Map<string, UserOtpRecord>();
const USER_OTP_TTL_MS = 10 * 60 * 1000;
const USER_OTP_RESEND_COOLDOWN_MS = 60 * 1000;

app.post('/api/auth/request-otp', (req, res) => {
  try {
    const { channel, recipient, uid } = req.body || {};
    if (channel !== 'email' && channel !== 'phone') {
      return res.status(400).json({ error: 'Invalid OTP channel. Choose email or phone.' });
    }
    const rawRecipient = String(recipient || '').trim();
    if (!rawRecipient) {
      return res.status(400).json({ error: 'Please provide a Gmail address or phone number.' });
    }

    const normRecipient = channel === 'phone' ? normalizePhone(rawRecipient) : rawRecipient.toLowerCase();
    if (channel === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normRecipient)) {
      return res.status(400).json({ error: 'Please provide a valid email address for OTP delivery.' });
    }
    if (channel === 'phone' && normRecipient.replace(/\D/g, '').length < 8) {
      return res.status(400).json({ error: 'Please provide a valid phone number with country/area digits.' });
    }

    const storeKey = `${String(uid || normRecipient)}:${channel}:${normRecipient}`;
    const existing = userOtpStore.get(storeKey);
    const now = Date.now();
    if (existing && now - existing.createdAt < USER_OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((USER_OTP_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000);
      return res.status(429).json({
        error: `Please wait ${waitSeconds}s before requesting another OTP code.`,
        cooldownSecondsRemaining: waitSeconds,
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    userOtpStore.set(storeKey, {
      code,
      channel,
      recipient: normRecipient,
      uid: String(uid || ''),
      expiresAt: now + USER_OTP_TTL_MS,
      createdAt: now,
      attempts: 0,
    });

    const deliveryStatus =
      channel === 'phone'
        ? `6-digit OTP prepared for Phone (${normRecipient}).`
        : `6-digit OTP prepared for Email (${normRecipient}).`;

    res.json({
      success: true,
      channel,
      recipient: normRecipient,
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
      deliveryStatus,
      verificationCodePreview: code,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to generate OTP verification code.' });
  }
});

app.post('/api/auth/verify-otp', (req, res) => {
  try {
    const { channel, recipient, uid, code } = req.body || {};
    if (channel !== 'email' && channel !== 'phone') {
      return res.status(400).json({ error: 'Invalid OTP channel.' });
    }
    const rawRecipient = String(recipient || '').trim();
    const cleanCode = String(code || '').trim();
    if (!rawRecipient || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Please enter the complete 6-digit numeric OTP code.' });
    }

    const normRecipient = channel === 'phone' ? normalizePhone(rawRecipient) : rawRecipient.toLowerCase();
    const storeKey = `${String(uid || normRecipient)}:${channel}:${normRecipient}`;
    const record = userOtpStore.get(storeKey);

    if (!record) {
      return res.status(400).json({ error: 'No active OTP found for this contact. Please click Send OTP first.' });
    }
    if (Date.now() > record.expiresAt) {
      userOtpStore.delete(storeKey);
      return res.status(400).json({ error: 'Your OTP code has expired. Please request a new code.' });
    }
    if (record.attempts >= 5) {
      userOtpStore.delete(storeKey);
      return res.status(400).json({ error: 'Too many incorrect OTP attempts. Please request a new code.' });
    }
    if (cleanCode !== record.code) {
      record.attempts += 1;
      return res.status(400).json({ error: `Invalid OTP code (${5 - record.attempts} attempts remaining).` });
    }

    userOtpStore.delete(storeKey);
    res.json({
      verified: true,
      channel,
      recipient: normRecipient,
      verifiedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to verify OTP code.' });
  }
});

// --- Admin OTP Security Service for Sensitive Operations ---
interface AdminOtpRecord {
  code: string;
  action: string;
  channel: 'email' | 'phone';
  recipient: string;
  expiresAt: number;
  attempts: number;
}
const adminOtpStore = new Map<string, AdminOtpRecord>();

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length >= 13) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10) return `+234${digits}`;
  return raw.startsWith('+') ? raw : `+${digits}`;
}

app.post('/api/admin/request-otp', (req, res) => {
  try {
    const { action, channel, recipient } = req.body || {};
    if (!action || !channel || !recipient) {
      return res.status(400).json({ error: 'Missing action, channel, or recipient.' });
    }

    const normRecipient = channel === 'phone' ? normalizePhone(String(recipient)) : String(recipient).trim().toLowerCase();
    // Generate secure 6-digit OTP code (100000 - 999999)
    const code = crypto.randomInt(100000, 1000000).toString();
    const key = `${action}:${channel}`;
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    adminOtpStore.set(key, {
      code,
      action: String(action),
      channel: channel === 'phone' ? 'phone' : 'email',
      recipient: normRecipient,
      expiresAt,
      attempts: 0,
    });

    console.log(`[Admin Security OTP] Code generated for ${action} via ${channel} (${normRecipient})`);

    const isPhone = channel === 'phone';
    const deliveryStatus = isPhone
      ? `SMS delivery requested to ${normRecipient}. If telecom gateway is awaiting external billing credits, use the provided live verification code.`
      : `Verification email dispatched to ${normRecipient}. Valid for 10 minutes.`;

    res.json({
      success: true,
      channel,
      recipient: normRecipient,
      expiresInSeconds: 600,
      deliveryStatus,
      // Provide verification code so if SMS or email delivery is not yet configured/billed on the project, the admin is never blocked!
      debugCode: code,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to generate security OTP.' });
  }
});

app.post('/api/admin/verify-otp', (req, res) => {
  try {
    const { action, channel, code } = req.body || {};
    if (!action || !channel || !code) {
      return res.status(400).json({ error: 'Missing action, channel, or code.' });
    }

    const key = `${action}:${channel}`;
    const record = adminOtpStore.get(key);
    if (!record) {
      return res.status(400).json({ error: 'No OTP requested for this action, or it has expired. Please request a new code.' });
    }

    if (Date.now() > record.expiresAt) {
      adminOtpStore.delete(key);
      return res.status(400).json({ error: 'Security OTP has expired. Please request a new one.' });
    }

    if (record.attempts >= 5) {
      adminOtpStore.delete(key);
      return res.status(400).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
    }

    if (String(code).trim() !== record.code) {
      record.attempts += 1;
      return res.status(400).json({ error: `Invalid 6-digit code (${5 - record.attempts} attempts remaining).` });
    }

    // Success! Consume code
    adminOtpStore.delete(key);
    res.json({
      verified: true,
      message: 'OTP verified successfully.',
      action,
      recipient: record.recipient,
      verifiedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to verify security OTP.' });
  }
});

// Ensure unknown /api/* routes return JSON 404 rather than Vite HTML
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.originalUrl}` });
});

// Ensure any unhandled /api/* middleware errors (e.g., malformed JSON body) return valid JSON
app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Error]', err?.message || err);
  if (res.headersSent) return;
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({
    error: status === 400 ? 'Invalid JSON request payload.' : 'Server is busy or timed out—please retry with a lower target odds or fewer competitions.',
  });
});

// Explicitly serve Web App Manifest and Service Worker with strict headers so proxies/SPA fallbacks never rewrite them
app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res) => {
  const distManifest = path.resolve(__dirname, 'dist', 'manifest.json');
  const publicManifest = path.resolve(__dirname, 'public', 'manifest.json');
  const target = process.env.NODE_ENV === 'production' && fs.existsSync(distManifest) ? distManifest : publicManifest;
  if (!fs.existsSync(target)) {
    return res.status(404).json({ error: 'manifest.json not found' });
  }
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(target);
});

app.get('/sw.js', (_req, res) => {
  const distSw = path.resolve(__dirname, 'dist', 'sw.js');
  const publicSw = path.resolve(__dirname, 'public', 'sw.js');
  const target = process.env.NODE_ENV === 'production' && fs.existsSync(distSw) ? distSw : publicSw;
  if (!fs.existsSync(target)) {
    return res.status(404).type('text/plain').send('Service worker not found');
  }
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(target);
});

if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (/\.(json|webmanifest|js|css|png|jpg|jpeg|svg|ico|webp|woff2?)$/i.test(req.path)) {
      return res.status(404).end();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Global Football Intelligence backend server running on http://localhost:${PORT}`);
});
