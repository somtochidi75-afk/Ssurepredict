import {
  encodeScheduleScopeFromDates,
  formatMultiScheduleScopeLabel,
  parseScheduleDates,
} from './src/utils/scheduleDates.ts';
import {
  REMIX_MIN_CONFIDENCE_PCT,
  appendRemixPatternExplanation,
  classifySelectionMarketStyle,
  computeRemixToleranceBand,
  formatRemixComparisonSummary,
  formatRemixMarketStyleLabel,
  getRemixConfidenceFloor,
  isHardBlockedRemixStyle,
  isSameFixtureAsOriginal,
  sanitizeRemixPattern,
  type RemixMarketStyle,
  type RemixPattern,
} from './src/utils/remixPattern.ts';

export type MatchStatus = 'LIVE' | 'UPCOMING' | 'FINISHED' | 'POSTPONED' | 'CANCELLED' | 'SUSPENDED';

export interface MatchStatItem {
  name: string;
  label: string;
  homeValue: string;
  awayValue: string;
}

export interface MatchEventItem {
  id: string;
  type: 'GOAL' | 'YELLOW_CARD' | 'RED_CARD' | 'SUBSTITUTION' | 'OTHER';
  rawType: string;
  minute: string;
  minuteNumber: number;
  teamSide: 'home' | 'away' | 'neutral';
  teamName: string;
  player: string;
  secondaryPlayer: string | null;
  text: string;
}

export interface LiveStatRow {
  key: string;
  label: string;
  homeDisplay: string;
  awayDisplay: string;
  homeNum: number | null;
  awayNum: number | null;
  available: boolean;
  note?: string;
}

export interface LiveMatchStatistics {
  available: boolean;
  source: string;
  rows: LiveStatRow[];
  extras: LiveStatRow[];
  unavailableMetrics: string[];
}

export interface PlayerMatchPerformance {
  name: string;
  teamSide: 'home' | 'away';
  teamName: string;
  jersey: string | null;
  position: string | null;
  starter: boolean;
  subbedIn: boolean;
  subbedOut: boolean;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  saves: number;
  foulsCommitted: number;
  yellowCards: number;
  redCards: number;
  offsides: number;
}

export interface MomentumTimelineBucket {
  label: string;
  homePressure: number;
  awayPressure: number;
  events: string[];
}

export interface MatchMomentumAnalysis {
  available: boolean;
  mode: 'LIVE_BOX_SCORE' | 'PRE_MATCH_MODEL';
  homeMomentumPct: number;
  awayMomentumPct: number;
  homeAttackPressure: number;
  awayAttackPressure: number;
  homeDefensiveStrength: number;
  awayDefensiveStrength: number;
  momentumLeader: string;
  summary: string;
  timelineBuckets: MomentumTimelineBucket[];
}

export type OddsMarketCategory =
  | '1X2'
  | 'EARLY_PAYOUT'
  | 'DOUBLE_CHANCE'
  | 'DRAW_NO_BET'
  | 'OVER_UNDER'
  | 'GG_NG'
  | 'COMBO'
  | 'HANDICAP'
  | 'CORNERS';

export interface OddsSelection {
  id: string;
  matchId: string;
  market: OddsMarketCategory;
  marketLabel: string;
  selectionKey: string;
  selectionLabel: string;
  shortPick: string;
  line: number | null;
  americanOdds: string;
  decimalOdds: number;
  impliedProb: number;
  modelProb: number;
  estimatedProb: number;
  provider: string;
  isLiveOdds: boolean;
  whyProbability?: string;
}

export interface MatchOddsData {
  provider: string;
  updatedAt: string;
  isLive: boolean;
  summaryLine: string | null;
  selections: OddsSelection[];
}

export interface NormalizedMatch {
  id: string;
  competitionId: string;
  competition: string;
  competitionLogo: string | null;
  season: string;
  date: string;
  kickoff: string;
  timezone: string;
  isoTimestamp: string | null;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeForm: string | null;
  awayForm: string | null;
  status: MatchStatus;
  statusDetail: string;
  minute: string | null;
  venue: string | null;
  stats: MatchStatItem[];
  quickEvents?: MatchEventItem[];
  odds?: MatchOddsData | null;
  externalUrl: string | null;
  source: string;
  lastUpdated: string;
}

export interface StandingRow {
  rank: number;
  team: string;
  logo: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: string;
  pts: number;
}

export interface TeamMatchRecord {
  date: string;
  isHome: boolean;
  goalsFor: number;
  goalsAgainst: number;
  cornersFor: number | null;
  cornersAgainst: number | null;
  result: 'W' | 'D' | 'L';
  opponent: string;
  competition: string;
}

export interface PlayerLeaderStat {
  name: string;
  position: string | null;
  value: string;
}

export interface PlayerComparisonCategory {
  category: string;
  homeLeader: PlayerLeaderStat | null;
  awayLeader: PlayerLeaderStat | null;
}

export interface H2HMeeting {
  date: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
}

export type KeyPlayerRole =
  | 'top_scorer'
  | 'goalkeeper'
  | 'captain'
  | 'defender'
  | 'midfielder'
  | 'forward'
  | 'key_player';

export interface KeyPlayerAbsence {
  teamSide: 'home' | 'away';
  teamName: string;
  playerName: string;
  position: string | null;
  role: KeyPlayerRole;
  reason: 'injury' | 'suspension' | 'unavailable' | 'not_in_squad';
  statusText: string;
  source: 'injuries' | 'roster' | 'events';
}

export interface EspnSummaryEnrichment {
  matchId: string;
  lastFiveHome: TeamMatchRecord[];
  lastFiveAway: TeamMatchRecord[];
  h2hEvents: H2HMeeting[];
  playerLeaders: PlayerComparisonCategory[];
  liveStats: LiveMatchStatistics | null;
  events: MatchEventItem[];
  playerPerformances: PlayerMatchPerformance[];
  keyPlayerAbsences?: KeyPlayerAbsence[];
  fetchedAt: string;
}

export type DataConfidenceLevel = 'HIGH' | 'MODERATE' | 'LIMITED' | 'INSUFFICIENT';

export interface AutoAnalysisSummary {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  over25Prob: number;
  bttsYesProb: number;
  mostLikelyScore: string;
  confidenceScore: number;
  confidenceLevel: DataConfidenceLevel;
  homeSampleSize: number;
  awaySampleSize: number;
  enriched: boolean;
}

export interface FullMatchAnalysisReport {
  matchId: string;
  fixture: {
    homeTeam: string;
    awayTeam: string;
    homeLogo: string | null;
    awayLogo: string | null;
    competition: string;
    competitionId: string;
    season: string;
    date: string;
    kickoff: string;
    timezone: string;
    status: MatchStatus;
    statusDetail: string;
    minute: string | null;
    homeScore: number | null;
    awayScore: number | null;
    venue: string | null;
  };
  generatedAt: string;
  dataVersion: string;
  enriched: boolean;
  probabilities: {
    homeWin: number;
    draw: number;
    awayWin: number;
    over15: number;
    over25: number;
    under25: number;
    bttsYes: number;
    mostLikelyScore: string;
    topScorelines: { score: string; probability: number }[];
    confidenceIntervals: {
      homeWin: [number, number];
      draw: [number, number];
      awayWin: [number, number];
      over25: [number, number];
      bttsYes: [number, number];
    };
  };
  matchOverview: {
    headline: string;
    narrative: string;
    keyFactors: string[];
  };
  goalsAnalysis: {
    expectedHomeGoals: number;
    expectedAwayGoals: number;
    expectedTotalGoals: number;
    homeAvgScored: number | null;
    homeAvgConceded: number | null;
    awayAvgScored: number | null;
    awayAvgConceded: number | null;
    homeVenueAvgScored: number | null;
    awayVenueAvgScored: number | null;
    over15Probability: number;
    over25Probability: number;
    weightedHomeFormPpg: number | null;
    weightedAwayFormPpg: number | null;
    summary: string;
  };
  cornersAnalysis: {
    available: boolean;
    homeCornerSamples: number;
    awayCornerSamples: number;
    homeAvgCornersFor: number | null;
    homeAvgCornersAgainst: number | null;
    awayAvgCornersFor: number | null;
    awayAvgCornersAgainst: number | null;
    expectedTotalCorners: number | null;
    summary: string;
  };
  cleanSheetAnalysis: {
    homeCleanSheetRate: number | null;
    awayCleanSheetRate: number | null;
    homeFailedToScoreRate: number | null;
    awayFailedToScoreRate: number | null;
    homeSamples: number;
    awaySamples: number;
    summary: string;
  };
  bttsAnalysis: {
    modelProbability: number;
    homeHistoricalBttsPct: number | null;
    awayHistoricalBttsPct: number | null;
    h2hBttsPct: number | null;
    combinedHistoricalBttsPct: number | null;
    summary: string;
  };
  h2hAnalysis: {
    meetingsCount: number;
    homeWins: number;
    draws: number;
    awayWins: number;
    avgTotalGoals: number | null;
    recentMeetings: H2HMeeting[];
    summary: string;
  };
  formAndSplits: {
    homeFormString: string | null;
    awayFormString: string | null;
    homeRecentMatches: TeamMatchRecord[];
    awayRecentMatches: TeamMatchRecord[];
    homeSplit: {
      played: number;
      wins: number;
      draws: number;
      losses: number;
      gfPerGame: number | null;
      gaPerGame: number | null;
    };
    awaySplit: {
      played: number;
      wins: number;
      draws: number;
      losses: number;
      gfPerGame: number | null;
      gaPerGame: number | null;
    };
    homeStanding: StandingRow | null;
    awayStanding: StandingRow | null;
  };
  strengthsAndWeaknesses: {
    homeStrengths: string[];
    homeWeaknesses: string[];
    awayStrengths: string[];
    awayWeaknesses: string[];
  };
  playerComparisons: {
    available: boolean;
    source: string;
    note: string;
    categories: PlayerComparisonCategory[];
  };
  liveIntelligence: {
    events: MatchEventItem[];
    statistics: LiveMatchStatistics;
    momentum: MatchMomentumAnalysis;
    playerPerformances: PlayerMatchPerformance[];
  };
  dataQuality: {
    score: number;
    level: DataConfidenceLevel;
    homeSampleSize: number;
    awaySampleSize: number;
    h2hSampleSize: number;
    cornerSampleSize: number;
    standingsAvailable: boolean;
    playerDataAvailable: boolean;
    missingDataNotes: string[];
    methodology: string[];
  };
  factorBreakdown?: {
    h2hSummary: string;
    formSummary: string;
    positionalSummary: string;
    laymanFormSummary?: string;
    laymanPositionalSummary?: string;
  };
  keyPlayerAbsences?: {
    home: KeyPlayerAbsence[];
    away: KeyPlayerAbsence[];
    homeAttackMult: number;
    homeDefenseMult: number;
    awayAttackMult: number;
    awayDefenseMult: number;
    impacted: boolean;
    summaryNote: string | null;
  };
}

export function normalizeTeamKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|afc|cf|sc|ac|as|ss|cd|ud|rc|rcd|fk|sk|if|bk|ik|vfb|vfl|tsg|fsv|sv|rb|ogc|osc|aj|us|sd)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const DEFAULT_HOME_AVG = 1.48;
const DEFAULT_AWAY_AVG = 1.22;
const RECENCY_WEIGHTS = [1.0, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.3, 0.25, 0.2];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function factorial(n: number): number {
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / factorial(k);
}

function parseFormStringStats(form: string | null): { played: number; ppg: number; winRate: number } | null {
  if (!form) return null;
  const clean = form.toUpperCase().replace(/[^WDL]/g, '');
  if (!clean.length) return null;
  // ESPN forms are typically ordered oldest->newest or newest->oldest; compute unweighted PPG cleanly
  let pts = 0;
  let wins = 0;
  for (const ch of clean) {
    if (ch === 'W') {
      pts += 3;
      wins += 1;
    } else if (ch === 'D') {
      pts += 1;
    }
  }
  return {
    played: clean.length,
    ppg: pts / clean.length,
    winRate: wins / clean.length,
  };
}

function parseCornersFromStats(stats: MatchStatItem[]): { home: number | null; away: number | null } {
  const c = stats?.find((s) => s.name === 'wonCorners');
  if (!c) return { home: null, away: null };
  const h = Number(c.homeValue);
  const a = Number(c.awayValue);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return { home: null, away: null };
  return { home: h, away: a };
}

function parseLiveMinute(minute: string | null, statusDetail: string): number | null {
  const raw = (minute || statusDetail || '').trim().toUpperCase();
  if (!raw) return null;
  if (raw === 'HT' || raw === 'HALFTIME') return 45;
  if (raw === 'FT') return 90;
  const match = raw.match(/(\d+)/);
  if (!match) return null;
  const m = Number(match[1]);
  return Number.isFinite(m) ? clamp(m, 0, 95) : null;
}

export interface AnalyticsIndex {
  dataVersion: string;
  teamHistory: Map<string, TeamMatchRecord[]>;
  leagueBaselines: Map<string, { homeAvg: number; awayAvg: number; sampleCount: number }>;
  globalBaseline: { homeAvg: number; awayAvg: number; sampleCount: number };
  finishedMatches: NormalizedMatch[];
  standingsByLeague: Record<string, StandingRow[]>;
  summaryEnrichments: Map<string, EspnSummaryEnrichment>;
}

export function buildAnalyticsIndex(
  matches: NormalizedMatch[],
  standings: Record<string, StandingRow[]>,
  enrichments: Map<string, EspnSummaryEnrichment>,
  dataVersion: string
): AnalyticsIndex {
  const teamHistory = new Map<string, TeamMatchRecord[]>();
  const leagueTotals = new Map<string, { homeGoals: number; awayGoals: number; count: number }>();
  let globalHome = 0;
  let globalAway = 0;
  let globalCount = 0;

  const finishedMatches = matches.filter(
    (m) => m.status === 'FINISHED' && m.homeScore !== null && m.awayScore !== null
  );

  // Sort newest first for recency weighting
  finishedMatches.sort((a, b) => {
    const dc = b.date.localeCompare(a.date);
    if (dc !== 0) return dc;
    return b.kickoff.localeCompare(a.kickoff);
  });

  const pushRecord = (key: string, rec: TeamMatchRecord) => {
    const list = teamHistory.get(key) || [];
    list.push(rec);
    teamHistory.set(key, list);
  };

  for (const m of finishedMatches) {
    const hs = m.homeScore!;
    const as = m.awayScore!;
    const corners = parseCornersFromStats(m.stats);

    globalHome += hs;
    globalAway += as;
    globalCount += 1;

    const lt = leagueTotals.get(m.competitionId) || { homeGoals: 0, awayGoals: 0, count: 0 };
    lt.homeGoals += hs;
    lt.awayGoals += as;
    lt.count += 1;
    leagueTotals.set(m.competitionId, lt);

    pushRecord(normalizeTeamKey(m.homeTeam), {
      date: m.date,
      isHome: true,
      goalsFor: hs,
      goalsAgainst: as,
      cornersFor: corners.home,
      cornersAgainst: corners.away,
      result: hs > as ? 'W' : hs === as ? 'D' : 'L',
      opponent: m.awayTeam,
      competition: m.competition,
    });

    pushRecord(normalizeTeamKey(m.awayTeam), {
      date: m.date,
      isHome: false,
      goalsFor: as,
      goalsAgainst: hs,
      cornersFor: corners.away,
      cornersAgainst: corners.home,
      result: as > hs ? 'W' : as === hs ? 'D' : 'L',
      opponent: m.homeTeam,
      competition: m.competition,
    });
  }

  const globalBaseline =
    globalCount >= 10
      ? {
          homeAvg: clamp(globalHome / globalCount, 1.0, 2.2),
          awayAvg: clamp(globalAway / globalCount, 0.8, 1.9),
          sampleCount: globalCount,
        }
      : { homeAvg: DEFAULT_HOME_AVG, awayAvg: DEFAULT_AWAY_AVG, sampleCount: globalCount };

  const leagueBaselines = new Map<string, { homeAvg: number; awayAvg: number; sampleCount: number }>();
  for (const [compId, lt] of leagueTotals.entries()) {
    if (lt.count >= 8) {
      leagueBaselines.set(compId, {
        homeAvg: clamp(lt.homeGoals / lt.count, 0.9, 2.4),
        awayAvg: clamp(lt.awayGoals / lt.count, 0.7, 2.0),
        sampleCount: lt.count,
      });
    }
  }

  return {
    dataVersion,
    teamHistory,
    leagueBaselines,
    globalBaseline,
    finishedMatches,
    standingsByLeague: standings,
    summaryEnrichments: enrichments,
  };
}

function mergeRecordsWithEnrichment(base: TeamMatchRecord[], extra: TeamMatchRecord[]): TeamMatchRecord[] {
  const seen = new Set<string>();
  const merged: TeamMatchRecord[] = [];
  for (const rec of [...extra, ...base]) {
    const key = `${rec.date}|${normalizeTeamKey(rec.opponent)}|${rec.goalsFor}-${rec.goalsAgainst}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(rec);
    }
  }
  merged.sort((a, b) => b.date.localeCompare(a.date));
  return merged;
}

function findTeamStanding(
  standingsByLeague: Record<string, StandingRow[]>,
  competitionId: string,
  teamName: string
): StandingRow | null {
  const key = normalizeTeamKey(teamName);
  const directLeague = standingsByLeague[competitionId];
  if (Array.isArray(directLeague)) {
    const found = directLeague.find((r) => normalizeTeamKey(r.team) === key);
    if (found) return found;
  }
  // Fallback across featured domestic leagues (useful for UEFA Champions League / League Cup / FA Cup fixtures!)
  for (const rows of Object.values(standingsByLeague)) {
    if (!Array.isArray(rows)) continue;
    const found = rows.find((r) => normalizeTeamKey(r.team) === key);
    if (found) return found;
  }
  return null;
}

function computeWeightedStats(records: TeamMatchRecord[]) {
  if (records.length === 0) {
    return {
      weightedGf: null as number | null,
      weightedGa: null as number | null,
      weightedPpg: null as number | null,
      avgGf: null as number | null,
      avgGa: null as number | null,
      cleanSheetRate: null as number | null,
      failedToScoreRate: null as number | null,
      bttsRate: null as number | null,
    };
  }

  const slice = records.slice(0, RECENCY_WEIGHTS.length);
  let wSum = 0;
  let wGf = 0;
  let wGa = 0;
  let wPts = 0;

  let totalGf = 0;
  let totalGa = 0;
  let cleanSheets = 0;
  let failedToScore = 0;
  let btts = 0;

  slice.forEach((r, idx) => {
    const w = RECENCY_WEIGHTS[idx] ?? 0.2;
    wSum += w;
    wGf += r.goalsFor * w;
    wGa += r.goalsAgainst * w;
    wPts += (r.result === 'W' ? 3 : r.result === 'D' ? 1 : 0) * w;
  });

  for (const r of records) {
    totalGf += r.goalsFor;
    totalGa += r.goalsAgainst;
    if (r.goalsAgainst === 0) cleanSheets += 1;
    if (r.goalsFor === 0) failedToScore += 1;
    if (r.goalsFor > 0 && r.goalsAgainst > 0) btts += 1;
  }

  return {
    weightedGf: wGf / wSum,
    weightedGa: wGa / wSum,
    weightedPpg: wPts / wSum,
    avgGf: totalGf / records.length,
    avgGa: totalGa / records.length,
    cleanSheetRate: (cleanSheets / records.length) * 100,
    failedToScoreRate: (failedToScore / records.length) * 100,
    bttsRate: (btts / records.length) * 100,
  };
}

function computeSplitSummary(records: TeamMatchRecord[]) {
  if (records.length === 0) {
    return { played: 0, wins: 0, draws: 0, losses: 0, gfPerGame: null, gaPerGame: null };
  }
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let gf = 0;
  let ga = 0;
  for (const r of records) {
    if (r.result === 'W') wins += 1;
    else if (r.result === 'D') draws += 1;
    else losses += 1;
    gf += r.goalsFor;
    ga += r.goalsAgainst;
  }
  return {
    played: records.length,
    wins,
    draws,
    losses,
    gfPerGame: round2(gf / records.length),
    gaPerGame: round2(ga / records.length),
  };
}

function computeCornerStats(records: TeamMatchRecord[]) {
  const valid = records.filter((r) => r.cornersFor !== null && r.cornersAgainst !== null);
  if (valid.length === 0) {
    return { samples: 0, avgFor: null as number | null, avgAgainst: null as number | null };
  }
  let sumFor = 0;
  let sumAgainst = 0;
  for (const r of valid) {
    sumFor += r.cornersFor!;
    sumAgainst += r.cornersAgainst!;
  }
  return {
    samples: valid.length,
    avgFor: round2(sumFor / valid.length),
    avgAgainst: round2(sumAgainst / valid.length),
  };
}

function confidenceInterval(probPct: number, effectiveSample: number): [number, number] {
  const p = clamp(probPct / 100, 0.01, 0.99);
  const n = Math.max(4, effectiveSample);
  // 95% CI normal approximation with conservative small-sample floor
  const z = 1.96;
  const margin = z * Math.sqrt((p * (1 - p)) / n) * 100;
  return [
    Math.max(1, Math.round(probPct - margin)),
    Math.min(99, Math.round(probPct + margin)),
  ];
}

function buildPoissonMatrix(
  lambdaHome: number,
  lambdaAway: number,
  baseHomeGoals = 0,
  baseAwayGoals = 0
) {
  const MAX_G = 7;
  const scorelines: { score: string; probability: number; h: number; a: number }[] = [];
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over15 = 0;
  let over25 = 0;
  let bttsYes = 0;
  let totalMass = 0;

  for (let dh = 0; dh <= MAX_G; dh++) {
    const pH = poissonPmf(dh, lambdaHome);
    for (let da = 0; da <= MAX_G; da++) {
      const pA = poissonPmf(da, lambdaAway);
      const p = pH * pA;
      totalMass += p;
      const finalH = baseHomeGoals + dh;
      const finalA = baseAwayGoals + da;

      if (finalH > finalA) homeWin += p;
      else if (finalH === finalA) draw += p;
      else awayWin += p;

      if (finalH + finalA >= 2) over15 += p;
      if (finalH + finalA >= 3) over25 += p;
      if (finalH >= 1 && finalA >= 1) bttsYes += p;

      scorelines.push({ score: `${finalH}-${finalA}`, probability: p, h: finalH, a: finalA });
    }
  }

  // Normalize strictly to sum=1
  const norm = totalMass > 0 ? totalMass : 1;
  const hPct = Math.round((homeWin / norm) * 100);
  const dPct = Math.round((draw / norm) * 100);
  const aPct = Math.max(0, 100 - hPct - dPct);

  const sortedScores = scorelines
    .map((s) => ({ score: s.score, probability: round1((s.probability / norm) * 100) }))
    .sort((x, y) => y.probability - x.probability);

  return {
    homeWin: hPct,
    draw: dPct,
    awayWin: aPct,
    over15: Math.round((over15 / norm) * 100),
    over25: Math.round((over25 / norm) * 100),
    under25: 100 - Math.round((over25 / norm) * 100),
    bttsYes: Math.round((bttsYes / norm) * 100),
    mostLikelyScore: sortedScores[0]?.score || '1-1',
    topScorelines: sortedScores.slice(0, 4),
  };
}

export function generateMatchAnalysis(
  match: NormalizedMatch,
  index: AnalyticsIndex
): FullMatchAnalysisReport {
  const homeKey = normalizeTeamKey(match.homeTeam);
  const awayKey = normalizeTeamKey(match.awayTeam);
  const enrichment = index.summaryEnrichments.get(match.id) || null;

  const baseHomeHist = index.teamHistory.get(homeKey) || [];
  const baseAwayHist = index.teamHistory.get(awayKey) || [];

  const homeHistory = mergeRecordsWithEnrichment(baseHomeHist, enrichment?.lastFiveHome || []);
  const awayHistory = mergeRecordsWithEnrichment(baseAwayHist, enrichment?.lastFiveAway || []);

  const homeVenueHistory = homeHistory.filter((r) => r.isHome);
  const awayVenueHistory = awayHistory.filter((r) => !r.isHome);

  const homeStanding = findTeamStanding(index.standingsByLeague, match.competitionId, match.homeTeam);
  const awayStanding = findTeamStanding(index.standingsByLeague, match.competitionId, match.awayTeam);

  const baseline =
    index.leagueBaselines.get(match.competitionId) || index.globalBaseline;
  const avgGoalBaseline = (baseline.homeAvg + baseline.awayAvg) / 2;

  const homeStats = computeWeightedStats(homeHistory);
  const awayStats = computeWeightedStats(awayHistory);
  const homeVenueStats = computeWeightedStats(homeVenueHistory);
  const awayVenueStats = computeWeightedStats(awayVenueHistory);

  const homeFormParsed = parseFormStringStats(match.homeForm);
  const awayFormParsed = parseFormStringStats(match.awayForm);

  const homeCompHistory = homeHistory.filter(
    (r) => r.competition.toLowerCase() === match.competition.toLowerCase()
  );
  const awayCompHistory = awayHistory.filter(
    (r) => r.competition.toLowerCase() === match.competition.toLowerCase()
  );
  const homeCompStats = computeWeightedStats(homeCompHistory);
  const awayCompStats = computeWeightedStats(awayCompHistory);

  // Positional Player Stats Impact (GK, DEF, MID, WING, ST) from matchday performances & squad leaders
  const summarizePositionalImpact = (side: 'home' | 'away', statsFallback: ReturnType<typeof computeWeightedStats>) => {
    const perfs = (enrichment?.playerPerformances || []).filter((p) => p.teamSide === side);
    let gkSaves = 0;
    let midAssists = 0;
    let fwdGoals = 0;
    let fwdShotsOnTarget = 0;
    let defCards = 0;
    const posCounts = { GK: 0, DEF: 0, MID: 0, WING: 0, ST: 0 };

    for (const p of perfs) {
      const posRaw = (p.position || '').toUpperCase();
      if (posRaw.includes('GK') || posRaw.includes('GOALKEEPER') || p.saves > 0) {
        posCounts.GK += 1;
        gkSaves += p.saves;
      } else if (posRaw.includes('W') || posRaw.includes('LW') || posRaw.includes('RW') || posRaw.includes('WING')) {
        posCounts.WING += 1;
        fwdGoals += p.goals;
        fwdShotsOnTarget += p.shotsOnTarget;
        midAssists += p.assists;
      } else if (posRaw.includes('F') || posRaw.includes('ST') || posRaw.includes('CF') || posRaw.includes('ATT')) {
        posCounts.ST += 1;
        fwdGoals += p.goals;
        fwdShotsOnTarget += p.shotsOnTarget;
      } else if (posRaw.includes('M') || posRaw.includes('CM') || posRaw.includes('AM') || posRaw.includes('DM')) {
        posCounts.MID += 1;
        midAssists += p.assists;
        fwdShotsOnTarget += p.shotsOnTarget;
      } else if (posRaw.includes('D') || posRaw.includes('CB') || posRaw.includes('LB') || posRaw.includes('RB') || posRaw.includes('BACK')) {
        posCounts.DEF += 1;
        defCards += p.yellowCards + p.redCards * 2;
      }
    }

    // Also read squad leaders (top scorer, assist provider, keeper/defense) when live box-score players aren't populated yet
    let leaderGoals = 0;
    let leaderAssists = 0;
    let leaderNotes: string[] = [];
    for (const cat of enrichment?.playerLeaders || []) {
      const leader = side === 'home' ? cat.homeLeader : cat.awayLeader;
      if (!leader) continue;
      const valNum = Number(String(leader.value).replace(/[^0-9.]/g, ''));
      const catLower = cat.category.toLowerCase();
      if (catLower.includes('goal') && Number.isFinite(valNum)) {
        leaderGoals = Math.max(leaderGoals, valNum);
        leaderNotes.push(`ST/WING ${leader.name} (${leader.value})`);
      } else if (catLower.includes('assist') && Number.isFinite(valNum)) {
        leaderAssists = Math.max(leaderAssists, valNum);
        leaderNotes.push(`MID ${leader.name} (${leader.value})`);
      }
    }

    const cleanRate = statsFallback.cleanSheetRate ?? 25;
    const attBoostRaw =
      (leaderGoals > 0 ? clamp((leaderGoals - 4) * 0.008, -0.03, 0.06) : 0) +
      (leaderAssists > 0 ? clamp((leaderAssists - 2) * 0.007, -0.02, 0.04) : 0) +
      (fwdShotsOnTarget > 0 ? clamp(fwdShotsOnTarget * 0.008, 0, 0.05) : 0) +
      (midAssists > 0 ? clamp(midAssists * 0.012, 0, 0.04) : 0);

    const defBoostRaw =
      clamp(((cleanRate - 28) / 100) * 0.08, -0.04, 0.05) +
      (gkSaves > 0 ? clamp(gkSaves * 0.008, 0, 0.04) : 0) -
      (defCards > 3 ? 0.025 : 0);

    const hasPositionalDetail = perfs.length > 0 || leaderNotes.length > 0;
    const summaryText =
      perfs.length > 0
        ? `GK (${gkSaves} saves), DEF (${posCounts.DEF} active, ${Math.round(cleanRate)}% CS), MID (${midAssists} ast), WING/ST (${fwdGoals}G/${fwdShotsOnTarget} SoT)`
        : leaderNotes.length > 0
          ? `${leaderNotes.slice(0, 2).join(', ')}; GK/DEF ${Math.round(cleanRate)}% clean-sheet rate`
          : `GK/DEF ${Math.round(cleanRate)}% clean-sheet rate & squad scoring avg ${statsFallback.avgGf !== null ? round2(statsFallback.avgGf) : 'baseline'}`;

    return {
      attMult: clamp(1 + attBoostRaw, 0.92, 1.1),
      defMult: clamp(1 - defBoostRaw, 0.91, 1.09),
      hasPositionalDetail,
      summaryText,
    };
  };

  const homePositional = summarizePositionalImpact('home', homeStats);
  const awayPositional = summarizePositionalImpact('away', awayStats);

  // Compute attack & defense multipliers with sample-size Bayesian shrinkage
  const computeRates = (
    histStats: ReturnType<typeof computeWeightedStats>,
    histCount: number,
    compStats: ReturnType<typeof computeWeightedStats>,
    compCount: number,
    venueStats: ReturnType<typeof computeWeightedStats>,
    venueCount: number,
    standing: StandingRow | null,
    formParsed: ReturnType<typeof parseFormStringStats>,
    positional: { attMult: number; defMult: number },
    expectedForBaseline: number,
    expectedAgainstBaseline: number
  ) => {
    let attSum = 0;
    let attWeight = 0;
    let defSum = 0;
    let defWeight = 0;

    if (histStats.weightedGf !== null && histStats.weightedGa !== null && histCount > 0) {
      const shrink = histCount / (histCount + 4);
      const w = 0.42 * shrink;
      attSum += (histStats.weightedGf / avgGoalBaseline) * w;
      defSum += (histStats.weightedGa / avgGoalBaseline) * w;
      attWeight += w;
      defWeight += w;
    }

    if (compStats.weightedGf !== null && compStats.weightedGa !== null && compCount >= 2) {
      const shrink = compCount / (compCount + 3);
      const w = 0.16 * shrink;
      attSum += (compStats.weightedGf / avgGoalBaseline) * w;
      defSum += (compStats.weightedGa / avgGoalBaseline) * w;
      attWeight += w;
      defWeight += w;
    }

    if (venueStats.weightedGf !== null && venueStats.weightedGa !== null && venueCount > 0) {
      const shrink = venueCount / (venueCount + 3);
      const w = 0.24 * shrink;
      attSum += (venueStats.weightedGf / expectedForBaseline) * w;
      defSum += (venueStats.weightedGa / expectedAgainstBaseline) * w;
      attWeight += w;
      defWeight += w;
    }

    if (standing && standing.played >= 3) {
      const shrink = standing.played / (standing.played + 4);
      const w = 0.35 * shrink;
      const stGfPg = standing.gf / standing.played;
      const stGaPg = standing.ga / standing.played;
      attSum += (stGfPg / avgGoalBaseline) * w;
      defSum += (stGaPg / avgGoalBaseline) * w;
      attWeight += w;
      defWeight += w;
    }

    // Prior baseline weight (1.0) ensures no division-by-zero or wild estimates when sample=0
    const priorW = 0.35;
    let attMult = (attSum + 1.0 * priorW) / (attWeight + priorW);
    let defMult = (defSum + 1.0 * priorW) / (defWeight + priorW);

    // Adjustment from W/D/L form string across all competitions
    if (formParsed) {
      const formWeight = histCount < 3 ? 0.24 : 0.10;
      const formFactor = clamp(1 - formWeight / 2 + (formParsed.ppg / 3) * formWeight, 0.88, 1.12);
      attMult *= formFactor;
      defMult *= 2 - formFactor;
    }

    // Incorporate positional player stats (GK, DEF, MID, WING, ST)
    attMult *= positional.attMult;
    defMult *= positional.defMult;

    return {
      attMult: clamp(attMult, 0.55, 1.85),
      defMult: clamp(defMult, 0.55, 1.85),
    };
  };

  const homeRates = computeRates(
    homeStats,
    homeHistory.length,
    homeCompStats,
    homeCompHistory.length,
    homeVenueStats,
    homeVenueHistory.length,
    homeStanding,
    homeFormParsed,
    homePositional,
    baseline.homeAvg,
    baseline.awayAvg
  );

  const awayRates = computeRates(
    awayStats,
    awayHistory.length,
    awayCompStats,
    awayCompHistory.length,
    awayVenueStats,
    awayVenueHistory.length,
    awayStanding,
    awayFormParsed,
    awayPositional,
    baseline.awayAvg,
    baseline.homeAvg
  );

  // Factor in confirmed key-player absences (injuries, suspensions, red cards, missing top leaders)
  const rawAbsences = Array.isArray(enrichment?.keyPlayerAbsences)
    ? enrichment!.keyPlayerAbsences!
    : [];
  const homeAbsences = rawAbsences.filter((a) => a.teamSide === 'home');
  const awayAbsences = rawAbsences.filter((a) => a.teamSide === 'away');

  const computeAbsenceImpact = (absences: KeyPlayerAbsence[]) => {
    let attPenalty = 0;
    let defPenalty = 0;
    for (const ab of absences) {
      if (ab.role === 'top_scorer') attPenalty += 0.08;
      else if (ab.role === 'forward') attPenalty += 0.045;
      else if (ab.role === 'goalkeeper') defPenalty += 0.095;
      else if (ab.role === 'defender') defPenalty += 0.045;
      else if (ab.role === 'midfielder') {
        attPenalty += 0.035;
        defPenalty += 0.025;
      } else if (ab.role === 'captain') {
        attPenalty += 0.025;
        defPenalty += 0.025;
      } else {
        attPenalty += 0.025;
        defPenalty += 0.02;
      }
    }
    return {
      attMult: clamp(round2(1 - Math.min(0.22, attPenalty)), 0.78, 1.0),
      defMult: clamp(round2(1 + Math.min(0.24, defPenalty)), 1.0, 1.24),
    };
  };

  const homeAbsenceImpact = computeAbsenceImpact(homeAbsences);
  const awayAbsenceImpact = computeAbsenceImpact(awayAbsences);
  const absencesImpacted =
    homeAbsences.length > 0 || awayAbsences.length > 0;

  if (absencesImpacted) {
    homeRates.attMult = clamp(homeRates.attMult * homeAbsenceImpact.attMult, 0.45, 1.85);
    homeRates.defMult = clamp(homeRates.defMult * homeAbsenceImpact.defMult, 0.55, 2.1);
    awayRates.attMult = clamp(awayRates.attMult * awayAbsenceImpact.attMult, 0.45, 1.85);
    awayRates.defMult = clamp(awayRates.defMult * awayAbsenceImpact.defMult, 0.55, 2.1);
  }

  const formatAbsenceRoleLabel = (role: KeyPlayerRole): string => {
    if (role === 'top_scorer') return 'top scorer';
    if (role === 'goalkeeper') return 'starting goalkeeper';
    if (role === 'captain') return 'captain';
    if (role === 'defender') return 'key defender';
    if (role === 'midfielder') return 'key playmaker';
    if (role === 'forward') return 'key attacker';
    return 'key player';
  };

  const formatAbsenceLine = (teamName: string, list: KeyPlayerAbsence[]): string | null => {
    if (list.length === 0) return null;
    const priority: Record<KeyPlayerRole, number> = {
      top_scorer: 0,
      goalkeeper: 1,
      captain: 2,
      forward: 3,
      defender: 4,
      midfielder: 5,
      key_player: 6,
    };
    const sorted = [...list].sort((a, b) => priority[a.role] - priority[b.role]);
    const top = sorted[0];
    const reasonText =
      top.reason === 'suspension'
        ? 'suspended'
        : top.reason === 'injury'
          ? 'injured'
          : top.reason === 'not_in_squad'
            ? 'missing from the squad'
            : 'ruled out';
    const extraCount = sorted.length - 1;
    const effectText =
      top.role === 'goalkeeper' || top.role === 'defender'
        ? 'which raises their chance of conceding'
        : 'which lowers their scoring and win chance';
    const namePart = `${formatAbsenceRoleLabel(top.role)} ${top.playerName} (${reasonText})`;
    const morePart = extraCount > 0 ? ` and ${extraCount} other${extraCount === 1 ? '' : 's'}` : '';
    return `${teamName} are without ${namePart}${morePart}, ${effectText}.`;
  };

  const absenceSummaryParts = [
    formatAbsenceLine(match.homeTeam, homeAbsences),
    formatAbsenceLine(match.awayTeam, awayAbsences),
  ].filter(Boolean) as string[];
  const keyAbsenceSummaryNote = absenceSummaryParts.length > 0 ? absenceSummaryParts.join(' ') : null;

  // Head-to-head records from both local archive and ESPN seasonseries
  const dbH2H: H2HMeeting[] = [];
  for (const m of index.finishedMatches) {
    if (m.id === match.id) continue;
    const mh = normalizeTeamKey(m.homeTeam);
    const ma = normalizeTeamKey(m.awayTeam);
    if ((mh === homeKey && ma === awayKey) || (mh === awayKey && ma === homeKey)) {
      dbH2H.push({
        date: m.date,
        competition: m.competition,
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        homeScore: m.homeScore!,
        awayScore: m.awayScore!,
      });
    }
  }

  const h2hSeen = new Set<string>();
  const h2hMeetings: H2HMeeting[] = [];
  for (const ev of [...dbH2H, ...(enrichment?.h2hEvents || [])]) {
    const k = `${ev.date}|${normalizeTeamKey(ev.homeTeam)}|${ev.homeScore}-${ev.awayScore}`;
    if (!h2hSeen.has(k)) {
      h2hSeen.add(k);
      h2hMeetings.push(ev);
    }
  }
  h2hMeetings.sort((a, b) => b.date.localeCompare(a.date));

  let h2hHomeWins = 0;
  let h2hDraws = 0;
  let h2hAwayWins = 0;
  let h2hTotalGoals = 0;
  let h2hBttsCount = 0;
  let h2hHomeGoalsScored = 0;
  let h2hAwayGoalsScored = 0;

  for (const hm of h2hMeetings) {
    h2hTotalGoals += hm.homeScore + hm.awayScore;
    if (hm.homeScore > 0 && hm.awayScore > 0) h2hBttsCount += 1;
    const hmHomeIsFixtureHome = normalizeTeamKey(hm.homeTeam) === homeKey;
    h2hHomeGoalsScored += hmHomeIsFixtureHome ? hm.homeScore : hm.awayScore;
    h2hAwayGoalsScored += hmHomeIsFixtureHome ? hm.awayScore : hm.homeScore;
    if (hm.homeScore === hm.awayScore) {
      h2hDraws += 1;
    } else if (
      (hmHomeIsFixtureHome && hm.homeScore > hm.awayScore) ||
      (!hmHomeIsFixtureHome && hm.awayScore > hm.homeScore)
    ) {
      h2hHomeWins += 1;
    } else {
      h2hAwayWins += 1;
    }
  }

  // Expected Goals (Poisson lambda) with home advantage baseline + H2H Bayesian calibration
  let baseLambdaHome = clamp(baseline.homeAvg * homeRates.attMult * awayRates.defMult, 0.3, 3.6);
  let baseLambdaAway = clamp(baseline.awayAvg * awayRates.attMult * homeRates.defMult, 0.25, 3.3);

  if (h2hMeetings.length > 0) {
    const h2hWeight = clamp(h2hMeetings.length / (h2hMeetings.length + 14), 0.05, 0.22);
    const h2hHomeRate = clamp(h2hHomeGoalsScored / h2hMeetings.length, 0.35, 3.2);
    const h2hAwayRate = clamp(h2hAwayGoalsScored / h2hMeetings.length, 0.3, 3.0);
    baseLambdaHome = clamp(baseLambdaHome * (1 - h2hWeight) + h2hHomeRate * h2hWeight, 0.3, 3.6);
    baseLambdaAway = clamp(baseLambdaAway * (1 - h2hWeight) + h2hAwayRate * h2hWeight, 0.25, 3.3);
  }

  let lambdaHome = baseLambdaHome;
  let lambdaAway = baseLambdaAway;

  // Live clock adjustment when match is currently in progress
  let poissonResult;
  const isLiveWithScore =
    match.status === 'LIVE' && match.homeScore !== null && match.awayScore !== null;
  if (isLiveWithScore) {
    const elapsed = parseLiveMinute(match.minute, match.statusDetail) ?? 45;
    const remFrac = clamp((92 - elapsed) / 92, 0.06, 0.96);
    poissonResult = buildPoissonMatrix(
      lambdaHome * remFrac,
      lambdaAway * remFrac,
      match.homeScore!,
      match.awayScore!
    );
  } else {
    poissonResult = buildPoissonMatrix(lambdaHome, lambdaAway, 0, 0);
  }

  // Blend model BTTS with historical BTTS rate if adequate sample exists
  const histBttsRates: number[] = [];
  if (homeStats.bttsRate !== null && homeHistory.length >= 2) histBttsRates.push(homeStats.bttsRate);
  if (awayStats.bttsRate !== null && awayHistory.length >= 2) histBttsRates.push(awayStats.bttsRate);
  const combinedHistoricalBttsPct =
    histBttsRates.length > 0
      ? Math.round(histBttsRates.reduce((a, b) => a + b, 0) / histBttsRates.length)
      : null;
  const h2hBttsPct =
    h2hMeetings.length > 0 ? Math.round((h2hBttsCount / h2hMeetings.length) * 100) : null;

  // Corners analysis strictly from real retrieved stats
  const homeCorners = computeCornerStats(homeHistory);
  const awayCorners = computeCornerStats(awayHistory);
  const totalCornerSamples = homeCorners.samples + awayCorners.samples;
  const cornersAvailable = homeCorners.samples > 0 || awayCorners.samples > 0;
  let expectedTotalCorners: number | null = null;
  if (homeCorners.avgFor !== null && awayCorners.avgFor !== null) {
    const homeExpectedC =
      homeCorners.avgFor * 0.6 + (awayCorners.avgAgainst ?? homeCorners.avgFor) * 0.4;
    const awayExpectedC =
      awayCorners.avgFor * 0.6 + (homeCorners.avgAgainst ?? awayCorners.avgFor) * 0.4;
    expectedTotalCorners = round1(homeExpectedC + awayExpectedC);
  } else if (homeCorners.avgFor !== null && homeCorners.avgAgainst !== null) {
    expectedTotalCorners = round1(homeCorners.avgFor + homeCorners.avgAgainst);
  } else if (awayCorners.avgFor !== null && awayCorners.avgAgainst !== null) {
    expectedTotalCorners = round1(awayCorners.avgFor + awayCorners.avgAgainst);
  }

  // Sample-size & Data Quality scoring
  const homeEffectiveSamples = Math.max(
    homeHistory.length,
    homeStanding?.played || 0,
    homeFormParsed?.played || 0
  );
  const awayEffectiveSamples = Math.max(
    awayHistory.length,
    awayStanding?.played || 0,
    awayFormParsed?.played || 0
  );
  const combinedEffective = homeEffectiveSamples + awayEffectiveSamples;
  const standingsAvailable = Boolean(homeStanding || awayStanding);
  const playerDataAvailable = Boolean(enrichment && enrichment.playerLeaders.length > 0);

  let qualityScore = 20;
  qualityScore += Math.min(30, (homeHistory.length + awayHistory.length) * 2.5);
  qualityScore += standingsAvailable ? (homeStanding && awayStanding ? 20 : 10) : 0;
  qualityScore += h2hMeetings.length > 0 ? Math.min(10, h2hMeetings.length * 3) : 0;
  qualityScore += totalCornerSamples > 0 ? Math.min(10, totalCornerSamples * 2) : 0;
  qualityScore += playerDataAvailable ? 10 : 0;
  qualityScore = Math.round(clamp(qualityScore, 15, 98));

  const confidenceLevel: DataConfidenceLevel =
    qualityScore >= 75
      ? 'HIGH'
      : qualityScore >= 52
        ? 'MODERATE'
        : qualityScore >= 32
          ? 'LIMITED'
          : 'INSUFFICIENT';

  const missingDataNotes: string[] = [];
  if (homeHistory.length < 3) {
    missingDataNotes.push(
      `Limited finished match archive for ${match.homeTeam} (${homeHistory.length} retrieved matches); league baseline prior weighted higher.`
    );
  }
  if (awayHistory.length < 3) {
    missingDataNotes.push(
      `Limited finished match archive for ${match.awayTeam} (${awayHistory.length} retrieved matches); league baseline prior weighted higher.`
    );
  }
  if (!homeStanding || !awayStanding) {
    missingDataNotes.push(
      `League standings table ${!homeStanding && !awayStanding ? 'unavailable for both clubs' : `missing for ${!homeStanding ? match.homeTeam : match.awayTeam}`} in ${match.competition}.`
    );
  }
  if (!cornersAvailable) {
    missingDataNotes.push(
      'Historical wonCorners match statistics were not present in retrieved feed records for these clubs; corner projection omitted.'
    );
  }
  if (h2hMeetings.length === 0) {
    missingDataNotes.push('No prior head-to-head results found in retrieved season archives.');
  }
  if (!playerDataAvailable) {
    missingDataNotes.push(
      'Individual player leader metrics were unavailable in the competition summary feed for this fixture.'
    );
  }

  // Strengths & Weaknesses derived strictly from computed figures
  const homeStrengths: string[] = [];
  const homeWeaknesses: string[] = [];
  const awayStrengths: string[] = [];
  const awayWeaknesses: string[] = [];

  if (homeStanding && homeStanding.rank <= 5) {
    homeStrengths.push(`Top-tier table position (#${homeStanding.rank}, ${homeStanding.pts} pts in ${homeStanding.played} GP).`);
  }
  if (homeStats.avgGf !== null && homeStats.avgGf >= 1.65) {
    homeStrengths.push(`Strong attacking output averaging ${round2(homeStats.avgGf)} goals scored per match.`);
  }
  if (homeStats.cleanSheetRate !== null && homeStats.cleanSheetRate >= 35) {
    homeStrengths.push(`Resilient defense with ${Math.round(homeStats.cleanSheetRate)}% clean-sheet rate across ${homeHistory.length} matches.`);
  }
  if (homeVenueStats.weightedPpg !== null && homeVenueStats.weightedPpg >= 2.0 && homeVenueHistory.length >= 2) {
    homeStrengths.push(`Reliable home form averaging ${round2(homeVenueStats.weightedPpg)} weighted points per home game.`);
  }
  if (homeStats.avgGa !== null && homeStats.avgGa >= 1.55) {
    homeWeaknesses.push(`Vulnerable defensively, conceding ${round2(homeStats.avgGa)} goals per match on average.`);
  }
  if (homeStats.failedToScoreRate !== null && homeStats.failedToScoreRate >= 35) {
    homeWeaknesses.push(`Scoring inconsistency: failed to score in ${Math.round(homeStats.failedToScoreRate)}% of sampled matches.`);
  }
  if (homeStanding && homeStanding.played >= 5 && homeStanding.lost > homeStanding.won) {
    homeWeaknesses.push(`Negative league record (${homeStanding.won}W-${homeStanding.drawn}D-${homeStanding.lost}L, GD ${homeStanding.gd}).`);
  }

  if (awayStanding && awayStanding.rank <= 5) {
    awayStrengths.push(`Strong league standing (#${awayStanding.rank}, ${awayStanding.pts} pts in ${awayStanding.played} GP).`);
  }
  if (awayStats.avgGf !== null && awayStats.avgGf >= 1.65) {
    awayStrengths.push(`Productive attack scoring ${round2(awayStats.avgGf)} goals per match.`);
  }
  if (awayStats.cleanSheetRate !== null && awayStats.cleanSheetRate >= 35) {
    awayStrengths.push(`Compact backline keeping clean sheets in ${Math.round(awayStats.cleanSheetRate)}% of recent matches.`);
  }
  if (awayVenueStats.weightedPpg !== null && awayVenueStats.weightedPpg >= 1.7 && awayVenueHistory.length >= 2) {
    awayStrengths.push(`Competitive away traveler (${round2(awayVenueStats.weightedPpg)} weighted PPG away).`);
  }
  if (awayStats.avgGa !== null && awayStats.avgGa >= 1.55) {
    awayWeaknesses.push(`Concedes ${round2(awayStats.avgGa)} goals per match across retrieved results.`);
  }
  if (awayStats.failedToScoreRate !== null && awayStats.failedToScoreRate >= 35) {
    awayWeaknesses.push(`Blanked in ${Math.round(awayStats.failedToScoreRate)}% of sampled fixtures.`);
  }
  if (awayStanding && awayStanding.played >= 5 && awayStanding.lost > awayStanding.won) {
    awayWeaknesses.push(`Below-par league win ratio (${awayStanding.won}W-${awayStanding.drawn}D-${awayStanding.lost}L, GD ${awayStanding.gd}).`);
  }

  if (homeStrengths.length === 0) {
    homeStrengths.push(
      homeHistory.length > 0
        ? `Baseline home scoring rate of ${round2(homeStats.avgGf ?? baseline.homeAvg)} goals/match across ${homeHistory.length} retrieved fixtures.`
        : 'Insufficient historical match sample to isolate specific statistical strengths.'
    );
  }
  if (homeWeaknesses.length === 0) {
    homeWeaknesses.push(
      homeHistory.length > 0
        ? `No major statistical red flags flagged across the ${homeHistory.length}-match retrieved sample.`
        : 'Insufficient historical sample to verify defensive or attacking weaknesses.'
    );
  }
  if (awayStrengths.length === 0) {
    awayStrengths.push(
      awayHistory.length > 0
        ? `Baseline scoring average of ${round2(awayStats.avgGf ?? baseline.awayAvg)} goals/match across ${awayHistory.length} retrieved fixtures.`
        : 'Insufficient historical match sample to isolate specific statistical strengths.'
    );
  }
  if (awayWeaknesses.length === 0) {
    awayWeaknesses.push(
      awayHistory.length > 0
        ? `No major statistical weaknesses isolated across the ${awayHistory.length}-match retrieved sample.`
        : 'Insufficient historical sample to verify defensive or attacking weaknesses.'
    );
  }

  // Confidence Intervals
  const nEff = Math.max(4, homeEffectiveSamples + awayEffectiveSamples);
  const confidenceIntervals = {
    homeWin: confidenceInterval(poissonResult.homeWin, nEff),
    draw: confidenceInterval(poissonResult.draw, nEff),
    awayWin: confidenceInterval(poissonResult.awayWin, nEff),
    over25: confidenceInterval(poissonResult.over25, nEff),
    bttsYes: confidenceInterval(poissonResult.bttsYes, nEff),
  };

  // Narrative & key factors
  const fav =
    poissonResult.homeWin >= poissonResult.awayWin + 8
      ? `${match.homeTeam} hold the statistical edge (${poissonResult.homeWin}% win probability)`
      : poissonResult.awayWin >= poissonResult.homeWin + 8
        ? `${match.awayTeam} enter as statistical favorites (${poissonResult.awayWin}% win probability)`
        : `Tightly balanced matchup (${match.homeTeam} ${poissonResult.homeWin}% vs ${match.awayTeam} ${poissonResult.awayWin}%)`;

  const headline = isLiveWithScore
    ? `Live State (${match.minute || match.statusDetail}): ${match.homeTeam} ${match.homeScore}-${match.awayScore} ${match.awayTeam} • ${fav}`
    : `${fav} • Projected ${poissonResult.mostLikelyScore}`;

  const keyFactors: string[] = [
    `Poisson xG model projects ${round2(lambdaHome)} goals for ${match.homeTeam} and ${round2(lambdaAway)} goals for ${match.awayTeam} (total ${round2(lambdaHome + lambdaAway)}).`,
  ];
  if (homeStanding && awayStanding) {
    keyFactors.push(
      `Table contrast: ${match.homeTeam} sit #${homeStanding.rank} (${homeStanding.pts} pts) vs ${match.awayTeam} #${awayStanding.rank} (${awayStanding.pts} pts).`
    );
  }
  if (homeHistory.length > 0 || awayHistory.length > 0) {
    keyFactors.push(
      `Recent weighted form sample covers ${homeHistory.length} ${match.homeTeam} and ${awayHistory.length} ${match.awayTeam} verified matches.`
    );
  }
  if (h2hMeetings.length > 0) {
    keyFactors.push(
      `Head-to-head archive (${h2hMeetings.length} meetings): ${match.homeTeam} ${h2hHomeWins}W-${h2hDraws}D-${h2hAwayWins}L.`
    );
  }

  const narrative = `${headline}. Using a bivariate Poisson goal model calibrated to ${match.competition} scoring baselines (${round2(baseline.homeAvg)} home / ${round2(baseline.awayAvg)} away goals per match), weighted recency form, venue splits, and verified standings, Over 2.5 Goals carries a ${poissonResult.over25}% probability and Both Teams to Score sits at ${poissonResult.bttsYes}%. Data confidence is rated ${confidenceLevel} (${qualityScore}/100) based on ${combinedEffective} combined team match observations.`;

  const homeSplit = computeSplitSummary(homeVenueHistory);
  const awaySplit = computeSplitSummary(awayVenueHistory);

  // Build Live Match Statistics (all 12 requested metrics grounded strictly in retrieved stats)
  const buildFallbackStatsFromMatch = (): LiveMatchStatistics => {
    const map = new Map<string, { h: string; a: string }>();
    for (const s of match.stats || []) {
      map.set(s.name, { h: s.homeValue, a: s.awayValue });
    }
    const getNum = (v: string | undefined) => {
      if (v === undefined) return null;
      const n = Number(String(v).replace(/[^0-9.-]/g, ''));
      return Number.isFinite(n) ? n : null;
    };
    const makeRow = (key: string, label: string, suffix = ''): LiveStatRow => {
      const entry = map.get(key);
      if (!entry) {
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
        homeDisplay: `${entry.h}${suffix}`,
        awayDisplay: `${entry.a}${suffix}`,
        homeNum: getNum(entry.h),
        awayNum: getNum(entry.a),
        available: true,
      };
    };

    const totalShots = map.get('totalShots');
    const onTarget = map.get('shotsOnTarget');
    const blocked = map.get('blockedShots');
    let shotsOffRow: LiveStatRow = {
      key: 'shotsOffTarget',
      label: 'Shots Off Target',
      homeDisplay: 'Unavailable',
      awayDisplay: 'Unavailable',
      homeNum: null,
      awayNum: null,
      available: false,
    };
    if (totalShots && onTarget) {
      const hOff = Math.max(0, Number(totalShots.h) - Number(onTarget.h) - Number(blocked?.h || 0));
      const aOff = Math.max(0, Number(totalShots.a) - Number(onTarget.a) - Number(blocked?.a || 0));
      if (Number.isFinite(hOff) && Number.isFinite(aOff)) {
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
    }

    const rows: LiveStatRow[] = [
      makeRow('possessionPct', 'Possession %', '%'),
      makeRow('totalShots', 'Total Shots'),
      makeRow('shotsOnTarget', 'Shots on Target'),
      shotsOffRow,
      makeRow('wonCorners', 'Corners'),
      makeRow('foulsCommitted', 'Fouls'),
      makeRow('offsides', 'Offsides'),
      makeRow('saves', 'Saves'),
      makeRow('passAccuracy', 'Pass Accuracy'),
      makeRow('totalTackles', 'Tackles'),
      {
        key: 'duelsWon',
        label: 'Duels Won',
        homeDisplay: 'Unavailable',
        awayDisplay: 'Unavailable',
        homeNum: null,
        awayNum: null,
        available: false,
        note: 'Not provided by ESPN live match feed',
      },
      {
        key: 'dangerousAttacks',
        label: 'Dangerous Attacks',
        homeDisplay: 'Unavailable',
        awayDisplay: 'Unavailable',
        homeNum: null,
        awayNum: null,
        available: false,
        note: 'Not provided by ESPN live match feed',
      },
    ];

    const availableRows = rows.filter((r) => r.available);
    return {
      available: availableRows.length > 0,
      source: availableRows.length > 0 ? match.source : 'No live match box-score published yet',
      rows,
      extras: [],
      unavailableMetrics: rows.filter((r) => !r.available).map((r) => r.label),
    };
  };

  const liveStatistics: LiveMatchStatistics =
    enrichment?.liveStats && enrichment.liveStats.rows.length > 0
      ? enrichment.liveStats
      : buildFallbackStatsFromMatch();

  const matchEvents: MatchEventItem[] =
    enrichment?.events && enrichment.events.length > 0
      ? enrichment.events
      : match.quickEvents || [];

  const computeMomentum = (): MatchMomentumAnalysis => {
    const findRow = (key: string) => liveStatistics.rows.find((r) => r.key === key && r.available);
    const poss = findRow('possessionPct');
    const shots = findRow('totalShots');
    const sot = findRow('shotsOnTarget');
    const corners = findRow('wonCorners');
    const saves = findRow('saves');
    const tackles = findRow('totalTackles');

    const hasLiveStats = Boolean(poss || shots || sot || corners);

    const bucketDefs = [
      { label: "0–15'", min: 0, max: 15 },
      { label: "16–30'", min: 16, max: 30 },
      { label: "31–45+'", min: 31, max: 45 },
      { label: "46–60'", min: 46, max: 60 },
      { label: "61–75'", min: 61, max: 75 },
      { label: "76–90+'", min: 76, max: 130 },
    ];

    if (hasLiveStats) {
      const hPoss = poss?.homeNum ?? 50;
      const aPoss = poss?.awayNum ?? 50;
      const hShots = shots?.homeNum ?? 0;
      const aShots = shots?.awayNum ?? 0;
      const hSot = sot?.homeNum ?? 0;
      const aSot = sot?.awayNum ?? 0;
      const hCor = corners?.homeNum ?? 0;
      const aCor = corners?.awayNum ?? 0;
      const hSav = saves?.homeNum ?? 0;
      const aSav = saves?.awayNum ?? 0;
      const hTac = tackles?.homeNum ?? 0;
      const aTac = tackles?.awayNum ?? 0;

      const hAttRaw = hShots * 3 + hSot * 6 + hCor * 2.5 + (hPoss / 100) * 18;
      const aAttRaw = aShots * 3 + aSot * 6 + aCor * 2.5 + (aPoss / 100) * 18;
      const homeAttackPressure = Math.round(clamp(hAttRaw, 8, 98));
      const awayAttackPressure = Math.round(clamp(aAttRaw, 8, 98));

      const hDefRaw = 50 + hSav * 6 + hTac * 2 - aSot * 4 + (homeStats.cleanSheetRate ?? 25) * 0.2;
      const aDefRaw = 50 + aSav * 6 + aTac * 2 - hSot * 4 + (awayStats.cleanSheetRate ?? 25) * 0.2;
      const homeDefensiveStrength = Math.round(clamp(hDefRaw, 15, 96));
      const awayDefensiveStrength = Math.round(clamp(aDefRaw, 15, 96));

      // Recent events momentum tilt (goals & cards)
      let hEventBoost = 0;
      let aEventBoost = 0;
      for (const ev of matchEvents) {
        if (ev.type === 'GOAL') {
          if (ev.teamSide === 'home') hEventBoost += 6;
          else if (ev.teamSide === 'away') aEventBoost += 6;
        } else if (ev.type === 'RED_CARD') {
          if (ev.teamSide === 'home') hEventBoost -= 12;
          else if (ev.teamSide === 'away') aEventBoost -= 12;
        }
      }

      const hScoreTotal = Math.max(10, homeAttackPressure + hEventBoost);
      const aScoreTotal = Math.max(10, awayAttackPressure + aEventBoost);
      const sum = hScoreTotal + aScoreTotal;
      const homeMomentumPct = Math.round((hScoreTotal / sum) * 100);
      const awayMomentumPct = 100 - homeMomentumPct;

      const timelineBuckets: MomentumTimelineBucket[] = bucketDefs.map((b) => {
        const bEvents = matchEvents.filter((e) => e.minuteNumber >= b.min && e.minuteNumber <= b.max);
        let hP = Math.round((homeAttackPressure / (homeAttackPressure + awayAttackPressure)) * 100);
        let aP = 100 - hP;
        const labels: string[] = [];
        for (const ev of bEvents) {
          if (ev.type === 'GOAL') {
            if (ev.teamSide === 'home') hP = clamp(hP + 18, 10, 92);
            else if (ev.teamSide === 'away') hP = clamp(hP - 18, 8, 90);
            labels.push(`${ev.minute} GOAL ${ev.player}`);
          } else if (ev.type === 'RED_CARD') {
            if (ev.teamSide === 'home') hP = clamp(hP - 20, 8, 90);
            else if (ev.teamSide === 'away') hP = clamp(hP + 20, 10, 92);
            labels.push(`${ev.minute} RC ${ev.player}`);
          } else if (ev.type === 'YELLOW_CARD') {
            labels.push(`${ev.minute} YC ${ev.player}`);
          } else if (ev.type === 'SUBSTITUTION') {
            labels.push(`${ev.minute} SUB ${ev.player}`);
          }
        }
        aP = 100 - hP;
        return {
          label: b.label,
          homePressure: hP,
          awayPressure: aP,
          events: labels,
        };
      });

      const momentumLeader =
        homeMomentumPct >= awayMomentumPct + 8
          ? `${match.homeTeam} Control (${homeMomentumPct}%)`
          : awayMomentumPct >= homeMomentumPct + 8
            ? `${match.awayTeam} Control (${awayMomentumPct}%)`
            : `Balanced Contest (${homeMomentumPct}% / ${awayMomentumPct}%)`;

      return {
        available: true,
        mode: 'LIVE_BOX_SCORE',
        homeMomentumPct,
        awayMomentumPct,
        homeAttackPressure,
        awayAttackPressure,
        homeDefensiveStrength,
        awayDefensiveStrength,
        momentumLeader,
        summary: `Calculated from real live match data (${hPoss}%-${aPoss}% possession, ${hShots}-${aShots} shots, ${hSot}-${aSot} on target, ${hCor}-${aCor} corners, ${matchEvents.length} recorded match events): ${momentumLeader}.`,
        timelineBuckets,
      };
    }

    // Pre-match projected pressure & defensive rating from Poisson xG & historical stats
    const hProjMom = Math.round((lambdaHome / (lambdaHome + lambdaAway)) * 100);
    const aProjMom = 100 - hProjMom;
    const hDefPre = Math.round(clamp(68 - lambdaAway * 12 + (homeStats.cleanSheetRate ?? 25) * 0.25, 25, 92));
    const aDefPre = Math.round(clamp(68 - lambdaHome * 12 + (awayStats.cleanSheetRate ?? 25) * 0.25, 25, 92));

    return {
      available: false,
      mode: 'PRE_MATCH_MODEL',
      homeMomentumPct: hProjMom,
      awayMomentumPct: aProjMom,
      homeAttackPressure: Math.round(clamp(lambdaHome * 32, 20, 92)),
      awayAttackPressure: Math.round(clamp(lambdaAway * 32, 20, 92)),
      homeDefensiveStrength: hDefPre,
      awayDefensiveStrength: aDefPre,
      momentumLeader: `Pre-Match Expected Dominance: ${hProjMom >= aProjMom ? match.homeTeam : match.awayTeam} (${Math.max(hProjMom, aProjMom)}%)`,
      summary: 'Live match statistics have not started yet; momentum and pressure indices reflect pre-match Poisson expected dominance and historical defensive ratings.',
      timelineBuckets: bucketDefs.map((b) => ({
        label: b.label,
        homePressure: hProjMom,
        awayPressure: aProjMom,
        events: [],
      })),
    };
  };

  const momentumAnalysis = computeMomentum();

  return {
    matchId: match.id,
    fixture: {
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      homeLogo: match.homeLogo,
      awayLogo: match.awayLogo,
      competition: match.competition,
      competitionId: match.competitionId,
      season: match.season,
      date: match.date,
      kickoff: match.kickoff,
      timezone: match.timezone,
      status: match.status,
      statusDetail: match.statusDetail,
      minute: match.minute,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      venue: match.venue,
    },
    generatedAt: new Date().toISOString(),
    dataVersion: index.dataVersion,
    enriched: Boolean(enrichment),
    probabilities: {
      ...poissonResult,
      confidenceIntervals,
    },
    matchOverview: {
      headline,
      narrative,
      keyFactors,
    },
    goalsAnalysis: {
      expectedHomeGoals: round2(lambdaHome),
      expectedAwayGoals: round2(lambdaAway),
      expectedTotalGoals: round2(lambdaHome + lambdaAway),
      homeAvgScored: homeStats.avgGf !== null ? round2(homeStats.avgGf) : null,
      homeAvgConceded: homeStats.avgGa !== null ? round2(homeStats.avgGa) : null,
      awayAvgScored: awayStats.avgGf !== null ? round2(awayStats.avgGf) : null,
      awayAvgConceded: awayStats.avgGa !== null ? round2(awayStats.avgGa) : null,
      homeVenueAvgScored: homeVenueStats.avgGf !== null ? round2(homeVenueStats.avgGf) : null,
      awayVenueAvgScored: awayVenueStats.avgGf !== null ? round2(awayVenueStats.avgGf) : null,
      over15Probability: poissonResult.over15,
      over25Probability: poissonResult.over25,
      weightedHomeFormPpg: homeStats.weightedPpg !== null ? round2(homeStats.weightedPpg) : null,
      weightedAwayFormPpg: awayStats.weightedPpg !== null ? round2(awayStats.weightedPpg) : null,
      summary: `Expected total goals: ${round2(lambdaHome + lambdaAway)} (${match.homeTeam} λ=${round2(lambdaHome)}, ${match.awayTeam} λ=${round2(lambdaAway)}). Over 2.5 probability is ${poissonResult.over25}% (95% CI: ${confidenceIntervals.over25[0]}%–${confidenceIntervals.over25[1]}%).`,
    },
    cornersAnalysis: {
      available: cornersAvailable,
      homeCornerSamples: homeCorners.samples,
      awayCornerSamples: awayCorners.samples,
      homeAvgCornersFor: homeCorners.avgFor,
      homeAvgCornersAgainst: homeCorners.avgAgainst,
      awayAvgCornersFor: awayCorners.avgFor,
      awayAvgCornersAgainst: awayCorners.avgAgainst,
      expectedTotalCorners,
      summary: cornersAvailable
        ? `Derived from ${totalCornerSamples} retrieved match records with corner stats: ${match.homeTeam} averages ${homeCorners.avgFor ?? 'N/A'} corners won (${homeCorners.samples} samples) and ${match.awayTeam} averages ${awayCorners.avgFor ?? 'N/A'} corners won (${awayCorners.samples} samples)${expectedTotalCorners !== null ? `, projecting ~${expectedTotalCorners} total corners.` : '.'}`
        : `Corner statistics are unavailable because retrieved match feeds for ${match.homeTeam} and ${match.awayTeam} do not contain prior wonCorners records yet.`,
    },
    cleanSheetAnalysis: {
      homeCleanSheetRate: homeStats.cleanSheetRate !== null ? Math.round(homeStats.cleanSheetRate) : null,
      awayCleanSheetRate: awayStats.cleanSheetRate !== null ? Math.round(awayStats.cleanSheetRate) : null,
      homeFailedToScoreRate: homeStats.failedToScoreRate !== null ? Math.round(homeStats.failedToScoreRate) : null,
      awayFailedToScoreRate: awayStats.failedToScoreRate !== null ? Math.round(awayStats.failedToScoreRate) : null,
      homeSamples: homeHistory.length,
      awaySamples: awayHistory.length,
      summary:
        homeHistory.length > 0 || awayHistory.length > 0
          ? `${match.homeTeam} kept clean sheets in ${homeStats.cleanSheetRate !== null ? `${Math.round(homeStats.cleanSheetRate)}%` : 'N/A'} of ${homeHistory.length} matches (failed to score ${homeStats.failedToScoreRate !== null ? `${Math.round(homeStats.failedToScoreRate)}%` : 'N/A'}). ${match.awayTeam} kept clean sheets in ${awayStats.cleanSheetRate !== null ? `${Math.round(awayStats.cleanSheetRate)}%` : 'N/A'} of ${awayHistory.length} matches.`
          : 'Insufficient finished match records to compute historical clean-sheet rates.',
    },
    bttsAnalysis: {
      modelProbability: poissonResult.bttsYes,
      homeHistoricalBttsPct: homeStats.bttsRate !== null ? Math.round(homeStats.bttsRate) : null,
      awayHistoricalBttsPct: awayStats.bttsRate !== null ? Math.round(awayStats.bttsRate) : null,
      h2hBttsPct,
      combinedHistoricalBttsPct,
      summary: `Poisson BTTS probability is ${poissonResult.bttsYes}% (95% CI: ${confidenceIntervals.bttsYes[0]}%–${confidenceIntervals.bttsYes[1]}%)${combinedHistoricalBttsPct !== null ? `, compared against a ${combinedHistoricalBttsPct}% combined historical BTTS rate` : ''}${h2hBttsPct !== null ? ` and ${h2hBttsPct}% in H2H meetings` : ''}.`,
    },
    h2hAnalysis: {
      meetingsCount: h2hMeetings.length,
      homeWins: h2hHomeWins,
      draws: h2hDraws,
      awayWins: h2hAwayWins,
      avgTotalGoals: h2hMeetings.length > 0 ? round2(h2hTotalGoals / h2hMeetings.length) : null,
      recentMeetings: h2hMeetings.slice(0, 6),
      summary:
        h2hMeetings.length > 0
          ? `Across ${h2hMeetings.length} verified head-to-head meetings: ${match.homeTeam} won ${h2hHomeWins}, ${h2hDraws} drawn, ${match.awayTeam} won ${h2hAwayWins} (avg ${round2(h2hTotalGoals / h2hMeetings.length)} goals/game).`
          : 'No prior head-to-head fixtures between these clubs were found in the retrieved competition archives.',
    },
    formAndSplits: {
      homeFormString: match.homeForm,
      awayFormString: match.awayForm,
      homeRecentMatches: homeHistory.slice(0, 5),
      awayRecentMatches: awayHistory.slice(0, 5),
      homeSplit,
      awaySplit,
      homeStanding,
      awayStanding,
    },
    strengthsAndWeaknesses: {
      homeStrengths,
      homeWeaknesses,
      awayStrengths,
      awayWeaknesses,
    },
    playerComparisons: {
      available: playerDataAvailable,
      source: playerDataAvailable ? 'ESPN Competition Summary Leaders' : 'Unavailable',
      note: playerDataAvailable
        ? 'Verified squad statistical leaders retrieved directly from ESPN event summary data.'
        : 'Individual player leader statistics were not provided by the upstream feed for this match.',
      categories: enrichment?.playerLeaders || [],
    },
    liveIntelligence: {
      events: matchEvents,
      statistics: liveStatistics,
      momentum: momentumAnalysis,
      playerPerformances: enrichment?.playerPerformances || [],
    },
    dataQuality: {
      score: qualityScore,
      level: confidenceLevel,
      homeSampleSize: homeHistory.length,
      awaySampleSize: awayHistory.length,
      h2hSampleSize: h2hMeetings.length,
      cornerSampleSize: totalCornerSamples,
      standingsAvailable,
      playerDataAvailable,
      missingDataNotes,
      methodology: [
        'Bivariate Poisson goal modeling using competition-specific home/away scoring baselines.',
        'Head-to-head (H2H) historical goal & result calibration via Bayesian shrinkage.',
        'Multi-competition current form (competition-specific, domestic standings, and all-competitions splits).',
        'Positional player stats weighting across Goalkeepers (GK), Defenders (DEF), Midfielders (MID), Wingers (WING), and Strikers (ST).',
        '95% confidence intervals scaled dynamically by effective team sample size.',
      ],
    },
    factorBreakdown: {
      h2hSummary:
        h2hMeetings.length > 0
          ? `H2H (${h2hMeetings.length} mtgs): ${match.homeTeam} ${h2hHomeWins}W-${h2hDraws}D-${h2hAwayWins}L, avg ${round2(h2hTotalGoals / h2hMeetings.length)} goals`
          : `H2H: No recent head-to-head meetings in retrieved archive`,
      formSummary: `Form: ${match.homeTeam} (${match.homeForm || (homeStanding ? `#${homeStanding.rank} ${homeStanding.pts}pts` : `${homeHistory.length}g`)} | ${homeCompHistory.length} comp / ${homeHistory.length} all) vs ${match.awayTeam} (${match.awayForm || (awayStanding ? `#${awayStanding.rank} ${awayStanding.pts}pts` : `${awayHistory.length}g`)} | ${awayCompHistory.length} comp / ${awayHistory.length} all)`,
      positionalSummary: `Positional metrics — ${match.homeTeam}: ${homePositional.summaryText}; ${match.awayTeam}: ${awayPositional.summaryText}`,
      laymanFormSummary: (() => {
        const formatWdlWords = (arr: TeamMatchRecord[]) => {
          const w = arr.filter((r) => r.result === 'W').length;
          const d = arr.filter((r) => r.result === 'D').length;
          const l = arr.filter((r) => r.result === 'L').length;
          return `${w} ${w === 1 ? 'win' : 'wins'}, ${d} ${d === 1 ? 'draw' : 'draws'}, ${l} ${l === 1 ? 'loss' : 'losses'}`;
        };
        const describeTeamForm = (
          team: string,
          formStr: string | null,
          compHist: TeamMatchRecord[],
          allHist: TeamMatchRecord[],
          allStats: ReturnType<typeof computeWeightedStats>,
          standing: StandingRow | null
        ) => {
          const recentSlice = allHist.slice(0, 6);
          const compText =
            compHist.length > 0
              ? `${formatWdlWords(compHist.slice(0, 6))} in ${match.competition}`
              : `just starting their ${match.competition} run`;
          const otherHist = allHist.filter(
            (r) => r.competition.toLowerCase() !== match.competition.toLowerCase()
          );
          const leagueOrOtherText = standing
            ? `#${standing.rank} in the table with ${standing.pts} pts`
            : otherHist.length > 0
            ? `${formatWdlWords(otherHist.slice(0, 6))} in league and other games`
            : recentSlice.length > 0
            ? `${formatWdlWords(recentSlice)} across their last ${recentSlice.length} games`
            : 'steady overall form';
          const gf = allStats.avgGf !== null ? round1(allStats.avgGf) : round1(baseline.homeAvg);
          const ga = allStats.avgGa !== null ? round1(allStats.avgGa) : round1(baseline.awayAvg);
          const cleanStreak = formStr ? ` (last 5: ${formStr})` : '';
          return `${team}${cleanStreak} have ${compText} and sit ${leagueOrOtherText}, averaging ${gf} goals scored and ${ga} conceded`;
        };
        return `${describeTeamForm(
          match.homeTeam,
          match.homeForm,
          homeCompHistory,
          homeHistory,
          homeStats,
          homeStanding
        )}; while ${describeTeamForm(
          match.awayTeam,
          match.awayForm,
          awayCompHistory,
          awayHistory,
          awayStats,
          awayStanding
        )}`;
      })(),
      laymanPositionalSummary: (() => {
        const perfs = enrichment?.playerPerformances || [];
        const leaders = enrichment?.playerLeaders || [];
        const hPerfs = perfs.filter((p) => p.teamSide === 'home');
        const aPerfs = perfs.filter((p) => p.teamSide === 'away');
        const sumStat = (list: PlayerMatchPerformance[], fn: (p: PlayerMatchPerformance) => number) =>
          list.reduce((acc, p) => acc + fn(p), 0);

        const hSaves = sumStat(hPerfs, (p) => p.saves);
        const aSaves = sumStat(aPerfs, (p) => p.saves);
        const hCards = sumStat(hPerfs, (p) => p.yellowCards + p.redCards);
        const aCards = sumStat(aPerfs, (p) => p.yellowCards + p.redCards);
        const hFouls = sumStat(hPerfs, (p) => p.foulsCommitted);
        const aFouls = sumStat(aPerfs, (p) => p.foulsCommitted);
        const hAssists = sumStat(hPerfs, (p) => p.assists);
        const aAssists = sumStat(aPerfs, (p) => p.assists);
        const hSot = sumStat(hPerfs, (p) => p.shotsOnTarget);
        const aSot = sumStat(aPerfs, (p) => p.shotsOnTarget);
        const hShots = sumStat(hPerfs, (p) => p.shots);
        const aShots = sumStat(aPerfs, (p) => p.shots);

        const findStatRow = (key: string) =>
          liveStatistics.rows.find((r) => r.key === key && r.available);
        const tacklesRow = findStatRow('totalTackles');
        const passRow = findStatRow('accuratePasses') || findStatRow('possessionPct');

        const scorerCat = leaders.find((c) => c.category.toLowerCase().includes('goal'));
        const assistCat = leaders.find((c) => c.category.toLowerCase().includes('assist'));

        const hCs = homeStats.cleanSheetRate !== null ? `${Math.round(homeStats.cleanSheetRate)}%` : '25%';
        const aCs = awayStats.cleanSheetRate !== null ? `${Math.round(awayStats.cleanSheetRate)}%` : '25%';
        const hGa = homeStats.avgGa !== null ? round1(homeStats.avgGa) : round1(baseline.awayAvg);
        const aGa = awayStats.avgGa !== null ? round1(awayStats.avgGa) : round1(baseline.homeAvg);
        const hGf = homeStats.avgGf !== null ? round1(homeStats.avgGf) : round1(baseline.homeAvg);
        const aGf = awayStats.avgGf !== null ? round1(awayStats.avgGf) : round1(baseline.awayAvg);

        const keeperPart =
          hSaves > 0 || aSaves > 0
            ? `Keepers: ${match.homeTeam}'s goalie has made ${hSaves} saves (${hCs} clean sheets recently) compared to ${aSaves} saves (${aCs} clean sheets) for ${match.awayTeam}`
            : `Keepers: ${match.homeTeam}'s goalkeeper kept opponents out in ${hCs} of their last ${Math.max(5, homeHistory.length)} matches, while ${match.awayTeam}'s keeper managed ${aCs}`;

        const defPart =
          tacklesRow
            ? `Defenders: Back lines are active in duels (${tacklesRow.homeDisplay} vs ${tacklesRow.awayDisplay} tackles, ${hCards} vs ${aCards} cards), giving up ${hGa} and ${aGa} goals per game`
            : hFouls > 0 || aFouls > 0 || hCards > 0 || aCards > 0
            ? `Defenders: ${match.homeTeam} allow ${hGa} goals a game vs ${aGa} for ${match.awayTeam}, with ${hFouls} vs ${aFouls} fouls and ${hCards} vs ${aCards} cards showing how physical their duels are`
            : `Defenders: ${match.homeTeam}'s defenders hold steady in duels (allowing ${hGa} goals per game over their last 5+ games) compared to ${aGa} conceded by ${match.awayTeam}`;

        const midLeadersText = [
          assistCat?.homeLeader ? `${assistCat.homeLeader.name} (${assistCat.homeLeader.value} assists)` : '',
          assistCat?.awayLeader ? `${assistCat.awayLeader.name} (${assistCat.awayLeader.value} assists)` : '',
        ]
          .filter(Boolean)
          .join(' & ');
        const midPart = midLeadersText
          ? `Midfielders: Passing and workrate run through ${midLeadersText}${passRow ? ` (${passRow.homeDisplay} vs ${passRow.awayDisplay} on the ball)` : ''}, keeping the ball moving into dangerous areas`
          : hAssists > 0 || aAssists > 0
          ? `Midfielders: ${match.homeTeam}'s midfielders (${hAssists} assists) and ${match.awayTeam}'s engine room (${aAssists} assists) are doing strong passing and pressing work to supply their forwards`
          : passRow
          ? `Midfielders: Ball control sits around ${passRow.homeDisplay} vs ${passRow.awayDisplay}, showing who sets the passing tempo and wins the midfield battle`
          : `Midfielders: Both midfields show steady passing and box-to-box workrate over recent games, creating roughly ${round1(lambdaHome + lambdaAway)} clear scoring openings combined`;

        const attLeadersText = [
          scorerCat?.homeLeader ? `${scorerCat.homeLeader.name} (${scorerCat.homeLeader.value})` : '',
          scorerCat?.awayLeader ? `${scorerCat.awayLeader.name} (${scorerCat.awayLeader.value})` : '',
        ]
          .filter(Boolean)
          .join(' & ');
        const attPart = attLeadersText
          ? `Wingers & Strikers: Wide dribbles and finishing are led by ${attLeadersText}, helping ${match.homeTeam} score ${hGf} goals a game and ${match.awayTeam} ${aGf} over their recent 5+ outings`
          : hShots > 0 || aShots > 0
          ? `Wingers & Strikers: Wide runs and forward finishing have produced ${hShots} shots (${hSot} on target) for ${match.homeTeam} vs ${aShots} shots (${aSot} on target) for ${match.awayTeam}`
          : `Wingers & Strikers: Wingers stretching play with dribbles and strikers getting clean shots away have brought ${hGf} goals/game for ${match.homeTeam} and ${aGf} for ${match.awayTeam} across recent games`;

        return `${keeperPart}\n${defPart}\n${midPart}\n${attPart}`;
      })(),
    },
    keyPlayerAbsences: {
      home: homeAbsences,
      away: awayAbsences,
      homeAttackMult: homeAbsenceImpact.attMult,
      homeDefenseMult: homeAbsenceImpact.defMult,
      awayAttackMult: awayAbsenceImpact.attMult,
      awayDefenseMult: awayAbsenceImpact.defMult,
      impacted: absencesImpacted,
      summaryNote: keyAbsenceSummaryNote,
    },
  };
}

export function extractAutoSummary(report: FullMatchAnalysisReport): AutoAnalysisSummary {
  return {
    homeWinProb: report.probabilities.homeWin,
    drawProb: report.probabilities.draw,
    awayWinProb: report.probabilities.awayWin,
    expectedHomeGoals: report.goalsAnalysis.expectedHomeGoals,
    expectedAwayGoals: report.goalsAnalysis.expectedAwayGoals,
    expectedTotalGoals: report.goalsAnalysis.expectedTotalGoals,
    over25Prob: report.probabilities.over25,
    bttsYesProb: report.probabilities.bttsYes,
    mostLikelyScore: report.probabilities.mostLikelyScore,
    confidenceScore: report.dataQuality.score,
    confidenceLevel: report.dataQuality.level,
    homeSampleSize: report.dataQuality.homeSampleSize,
    awaySampleSize: report.dataQuality.awaySampleSize,
    enriched: report.enriched,
  };
}

function buildWhyProbability(
  match: NormalizedMatch,
  report: FullMatchAnalysisReport,
  marketLabel: string,
  selectionLabel: string,
  estProb: number
): string {
  const home = match.homeTeam;
  const away = match.awayTeam;
  const expH = round1(report.goalsAnalysis.expectedHomeGoals);
  const expA = round1(report.goalsAnalysis.expectedAwayGoals);
  const expTot = round1(report.goalsAnalysis.expectedTotalGoals);
  const homeCS = report.cleanSheetAnalysis.homeCleanSheetRate ?? 25;
  const awayCS = report.cleanSheetAnalysis.awayCleanSheetRate ?? 25;
  const mUpper = marketLabel.toUpperCase();
  const sUpper = selectionLabel.toUpperCase();
  const homeUpper = home.toUpperCase();
  const awayUpper = away.toUpperCase();

  let needs = `${selectionLabel} lands based on the 90-minute result.`;
  let why = `Projected goals (${home} ~${expH}, ${away} ~${expA}) and match pricing place this outcome around ${estProb}%.`;
  let risk = `An unexpected swing or early goal going against ${selectionLabel}.`;

  if (mUpper.includes('DOUBLE CHANCE') && mUpper.includes('OVER/UNDER')) {
    const lineMatch = selectionLabel.match(/(\d+\.5)/);
    const minGoals = lineMatch ? Math.floor(Number(lineMatch[1])) + 1 : 2;
    const is1X = sUpper.includes('1X');
    const isX2 = sUpper.includes('X2');
    const resultNeed = is1X
      ? `${home} wins or draws`
      : isX2
      ? `${away} wins or draws`
      : `either side wins (no draw)`;
    const resultRisk = is1X ? `${away} wins` : isX2 ? `${home} wins` : `the match ends in a draw`;
    needs = `${resultNeed} AND at least ${minGoals} total goals are scored.`;
    why = `Projected scoring (${expH}–${expA}, around ${expTot} total) hits both conditions together about ${estProb}% of the time.`;
    risk = `Fewer than ${minGoals} goals are scored, or ${resultRisk}.`;
  } else if (mUpper.includes('DOUBLE CHANCE')) {
    if (sUpper.includes('1X') || (sUpper.includes('DRAW') && sUpper.includes(homeUpper))) {
      needs = `${home} wins or the match ends in a draw.`;
      why = `Two of the three results win this leg, with projected goals at ${home} ~${expH} vs ${away} ~${expA}, covering ${estProb}% of outcomes.`;
      risk = `${away} wins the match outright.`;
    } else if (sUpper.includes('X2') || (sUpper.includes('DRAW') && sUpper.includes(awayUpper))) {
      needs = `${away} wins or the match ends in a draw.`;
      why = `Two of the three results win this leg, with projected goals at ${away} ~${expA} vs ${home} ~${expH}, covering ${estProb}% of outcomes.`;
      risk = `${home} wins the match outright.`;
    } else {
      needs = `Either ${home} or ${away} wins (no draw).`;
      why = `Any winning result lands the pick, and projected goals (${expH}–${expA}) favor one side pulling ahead ${estProb}% of the time.`;
      risk = `The match ends level in a draw.`;
    }
  } else if (mUpper.includes('DRAW NO BET') || sUpper.includes('DNB')) {
    const pickAway = sUpper.includes(awayUpper) && !sUpper.includes(homeUpper);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const tExp = pickAway ? expA : expH;
    const oExp = pickAway ? expH : expA;
    needs = `${team} wins. If it ends in a draw, this leg is void (money back).`;
    why = `With draws removed, projected goals (${tExp} vs ${oExp}) put ${team} at ${estProb}% to beat ${opp}.`;
    risk = `${opp} wins outright (a draw just refunds this leg).`;
  } else if (mUpper.includes('HANDICAP')) {
    const pickAway =
      (/\b\(2\)\b|\(2\)|\bAWAY\b/i.test(selectionLabel) && !/\b\(1\)\b|\(1\)|\bHOME\b/i.test(selectionLabel)) ||
      (sUpper.includes(awayUpper) && !sUpper.includes(homeUpper));
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const tExp = pickAway ? expA : expH;
    const oExp = pickAway ? expH : expA;
    const spreadMatch = selectionLabel.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
    const spread = spreadMatch ? Number(spreadMatch[1]) : 0;
    if (spread === 0) {
      needs = `${team} wins. If it ends in a draw, this leg is void (money back).`;
      why = `The level handicap removes draws, leaving projected goals (${tExp} vs ${oExp}) at ${estProb}% for ${team}.`;
      risk = `${opp} wins outright.`;
    } else if (spread < 0) {
      const margin = Math.floor(Math.abs(spread)) + 1;
      needs = `${team} wins by ${margin} or more goal${margin === 1 ? '' : 's'}.`;
      why = `Starting behind makes this harder, and projected goals (${tExp} vs ${oExp}) clear that gap ${estProb}% of the time.`;
      risk =
        margin <= 1
          ? `${team} fails to win (draws or loses).`
          : `${team} fails to win, or wins by only ${margin - 1} goal${margin - 1 === 1 ? '' : 's'}.`;
    } else if (spread >= 1 && /0:1|1:0/.test(mUpper)) {
      needs = `${team} wins or draws (with the +1 handicap head start).`;
      why = `That 1-goal head start covers both wins and draws, matching ${estProb}% of our projections (${expH}–${expA} goals).`;
      risk = `${opp} wins the match outright.`;
    } else {
      const maxLoss = Math.floor(spread);
      if (maxLoss === 0) {
        needs = `${team} wins or draws.`;
        why = `The half-goal cushion covers both wins and draws, placing this at ${estProb}% (${tExp} vs ${oExp} projected goals).`;
        risk = `${opp} wins the match outright.`;
      } else {
        needs = `${team} wins, draws, or loses by no more than ${maxLoss} goal${maxLoss === 1 ? '' : 's'}.`;
        why = `The goal cushion protects against a narrow defeat, placing this at ${estProb}% (${tExp} vs ${oExp} projected goals).`;
        risk = `${opp} wins by ${maxLoss + 1} or more goals.`;
      }
    }
  } else if (mUpper.includes('1X2') && mUpper.includes('GG/NG')) {
    const pickAway =
      (/\b\(2\)\b|\(2\)|\bAWAY\b/i.test(selectionLabel) && !/\b\(1\)\b|\(1\)|\bHOME\b/i.test(selectionLabel)) ||
      (sUpper.includes(awayUpper) && !sUpper.includes(homeUpper));
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const wantsGG = /\bGG\b/i.test(selectionLabel) && !/\bNG\b/i.test(selectionLabel);
    needs = wantsGG
      ? `${team} wins AND both teams score.`
      : `${team} wins AND keeps a clean sheet.`;
    why = `Needing both parts together sets the chance at ${estProb}% based on projected goals (${expH}–${expA}).`;
    risk = wantsGG
      ? `${team} fails to win, or ${opp} fails to score.`
      : `${team} fails to win, or ${opp} scores at least once.`;
  } else if (mUpper.includes('OVER/UNDER') && sUpper.includes('OVER')) {
    const lineMatch = selectionLabel.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 1.5;
    const minGoals = Math.floor(line) + 1;
    needs = `At least ${minGoals} total goals scored in the match.`;
    why = `Both sides together project around ${expTot} goals (${home} ~${expH}, ${away} ~${expA}), clearing ${line} goals about ${estProb}% of the time.`;
    risk = `A tight, low-scoring game ending with ${minGoals - 1} or fewer goals.`;
  } else if (mUpper.includes('OVER/UNDER') && sUpper.includes('UNDER')) {
    const lineMatch = selectionLabel.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 3.5;
    const maxGoals = Math.floor(line);
    needs = `${maxGoals} or fewer total goals scored in the match.`;
    why = `Projected scoring sits around ${expTot} goals total (${expH}–${expA}), staying under ${line} roughly ${estProb}% of the time.`;
    risk = `An open match or early goal rush pushing the total past ${maxGoals}.`;
  } else if (mUpper.includes('GG/NG') && (/\bGG\b/i.test(selectionLabel) || sUpper.includes('BOTH'))) {
    needs = `Both ${home} and ${away} score at least 1 goal each.`;
    why = `Projected scoring (${home} ~${expH}, ${away} ~${expA}) gives both teams a solid shot to score, around ${estProb}%.`;
    risk = `Either side keeps a clean sheet (a 1–0, 2–0, or 0–0 finish).`;
  } else if (mUpper.includes('GG/NG')) {
    needs = `At least one team fails to score (a clean sheet).`;
    why = `Recent clean-sheet rates (${homeCS}% vs ${awayCS}%) and projected scoring (${expH}–${expA}) put a shutout around ${estProb}%.`;
    risk = `Both teams manage to score at least once.`;
  } else if (mUpper.includes('1UP') || mUpper.includes('2UP')) {
    const is2Up = mUpper.includes('2UP');
    const pickAway = sUpper.includes(awayUpper) || sUpper.includes('(2)');
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const tExp = pickAway ? expA : expH;
    const oExp = pickAway ? expH : expA;
    needs = `${team} leads by ${is2Up ? '2 goals' : '1 goal'} at any point (pays early even if pegged back).`;
    why = `Projected scoring (${tExp} vs ${oExp}) puts ${team} hitting that lead roughly ${estProb}% of the time.`;
    risk = is2Up
      ? `The match stays tight and ${team} never gets 2 goals clear.`
      : `${opp} stays in front and never lets ${team} take the lead.`;
  } else if (mUpper.includes('CORNERS')) {
    const expCorners = report.cornersAnalysis.expectedTotalCorners;
    const lineMatch = selectionLabel.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 3.5;
    const isOver = sUpper.includes('OVER');
    const halfText = sUpper.includes('1ST HALF') || sUpper.includes('1H') ? ' in the first half' : ' in the match';
    needs = isOver
      ? `At least ${Math.floor(line) + 1} corners${halfText}.`
      : `${Math.floor(line)} or fewer corners${halfText}.`;
    why = `Recent corner numbers${
      expCorners ? ` (~${Math.round(expCorners)} expected full match)` : ''
    } put this around ${estProb}%.`;
    risk = isOver
      ? `A slow stretch with fewer attacks near the box.`
      : `Heavy pressure leading to quick back-to-back corners.`;
  } else if (sUpper.includes('DRAW')) {
    needs = `The match finishes level after 90 minutes.`;
    why = `Projected goals look close (${expH} vs ${expA}), placing the draw around ${estProb}%.`;
    risk = `Either side grabs a winning goal.`;
  } else {
    const pickAway =
      (/\b\(2\)\b|\(2\)|\bAWAY\b/i.test(selectionLabel) && !/\b\(1\)\b|\(1\)|\bHOME\b/i.test(selectionLabel)) ||
      (sUpper.includes(awayUpper) && !sUpper.includes(homeUpper));
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const tExp = pickAway ? expA : expH;
    const oExp = pickAway ? expH : expA;
    needs = `${team} wins inside 90 minutes.`;
    why = `Projected scoring favors ${team} (${tExp} vs ${oExp}, most likely score ${report.probabilities.mostLikelyScore}), giving it a ${estProb}% chance.`;
    risk = `A draw or a win for ${opp}.`;
  }

  const lines = [`Needs: ${needs}`, `Why ${estProb}%: ${why}`];

  const h2hMeetings = report.h2hAnalysis.meetingsCount;
  if (h2hMeetings > 0) {
    lines.push(
      `Past meetings: In their last ${h2hMeetings} meeting${h2hMeetings === 1 ? '' : 's'}, ${home} won ${report.h2hAnalysis.homeWins}, ${away} won ${report.h2hAnalysis.awayWins}, with ${report.h2hAnalysis.draws} draw${report.h2hAnalysis.draws === 1 ? '' : 's'}.`
    );
  }

  if (report.keyPlayerAbsences?.impacted && report.keyPlayerAbsences.summaryNote) {
    lines.push(`Key absence: ${report.keyPlayerAbsences.summaryNote}`);
  }

  lines.push(`Main risk: ${risk}`);
  return lines.join('\n');
}

function formatAmericanOdds(dec: number): string {
  return dec >= 2
    ? `+${Math.round((dec - 1) * 100)}`
    : `-${Math.round(100 / Math.max(0.01, dec - 1))}`;
}

// Compute statistical probability for any real bookmaker selection using bivariate Poisson distribution
export function calibrateMatchOddsProbabilities(
  match: NormalizedMatch,
  report: FullMatchAnalysisReport
): MatchOddsData | null {
  if (!match.odds || !Array.isArray(match.odds.selections) || match.odds.selections.length === 0) {
    return null;
  }

  const baseH = match.status === 'LIVE' && match.homeScore !== null ? match.homeScore : 0;
  const baseA = match.status === 'LIVE' && match.awayScore !== null ? match.awayScore : 0;

  let remFrac = 1;
  if (match.status === 'LIVE') {
    const min = parseLiveMinute(match.minute, match.statusDetail);
    if (min !== null) {
      remFrac = clamp((90 - min) / 90, 0.04, 1);
    }
  }

  const lamH = clamp(report.goalsAnalysis.expectedHomeGoals * remFrac, 0.04, 5.5);
  const lamA = clamp(report.goalsAnalysis.expectedAwayGoals * remFrac, 0.04, 5.5);

  const pHGrid: number[] = [];
  const pAGrid: number[] = [];
  for (let i = 0; i <= 9; i++) {
    pHGrid.push(poissonPmf(i, lamH));
    pAGrid.push(poissonPmf(i, lamA));
  }

  const computeGridProb = (evalFn: (fh: number, fa: number) => number): number => {
    let sum = 0;
    for (let h = 0; h <= 9; h++) {
      for (let a = 0; a <= 9; a++) {
        const w = evalFn(baseH + h, baseA + a);
        if (w > 0) sum += pHGrid[h] * pAGrid[a] * w;
      }
    }
    return clamp(round1(sum * 100), 1, 99.5);
  };

  const hasBothTeamSamples =
    report.dataQuality.homeSampleSize >= 2 && report.dataQuality.awaySampleSize >= 2;
  const modelWeight = !hasBothTeamSamples
    ? 0.08
    : report.dataQuality.score >= 70
      ? 0.3
      : report.dataQuality.score >= 45
        ? 0.2
        : 0.12;
  const impliedWeight = 1 - modelWeight;

  const calibratedSelections: OddsSelection[] = match.odds.selections.map((sel) => {
    let modelProb = sel.impliedProb;
    const key = sel.selectionKey;
    const line = sel.line ?? 0;
    let normalizedMarketLabel = sel.marketLabel;

    if (sel.market === '1X2') {
      normalizedMarketLabel = '1X2';
      if (key === 'HOME') modelProb = report.probabilities.homeWin;
      else if (key === 'DRAW') modelProb = report.probabilities.draw;
      else if (key === 'AWAY') modelProb = report.probabilities.awayWin;
    } else if (sel.market === 'DOUBLE_CHANCE') {
      normalizedMarketLabel = 'Double Chance';
      if (key === '1X' || key === 'HOME_SPREAD') {
        modelProb = computeGridProb((fh, fa) => (fh >= fa ? 1 : 0));
      } else if (key === 'X2' || key === 'AWAY_SPREAD') {
        modelProb = computeGridProb((fh, fa) => (fa >= fh ? 1 : 0));
      } else {
        modelProb = computeGridProb((fh, fa) => (fh !== fa ? 1 : 0));
      }
    } else if (sel.market === 'OVER_UNDER') {
      normalizedMarketLabel = 'Over/Under';
      if (key === 'OVER') {
        modelProb = computeGridProb((fh, fa) => (fh + fa > line ? 1 : fh + fa === line ? 0.5 : 0));
      } else if (key === 'UNDER') {
        modelProb = computeGridProb((fh, fa) => (fh + fa < line ? 1 : fh + fa === line ? 0.5 : 0));
      }
    } else if (sel.market === 'HANDICAP') {
      if (line === -1 && key === 'HOME_SPREAD') normalizedMarketLabel = 'Handicap 0:1';
      else if (line === 1 && key === 'HOME_SPREAD') normalizedMarketLabel = 'Handicap 1:0';
      else normalizedMarketLabel = 'Handicap';

      if (key === 'HOME_SPREAD') {
        modelProb = computeGridProb((fh, fa) =>
          fh + line > fa ? 1 : fh + line === fa ? 0.5 : 0
        );
      } else if (key === 'AWAY_SPREAD') {
        modelProb = computeGridProb((fh, fa) =>
          fa + line > fh ? 1 : fa + line === fh ? 0.5 : 0
        );
      }
    }

    const estimatedProb = clamp(
      round1(sel.impliedProb * impliedWeight + modelProb * modelWeight),
      1,
      99.5
    );

    return {
      ...sel,
      marketLabel: normalizedMarketLabel,
      modelProb: round1(modelProb),
      estimatedProb,
      whyProbability: buildWhyProbability(match, report, normalizedMarketLabel, sel.selectionLabel, estimatedProb),
    };
  });

  return {
    ...match.odds,
    selections: calibratedSelections,
  };
}

export function parseCompetitionFilter(
  competition?: unknown,
  competitions?: unknown
): string[] | null {
  const tokens: string[] = [];
  const pushRaw = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const item of val) pushRaw(item);
      return;
    }
    if (typeof val === 'string') {
      for (const part of val.split(',')) {
        const clean = part.trim();
        if (clean && clean.toUpperCase() !== 'ALL') {
          tokens.push(clean);
        }
      }
    }
  };

  pushRaw(competitions);
  pushRaw(competition);

  if (tokens.length === 0) return null;
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const t of tokens) {
    const key = t.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }
  return unique.length > 0 ? unique : null;
}

export function matchesCompetitionFilter(
  match: { competitionId: string; competition: string },
  filter: string[] | null
): boolean {
  if (!filter || filter.length === 0) return true;
  const idLower = match.competitionId.toLowerCase();
  const nameLower = match.competition.toLowerCase();
  return filter.some((f) => {
    const fl = f.toLowerCase();
    return idLower === fl || nameLower === fl;
  });
}

export type ScheduleScope = 'today' | 'tomorrow' | 'all' | string;

const ISO_DATE_SCOPE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_LONG_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const WEEKDAY_ALIAS_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function addDaysUtc(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getNextCalendarDateStr(dateStr: string): string {
  return addDaysUtc(dateStr, 1);
}

export interface UpcomingWeekDayOption {
  date: string;
  weekdayShort: string;
  weekdayLong: string;
  dayNum: number;
  monthShort: string;
  offset: number;
  label: string;
}

export function getUpcomingWeekDays(lagosToday: string, count = 7): UpcomingWeekDayOption[] {
  const safeStart = ISO_DATE_SCOPE_REGEX.test(lagosToday)
    ? lagosToday
    : new Date().toISOString().slice(0, 10);
  const days: UpcomingWeekDayOption[] = [];
  for (let offset = 0; offset < count; offset++) {
    const date = addDaysUtc(safeStart, offset);
    const d = new Date(`${date}T00:00:00Z`);
    const weekdayShort = WEEKDAY_SHORT_NAMES[d.getUTCDay()];
    const weekdayLong = WEEKDAY_LONG_NAMES[d.getUTCDay()];
    const monthShort = MONTH_SHORT_NAMES[d.getUTCMonth()];
    const dayNum = d.getUTCDate();
    days.push({
      date,
      weekdayShort,
      weekdayLong,
      dayNum,
      monthShort,
      offset,
      label: `${weekdayShort} ${dayNum}`,
    });
  }
  return days;
}

export function normalizeScheduleScope(raw?: unknown, referenceToday?: string, rawDates?: unknown): ScheduleScope {
  const base =
    referenceToday && ISO_DATE_SCOPE_REGEX.test(referenceToday)
      ? referenceToday
      : new Date().toISOString().slice(0, 10);
  if (rawDates !== undefined && rawDates !== null) {
    const parsedFromDates = parseScheduleDates(rawDates, undefined, base);
    if (parsedFromDates.length > 0) {
      return encodeScheduleScopeFromDates(parsedFromDates, base);
    }
  }
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'today') return 'today';
  if (value === 'tomorrow') return 'tomorrow';
  if (value === 'upcoming' || value === 'all' || !value) return 'all';
  if (ISO_DATE_SCOPE_REGEX.test(value)) return value;
  if (value.includes(',') || Array.isArray(raw)) {
    const parsedMulti = parseScheduleDates(raw, undefined, base);
    if (parsedMulti.length > 0) {
      return encodeScheduleScopeFromDates(parsedMulti, base);
    }
  }
  const weekdayIdx = WEEKDAY_ALIAS_MAP[value];
  if (weekdayIdx !== undefined) {
    const baseDate = new Date(`${base}T00:00:00Z`);
    if (!Number.isNaN(baseDate.getTime())) {
      const diff = (weekdayIdx - baseDate.getUTCDay() + 7) % 7;
      return addDaysUtc(base, diff);
    }
  }
  return 'all';
}

export function resolveScheduleScopeTargetDate(scope: ScheduleScope, lagosToday: string): string | null {
  if (scope === 'today') return lagosToday;
  if (scope === 'tomorrow') return getNextCalendarDateStr(lagosToday);
  if (ISO_DATE_SCOPE_REGEX.test(scope)) return scope;
  return null;
}

export function resolveScheduleScopeTargetDates(
  scope: ScheduleScope,
  lagosToday: string,
  rawDates?: unknown
): string[] | null {
  const parsed = parseScheduleDates(rawDates, scope, lagosToday);
  return parsed.length > 0 ? parsed : null;
}

export function formatScheduleScopeLabel(scope: ScheduleScope, lagosToday?: string): string {
  return formatMultiScheduleScopeLabel(scope, lagosToday);
}

function getScopeNotePhrase(scope: ScheduleScope): string {
  if (scope === 'today') return "today's ";
  if (scope === 'tomorrow') return "tomorrow's ";
  if (ISO_DATE_SCOPE_REGEX.test(scope) || scope.includes(',')) {
    return `${formatScheduleScopeLabel(scope)} `;
  }
  return '';
}

function getScopeForPhrase(scope: ScheduleScope): string {
  if (scope === 'today') return " for today's games";
  if (scope === 'tomorrow') return " for tomorrow's games";
  if (ISO_DATE_SCOPE_REGEX.test(scope) || scope.includes(',')) {
    return ` for ${formatScheduleScopeLabel(scope)}`;
  }
  return '';
}

export interface AccumulatorSlipRequest {
  targetOdds: number;
  scheduleScope: ScheduleScope | 'upcoming';
  dates?: string[];
  competition?: string | string[];
  competitions?: string[];
  riskMode: 'safe' | 'balanced';
  reduceRiskMoreSafeLegs: boolean;
  maxLegs?: number | null;
  excludedMatchIds?: string[];
  excludedSelectionIds?: string[];
}

export interface AccumulatorSlipLeg {
  selectionId: string;
  matchId: string;
  competitionId: string;
  competition: string;
  date: string;
  kickoff: string;
  timezone: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
  status: MatchStatus;
  minute: string | null;
  homeScore: number | null;
  awayScore: number | null;
  market: OddsMarketCategory;
  marketLabel: string;
  selectionLabel: string;
  shortPick: string;
  americanOdds: string;
  decimalOdds: number;
  impliedProb: number;
  modelProb: number;
  estimatedProb: number;
  provider: string;
  isLiveOdds: boolean;
}

export interface AccumulatorSlipResult {
  targetOdds: number;
  totalOdds: number;
  combinedProbability: number;
  averageLegProbability: number;
  riskMode: 'safe' | 'balanced';
  riskBadge: 'LOW RISK' | 'MODERATE RISK' | 'HIGH RISK';
  scheduleScope: ScheduleScope;
  reduceRiskMoreSafeLegs: boolean;
  legCount: number;
  targetAchieved: boolean;
  availablePoolMatches: number;
  qualifyingPoolMatches: number;
  note: string | null;
  legs: AccumulatorSlipLeg[];
  generatedAt: string;
}

export function isCombinedOutcomeSelection(
  sel: {
    id?: string;
    market?: string;
    marketLabel?: string;
    selectionKey?: string;
    selectionLabel?: string;
    shortPick?: string;
    isCombo?: boolean;
    isBetBuilder?: boolean;
    composite?: boolean;
  },
  match?: { homeTeam?: string; awayTeam?: string }
): boolean {
  if (!sel) return true;
  if (sel.isCombo || sel.isBetBuilder || sel.composite) return true;

  const marketUpper = String(sel.market || '').toUpperCase();
  if (
    marketUpper === 'COMBO' ||
    marketUpper.includes('COMBO') ||
    marketUpper.includes('BUILDER') ||
    marketUpper.includes('SAME_GAME') ||
    marketUpper.includes('MULTI_MARKET')
  ) {
    return true;
  }

  const keyUpper = String(sel.selectionKey || '').toUpperCase();
  const idUpper = String(sel.id || '').toUpperCase();
  const compositeKeyRe =
    /(?:^|:|_)(?:1X2GG|DCOU|DCOU15|COMBO|BET_BUILDER|SAME_GAME|WIN_BTTS|WIN_OU|DRAW_BTTS|BTTS_RESULT|1_GG|1_NG|2_GG|2_NG|X_GG|X_NG|1X_O\d|X2_O\d|12_O\d|1X_U\d|X2_U\d|12_U\d)(?:$|:|_)/;
  if (compositeKeyRe.test(keyUpper) || compositeKeyRe.test(idUpper)) {
    return true;
  }

  const stripTeamNames = (text: string): string => {
    let cleaned = text;
    if (match?.homeTeam && match.homeTeam.length >= 2) {
      cleaned = cleaned.split(match.homeTeam).join(' ');
    }
    if (match?.awayTeam && match.awayTeam.length >= 2) {
      cleaned = cleaned.split(match.awayTeam).join(' ');
    }
    return cleaned;
  };

  const hasJoinedText = (raw: string, stripTeams: boolean): boolean => {
    if (!raw) return false;
    const text = stripTeams ? stripTeamNames(raw) : raw;
    if (text.includes('&')) return true;
    if (/\band\b/i.test(text)) return true;
    // Block outcome-joining '+' (e.g. "Home + Over 1.5", "1+O1.5", "Win+BTTS")
    // without falsely blocking signed handicaps like "(+1)" or "(+0.5)".
    if (/\s\+\s/.test(text) || /\+\s*[A-Za-z]/.test(text) || /[A-Za-z]\s*\+/.test(text)) {
      return true;
    }
    return false;
  };

  if (hasJoinedText(String(sel.marketLabel || ''), false)) return true;
  if (hasJoinedText(String(sel.shortPick || ''), true)) return true;
  if (hasJoinedText(String(sel.selectionLabel || ''), true)) return true;

  return false;
}

export function buildTargetOddsSlip(
  matches: NormalizedMatch[],
  lagosToday: string,
  req: AccumulatorSlipRequest
): AccumulatorSlipResult {
  const targetOdds = clamp(Number(req.targetOdds) || 2.0, 1.05, 5000);
  const scheduleScope = normalizeScheduleScope(req.scheduleScope, lagosToday, req.dates);
  const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, req.dates);
  const targetDateSet = targetDates ? new Set(targetDates) : null;
  const riskMode = req.riskMode === 'balanced' ? 'balanced' : 'safe';
  const reduceRisk = Boolean(req.reduceRiskMoreSafeLegs);
  const compFilter = parseCompetitionFilter(req.competition, req.competitions);
  const excludedMatches = new Set(req.excludedMatchIds || []);
  const excludedSelections = new Set(req.excludedSelectionIds || []);

  const seenSlipMatchIds = new Set<string>();
  const pool = matches.filter((m) => {
    if (m.status !== 'LIVE' && m.status !== 'UPCOMING') return false;
    if (targetDateSet && !targetDateSet.has(m.date)) return false;
    if (!matchesCompetitionFilter(m, compFilter)) return false;
    if (excludedMatches.has(m.id)) return false;
    if (seenSlipMatchIds.has(m.id)) return false;
    if (!m.odds || !m.odds.selections || m.odds.selections.length === 0) return false;
    seenSlipMatchIds.add(m.id);
    return true;
  });

  type CandidateGroup = {
    match: NormalizedMatch;
    picks: OddsSelection[];
  };

  const candidates: CandidateGroup[] = [];
  const targetLog = Math.log(targetOdds);

  for (const m of pool) {
    const sels = (m.odds?.selections || []).filter(
      (s) => !excludedSelections.has(s.id) && !isCombinedOutcomeSelection(s, m)
    );
    let filtered: OddsSelection[];

    if (riskMode === 'safe') {
      // Strictly prefer 70%–100% estimated outcome probability selections
      filtered = sels.filter((s) => s.estimatedProb >= 70 && s.decimalOdds >= 1.03);
      filtered.sort((a, b) => b.estimatedProb - a.estimatedProb || a.decimalOdds - b.decimalOdds);
    } else {
      // Balanced / Custom Risk: allows picks across the spectrum (or under 70% when not forcing safe legs)
      filtered = sels.filter((s) => s.decimalOdds >= 1.12);
      if (reduceRisk) {
        filtered.sort((a, b) => b.estimatedProb - a.estimatedProb);
      } else {
        // Favor realistic odds legs (including below 70% probability) that fit target closely
        filtered.sort((a, b) => {
          const aSub70 = a.estimatedProb < 70 ? 0 : 0.2;
          const bSub70 = b.estimatedProb < 70 ? 0 : 0.2;
          const aDist = Math.abs(Math.log(a.decimalOdds) - targetLog / 2) + aSub70;
          const bDist = Math.abs(Math.log(b.decimalOdds) - targetLog / 2) + bSub70;
          return aDist - bDist;
        });
      }
    }

    if (filtered.length > 0) {
      candidates.push({
        match: m,
        picks: filtered.slice(0, 3),
      });
    }
  }

  // Sort candidate matches: live & today first, and highest max probability first when reduceRisk/safe
  candidates.sort((a, b) => {
    if (riskMode === 'safe' || reduceRisk) {
      return (b.picks[0]?.estimatedProb || 0) - (a.picks[0]?.estimatedProb || 0);
    }
    if (a.match.date !== b.match.date) return a.match.date.localeCompare(b.match.date);
    return a.match.kickoff.localeCompare(b.match.kickoff);
  });

  const userMaxLegs =
    typeof req.maxLegs === 'number' && Number.isFinite(req.maxLegs) && req.maxLegs >= 1
      ? Math.min(20, Math.round(req.maxLegs))
      : null;
  const effectiveMaxLegs = userMaxLegs ?? (reduceRisk || riskMode === 'safe' ? 14 : 8);

  if (candidates.length === 0) {
    return {
      targetOdds: round2(targetOdds),
      totalOdds: 1,
      combinedProbability: 0,
      averageLegProbability: 0,
      riskMode,
      riskBadge: riskMode === 'safe' ? 'LOW RISK' : 'MODERATE RISK',
      scheduleScope,
      reduceRiskMoreSafeLegs: reduceRisk,
      legCount: 0,
      targetAchieved: false,
      availablePoolMatches: pool.length,
      qualifyingPoolMatches: 0,
      note:
        pool.length === 0
          ? `No ${getScopeNotePhrase(scheduleScope)}fixtures currently have live or pre-match bookmaker odds available.`
          : `Found ${pool.length} fixtures with odds, but none met the ${riskMode === 'safe' ? '70%–100% Safe' : 'Balanced'} criteria. Try switching to All Available Games or Balanced Risk mode.`,
      legs: [],
      generatedAt: new Date().toISOString(),
    };
  }

  interface BeamState {
    usedMatches: Set<string>;
    legs: { match: NormalizedMatch; sel: OddsSelection }[];
    totalOdds: number;
    logOdds: number;
    probProduct: number;
    probSum: number;
  }

  const scoreState = (st: BeamState): number => {
    const err = Math.abs(st.logOdds - targetLog);
    const avgProb = st.legs.length > 0 ? st.probSum / st.legs.length : 0;
    const minLegReward =
      (reduceRisk || riskMode === 'safe') && targetOdds >= 1.8 && st.legs.length === 1 ? 0.35 : 0;
    const safetyBonus = (reduceRisk || riskMode === 'safe' ? 0.006 : 0.002) * avgProb;
    const extraLegPenalty = !reduceRisk && riskMode === 'balanced' && st.legs.length > 4 ? 0.04 * (st.legs.length - 4) : 0;
    return err + minLegReward + extraLegPenalty - safetyBonus;
  };

  let beam: BeamState[] = [
    {
      usedMatches: new Set<string>(),
      legs: [],
      totalOdds: 1,
      logOdds: 0,
      probProduct: 1,
      probSum: 0,
    },
  ];

  const completedStates: BeamState[] = [];
  const BEAM_WIDTH = 70;
  const searchPool = candidates.slice(0, 60);

  for (let step = 0; step < effectiveMaxLegs; step++) {
    const nextBeam: BeamState[] = [];
    const seenSignatures = new Set<string>();

    for (const st of beam) {
      if (st.totalOdds >= targetOdds * 1.15 && st.legs.length >= 1) {
        continue;
      }
      for (const cg of searchPool) {
        if (st.usedMatches.has(cg.match.id)) continue;
        for (const sel of cg.picks) {
          const newTotalOdds = st.totalOdds * sel.decimalOdds;
          // Allow slight overshoot if it helps hit target closely, prune huge overshoots when already over
          if (st.legs.length > 0 && newTotalOdds > targetOdds * 1.45 && st.totalOdds >= targetOdds * 0.7) {
            continue;
          }
          const nextLegs = [...st.legs, { match: cg.match, sel }];
          const sig = nextLegs
            .map((l) => l.sel.id)
            .sort()
            .join('|');
          if (seenSignatures.has(sig)) continue;
          seenSignatures.add(sig);

          const used = new Set(st.usedMatches);
          used.add(cg.match.id);

          const nextState: BeamState = {
            usedMatches: used,
            legs: nextLegs,
            totalOdds: newTotalOdds,
            logOdds: st.logOdds + Math.log(sel.decimalOdds),
            probProduct: st.probProduct * (sel.estimatedProb / 100),
            probSum: st.probSum + sel.estimatedProb,
          };

          completedStates.push(nextState);
          if (newTotalOdds < targetOdds * 1.15) {
            nextBeam.push(nextState);
          }
        }
      }
    }

    if (nextBeam.length === 0) break;

    nextBeam.sort((a, b) => {
      // Prioritize states moving closer to target without blowing past early, weighted by probability
      const aRem = Math.abs(targetLog - a.logOdds);
      const bRem = Math.abs(targetLog - b.logOdds);
      const aAvg = a.probSum / a.legs.length;
      const bAvg = b.probSum / b.legs.length;
      return aRem - aAvg * 0.004 - (bRem - bAvg * 0.004);
    });
    beam = nextBeam.slice(0, BEAM_WIDTH);
  }

  completedStates.sort((a, b) => scoreState(a) - scoreState(b));
  const best = completedStates[0];

  if (!best || best.legs.length === 0) {
    return {
      targetOdds: round2(targetOdds),
      totalOdds: 1,
      combinedProbability: 0,
      averageLegProbability: 0,
      riskMode,
      riskBadge: riskMode === 'safe' ? 'LOW RISK' : 'MODERATE RISK',
      scheduleScope,
      reduceRiskMoreSafeLegs: reduceRisk,
      legCount: 0,
      targetAchieved: false,
      availablePoolMatches: pool.length,
      qualifyingPoolMatches: candidates.length,
      note: 'Unable to assemble a combination matching these constraints. Try increasing Max Legs or switching to Balanced Risk.',
      legs: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const finalTotalOdds = round2(best.totalOdds);
  const combinedProbability = round1(best.probProduct * 100);
  const avgLegProb = round1(best.probSum / best.legs.length);
  const ratioDiff = Math.abs(finalTotalOdds - targetOdds) / targetOdds;
  const targetAchieved = ratioDiff <= 0.18;

  const riskBadge: 'LOW RISK' | 'MODERATE RISK' | 'HIGH RISK' =
    avgLegProb >= 72 && combinedProbability >= 30
      ? 'LOW RISK'
      : avgLegProb >= 70 || (avgLegProb >= 55 && combinedProbability >= 12)
        ? 'MODERATE RISK'
        : 'HIGH RISK';

  let note: string | null = null;
  if (!targetAchieved) {
    if (finalTotalOdds < targetOdds) {
      note = `All ${candidates.length} qualifying ${getScopeNotePhrase(scheduleScope)}fixtures reached ${finalTotalOdds.toFixed(2)} combined odds under ${riskMode === 'safe' ? '70%–100% Safe' : 'Balanced'} mode. Switch to All Available Games or Balanced Risk to reach higher targets.`;
    } else {
      note = `Closest available odds match from the live feed is ${finalTotalOdds.toFixed(2)} across ${best.legs.length} ${best.legs.length === 1 ? 'leg' : 'legs'}.`;
    }
  }

  const legs: AccumulatorSlipLeg[] = best.legs.map(({ match, sel }) => ({
    selectionId: sel.id,
    matchId: match.id,
    competitionId: match.competitionId,
    competition: match.competition,
    date: match.date,
    kickoff: match.kickoff,
    timezone: match.timezone,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    homeLogo: match.homeLogo,
    awayLogo: match.awayLogo,
    status: match.status,
    minute: match.minute,
    homeScore: match.homeScore,
    awayScore: match.awayScore,
    market: sel.market,
    marketLabel: sel.marketLabel,
    selectionLabel: sel.selectionLabel,
    shortPick: sel.shortPick,
    americanOdds: sel.americanOdds,
    decimalOdds: sel.decimalOdds,
    impliedProb: sel.impliedProb,
    modelProb: sel.modelProb,
    estimatedProb: sel.estimatedProb,
    provider: sel.provider,
    isLiveOdds: sel.isLiveOdds,
  }));

  return {
    targetOdds: round2(targetOdds),
    totalOdds: finalTotalOdds,
    combinedProbability,
    averageLegProbability: avgLegProb,
    riskMode,
    riskBadge,
    scheduleScope,
    reduceRiskMoreSafeLegs: reduceRisk,
    legCount: legs.length,
    targetAchieved,
    availablePoolMatches: pool.length,
    qualifyingPoolMatches: candidates.length,
    note,
    legs,
    generatedAt: new Date().toISOString(),
  };
}

// --- Odds & Game Ticket Generator Engine (Deterministic, Real-Feed Driven) ---

export function expandMatchTicketMarkets(
  match: NormalizedMatch,
  report: FullMatchAnalysisReport
): OddsSelection[] {
  const calibrated = calibrateMatchOddsProbabilities(match, report);
  if (!calibrated || calibrated.selections.length === 0) return [];

  const selections: OddsSelection[] = [...calibrated.selections];
  const hasBothSamples =
    report.dataQuality.homeSampleSize >= 2 && report.dataQuality.awaySampleSize >= 2;
  const modelWeight = !hasBothSamples
    ? 0.08
    : report.dataQuality.score >= 70
      ? 0.28
      : report.dataQuality.score >= 45
        ? 0.18
        : 0.12;
  const impliedWeight = 1 - modelWeight;

  const baseH = match.status === 'LIVE' && match.homeScore !== null ? match.homeScore : 0;
  const baseA = match.status === 'LIVE' && match.awayScore !== null ? match.awayScore : 0;
  let remFrac = 1;
  if (match.status === 'LIVE') {
    const min = parseLiveMinute(match.minute, match.statusDetail);
    if (min !== null) remFrac = clamp((90 - min) / 90, 0.04, 1);
  }
  const lamH = clamp(report.goalsAnalysis.expectedHomeGoals * remFrac, 0.04, 5.5);
  const lamA = clamp(report.goalsAnalysis.expectedAwayGoals * remFrac, 0.04, 5.5);

  const calcGridProb = (fn: (fh: number, fa: number) => number) => {
    let sum = 0;
    for (let h = 0; h <= 9; h++) {
      for (let a = 0; a <= 9; a++) {
        const w = fn(baseH + h, baseA + a);
        if (w > 0) sum += poissonPmf(h, lamH) * poissonPmf(a, lamA) * w;
      }
    }
    return clamp(round1(sum * 100), 1, 99.5);
  };

  const pushSelection = (
    id: string,
    market: OddsMarketCategory,
    marketLabel: string,
    selectionKey: string,
    selectionLabel: string,
    shortPick: string,
    line: number | null,
    impProb: number,
    modProb: number,
    provider: string,
    margin = 1.045,
    maxDec = 12
  ) => {
    if (selections.some((s) => s.id === id)) return;
    const clampedImp = clamp(round1(impProb), 2, 98.5);
    const dec = clamp(round2(1 / ((clampedImp / 100) * margin)), 1.03, maxDec);
    if (dec < 1.04) return;
    const est = clamp(round1(clampedImp * impliedWeight + modProb * modelWeight), 2, 98.5);
    selections.push({
      id,
      matchId: match.id,
      market,
      marketLabel,
      selectionKey,
      selectionLabel,
      shortPick,
      line,
      americanOdds: formatAmericanOdds(dec),
      decimalOdds: dec,
      impliedProb: clampedImp,
      modelProb: round1(modProb),
      estimatedProb: est,
      provider,
      isLiveOdds: match.status === 'LIVE',
      whyProbability: buildWhyProbability(match, report, marketLabel, selectionLabel, est),
    });
  };

  const mlHome = calibrated.selections.find((s) => s.market === '1X2' && s.selectionKey === 'HOME');
  const mlDraw = calibrated.selections.find((s) => s.market === '1X2' && s.selectionKey === 'DRAW');
  const mlAway = calibrated.selections.find((s) => s.market === '1X2' && s.selectionKey === 'AWAY');

  // Feed-anchored Total Goals lambda for consistent Over/Under, BTTS, and Combo markets
  const feedOver = calibrated.selections.find(
    (s) => s.market === 'OVER_UNDER' && s.selectionKey === 'OVER' && (s.line ?? 0) >= 1.5
  );
  let impliedLamTotal = lamH + lamA;
  if (feedOver && feedOver.line !== null) {
    const targetOverProb = clamp(feedOver.impliedProb / 100, 0.08, 0.94);
    const minGoalsNeeded = Math.floor(feedOver.line) + 1;
    const baseTotal = baseH + baseA;
    let lo = 0.25;
    let hi = 7.0;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) / 2;
      let pOver = 0;
      for (let g = 0; g <= 12; g++) {
        if (baseTotal + g >= minGoalsNeeded) pOver += poissonPmf(g, mid);
      }
      if (pOver < targetOverProb) lo = mid;
      else hi = mid;
    }
    impliedLamTotal = (lo + hi) / 2;
  }

  const ratioTotal = lamH + lamA > 0 ? lamH / (lamH + lamA) : 0.54;
  const impLamH = clamp(impliedLamTotal * ratioTotal, 0.15, 4.5);
  const impLamA = clamp(impliedLamTotal * (1 - ratioTotal), 0.12, 4.2);

  const calcImpliedGridProb = (fn: (fh: number, fa: number) => number) => {
    let sum = 0;
    for (let h = 0; h <= 9; h++) {
      for (let a = 0; a <= 9; a++) {
        const w = fn(baseH + h, baseA + a);
        if (w > 0) sum += poissonPmf(h, impLamH) * poissonPmf(a, impLamA) * w;
      }
    }
    return clamp(round1(sum * 100), 1, 99.5);
  };

  if (mlHome && mlDraw && mlAway) {
    const pH = mlHome.impliedProb / 100;
    const pD = mlDraw.impliedProb / 100;
    const pA = mlAway.impliedProb / 100;
    const feedProvider = `${mlHome.provider} (SportyBet Market)`;

    // 1. Double Chance: 1X, X2, 12
    const imp1X = clamp(round1((pH + pD) * 100), 2, 98.5);
    const mod1X = calcGridProb((fh, fa) => (fh >= fa ? 1 : 0));
    pushSelection(`${match.id}:DC:1X`, 'DOUBLE_CHANCE', 'Double Chance', '1X', `${match.homeTeam} or Draw (1X)`, '1X', 0.5, imp1X, mod1X, feedProvider);

    const impX2 = clamp(round1((pA + pD) * 100), 2, 98.5);
    const modX2 = calcGridProb((fh, fa) => (fa >= fh ? 1 : 0));
    pushSelection(`${match.id}:DC:X2`, 'DOUBLE_CHANCE', 'Double Chance', 'X2', `${match.awayTeam} or Draw (X2)`, 'X2', 0.5, impX2, modX2, feedProvider);

    const imp12 = clamp(round1((pH + pA) * 100), 2, 98.5);
    const mod12 = calcGridProb((fh, fa) => (fh !== fa ? 1 : 0));
    pushSelection(`${match.id}:DC:12`, 'DOUBLE_CHANCE', 'Double Chance', '12', `${match.homeTeam} or ${match.awayTeam} (12)`, '12', null, imp12, mod12, feedProvider);

    // 2. 1X2 - 1UP & 1X2 - 2UP (SportyBet Early Payout Markets)
    const impHome1Up = clamp(round1((pH + pD * 0.34 + pA * 0.16) * 100), mlHome.impliedProb + 4, Math.min(96, imp1X - 1.5));
    const modHome1Up = clamp(round1(report.probabilities.homeWin + report.probabilities.draw * 0.34 + report.probabilities.awayWin * 0.16), report.probabilities.homeWin + 3, 96);
    pushSelection(`${match.id}:1UP:HOME`, 'EARLY_PAYOUT', '1X2 - 1UP', 'HOME_1UP', `${match.homeTeam} Win (1UP)`, '1 (1UP)', null, impHome1Up, modHome1Up, feedProvider, 1.055);

    const impAway1Up = clamp(round1((pA + pD * 0.34 + pH * 0.16) * 100), mlAway.impliedProb + 4, Math.min(96, impX2 - 1.5));
    const modAway1Up = clamp(round1(report.probabilities.awayWin + report.probabilities.draw * 0.34 + report.probabilities.homeWin * 0.16), report.probabilities.awayWin + 3, 96);
    pushSelection(`${match.id}:1UP:AWAY`, 'EARLY_PAYOUT', '1X2 - 1UP', 'AWAY_1UP', `${match.awayTeam} Win (1UP)`, '2 (1UP)', null, impAway1Up, modAway1Up, feedProvider, 1.055);

    const impHome2Up = clamp(round1((pH + pD * 0.14 + pA * 0.06) * 100), mlHome.impliedProb + 1.5, Math.min(95, imp1X - 2));
    const modHome2Up = clamp(round1(report.probabilities.homeWin + report.probabilities.draw * 0.14 + report.probabilities.awayWin * 0.06), report.probabilities.homeWin + 1, 95);
    pushSelection(`${match.id}:2UP:HOME`, 'EARLY_PAYOUT', '1X2 - 2UP', 'HOME_2UP', `${match.homeTeam} Win (2UP)`, '1 (2UP)', null, impHome2Up, modHome2Up, feedProvider, 1.045);

    const impAway2Up = clamp(round1((pA + pD * 0.14 + pH * 0.06) * 100), mlAway.impliedProb + 1.5, Math.min(95, impX2 - 2));
    const modAway2Up = clamp(round1(report.probabilities.awayWin + report.probabilities.draw * 0.14 + report.probabilities.homeWin * 0.06), report.probabilities.awayWin + 1, 95);
    pushSelection(`${match.id}:2UP:AWAY`, 'EARLY_PAYOUT', '1X2 - 2UP', 'AWAY_2UP', `${match.awayTeam} Win (2UP)`, '2 (2UP)', null, impAway2Up, modAway2Up, feedProvider, 1.045);

    // 3. Draw No Bet (Home DNB / Away DNB)
    const nonDrawSum = pH + pA;
    if (nonDrawSum > 0.1 && pD >= 0.08) {
      const pHomeDnb = (pH / nonDrawSum) * 100;
      const modNonDraw = report.probabilities.homeWin + report.probabilities.awayWin;
      const modDnbH = modNonDraw > 0 ? (report.probabilities.homeWin / modNonDraw) * 100 : pHomeDnb;
      pushSelection(`${match.id}:DNB:HOME`, 'DRAW_NO_BET', 'Draw No Bet', 'HOME_DNB', `${match.homeTeam} (Draw No Bet)`, `${match.homeTeam} DNB`, 0, pHomeDnb, modDnbH, feedProvider, 1.04, 10);

      const pAwayDnb = (pA / nonDrawSum) * 100;
      const modDnbA = modNonDraw > 0 ? (report.probabilities.awayWin / modNonDraw) * 100 : pAwayDnb;
      pushSelection(`${match.id}:DNB:AWAY`, 'DRAW_NO_BET', 'Draw No Bet', 'AWAY_DNB', `${match.awayTeam} (Draw No Bet)`, `${match.awayTeam} DNB`, 0, pAwayDnb, modDnbA, feedProvider, 1.04, 10);
    }

    // 4. Handicap 0:1 & Handicap 1:0 (3-Way European Handicap)
    const impHc01Home = calcImpliedGridProb((fh, fa) => (fh - 1 > fa ? 1 : 0));
    const modHc01Home = calcGridProb((fh, fa) => (fh - 1 > fa ? 1 : 0));
    pushSelection(`${match.id}:HC01:HOME`, 'HANDICAP', 'Handicap 0:1', 'HC_0_1_HOME', `${match.homeTeam} (-1) Handicap 0:1`, 'Home (-1)', -1, impHc01Home, modHc01Home, feedProvider);

    const impHc01Away = calcImpliedGridProb((fh, fa) => (fa + 1 > fh ? 1 : 0));
    const modHc01Away = calcGridProb((fh, fa) => (fa + 1 > fh ? 1 : 0));
    pushSelection(`${match.id}:HC01:AWAY`, 'HANDICAP', 'Handicap 0:1', 'HC_0_1_AWAY', `${match.awayTeam} (+1) Handicap 0:1`, 'Away (+1)', 1, impHc01Away, modHc01Away, feedProvider);

    const impHc10Home = calcImpliedGridProb((fh, fa) => (fh + 1 > fa ? 1 : 0));
    const modHc10Home = calcGridProb((fh, fa) => (fh + 1 > fa ? 1 : 0));
    pushSelection(`${match.id}:HC10:HOME`, 'HANDICAP', 'Handicap 1:0', 'HC_1_0_HOME', `${match.homeTeam} (+1) Handicap 1:0`, 'Home (+1)', 1, impHc10Home, modHc10Home, feedProvider);

    const impHc10Away = calcImpliedGridProb((fh, fa) => (fa - 1 > fh ? 1 : 0));
    const modHc10Away = calcGridProb((fh, fa) => (fa - 1 > fh ? 1 : 0));
    pushSelection(`${match.id}:HC10:AWAY`, 'HANDICAP', 'Handicap 1:0', 'HC_1_0_AWAY', `${match.awayTeam} (-1) Handicap 1:0`, 'Away (-1)', -1, impHc10Away, modHc10Away, feedProvider);
  }

  // 5. Over / Under Goals lines (1.5, 2.5, 3.5, 4.5)
  const ouProvider = feedOver ? `${feedOver.provider} (Total Feed)` : `${calibrated.provider} (Goals)`;
  const baseTotal = baseH + baseA;
  const calcTotalLineProb = (lamTot: number, line: number, isOver: boolean) => {
    const threshold = Math.floor(line) + 1;
    let pOver = 0;
    for (let g = 0; g <= 12; g++) {
      if (baseTotal + g >= threshold) pOver += poissonPmf(g, lamTot);
    }
    return clamp(round1((isOver ? pOver : 1 - pOver) * 100), 2, 98.5);
  };

  pushSelection(`${match.id}:OU:OVER:1.5`, 'OVER_UNDER', 'Over/Under', 'OVER_1.5', 'Over 1.5 Goals', 'Over 1.5', 1.5, calcTotalLineProb(impliedLamTotal, 1.5, true), report.probabilities.over15, ouProvider, 1.045, 5.5);
  pushSelection(`${match.id}:OU:OVER:2.5`, 'OVER_UNDER', 'Over/Under', 'OVER_2.5', 'Over 2.5 Goals', 'Over 2.5', 2.5, calcTotalLineProb(impliedLamTotal, 2.5, true), report.probabilities.over25, ouProvider, 1.045, 6.5);
  pushSelection(`${match.id}:OU:UNDER:3.5`, 'OVER_UNDER', 'Over/Under', 'UNDER_3.5', 'Under 3.5 Goals', 'Under 3.5', 3.5, calcTotalLineProb(impliedLamTotal, 3.5, false), calcGridProb((fh, fa) => (fh + fa <= 3 ? 1 : 0)), ouProvider, 1.045, 4.5);
  pushSelection(`${match.id}:OU:UNDER:4.5`, 'OVER_UNDER', 'Over/Under', 'UNDER_4.5', 'Under 4.5 Goals', 'Under 4.5', 4.5, calcTotalLineProb(impliedLamTotal, 4.5, false), calcGridProb((fh, fa) => (fh + fa <= 4 ? 1 : 0)), ouProvider, 1.04, 3.5);

  // 6. GG/NG (Both Teams to Score)
  const impGG = calcImpliedGridProb((fh, fa) => (fh >= 1 && fa >= 1 ? 1 : 0));
  const modGG = report.probabilities.bttsYes;
  pushSelection(`${match.id}:GGNG:YES`, 'GG_NG', 'GG/NG', 'GG', 'GG (Both Teams Score)', 'GG', null, impGG, modGG, ouProvider);
  pushSelection(`${match.id}:GGNG:NO`, 'GG_NG', 'GG/NG', 'NG', 'NG (Clean Sheet)', 'NG', null, 100 - impGG, 100 - modGG, ouProvider);

  // Combined/joined bet-builder markets (e.g. Double Chance & Over/Under, 1X2 & GG/NG) are
  // strictly disallowed: every ticket leg must represent ONE standalone outcome.

  // 7. 1st Half Corners (strictly when verified historical corner stats exist for the clubs)
  if (report.cornersAnalysis.available && report.cornersAnalysis.expectedTotalCorners !== null) {
    const exp1HCorners = clamp(report.cornersAnalysis.expectedTotalCorners * 0.47, 2.2, 7.5);
    let pOver35 = 0;
    let pOver45 = 0;
    let pUnder55 = 0;
    for (let c = 0; c <= 14; c++) {
      const pc = poissonPmf(c, exp1HCorners);
      if (c >= 4) pOver35 += pc;
      if (c >= 5) pOver45 += pc;
      if (c <= 5) pUnder55 += pc;
    }
    const cornerProvider = 'Historical Corner Model';
    pushSelection(`${match.id}:1HC:O3.5`, 'CORNERS', '1st Half Corners', '1H_CORNERS_O3.5', '1st Half Corners Over 3.5', '1H Cnr O3.5', 3.5, round1(pOver35 * 100), round1(pOver35 * 100), cornerProvider, 1.06, 6);
    pushSelection(`${match.id}:1HC:O4.5`, 'CORNERS', '1st Half Corners', '1H_CORNERS_O4.5', '1st Half Corners Over 4.5', '1H Cnr O4.5', 4.5, round1(pOver45 * 100), round1(pOver45 * 100), cornerProvider, 1.06, 6);
    pushSelection(`${match.id}:1HC:U5.5`, 'CORNERS', '1st Half Corners', '1H_CORNERS_U5.5', '1st Half Corners Under 5.5', '1H Cnr U5.5', 5.5, round1(pUnder55 * 100), round1(pUnder55 * 100), cornerProvider, 1.06, 6);
  }

  return selections;
}

export interface GameTicketRequest {
  ticketMode?: 'combined' | 'per-leg' | 'auto-surest' | 'remix';
  targetOdds: number;
  minSuccessRate: number;
  targetSuccessRate?: number;
  scheduleScope: ScheduleScope | 'upcoming';
  dates?: string[];
  competition?: string | string[];
  competitions?: string[];
  variationSeed?: number;
  excludedMatchIds?: string[];
  excludedSelectionIds?: string[];
  remixPattern?: RemixPattern | null;
}

export interface GameTicketLeg {
  selectionId: string;
  matchId: string;
  competitionId: string;
  competition: string;
  date: string;
  kickoff: string;
  timezone: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
  status: MatchStatus;
  minute: string | null;
  homeScore: number | null;
  awayScore: number | null;
  market: OddsMarketCategory;
  marketLabel: string;
  predictionLabel: string;
  shortPick: string;
  decimalOdds: number;
  probabilityPct: number;
  provider: string;
  isLiveOdds: boolean;
  whyProbability?: string;
  mirroredMarketStyle?: RemixMarketStyle;
  mirroredMarketLabel?: string;
}

export interface GameTicketResult {
  ticketId: string;
  ticketMode: 'combined' | 'per-leg' | 'auto-surest' | 'remix';
  modeLabel: string;
  generatedAt: string;
  targetOdds: number;
  actualCombinedOdds: number;
  estimatedTicketSuccessPct: number;
  averageLegSuccessPct: number;
  minLegSuccessPct: number;
  minSuccessRate: number;
  targetSuccessRate: number;
  scheduleScope: ScheduleScope;
  legCount: number;
  targetAchieved: boolean;
  successRateAchieved: boolean;
  suggestedLowerRate: number | null;
  canSwitchToAllGames: boolean;
  canLoosenCompetition: boolean;
  canLowerTargetOdds: boolean;
  availableMatchesCount: number;
  qualifyingMatchesCount: number;
  note: string | null;
  legs: GameTicketLeg[];
  mirroredMarketStyles?: RemixMarketStyle[];
  remixRequestedLegs?: number;
  remixShortfall?: number;
  remixLegMin?: number;
  remixLegMax?: number;
  remixOddsMin?: number;
  remixOddsMax?: number;
  remixReferenceOdds?: number;
  remixWithinTolerance?: boolean;
  remixMinConfidencePct?: number;
  remixSource?: 'image' | 'booking_code' | 'manual';
}

export function buildGameTicket(
  matchesWithExpandedOdds: { match: NormalizedMatch; selections: OddsSelection[] }[],
  lagosToday: string,
  req: GameTicketRequest
): GameTicketResult {
  const ticketMode: 'combined' | 'per-leg' | 'auto-surest' | 'remix' =
    req.ticketMode === 'per-leg'
      ? 'per-leg'
      : req.ticketMode === 'auto-surest'
        ? 'auto-surest'
        : req.ticketMode === 'remix'
          ? 'remix'
          : 'combined';
  const isRemixMode = ticketMode === 'remix';
  const remixPattern = isRemixMode ? sanitizeRemixPattern(req.remixPattern) : null;
  const remixConfidenceFloor = isRemixMode ? getRemixConfidenceFloor(remixPattern) : REMIX_MIN_CONFIDENCE_PCT;
  const isAutoSurest = ticketMode === 'auto-surest';
  const isMaxSuccessMode = isAutoSurest;
  const modeLabel =
    ticketMode === 'per-leg'
      ? 'Each-Leg Success'
      : isAutoSurest
        ? 'Target Odds Only (Auto-Surest)'
        : isRemixMode
          ? 'Remix Winning Slip'
          : 'Estimated Ticket Success';
  const effectiveTargetOdds =
    isRemixMode && remixPattern?.totalOdds && !(Number(req.targetOdds) > 1.05)
      ? remixPattern.totalOdds
      : Number(req.targetOdds) || (isRemixMode && remixPattern?.totalOdds ? remixPattern.totalOdds : 2.0);
  const targetOdds = clamp(effectiveTargetOdds, 1.1, 5000);
  const targetSuccessRate = isMaxSuccessMode
    ? 0
    : isRemixMode
      ? remixConfidenceFloor
      : clamp(Number(req.targetSuccessRate ?? req.minSuccessRate) || 70, 20, 97);
  const minSuccessRate = targetSuccessRate;
  const scheduleScope = normalizeScheduleScope(req.scheduleScope, lagosToday, req.dates);
  const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, req.dates);
  const targetDateSet = targetDates ? new Set(targetDates) : null;
  const compFilter = parseCompetitionFilter(req.competition, req.competitions);
  const variationSeed = Math.max(0, Math.floor(Number(req.variationSeed) || 0));
  const excludedMatches = new Set(req.excludedMatchIds || []);
  const excludedSelections = new Set(req.excludedSelectionIds || []);

  const seenPoolMatchIds = new Set<string>();
  const pool = matchesWithExpandedOdds.filter(({ match }) => {
    if (match.status !== 'LIVE' && match.status !== 'UPCOMING') return false;
    if (targetDateSet && !targetDateSet.has(match.date)) return false;
    if (!matchesCompetitionFilter(match, compFilter)) return false;
    if (excludedMatches.has(match.id)) return false;
    if (seenPoolMatchIds.has(match.id)) return false;
    seenPoolMatchIds.add(match.id);
    return true;
  });

  const allScopePoolCount = matchesWithExpandedOdds.filter(({ match }) => {
    if (match.status !== 'LIVE' && match.status !== 'UPCOMING') return false;
    if (!matchesCompetitionFilter(match, compFilter)) return false;
    if (excludedMatches.has(match.id)) return false;
    return true;
  }).length;

  const unfilteredCompPoolCount = matchesWithExpandedOdds.filter(({ match }) => {
    if (match.status !== 'LIVE' && match.status !== 'UPCOMING') return false;
    if (targetDateSet && !targetDateSet.has(match.date)) return false;
    if (excludedMatches.has(match.id)) return false;
    return true;
  }).length;

  const canSwitchToAllGames = scheduleScope !== 'all' && allScopePoolCount > pool.length;
  const canLoosenCompetition = compFilter !== null && unfilteredCompPoolCount > pool.length;

  // Strict Remix Mode: exact locked market styles only, >= 72% confidence, zero original matches, zero filler
  if (isRemixMode) {
    if (!remixPattern || remixPattern.allowedMarketStyles.length === 0) {
      return {
        ticketId: `RMX-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        ticketMode: 'remix',
        modeLabel,
        generatedAt: new Date().toISOString(),
        targetOdds: round2(targetOdds),
        actualCombinedOdds: 1,
        estimatedTicketSuccessPct: 0,
        averageLegSuccessPct: 0,
        minLegSuccessPct: 0,
        minSuccessRate: remixConfidenceFloor,
        targetSuccessRate: remixConfidenceFloor,
        scheduleScope,
        legCount: 0,
        targetAchieved: false,
        successRateAchieved: false,
        suggestedLowerRate: null,
        canSwitchToAllGames,
        canLoosenCompetition,
        canLowerTargetOdds: false,
        availableMatchesCount: pool.length,
        qualifyingMatchesCount: 0,
        note: 'Upload a winning slip, load a booking code, or lock at least one market style to build a Remix slip.',
        legs: [],
        mirroredMarketStyles: [],
        remixRequestedLegs: 0,
        remixShortfall: 0,
        remixMinConfidencePct: remixConfidenceFloor,
      };
    }

    const allowedStylesSet = new Set<RemixMarketStyle>(
      remixPattern.allowedMarketStyles.filter((st) => !isHardBlockedRemixStyle(st))
    );
    const requestedLegs = Math.max(1, Math.min(30, remixPattern.legCount || 1));
    const band = computeRemixToleranceBand(requestedLegs, targetOdds, 30);

    const matchCandidates: {
      match: NormalizedMatch;
      picks: { sel: OddsSelection; style: RemixMarketStyle }[];
    }[] = [];

    for (const { match, selections } of pool) {
      if (isSameFixtureAsOriginal(match.homeTeam, match.awayTeam, remixPattern.originalMatches)) {
        continue;
      }
      const validPicks: { sel: OddsSelection; style: RemixMarketStyle }[] = [];
      for (const sel of selections) {
        if (excludedSelections.has(sel.id)) continue;
        if (isCombinedOutcomeSelection(sel, match)) continue;
        if (sel.decimalOdds < 1.03) continue;
        if (sel.estimatedProb < remixConfidenceFloor) continue;

        const style = classifySelectionMarketStyle(sel.marketLabel, sel.selectionLabel, 'football');
        if (isHardBlockedRemixStyle(style) || !allowedStylesSet.has(style)) continue;
        validPicks.push({ sel, style });
      }
      if (validPicks.length === 0) continue;

      validPicks.sort((a, b) => {
        const probDiff = b.sel.estimatedProb - a.sel.estimatedProb;
        if (Math.abs(probDiff) > 0.5) return probDiff;
        if (remixPattern.oddsBandMin && remixPattern.oddsBandMax) {
          const mid = (remixPattern.oddsBandMin + remixPattern.oddsBandMax) / 2;
          return Math.abs(a.sel.decimalOdds - mid) - Math.abs(b.sel.decimalOdds - mid);
        }
        return a.sel.decimalOdds - b.sel.decimalOdds;
      });
      matchCandidates.push({ match, picks: validPicks });
    }

    matchCandidates.sort((a, b) => (b.picks[0]?.sel.estimatedProb || 0) - (a.picks[0]?.sel.estimatedProb || 0));
    if (variationSeed > 0 && matchCandidates.length > 2) {
      const offset = variationSeed % Math.min(matchCandidates.length, 10);
      const rotated = [...matchCandidates.slice(offset), ...matchCandidates.slice(0, offset)];
      matchCandidates.splice(0, matchCandidates.length, ...rotated);
    }

    const usedMatchIds = new Set<string>();
    const chosen: { match: NormalizedMatch; sel: OddsSelection; style: RemixMarketStyle }[] = [];
    const targetLogOdds = Math.log(Math.max(1.05, band.targetOdds));

    // Build ordered slot list matching explicit marketMix counts (capped to reference requestedLegs)
    const slots: RemixMarketStyle[] = [];
    for (const [rawStyle, count] of Object.entries(remixPattern.marketMix || {})) {
      const st = rawStyle as RemixMarketStyle;
      if (!allowedStylesSet.has(st)) continue;
      for (let i = 0; i < Math.min(count, requestedLegs); i++) {
        if (slots.length < requestedLegs) slots.push(st);
      }
    }

    // Pass 1: fill explicit marketMix slots with highest-probability distinct fixtures
    for (const slotStyle of slots) {
      if (chosen.length >= band.maxLegs) break;
      const currentOdds = chosen.reduce((acc, c) => acc * c.sel.decimalOdds, 1);
      // If we are already comfortably inside both tolerance bands and at or past targetOdds, stop cleanly
      if (
        chosen.length >= band.minLegs &&
        currentOdds >= band.minOdds &&
        currentOdds <= band.maxOdds &&
        currentOdds >= band.targetOdds * 0.94
      ) {
        break;
      }

      let bestPick: { match: NormalizedMatch; sel: OddsSelection; style: RemixMarketStyle; score: number } | null = null;
      for (const cand of matchCandidates) {
        if (usedMatchIds.has(cand.match.id)) continue;
        const stylePick = cand.picks.find((p) => p.style === slotStyle);
        if (!stylePick) continue;
        const nextOdds = currentOdds * stylePick.sel.decimalOdds;
        if (chosen.length >= band.minLegs && nextOdds > band.maxOdds) continue;

        const inBandBonus =
          remixPattern.oddsBandMin && remixPattern.oddsBandMax &&
          stylePick.sel.decimalOdds >= remixPattern.oddsBandMin * 0.9 &&
          stylePick.sel.decimalOdds <= remixPattern.oddsBandMax * 1.1
            ? 2.5
            : 0;
        const score = stylePick.sel.estimatedProb + inBandBonus;
        if (!bestPick || score > bestPick.score) {
          bestPick = { match: cand.match, sel: stylePick.sel, style: stylePick.style, score };
        }
      }
      if (bestPick) {
        usedMatchIds.add(bestPick.match.id);
        chosen.push({ match: bestPick.match, sel: bestPick.sel, style: bestPick.style });
      }
    }

    // Pass 2: fill remaining slots inside approximate leg/odds tolerance bands using ONLY allowedStylesSet & >= 72% confidence
    while (chosen.length < band.maxLegs) {
      const currentOdds = chosen.reduce((acc, c) => acc * c.sel.decimalOdds, 1);
      const inLegBand = chosen.length >= band.minLegs;
      const inOddsBand = currentOdds >= band.minOdds && currentOdds <= band.maxOdds;
      const currentLogDist = Math.abs(Math.log(Math.max(1.01, currentOdds)) - targetLogOdds);

      // Already satisfied both ±15% leg band and ±18% odds band — stop if close to target odds
      if (inLegBand && inOddsBand && currentOdds >= band.targetOdds * 0.92) {
        break;
      }
      // Reached reference leg count and odds are already inside or above tolerance band — stop cleanly
      if (chosen.length >= requestedLegs && currentOdds >= band.minOdds) {
        break;
      }

      const remainingToTarget = Math.max(1, requestedLegs - chosen.length);
      const desiredLegOdds =
        currentOdds < band.targetOdds
          ? Math.pow(band.targetOdds / Math.max(1, currentOdds), 1 / remainingToTarget)
          : 1.12;

      let bestNext: { match: NormalizedMatch; sel: OddsSelection; style: RemixMarketStyle; score: number } | null = null;
      for (const cand of matchCandidates) {
        if (usedMatchIds.has(cand.match.id)) continue;
        for (const pick of cand.picks) {
          const nextOdds = currentOdds * pick.sel.decimalOdds;
          const nextLogDist = Math.abs(Math.log(Math.max(1.01, nextOdds)) - targetLogOdds);

          // Once inside the leg band, never overshoot the max odds tolerance or move further from target odds
          if (inLegBand) {
            if (nextOdds > band.maxOdds) continue;
            if (inOddsBand && nextLogDist >= currentLogDist - 0.01) continue;
            if (!inOddsBand && currentOdds < band.minOdds && nextOdds <= currentOdds) continue;
          }

          const oddsDist = Math.abs(Math.log(pick.sel.decimalOdds) - Math.log(Math.max(1.05, desiredLegOdds)));
          const proximityBonus = nextLogDist < currentLogDist ? 2.0 : 0;
          const score = pick.sel.estimatedProb + proximityBonus - oddsDist * 3.0;
          if (!bestNext || score > bestNext.score) {
            bestNext = { match: cand.match, sel: pick.sel, style: pick.style, score };
          }
        }
      }
      if (!bestNext) break;
      usedMatchIds.add(bestNext.match.id);
      chosen.push({ match: bestNext.match, sel: bestNext.sel, style: bestNext.style });
    }

    const shortfallToMin = Math.max(0, band.minLegs - chosen.length);
    const actualCombinedOdds = chosen.length > 0 ? round2(chosen.reduce((a, c) => a * c.sel.decimalOdds, 1)) : 1;
    const probProduct = chosen.length > 0 ? chosen.reduce((a, c) => a * (c.sel.estimatedProb / 100), 1) : 0;
    const avgProb = chosen.length > 0 ? round1(chosen.reduce((a, c) => a + c.sel.estimatedProb, 0) / chosen.length) : 0;
    const minProb = chosen.length > 0 ? round1(Math.min(...chosen.map((c) => c.sel.estimatedProb))) : 0;
    const allowedLabels = Array.from(allowedStylesSet).map(formatRemixMarketStyleLabel).join(', ');
    const legsWithinBand = chosen.length >= band.minLegs && chosen.length <= band.maxLegs;
    const oddsWithinBand = actualCombinedOdds >= band.minOdds && actualCombinedOdds <= band.maxOdds;
    const withinTolerance = chosen.length > 0 && legsWithinBand && oddsWithinBand;
    const comparisonSummary =
      chosen.length > 0
        ? formatRemixComparisonSummary(actualCombinedOdds, chosen.length, band.targetOdds, requestedLegs)
        : null;

    let remixNote: string | null = null;
    if (chosen.length === 0) {
      remixNote = `No different ${getScopeNotePhrase(scheduleScope)}fixtures met ${remixConfidenceFloor}%+ confidence in your locked markets (${allowedLabels}). Try widening selected dates or competitions — no weak filler legs were added.`;
    } else if (!legsWithinBand) {
      const exactUnfilled = Math.max(0, requestedLegs - chosen.length);
      remixNote = `${comparisonSummary}. Only ${chosen.length} qualifying fixtures met ${remixConfidenceFloor}%+ confidence in your locked markets (${allowedLabels}); accepted band is ${band.minLegs}–${band.maxLegs} legs, leaving ${exactUnfilled} slot${exactUnfilled === 1 ? '' : 's'} unfilled rather than adding 50%–60% filler picks.`;
    } else if (!oddsWithinBand) {
      remixNote = `${comparisonSummary}. Leg count landed inside the ~${band.minLegs}–${band.maxLegs} leg band at ${remixConfidenceFloor}%+ confidence (${allowedLabels}), while combined odds fell outside the ~${band.minOdds}x–${band.maxOdds}x target band.`;
    }

    return {
      ticketId: `RMX-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      ticketMode: 'remix',
      modeLabel,
      generatedAt: new Date().toISOString(),
      targetOdds: band.targetOdds,
      actualCombinedOdds,
      estimatedTicketSuccessPct: round1(probProduct * 100),
      averageLegSuccessPct: avgProb,
      minLegSuccessPct: minProb,
      minSuccessRate: remixConfidenceFloor,
      targetSuccessRate: remixConfidenceFloor,
      scheduleScope,
      legCount: chosen.length,
      targetAchieved: withinTolerance,
      successRateAchieved: chosen.length > 0 && minProb >= remixConfidenceFloor,
      suggestedLowerRate: null,
      canSwitchToAllGames,
      canLoosenCompetition,
      canLowerTargetOdds: chosen.length > 0 && band.targetOdds > actualCombinedOdds * 1.18,
      availableMatchesCount: pool.length,
      qualifyingMatchesCount: matchCandidates.length,
      note: remixNote,
      mirroredMarketStyles: Array.from(allowedStylesSet),
      remixRequestedLegs: requestedLegs,
      remixShortfall: shortfallToMin,
      remixLegMin: band.minLegs,
      remixLegMax: band.maxLegs,
      remixOddsMin: band.minOdds,
      remixOddsMax: band.maxOdds,
      remixReferenceOdds: band.targetOdds,
      remixWithinTolerance: withinTolerance,
      remixMinConfidencePct: remixConfidenceFloor,
      remixSource: remixPattern.source,
      legs: chosen.map(({ match, sel, style }) => ({
        selectionId: sel.id,
        matchId: match.id,
        competitionId: match.competitionId,
        competition: match.competition,
        date: match.date,
        kickoff: match.kickoff,
        timezone: match.timezone,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeLogo: match.homeLogo,
        awayLogo: match.awayLogo,
        status: match.status,
        minute: match.minute,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        market: sel.market,
        marketLabel: sel.marketLabel,
        predictionLabel: sel.selectionLabel,
        shortPick: sel.shortPick,
        decimalOdds: sel.decimalOdds,
        probabilityPct: sel.estimatedProb,
        provider: sel.provider,
        isLiveOdds: sel.isLiveOdds,
        whyProbability: appendRemixPatternExplanation(
          sel.whyProbability,
          style,
          sel.estimatedProb,
          sel.decimalOdds,
          remixConfidenceFloor
        ),
        mirroredMarketStyle: style,
        mirroredMarketLabel: formatRemixMarketStyleLabel(style),
      })),
    };
  }

  const favorSafeMarkets = isMaxSuccessMode || targetSuccessRate >= 70;
  const safeMarketRank = (m: OddsMarketCategory): number => {
    if (m === 'DOUBLE_CHANCE') return 0;
    if (m === 'EARLY_PAYOUT') return 1;
    if (m === 'DRAW_NO_BET') return 2;
    if (m === 'OVER_UNDER') return 3;
    if (m === 'COMBO') return 4;
    if (m === 'HANDICAP') return 5;
    if (m === 'GG_NG') return 6;
    if (m === 'CORNERS') return 7;
    return 8;
  };

  type CandidateGroup = {
    match: NormalizedMatch;
    picks: OddsSelection[];
  };

  const candidates: CandidateGroup[] = [];
  const targetLog = Math.log(targetOdds);
  let maxAvailableLegProbInPool = 0;

  for (const { match, selections } of pool) {
    const standaloneSelections = selections.filter((s) => !isCombinedOutcomeSelection(s, match));
    for (const s of standaloneSelections) {
      if (!excludedSelections.has(s.id) && s.decimalOdds >= 1.03 && s.estimatedProb > maxAvailableLegProbInPool) {
        maxAvailableLegProbInPool = s.estimatedProb;
      }
    }

    // In auto-surest mode, consider all valid standalone selections ranked from highest probability downward.
    const filtered = standaloneSelections.filter(
      (s) =>
        !excludedSelections.has(s.id) &&
        s.decimalOdds >= 1.03 &&
        (isMaxSuccessMode ? true : s.estimatedProb >= targetSuccessRate)
    );

    if (filtered.length === 0) continue;

    if (isMaxSuccessMode) {
      filtered.sort((a, b) => {
        const probDiff = b.estimatedProb - a.estimatedProb;
        if (Math.abs(probDiff) > 0.4) return probDiff;
        const rankDiff = safeMarketRank(a.market) - safeMarketRank(b.market);
        if (rankDiff !== 0) return rankDiff;
        return b.decimalOdds - a.decimalOdds;
      });
    } else if (ticketMode === 'per-leg') {
      filtered.sort((a, b) => {
        const probDiff = b.estimatedProb - a.estimatedProb;
        if (Math.abs(probDiff) > 2.5) return probDiff;
        return Math.abs(Math.log(a.decimalOdds) - 0.35) - Math.abs(Math.log(b.decimalOdds) - 0.35);
      });
    } else if (favorSafeMarkets) {
      filtered.sort((a, b) => {
        const probDiff = b.estimatedProb - a.estimatedProb;
        if (Math.abs(probDiff) > 3.5) return probDiff;
        const rankDiff = safeMarketRank(a.market) - safeMarketRank(b.market);
        if (rankDiff !== 0) return rankDiff;
        return a.decimalOdds - b.decimalOdds;
      });
    } else {
      filtered.sort((a, b) => {
        const aIdeal = Math.abs(Math.log(a.decimalOdds) - targetLog / 2);
        const bIdeal = Math.abs(Math.log(b.decimalOdds) - targetLog / 2);
        return aIdeal - bIdeal || b.estimatedProb - a.estimatedProb;
      });
    }

    // Pick diverse market families per match so beam search can naturally vary SportyBet markets
    const diversePicks: OddsSelection[] = [];
    const seenMarketLabels = new Set<string>();
    for (const sel of filtered) {
      if (!seenMarketLabels.has(sel.marketLabel)) {
        seenMarketLabels.add(sel.marketLabel);
        diversePicks.push(sel);
        if (diversePicks.length >= 6) break;
      }
    }
    if (diversePicks.length < 6) {
      for (const sel of filtered) {
        if (!diversePicks.some((d) => d.id === sel.id)) {
          diversePicks.push(sel);
          if (diversePicks.length >= 6) break;
        }
      }
    }

    candidates.push({
      match,
      picks: diversePicks,
    });
  }

  // Deterministic rotation when Regenerate New Ticket is clicked (zero Math.random())
  candidates.sort((a, b) => {
    if (favorSafeMarkets) {
      return (b.picks[0]?.estimatedProb || 0) - (a.picks[0]?.estimatedProb || 0);
    }
    if (a.match.date !== b.match.date) return a.match.date.localeCompare(b.match.date);
    return a.match.kickoff.localeCompare(b.match.kickoff);
  });

  if (variationSeed > 0 && candidates.length > 2) {
    const offset = variationSeed % Math.min(candidates.length, 10);
    const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
    candidates.splice(0, candidates.length, ...rotated);
  }

  const maxLegs =
    ticketMode === 'per-leg'
      ? targetOdds >= 12
        ? 18
        : 14
      : isMaxSuccessMode
        ? targetOdds >= 12
          ? 18
          : 14
        : favorSafeMarkets
          ? 16
          : 6;

  if (candidates.length === 0) {
    const fallbackRate = isMaxSuccessMode
      ? null
      : maxAvailableLegProbInPool >= 40
        ? Math.max(40, Math.min(targetSuccessRate - 10, Math.floor(maxAvailableLegProbInPool / 5) * 5))
        : Math.max(40, targetSuccessRate - 15);
    return {
      ticketId: `TKT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      ticketMode,
      modeLabel,
      generatedAt: new Date().toISOString(),
      targetOdds: round2(targetOdds),
      actualCombinedOdds: 1,
      estimatedTicketSuccessPct: 0,
      averageLegSuccessPct: 0,
      minLegSuccessPct: 0,
      minSuccessRate,
      targetSuccessRate,
      scheduleScope,
      legCount: 0,
      targetAchieved: false,
      successRateAchieved: false,
      suggestedLowerRate: !isMaxSuccessMode && pool.length > 0 && fallbackRate !== null && fallbackRate < targetSuccessRate ? fallbackRate : null,
      canSwitchToAllGames,
      canLoosenCompetition,
      canLowerTargetOdds: false,
      availableMatchesCount: pool.length,
      qualifyingMatchesCount: 0,
      note:
        pool.length === 0
          ? `No ${getScopeNotePhrase(scheduleScope)}fixtures currently have live odds available${compFilter ? (compFilter.length === 1 ? ' in this competition' : ' in the selected competitions') : ''}.`
          : isMaxSuccessMode
            ? `No qualifying selections matched your current filters${getScopeForPhrase(scheduleScope)}. Switch to Upcoming Games or widen your competitions.`
            : `No fixtures matched your ${targetSuccessRate}%+ ${modeLabel} filter${getScopeForPhrase(scheduleScope)}. Lower the target rate to ${fallbackRate}% or widen your game filter below.`,
      legs: [],
    };
  }

  interface BeamState {
    legs: { match: NormalizedMatch; sel: OddsSelection }[];
    sigKey: string;
    totalOdds: number;
    logOdds: number;
    probProduct: number;
    probSum: number;
    score: number;
    remScore: number;
  }

  const scoreState = (legs: { match: NormalizedMatch; sel: OddsSelection }[], logOdds: number, probProduct: number, probSum: number): number => {
    const err = Math.abs(logOdds - targetLog);
    const avgProb = legs.length > 0 ? probSum / legs.length : 0;
    const combinedPct = probProduct * 100;

    if (isMaxSuccessMode) {
      // Maximize overall combined probability while reaching/staying closest to target odds
      const targetReachedPenalty = logOdds < targetLog - 0.16 ? (targetLog - logOdds) * 1.15 : 0;
      const overshootPenalty = logOdds > targetLog + 0.18 ? (logOdds - targetLog) * 0.95 : 0;
      const marketCounts = new Map<string, number>();
      for (let i = 0; i < legs.length; i++) {
        const lbl = legs[i].sel.marketLabel;
        marketCounts.set(lbl, (marketCounts.get(lbl) || 0) + 1);
      }
      let repeatPenalty = 0;
      for (const count of marketCounts.values()) {
        if (count > 1) repeatPenalty += (count - 1) * 0.015;
      }
      return err * 0.85 + targetReachedPenalty + overshootPenalty + repeatPenalty - probProduct * 1.45 - avgProb * 0.006;
    }

    const multiLegBonus = favorSafeMarkets && targetOdds >= 1.6 && legs.length === 1 ? 0.35 : 0;
    const fewLegsPenalty = !favorSafeMarkets && legs.length > 4 ? 0.06 * (legs.length - 4) : 0;
    const successDiff = Math.abs(combinedPct - targetSuccessRate) / 100;
    const shortfall = Math.max(0, targetSuccessRate - combinedPct) / 100;
    const successWeight = ticketMode === 'per-leg' ? 0.12 : targetSuccessRate >= 75 ? 1.15 : 0.75;
    const shortfallWeight = ticketMode === 'per-leg' ? 0.08 : targetSuccessRate >= 75 ? 1.35 : 0.95;
    const probProductReward = combinedPct * (favorSafeMarkets ? 0.0025 : 0.001);

    // Encourage SportyBet market variety across ticket legs
    const marketCounts = new Map<string, number>();
    for (let i = 0; i < legs.length; i++) {
      const lbl = legs[i].sel.marketLabel;
      marketCounts.set(lbl, (marketCounts.get(lbl) || 0) + 1);
    }
    let repeatMarketPenalty = 0;
    for (const count of marketCounts.values()) {
      if (count > 1) repeatMarketPenalty += (count - 1) * 0.045;
    }

    return (
      err +
      multiLegBonus +
      fewLegsPenalty +
      repeatMarketPenalty +
      successDiff * successWeight +
      shortfall * shortfallWeight -
      avgProb * (favorSafeMarkets ? 0.0045 : 0.002) -
      probProductReward
    );
  };

  let beam: BeamState[] = [
    {
      legs: [],
      sigKey: '',
      totalOdds: 1,
      logOdds: 0,
      probProduct: 1,
      probSum: 0,
      score: Infinity,
      remScore: 0,
    },
  ];
  let best: BeamState | null = null;

  // For auto-surest mode, seed best with a fast greedy pick from highest probability downward
  if (isMaxSuccessMode && candidates.length > 0) {
    const greedyLegs: { match: NormalizedMatch; sel: OddsSelection }[] = [];
    let gOdds = 1;
    let gLog = 0;
    let gProb = 1;
    let gProbSum = 0;
    for (let ci = 0; ci < candidates.length && greedyLegs.length < maxLegs; ci++) {
      const cg = candidates[ci];
      const topPick = cg.picks[0];
      if (!topPick) continue;
      if (greedyLegs.length > 0 && gOdds >= targetOdds * 0.92 && gOdds * topPick.decimalOdds > targetOdds * 1.25) {
        continue;
      }
      greedyLegs.push({ match: cg.match, sel: topPick });
      gOdds *= topPick.decimalOdds;
      gLog += Math.log(topPick.decimalOdds);
      gProb *= topPick.estimatedProb / 100;
      gProbSum += topPick.estimatedProb;
      if (gOdds >= targetOdds) break;
    }
    if (greedyLegs.length > 0) {
      best = {
        legs: greedyLegs,
        sigKey: '',
        totalOdds: gOdds,
        logOdds: gLog,
        probProduct: gProb,
        probSum: gProbSum,
        score: scoreState(greedyLegs, gLog, gProb, gProbSum),
        remScore: 0,
      };
    }
  }

  // Bounded search settings so scanning 65+ leagues for high target odds (e.g. 25x+)
  // finishes quickly with low memory usage on free-tier servers.
  const searchPool = candidates.slice(0, targetOdds >= 12 ? 90 : 120);
  const maxPicksPerMatchInBeam = searchPool.length > 60 ? 3 : searchPool.length > 35 ? 4 : 6;
  const beamWidth = targetOdds >= 12 ? 40 : 60;
  const MAX_TOTAL_ITERATIONS = 45_000;
  const MAX_SEARCH_MS = 2500;
  const searchStartMs = Date.now();
  let totalIterations = 0;
  let searchStoppedEarly = false;

  for (let step = 0; step < maxLegs && !searchStoppedEarly; step++) {
    if (Date.now() - searchStartMs > MAX_SEARCH_MS) break;
    const nextBeam: BeamState[] = [];
    const seen = new Set<string>();

    for (let bi = 0; bi < beam.length && !searchStoppedEarly; bi++) {
      const st = beam[bi];
      if (st.totalOdds >= targetOdds * 1.12 && st.legs.length >= 1) continue;
      if ((bi & 7) === 0 && Date.now() - searchStartMs > MAX_SEARCH_MS) {
        searchStoppedEarly = true;
        break;
      }

      for (let ci = 0; ci < searchPool.length && !searchStoppedEarly; ci++) {
        const cg = searchPool[ci];
        let matchUsed = false;
        for (let li = 0; li < st.legs.length; li++) {
          if (st.legs[li].match.id === cg.match.id) {
            matchUsed = true;
            break;
          }
        }
        if (matchUsed) continue;

        const pickLimit = Math.min(cg.picks.length, maxPicksPerMatchInBeam);
        for (let pi = 0; pi < pickLimit; pi++) {
          totalIterations += 1;
          if (totalIterations > MAX_TOTAL_ITERATIONS) {
            searchStoppedEarly = true;
            break;
          }

          const sel = cg.picks[pi];
          const newTotal = st.totalOdds * sel.decimalOdds;
          if (st.legs.length > 0 && newTotal > targetOdds * 1.4 && st.totalOdds >= targetOdds * 0.72) {
            continue;
          }

          const nextLegs = [...st.legs, { match: cg.match, sel }];
          const newLogOdds = st.logOdds + Math.log(sel.decimalOdds);
          const newProbProduct = st.probProduct * (sel.estimatedProb / 100);
          const newProbSum = st.probSum + sel.estimatedProb;

          // Score candidate once and keep only the single best ticket seen so far
          const candidateScore = scoreState(nextLegs, newLogOdds, newProbProduct, newProbSum);
          if (!best || candidateScore < best.score) {
            best = {
              legs: nextLegs,
              sigKey: '',
              totalOdds: newTotal,
              logOdds: newLogOdds,
              probProduct: newProbProduct,
              probSum: newProbSum,
              score: candidateScore,
              remScore: 0,
            };
          }

          if (newTotal < targetOdds * 1.12) {
            // Build order-independent deduplication signature only for states entering nextBeam
            const sig = nextLegs
              .map((l) => l.sel.id)
              .sort()
              .join('|');
            if (seen.has(sig)) continue;
            seen.add(sig);

            const combinedPct = newProbProduct * 100;
            const remScore =
              Math.abs(targetLog - newLogOdds) +
              (Math.max(0, targetSuccessRate - combinedPct) / 100) * 0.8 -
              (newProbSum / nextLegs.length) * 0.004;

            nextBeam.push({
              legs: nextLegs,
              sigKey: sig,
              totalOdds: newTotal,
              logOdds: newLogOdds,
              probProduct: newProbProduct,
              probSum: newProbSum,
              score: candidateScore,
              remScore,
            });
          }
        }
      }
    }

    if (nextBeam.length === 0) break;
    nextBeam.sort((a, b) => a.remScore - b.remScore);
    beam = nextBeam.slice(0, beamWidth);
  }

  if (!best || best.legs.length === 0) {
    const lowerSuggestion = Math.max(40, targetSuccessRate - 15);
    return {
      ticketId: `TKT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      ticketMode,
      modeLabel,
      generatedAt: new Date().toISOString(),
      targetOdds: round2(targetOdds),
      actualCombinedOdds: 1,
      estimatedTicketSuccessPct: 0,
      averageLegSuccessPct: 0,
      minLegSuccessPct: 0,
      minSuccessRate,
      targetSuccessRate,
      scheduleScope,
      legCount: 0,
      targetAchieved: false,
      successRateAchieved: false,
      suggestedLowerRate: lowerSuggestion < targetSuccessRate ? lowerSuggestion : null,
      canSwitchToAllGames,
      canLoosenCompetition,
      canLowerTargetOdds: false,
      availableMatchesCount: pool.length,
      qualifyingMatchesCount: candidates.length,
      note: 'No valid ticket combination matched these constraints. Lower the Target Estimated Success Rate or loosen your schedule filter.',
      legs: [],
    };
  }

  const actualCombinedOdds = round2(best.totalOdds);
  const estimatedTicketSuccessPct = round1(best.probProduct * 100);
  const averageLegSuccessPct = round1(best.probSum / best.legs.length);
  const minLegSuccessPct =
    best.legs.length > 0 ? round1(Math.min(...best.legs.map((l) => l.sel.estimatedProb))) : 0;
  const targetAchieved = Math.abs(actualCombinedOdds - targetOdds) / targetOdds <= 0.18;
  const successRateAchieved = isMaxSuccessMode
    ? true
    : ticketMode === 'per-leg'
      ? minLegSuccessPct >= targetSuccessRate - 0.1
      : estimatedTicketSuccessPct >= targetSuccessRate - 12 ||
        Math.abs(estimatedTicketSuccessPct - targetSuccessRate) <= 12;

  let suggestedLowerRate: number | null = null;
  if (!isMaxSuccessMode) {
    if (!successRateAchieved) {
      const aligned = Math.max(40, Math.floor(estimatedTicketSuccessPct / 5) * 5);
      suggestedLowerRate = aligned < targetSuccessRate ? aligned : Math.max(40, targetSuccessRate - 15);
    } else if (!targetAchieved && actualCombinedOdds < targetOdds && targetSuccessRate > 50) {
      suggestedLowerRate = Math.max(50, targetSuccessRate - 15);
    }
  }

  const canLowerTargetOdds = !isMaxSuccessMode && !successRateAchieved && targetSuccessRate >= 70 && targetOdds > 1.8;

  let note: string | null = null;
  if (isMaxSuccessMode && !targetAchieved) {
    if (actualCombinedOdds < targetOdds) {
      note = `Picked the surest available outcomes${getScopeForPhrase(scheduleScope)}, reaching ${actualCombinedOdds.toFixed(2)}x odds (${estimatedTicketSuccessPct}% est. combined). Widen selected dates or lower target odds to match closely.`;
    } else {
      note = `Closest surest ticket to ${targetOdds.toFixed(2)}x is ${actualCombinedOdds.toFixed(2)}x across ${best.legs.length} ${best.legs.length === 1 ? 'leg' : 'legs'}.`;
    }
  } else if (!successRateAchieved && !targetAchieved) {
    note = `Qualifying picks reached ${actualCombinedOdds.toFixed(2)}x odds (${estimatedTicketSuccessPct}% est. combined success vs ${targetSuccessRate}% target). Lower the target rate or adjust target odds/scope below.`;
  } else if (!successRateAchieved) {
    note = `Combined odds of ${actualCombinedOdds.toFixed(2)}x across ${best.legs.length} ${best.legs.length === 1 ? 'leg' : 'legs'} yield ~${estimatedTicketSuccessPct}% estimated combined success vs your ${targetSuccessRate}% target. Lower Target Success Rate or reduce Target Odds to stay closer to ${targetSuccessRate}%.`;
  } else if (!targetAchieved) {
    if (actualCombinedOdds < targetOdds) {
      if (best.legs.length < candidates.length) {
        note = `To preserve ${estimatedTicketSuccessPct}% estimated combined success across ${best.legs.length} ${best.legs.length === 1 ? 'leg' : 'legs'}, total odds stopped at ${actualCombinedOdds.toFixed(2)}x instead of ${targetOdds.toFixed(2)}x. Lower the Target Success Rate or Switch to All Upcoming Games to stack more legs.`;
      } else {
        note = `All ${candidates.length} qualifying ${getScopeNotePhrase(scheduleScope)}games at ${targetSuccessRate}%+ combined to ${actualCombinedOdds.toFixed(2)}x odds. Switch to All Upcoming Games or lower the Target Success Rate to reach ${targetOdds.toFixed(2)}x.`;
      }
    } else {
      note = `Closest ticket match from live odds is ${actualCombinedOdds.toFixed(2)}x across ${best.legs.length} ${best.legs.length === 1 ? 'leg' : 'legs'}.`;
    }
  }

  return {
    ticketId: `TKT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
    ticketMode,
    modeLabel,
    generatedAt: new Date().toISOString(),
    targetOdds: round2(targetOdds),
    actualCombinedOdds,
    estimatedTicketSuccessPct,
    averageLegSuccessPct,
    minLegSuccessPct,
    minSuccessRate,
    targetSuccessRate,
    scheduleScope,
    legCount: best.legs.length,
    targetAchieved,
    successRateAchieved,
    suggestedLowerRate,
    canSwitchToAllGames,
    canLoosenCompetition,
    canLowerTargetOdds,
    availableMatchesCount: pool.length,
    qualifyingMatchesCount: candidates.length,
    note,
    legs: best.legs.map(({ match, sel }) => ({
      selectionId: sel.id,
      matchId: match.id,
      competitionId: match.competitionId,
      competition: match.competition,
      date: match.date,
      kickoff: match.kickoff,
      timezone: match.timezone,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      homeLogo: match.homeLogo,
      awayLogo: match.awayLogo,
      status: match.status,
      minute: match.minute,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      market: sel.market,
      marketLabel: sel.marketLabel,
      predictionLabel: sel.selectionLabel,
      shortPick: sel.shortPick,
      decimalOdds: sel.decimalOdds,
      probabilityPct: sel.estimatedProb,
      provider: sel.provider,
      isLiveOdds: sel.isLiveOdds,
      whyProbability: sel.whyProbability,
    })),
  };
}

export interface CorrectScoreOption {
  score: string;
  rawScore: string;
  homeGoals: number;
  awayGoals: number;
  probabilityPct: number;
  estimatedOdds: number;
}

export interface CorrectScorePredictionResult {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionId: string;
  competition: string;
  date: string;
  kickoff: string;
  timezone: string;
  status: MatchStatus;
  minute: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeLogo: string | null;
  awayLogo: string | null;
  mostLikely: CorrectScoreOption;
  alternatives: CorrectScoreOption[];
  expectedGoals: {
    home: number;
    away: number;
    total: number;
  };
  scoringOutlook: string;
  probabilities: {
    homeWin: number;
    draw: number;
    awayWin: number;
    bttsYes: number;
    over15: number;
    over25: number;
  };
  keyAbsences: {
    impacted: boolean;
    summaryNote: string | null;
    home: KeyPlayerAbsence[];
    away: KeyPlayerAbsence[];
  };
  oddsLabel: string;
  whyThisScore: string[];
  generatedAt: string;
}

export function buildCorrectScorePrediction(
  match: NormalizedMatch,
  report: FullMatchAnalysisReport
): CorrectScorePredictionResult {
  const expHome = round2(clamp(report.goalsAnalysis?.expectedHomeGoals ?? 1.25, 0.25, 4.5));
  const expAway = round2(clamp(report.goalsAnalysis?.expectedAwayGoals ?? 1.05, 0.2, 4.5));
  const expTotal = round2(expHome + expAway);

  const rawTop = Array.isArray(report.probabilities?.topScorelines)
    ? report.probabilities.topScorelines
    : [];

  // Recompute a full 0..6 x 0..6 Poisson grid so we always have 4+ distinct ranked exact scorelines
  const grid: { h: number; a: number; prob: number }[] = [];
  for (let h = 0; h <= 6; h++) {
    const ph = poissonPmf(h, expHome);
    for (let a = 0; a <= 6; a++) {
      grid.push({ h, a, prob: ph * poissonPmf(a, expAway) * 100 });
    }
  }
  grid.sort((x, y) => y.prob - x.prob);

  const toOption = (h: number, a: number, probPct: number): CorrectScoreOption => {
    const safePct = round1(clamp(probPct, 0.5, 65));
    return {
      score: `${h}–${a}`,
      rawScore: `${h}-${a}`,
      homeGoals: h,
      awayGoals: a,
      probabilityPct: safePct,
      estimatedOdds: round2(100 / safePct),
    };
  };

  const options: CorrectScoreOption[] = [];
  const seenScores = new Set<string>();
  for (const item of rawTop) {
    const parts = String(item.score || '').split('-').map((n) => Number(n));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const key = `${parts[0]}-${parts[1]}`;
      if (!seenScores.has(key)) {
        seenScores.add(key);
        options.push(toOption(parts[0], parts[1], Number(item.probability) || 0));
      }
    }
  }
  for (const cell of grid) {
    if (options.length >= 4) break;
    const key = `${cell.h}-${cell.a}`;
    if (!seenScores.has(key)) {
      seenScores.add(key);
      options.push(toOption(cell.h, cell.a, cell.prob));
    }
  }

  options.sort((a, b) => b.probabilityPct - a.probabilityPct);
  const mostLikely = options[0] || toOption(1, 1, 12.0);
  const alternatives = options.slice(1, 4);

  const diff = expHome - expAway;
  let scoringOutlook: string;
  if (expTotal >= 3.0) {
    scoringOutlook =
      diff >= 0.45
        ? `Open, high-scoring game favoring ${match.homeTeam} (${expTotal.toFixed(1)} total xG).`
        : diff <= -0.45
          ? `Open, high-scoring game favoring ${match.awayTeam} (${expTotal.toFixed(1)} total xG).`
          : `Lively, end-to-end game expected (${expTotal.toFixed(1)} total xG).`;
  } else if (expTotal <= 2.15) {
    scoringOutlook = `Tight, low-scoring battle expected (${expTotal.toFixed(1)} total xG).`;
  } else if (diff >= 0.4) {
    scoringOutlook = `Slight edge for ${match.homeTeam} to control the game (${expHome.toFixed(2)}–${expAway.toFixed(2)} xG).`;
  } else if (diff <= -0.4) {
    scoringOutlook = `Slight edge for ${match.awayTeam} away from home (${expHome.toFixed(2)}–${expAway.toFixed(2)} xG).`;
  } else {
    scoringOutlook = `Closely matched contest (${expHome.toFixed(2)}–${expAway.toFixed(2)} xG).`;
  }

  const keyAbsences = {
    impacted: Boolean(report.keyPlayerAbsences?.impacted),
    summaryNote: report.keyPlayerAbsences?.summaryNote || null,
    home: report.keyPlayerAbsences?.home || [],
    away: report.keyPlayerAbsences?.away || [],
  };

  // Plain-English "Why This Score?" summary (strictly max 6 concise lines)
  const whyLines: string[] = [];
  whyLines.push(
    `Top pick: ${mostLikely.score} carries a ${mostLikely.probabilityPct}% chance based on projected goals (${expHome.toFixed(2)} for ${match.homeTeam}, ${expAway.toFixed(2)} for ${match.awayTeam}).`
  );
  if (alternatives.length > 0) {
    whyLines.push(
      `Close alternatives: ${alternatives.map((a) => `${a.score} (${a.probabilityPct}%)`).join(', ')}.`
    );
  }
  if (report.h2hAnalysis?.meetingsCount > 0 && report.h2hAnalysis.avgTotalGoals !== null) {
    whyLines.push(
      `Head-to-head: ${report.h2hAnalysis.meetingsCount} recent meeting${report.h2hAnalysis.meetingsCount === 1 ? '' : 's'} averaged ${report.h2hAnalysis.avgTotalGoals} goals per game.`
    );
  } else if (report.formAndSplits?.homeFormString || report.formAndSplits?.awayFormString) {
    whyLines.push(
      `Recent pace: ${match.homeTeam} is expected to score ~${expHome.toFixed(1)} goals while ${match.awayTeam} projects ~${expAway.toFixed(1)}.`
    );
  }
  if (keyAbsences.impacted && keyAbsences.summaryNote) {
    whyLines.push(`Key absence: ${keyAbsences.summaryNote}`);
  }
  whyLines.push(
    `Goal outlook: ${report.probabilities.bttsYes}% chance both teams score, and ${report.probabilities.over25}% chance of 3+ total goals.`
  );
  whyLines.push(
    `Main risk: Exact scores swing easily on one late goal, penalty, or red card.`
  );

  return {
    matchId: match.id,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    competitionId: match.competitionId,
    competition: match.competition,
    date: match.date,
    kickoff: match.kickoff,
    timezone: match.timezone,
    status: match.status,
    minute: match.minute,
    homeScore: match.homeScore,
    awayScore: match.awayScore,
    homeLogo: match.homeLogo,
    awayLogo: match.awayLogo,
    mostLikely,
    alternatives,
    expectedGoals: {
      home: expHome,
      away: expAway,
      total: expTotal,
    },
    scoringOutlook,
    probabilities: {
      homeWin: report.probabilities.homeWin,
      draw: report.probabilities.draw,
      awayWin: report.probabilities.awayWin,
      bttsYes: report.probabilities.bttsYes,
      over15: report.probabilities.over15,
      over25: report.probabilities.over25,
    },
    keyAbsences,
    oddsLabel: 'Est. fair odds',
    whyThisScore: whyLines.slice(0, 6),
    generatedAt: new Date().toISOString(),
  };
}



