// Standalone Basketball analytics, market generation, ticket builder,
// and Projected Final Score engine. Isolated from Football logic so
// existing football slips, markets, and probabilities stay untouched.

import {
  formatScheduleScopeLabel,
  isCombinedOutcomeSelection,
  matchesCompetitionFilter,
  normalizeScheduleScope,
  parseCompetitionFilter,
  resolveScheduleScopeTargetDates,
  type GameTicketLeg,
  type GameTicketResult,
  type KeyPlayerAbsence,
  type MatchStatus,
  type OddsMarketCategory,
  type OddsSelection,
  type ScheduleScope,
} from './analyticsEngine.ts';
import { getCompetitionRegion, type CompetitionRegion } from './src/utils/competitionRegions.ts';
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

export type BasketballDataProvider = 'ESPN' | 'sportapi.ai' | 'AllSportsAPI';

export interface BasketballOddsSnapshot {
  provider: string;
  updatedAt: string;
  isLive: boolean;
  spreadLine: number | null; // Home team spread (e.g. -3.5 means home favored by 3.5)
  overUnderLine: number | null;
  homeMoneyline: string | number | null;
  awayMoneyline: string | number | null;
  spreadHomeOdds?: string | number | null;
  spreadAwayOdds?: string | number | null;
  overOdds?: string | number | null;
  underOdds?: string | number | null;
}

export interface BasketballStandingStats {
  wins: number;
  losses: number;
  winPct: number;
  pointsFor: number | null;
  pointsAgainst: number | null;
}

export interface BasketballMatch {
  id: string;
  sport: 'basketball';
  competitionId: string;
  competition: string;
  region: CompetitionRegion;
  competitionLogo: string | null;
  date: string; // YYYY-MM-DD in Africa/Lagos
  kickoff: string; // HH:mm in Africa/Lagos
  timezone: string;
  isoTimestamp: string | null;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeScore: number | null;
  awayScore: number | null;
  status: MatchStatus;
  statusDetail: string | null;
  minute: string | null;
  homeRecord: string | null; // e.g. "19-10"
  awayRecord: string | null;
  homeStanding?: BasketballStandingStats | null;
  awayStanding?: BasketballStandingStats | null;
  homeRecentAvgPts?: number | null;
  awayRecentAvgPts?: number | null;
  homeRecentAvgAllowed?: number | null;
  awayRecentAvgAllowed?: number | null;
  keyPlayerAbsences?: KeyPlayerAbsence[];
  rawOdds?: BasketballOddsSnapshot | null;
  sourceProvider: BasketballDataProvider;
  lastUpdated: string;
}

export interface BasketballProjectionSummary {
  projectedHomePts: number;
  projectedAwayPts: number;
  projectedTotalPts: number;
  projectedMargin: number; // home - away
  homeWinPct: number;
  awayWinPct: number;
  usedBookmakerOdds: boolean;
  baselineTotalPts: number;
  homeCourtEdgePts: number;
  absenceImpactNote: string | null;
}

export interface BasketballAlternativeScenario {
  label: string;
  range: string;
  homePoints: number;
  awayPoints: number;
  probabilityPct: number;
  estimatedOdds: number;
}

export interface BasketballProjectedScoreResult {
  sport: 'basketball';
  projectionType: 'PROJECTED_FINAL_SCORE';
  projectionLabel: string;
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionId: string;
  competition: string;
  region: CompetitionRegion;
  date: string;
  kickoff: string;
  timezone: string;
  status: MatchStatus;
  minute: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeLogo: string | null;
  awayLogo: string | null;
  projectedHomePoints: number;
  projectedAwayPoints: number;
  projectedTotalPoints: number;
  projectedMargin: number;
  scoreDisplay: string;
  winProbabilities: {
    homeWin: number;
    awayWin: number;
  };
  impliedTotalLine: number;
  impliedSpreadLine: number;
  scoringOutlook: string;
  alternatives: BasketballAlternativeScenario[];
  keyAbsences: {
    impacted: boolean;
    summaryNote: string | null;
    home: KeyPlayerAbsence[];
    away: KeyPlayerAbsence[];
  };
  oddsLabel: string;
  sourceProvider: BasketballDataProvider;
  usedBookmakerOdds: boolean;
  whyThisProjection: string[];
  generatedAt: string;
}

export interface BasketballTicketRequest {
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

export interface BasketballTicketResult extends GameTicketResult {
  sport: 'basketball';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function normalCdf(z: number): number {
  // Abramowitz & Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

export function americanToDecimalOdds(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).trim().toUpperCase();
  if (cleaned === 'EVEN' || cleaned === 'EV') return 2.0;
  const num = Number(cleaned.replace(/[^0-9.+-]/g, ''));
  if (!Number.isFinite(num) || num === 0) return null;
  if (num >= 100) return round2(1 + num / 100);
  if (num <= -100) return round2(1 + 100 / Math.abs(num));
  // Already decimal odds (e.g. 1.85)
  if (num > 1.01 && num < 40) return round2(num);
  return null;
}

export function decimalToAmericanOdds(dec: number): string {
  const safe = clamp(dec, 1.02, 50);
  if (safe >= 2.0) return `+${Math.round((safe - 1) * 100)}`;
  return `${Math.round(-100 / (safe - 1))}`;
}

export function parseRecordWinPct(record: string | null | undefined): number | null {
  if (!record) return null;
  const m = String(record).match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!m) return null;
  const wins = Number(m[1]);
  const losses = Number(m[2]);
  const total = wins + losses;
  if (!Number.isFinite(total) || total <= 0) return null;
  // Mild shrinkage toward 0.500 so early-season 1-0 / 0-1 records stay realistic
  return (wins + 2) / (total + 4);
}

function getLeagueBaselineScoring(competitionId: string): { teamAvg: number; marginStd: number; totalStd: number } {
  const id = String(competitionId || '').toLowerCase();
  if (id.includes('nba-development') || id.includes('gleague')) {
    return { teamAvg: 114.5, marginStd: 13.0, totalStd: 18.0 };
  }
  if (id.includes('nba')) {
    return { teamAvg: 113.5, marginStd: 11.8, totalStd: 16.5 };
  }
  if (id.includes('nbl')) {
    return { teamAvg: 91.0, marginStd: 11.5, totalStd: 15.0 };
  }
  if (id.includes('euroleague') || id.includes('eurocup')) {
    return { teamAvg: 82.0, marginStd: 10.5, totalStd: 14.0 };
  }
  if (id.includes('wnba')) {
    return { teamAvg: 83.0, marginStd: 11.0, totalStd: 14.5 };
  }
  if (id.includes('womens-college')) {
    return { teamAvg: 69.0, marginStd: 12.5, totalStd: 15.0 };
  }
  if (id.includes('college-basketball') || id.includes('ncaa')) {
    return { teamAvg: 73.5, marginStd: 11.8, totalStd: 14.5 };
  }
  if (id.includes('fiba') || id.includes('olympic')) {
    return { teamAvg: 84.0, marginStd: 11.5, totalStd: 14.5 };
  }
  return { teamAvg: 88.0, marginStd: 11.5, totalStd: 15.0 };
}

function computeAbsenceAdjustments(match: BasketballMatch): {
  homePtsDelta: number;
  awayPtsDelta: number;
  note: string | null;
  homeList: KeyPlayerAbsence[];
  awayList: KeyPlayerAbsence[];
} {
  const absences = Array.isArray(match.keyPlayerAbsences) ? match.keyPlayerAbsences : [];
  const homeList = absences.filter((a) => a.teamSide === 'home');
  const awayList = absences.filter((a) => a.teamSide === 'away');
  if (absences.length === 0) {
    return { homePtsDelta: 0, awayPtsDelta: 0, note: null, homeList, awayList };
  }

  const weightFor = (a: KeyPlayerAbsence): number => {
    if (a.role === 'top_scorer' || a.role === 'captain') return 3.2;
    if (a.role === 'midfielder' || a.role === 'defender') return 1.8;
    return 1.2;
  };
  const homePenalty = clamp(homeList.reduce((acc, a) => acc + weightFor(a), 0), 0, 7.5);
  const awayPenalty = clamp(awayList.reduce((acc, a) => acc + weightFor(a), 0), 0, 7.5);

  const parts: string[] = [];
  if (homeList.length > 0) {
    const names = homeList.slice(0, 2).map((a) => a.playerName).join(', ');
    parts.push(`${match.homeTeam} missing ${names}`);
  }
  if (awayList.length > 0) {
    const names = awayList.slice(0, 2).map((a) => a.playerName).join(', ');
    parts.push(`${match.awayTeam} missing ${names}`);
  }
  return {
    homePtsDelta: -homePenalty,
    awayPtsDelta: -awayPenalty,
    note: parts.length > 0 ? `${parts.join('; ')}.` : null,
    homeList,
    awayList,
  };
}

export function computeBasketballProjection(match: BasketballMatch): BasketballProjectionSummary {
  const baseline = getLeagueBaselineScoring(match.competitionId);
  const homeCourtEdgePts = 2.8;

  // Estimate strength from standings > record > neutral 0.500
  const homeWp =
    match.homeStanding?.winPct !== undefined
      ? clamp((match.homeStanding.winPct + 0.1) / 1.2, 0.15, 0.85)
      : parseRecordWinPct(match.homeRecord) ?? 0.5;
  const awayWp =
    match.awayStanding?.winPct !== undefined
      ? clamp((match.awayStanding.winPct + 0.1) / 1.2, 0.15, 0.85)
      : parseRecordWinPct(match.awayRecord) ?? 0.5;

  const strengthMargin = (homeWp - awayWp) * 24;

  // Offense/defense blend when points-for/against or recent averages exist
  let modelHomePts = baseline.teamAvg + homeCourtEdgePts / 2 + strengthMargin / 2;
  let modelAwayPts = baseline.teamAvg - homeCourtEdgePts / 2 - strengthMargin / 2;

  const hPf = match.homeStanding?.pointsFor ?? match.homeRecentAvgPts ?? null;
  const hPa = match.homeStanding?.pointsAgainst ?? match.homeRecentAvgAllowed ?? null;
  const aPf = match.awayStanding?.pointsFor ?? match.awayRecentAvgPts ?? null;
  const aPa = match.awayStanding?.pointsAgainst ?? match.awayRecentAvgAllowed ?? null;

  if (hPf !== null && aPa !== null && hPf > 40 && aPa > 40) {
    modelHomePts = (hPf + aPa) / 2 + homeCourtEdgePts / 2;
  }
  if (aPf !== null && hPa !== null && aPf > 40 && hPa > 40) {
    modelAwayPts = (aPf + hPa) / 2 - homeCourtEdgePts / 2;
  }

  // Blend in bookmaker spread & total lines when available
  const rawOdds = match.rawOdds;
  const bookTotal =
    rawOdds?.overUnderLine && rawOdds.overUnderLine > 80 && rawOdds.overUnderLine < 320
      ? rawOdds.overUnderLine
      : null;
  const bookHomeMargin =
    rawOdds?.spreadLine !== null && rawOdds?.spreadLine !== undefined && Math.abs(rawOdds.spreadLine) < 45
      ? -rawOdds.spreadLine // spread -3.5 => home expected margin +3.5
      : null;

  let usedBookmakerOdds = false;
  let projectedHomePts = modelHomePts;
  let projectedAwayPts = modelAwayPts;

  if (bookTotal !== null && bookHomeMargin !== null) {
    usedBookmakerOdds = true;
    const bookHome = (bookTotal + bookHomeMargin) / 2;
    const bookAway = (bookTotal - bookHomeMargin) / 2;
    projectedHomePts = bookHome * 0.72 + modelHomePts * 0.28;
    projectedAwayPts = bookAway * 0.72 + modelAwayPts * 0.28;
  } else if (bookTotal !== null) {
    usedBookmakerOdds = true;
    const currentTotal = modelHomePts + modelAwayPts;
    const ratio = currentTotal > 0 ? modelHomePts / currentTotal : 0.52;
    const blendedTotal = bookTotal * 0.75 + currentTotal * 0.25;
    projectedHomePts = blendedTotal * ratio;
    projectedAwayPts = blendedTotal * (1 - ratio);
  } else if (bookHomeMargin !== null) {
    usedBookmakerOdds = true;
    const currentTotal = modelHomePts + modelAwayPts;
    const blendedMargin = bookHomeMargin * 0.72 + (modelHomePts - modelAwayPts) * 0.28;
    projectedHomePts = (currentTotal + blendedMargin) / 2;
    projectedAwayPts = (currentTotal - blendedMargin) / 2;
  }

  // Apply key-player absences
  const abs = computeAbsenceAdjustments(match);
  projectedHomePts = clamp(projectedHomePts + abs.homePtsDelta, 42, 165);
  projectedAwayPts = clamp(projectedAwayPts + abs.awayPtsDelta, 42, 165);

  const projectedMargin = round1(projectedHomePts - projectedAwayPts);
  const projectedTotalPts = round1(projectedHomePts + projectedAwayPts);

  let homeWinProb = normalCdf(projectedMargin / baseline.marginStd) * 100;
  // Blend with moneyline implied odds if provided
  const mlHomeDec = americanToDecimalOdds(rawOdds?.homeMoneyline);
  const mlAwayDec = americanToDecimalOdds(rawOdds?.awayMoneyline);
  if (mlHomeDec && mlAwayDec) {
    usedBookmakerOdds = true;
    const rawH = 1 / mlHomeDec;
    const rawA = 1 / mlAwayDec;
    const impH = (rawH / (rawH + rawA)) * 100;
    homeWinProb = impH * 0.7 + homeWinProb * 0.3;
  }

  const homeWinPct = clamp(round1(homeWinProb), 4, 96);
  const awayWinPct = round1(100 - homeWinPct);

  return {
    projectedHomePts: round1(projectedHomePts),
    projectedAwayPts: round1(projectedAwayPts),
    projectedTotalPts,
    projectedMargin,
    homeWinPct,
    awayWinPct,
    usedBookmakerOdds,
    baselineTotalPts: round1(baseline.teamAvg * 2),
    homeCourtEdgePts,
    absenceImpactNote: abs.note,
  };
}

function buildBasketballWhyProbability(
  match: BasketballMatch,
  proj: BasketballProjectionSummary,
  marketLabel: string,
  selectionLabel: string,
  probPct: number
): string {
  const lines: string[] = [];
  const favoredTeam = proj.projectedMargin >= 0 ? match.homeTeam : match.awayTeam;
  lines.push(
    `Pick rating: ${selectionLabel} (${marketLabel}) carries a ${probPct}% chance from our team-strength and scoring model.`
  );
  lines.push(
    `Projected score: ${match.homeTeam} ${Math.round(proj.projectedHomePts)} – ${Math.round(proj.projectedAwayPts)} ${match.awayTeam} (total ${proj.projectedTotalPts.toFixed(1)} pts).`
  );
  if (match.homeRecord || match.awayRecord) {
    lines.push(
      `Team records: ${match.homeTeam} (${match.homeRecord || 'N/A'}) vs ${match.awayTeam} (${match.awayRecord || 'N/A'}), leaning toward ${favoredTeam}.`
    );
  } else {
    lines.push(
      `Data basis: Derived transparently from ${proj.usedBookmakerOdds ? `${match.rawOdds?.provider || 'bookmaker'} lines + league scoring baseline` : 'league scoring baseline and home-court advantage'}.`
    );
  }
  if (proj.absenceImpactNote) {
    lines.push(`Key absence: ${proj.absenceImpactNote}`);
  }
  lines.push('Main risk: Late fouls, overtime, or hot 3-point shooting can swing basketball lines quickly.');
  return lines.slice(0, 6).join('\n');
}

export function generateBasketballSelections(match: BasketballMatch): OddsSelection[] {
  const baseline = getLeagueBaselineScoring(match.competitionId);
  const proj = computeBasketballProjection(match);
  const providerLabel = proj.usedBookmakerOdds
    ? `${match.rawOdds?.provider || match.sourceProvider} (Basketball)`
    : `${match.sourceProvider} (Est. Model)`;
  const isLive = match.status === 'LIVE';
  const margin = 1.045;

  const selections: OddsSelection[] = [];
  const push = (
    idSuffix: string,
    market: OddsMarketCategory,
    marketLabel: string,
    selectionKey: string,
    selectionLabel: string,
    shortPick: string,
    line: number | null,
    probPct: number,
    explicitDecOdds?: number | null
  ) => {
    const clampedProb = clamp(round1(probPct), 4, 96);
    const dec = explicitDecOdds
      ? clamp(round2(explicitDecOdds), 1.04, 15)
      : clamp(round2(1 / ((clampedProb / 100) * margin)), 1.04, 15);
    selections.push({
      id: `${match.id}:${idSuffix}`,
      matchId: match.id,
      market,
      marketLabel,
      selectionKey,
      selectionLabel,
      shortPick,
      line,
      americanOdds: decimalToAmericanOdds(dec),
      decimalOdds: dec,
      impliedProb: clamp(round1((1 / dec) * 100), 4, 96),
      modelProb: clampedProb,
      estimatedProb: clampedProb,
      provider: providerLabel,
      isLiveOdds: isLive,
      whyProbability: buildBasketballWhyProbability(match, proj, marketLabel, selectionLabel, clampedProb),
    });
  };

  // 1. Moneyline / Winner (standalone)
  const mlHomeDec = americanToDecimalOdds(match.rawOdds?.homeMoneyline);
  const mlAwayDec = americanToDecimalOdds(match.rawOdds?.awayMoneyline);
  push(
    'ML:HOME',
    '1X2',
    'Moneyline',
    'HOME_ML',
    `${match.homeTeam} Win (Moneyline)`,
    `${match.homeTeam} ML`,
    null,
    proj.homeWinPct,
    mlHomeDec
  );
  push(
    'ML:AWAY',
    '1X2',
    'Moneyline',
    'AWAY_ML',
    `${match.awayTeam} Win (Moneyline)`,
    `${match.awayTeam} ML`,
    null,
    proj.awayWinPct,
    mlAwayDec
  );

  // 2. Spread / Handicap (standalone half-point lines for no-push clarity)
  const rawSpread =
    match.rawOdds?.spreadLine !== null && match.rawOdds?.spreadLine !== undefined
      ? Math.round(match.rawOdds.spreadLine * 2) / 2
      : Math.round(-proj.projectedMargin) - 0.5;
  const homeSpread = rawSpread === 0 ? -0.5 : Number.isInteger(rawSpread) ? rawSpread - 0.5 : rawSpread;
  const awaySpread = -homeSpread;

  const pHomeCover = normalCdf((proj.projectedMargin + homeSpread) / baseline.marginStd) * 100;
  const homeSpDec = americanToDecimalOdds(match.rawOdds?.spreadHomeOdds);
  const awaySpDec = americanToDecimalOdds(match.rawOdds?.spreadAwayOdds);
  const fmtSp = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));

  push(
    'SP:HOME',
    'HANDICAP',
    'Spread / Handicap',
    'SPREAD_HOME',
    `${match.homeTeam} (${fmtSp(homeSpread)})`,
    `Home ${fmtSp(homeSpread)}`,
    homeSpread,
    pHomeCover,
    homeSpDec
  );
  push(
    'SP:AWAY',
    'HANDICAP',
    'Spread / Handicap',
    'SPREAD_AWAY',
    `${match.awayTeam} (${fmtSp(awaySpread)})`,
    `Away ${fmtSp(awaySpread)}`,
    awaySpread,
    100 - pHomeCover,
    awaySpDec
  );

  // Alt safer spread (+8.5 cushion for higher-confidence single legs)
  const safeHomeLine = Math.round((-proj.projectedMargin + 8.5) * 2) / 2;
  const pSafeHome = normalCdf((proj.projectedMargin + safeHomeLine) / baseline.marginStd) * 100;
  if (pSafeHome >= 72 && pSafeHome <= 94) {
    push(
      'SP:ALT_HOME',
      'HANDICAP',
      'Spread / Handicap',
      'SPREAD_ALT_HOME',
      `${match.homeTeam} (${fmtSp(safeHomeLine)})`,
      `Home ${fmtSp(safeHomeLine)}`,
      safeHomeLine,
      pSafeHome
    );
  }
  const safeAwayLine = Math.round((proj.projectedMargin + 8.5) * 2) / 2;
  const pSafeAway = normalCdf((-proj.projectedMargin + safeAwayLine) / baseline.marginStd) * 100;
  if (pSafeAway >= 72 && pSafeAway <= 94) {
    push(
      'SP:ALT_AWAY',
      'HANDICAP',
      'Spread / Handicap',
      'SPREAD_ALT_AWAY',
      `${match.awayTeam} (${fmtSp(safeAwayLine)})`,
      `Away ${fmtSp(safeAwayLine)}`,
      safeAwayLine,
      pSafeAway
    );
  }

  // 3. Totals Over / Under Points (standalone main + conservative alternate lines)
  const baseLine =
    match.rawOdds?.overUnderLine && match.rawOdds.overUnderLine > 80
      ? Math.floor(match.rawOdds.overUnderLine) + 0.5
      : Math.floor(proj.projectedTotalPts) + 0.5;
  const overDec = americanToDecimalOdds(match.rawOdds?.overOdds);
  const underDec = americanToDecimalOdds(match.rawOdds?.underOdds);
  const pOverMain = normalCdf((proj.projectedTotalPts - baseLine) / baseline.totalStd) * 100;

  push(
    `TOT:O:${baseLine}`,
    'OVER_UNDER',
    'Totals (Points)',
    `OVER_${baseLine}`,
    `Over ${baseLine} Points`,
    `O ${baseLine} pts`,
    baseLine,
    pOverMain,
    overDec
  );
  push(
    `TOT:U:${baseLine}`,
    'OVER_UNDER',
    'Totals (Points)',
    `UNDER_${baseLine}`,
    `Under ${baseLine} Points`,
    `U ${baseLine} pts`,
    baseLine,
    100 - pOverMain,
    underDec
  );

  // Conservative Over & Under alternate lines
  const lowLine = Math.max(80.5, baseLine - 10);
  const pOverLow = normalCdf((proj.projectedTotalPts - lowLine) / baseline.totalStd) * 100;
  if (pOverLow >= 68 && pOverLow <= 94) {
    push(
      `TOT:O:${lowLine}`,
      'OVER_UNDER',
      'Totals (Points)',
      `OVER_${lowLine}`,
      `Over ${lowLine} Points`,
      `O ${lowLine} pts`,
      lowLine,
      pOverLow
    );
  }

  const highLine = baseLine + 10;
  const pUnderHigh = normalCdf((highLine - proj.projectedTotalPts) / baseline.totalStd) * 100;
  if (pUnderHigh >= 68 && pUnderHigh <= 94) {
    push(
      `TOT:U:${highLine}`,
      'OVER_UNDER',
      'Totals (Points)',
      `UNDER_${highLine}`,
      `Under ${highLine} Points`,
      `U ${highLine} pts`,
      highLine,
      pUnderHigh
    );
  }

  return selections.filter((s) => !isCombinedOutcomeSelection(s, match));
}

export function buildBasketballTicket(
  poolItems: { match: BasketballMatch; selections: OddsSelection[] }[],
  lagosToday: string,
  req: BasketballTicketRequest
): BasketballTicketResult {
  const mode: 'combined' | 'per-leg' | 'auto-surest' | 'remix' =
    req.ticketMode === 'per-leg'
      ? 'per-leg'
      : req.ticketMode === 'auto-surest'
        ? 'auto-surest'
        : req.ticketMode === 'remix'
          ? 'remix'
          : 'combined';
  const isRemixMode = mode === 'remix';
  const remixPattern = isRemixMode ? sanitizeRemixPattern(req.remixPattern) : null;
  const remixConfidenceFloor = isRemixMode ? getRemixConfidenceFloor(remixPattern) : REMIX_MIN_CONFIDENCE_PCT;
  const isAutoSurest = mode === 'auto-surest';
  const isMaxSuccessMode = isAutoSurest;
  const isPerLeg = mode === 'per-leg';
  const modeLabel = isPerLeg
    ? 'Each-Leg Success'
    : isAutoSurest
      ? 'Target Odds Only (Auto-Surest)'
      : isRemixMode
        ? 'Remix Winning Slip'
        : 'Estimated Ticket Success';
  const targetOdds = clamp(
    Number(req.targetOdds) || (isRemixMode && remixPattern?.totalOdds ? remixPattern.totalOdds : 2.0),
    1.1,
    5000
  );
  const targetLog = Math.log(targetOdds);
  const targetSuccessRate = isMaxSuccessMode
    ? 0
    : isRemixMode
      ? remixConfidenceFloor
      : clamp(Number(req.targetSuccessRate ?? req.minSuccessRate) || 70, 20, 97);
  const scheduleScope = normalizeScheduleScope(req.scheduleScope, lagosToday, req.dates);
  const targetDates = resolveScheduleScopeTargetDates(scheduleScope, lagosToday, req.dates);
  const targetDateSet = targetDates ? new Set(targetDates) : null;
  const compFilter = parseCompetitionFilter(req.competition, req.competitions);
  const excludedMatches = new Set(req.excludedMatchIds || []);
  const excludedSelections = new Set(req.excludedSelectionIds || []);
  const seed = Math.max(0, Number(req.variationSeed) || 0);

  // Strictly one entry per unique game ID
  const seenIds = new Set<string>();
  const scoped = poolItems.filter(({ match }) => {
    if (match.status !== 'LIVE' && match.status !== 'UPCOMING') return false;
    if (targetDateSet && !targetDateSet.has(match.date)) return false;
    if (!matchesCompetitionFilter(match, compFilter)) return false;
    if (excludedMatches.has(match.id)) return false;
    if (seenIds.has(match.id)) return false;
    seenIds.add(match.id);
    return true;
  });

  if (isRemixMode) {
    const scopePhrase = scheduleScope === 'all' ? '' : `${formatScheduleScopeLabel(scheduleScope)} `;
    if (!remixPattern || remixPattern.allowedMarketStyles.length === 0) {
      return {
        sport: 'basketball',
        ticketId: `BBR-${Date.now().toString(36).toUpperCase().slice(-5)}`,
        ticketMode: 'remix',
        modeLabel,
        generatedAt: new Date().toISOString(),
        targetOdds: round2(targetOdds),
        actualCombinedOdds: 1,
        estimatedTicketSuccessPct: 0,
        averageLegSuccessPct: 0,
        minLegSuccessPct: 0,
        targetSuccessRate: remixConfidenceFloor,
        minSuccessRate: remixConfidenceFloor,
        scheduleScope,
        legCount: 0,
        targetAchieved: false,
        successRateAchieved: false,
        availableMatchesCount: scoped.length,
        qualifyingMatchesCount: 0,
        suggestedLowerRate: null,
        canSwitchToAllGames: scheduleScope !== 'all',
        canLoosenCompetition: Boolean(compFilter && compFilter.length > 0),
        canLowerTargetOdds: false,
        note: 'Upload a winning slip, load a booking code, or lock at least one market style to remix basketball games.',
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
    const requestedLegs = Math.max(1, Math.min(20, remixPattern.legCount || 1));
    const band = computeRemixToleranceBand(requestedLegs, targetOdds, 20);

    const matchCands: {
      match: BasketballMatch;
      picks: { sel: OddsSelection; style: RemixMarketStyle }[];
    }[] = [];

    for (const { match, selections } of scoped) {
      if (isSameFixtureAsOriginal(match.homeTeam, match.awayTeam, remixPattern.originalMatches)) continue;
      const validPicks: { sel: OddsSelection; style: RemixMarketStyle }[] = [];
      for (const sel of selections) {
        if (excludedSelections.has(sel.id)) continue;
        if (isCombinedOutcomeSelection(sel, match)) continue;
        if (sel.decimalOdds < 1.04) continue;
        if (sel.estimatedProb < remixConfidenceFloor) continue;
        const style = classifySelectionMarketStyle(sel.marketLabel, sel.selectionLabel, 'basketball');
        if (isHardBlockedRemixStyle(style) || !allowedStylesSet.has(style)) continue;
        validPicks.push({ sel, style });
      }
      if (validPicks.length === 0) continue;
      validPicks.sort((a, b) => b.sel.estimatedProb - a.sel.estimatedProb);
      matchCands.push({ match, picks: validPicks });
    }

    matchCands.sort((a, b) => (b.picks[0]?.sel.estimatedProb || 0) - (a.picks[0]?.sel.estimatedProb || 0));
    if (seed > 0 && matchCands.length > 2) {
      const shift = seed % Math.min(6, matchCands.length);
      const rotated = [...matchCands.slice(shift), ...matchCands.slice(0, shift)];
      matchCands.splice(0, matchCands.length, ...rotated);
    }

    const used = new Set<string>();
    const chosen: { match: BasketballMatch; sel: OddsSelection; style: RemixMarketStyle }[] = [];
    const targetLogOdds = Math.log(Math.max(1.05, band.targetOdds));

    for (const cand of matchCands) {
      if (chosen.length >= band.maxLegs) break;
      if (used.has(cand.match.id)) continue;
      const currentOdds = chosen.reduce((acc, c) => acc * c.sel.decimalOdds, 1);
      const inLegBand = chosen.length >= band.minLegs;
      const inOddsBand = currentOdds >= band.minOdds && currentOdds <= band.maxOdds;
      if (inLegBand && inOddsBand && currentOdds >= band.targetOdds * 0.92) break;
      if (chosen.length >= requestedLegs && currentOdds >= band.minOdds) break;

      const pick = cand.picks[0];
      const nextOdds = currentOdds * pick.sel.decimalOdds;
      if (inLegBand && nextOdds > band.maxOdds) continue;
      if (inLegBand && inOddsBand) {
        const currentLogDist = Math.abs(Math.log(Math.max(1.01, currentOdds)) - targetLogOdds);
        const nextLogDist = Math.abs(Math.log(Math.max(1.01, nextOdds)) - targetLogOdds);
        if (nextLogDist >= currentLogDist - 0.01) continue;
      }

      used.add(cand.match.id);
      chosen.push({ match: cand.match, sel: pick.sel, style: pick.style });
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

    const note =
      chosen.length === 0
        ? `No different ${scopePhrase}basketball games met ${remixConfidenceFloor}%+ confidence in your locked markets (${allowedLabels}).`
        : !legsWithinBand
          ? `${comparisonSummary}. Only ${chosen.length} qualifying basketball legs met ${remixConfidenceFloor}%+ confidence (${allowedLabels}); accepted band is ${band.minLegs}–${band.maxLegs} legs, leaving ${Math.max(0, requestedLegs - chosen.length)} slot${requestedLegs - chosen.length === 1 ? '' : 's'} unfilled.`
          : !oddsWithinBand
            ? `${comparisonSummary}. Leg count landed inside ~${band.minLegs}–${band.maxLegs} legs (${allowedLabels}), while combined odds fell outside ~${band.minOdds}x–${band.maxOdds}x.`
            : null;

    return {
      sport: 'basketball',
      ticketId: `BBR-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      ticketMode: 'remix',
      modeLabel,
      generatedAt: new Date().toISOString(),
      targetOdds: band.targetOdds,
      actualCombinedOdds,
      estimatedTicketSuccessPct: round1(probProduct * 100),
      averageLegSuccessPct: avgProb,
      minLegSuccessPct: minProb,
      targetSuccessRate: remixConfidenceFloor,
      minSuccessRate: remixConfidenceFloor,
      scheduleScope,
      legCount: chosen.length,
      targetAchieved: withinTolerance,
      successRateAchieved: chosen.length > 0 && minProb >= remixConfidenceFloor,
      availableMatchesCount: scoped.length,
      qualifyingMatchesCount: matchCands.length,
      suggestedLowerRate: null,
      canSwitchToAllGames: scheduleScope !== 'all',
      canLoosenCompetition: Boolean(compFilter && compFilter.length > 0),
      canLowerTargetOdds: chosen.length > 0 && band.targetOdds > actualCombinedOdds * 1.18,
      note,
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

  const legFloor = isMaxSuccessMode
    ? 20
    : isPerLeg
      ? targetSuccessRate
      : Math.max(35, targetSuccessRate - 15);

  const candidates: { match: BasketballMatch; picks: OddsSelection[] }[] = [];
  for (const { match, selections } of scoped) {
    const valid = selections
      .filter(
        (s) =>
          !excludedSelections.has(s.id) &&
          !isCombinedOutcomeSelection(s, match) &&
          s.estimatedProb >= legFloor &&
          s.decimalOdds >= 1.04
      )
      .sort((a, b) => b.estimatedProb - a.estimatedProb || a.decimalOdds - b.decimalOdds);
    if (valid.length > 0) {
      const start = seed > 0 && valid.length > 1 ? seed % Math.min(3, valid.length) : 0;
      const ordered = start === 0 ? valid : [...valid.slice(start), ...valid.slice(0, start)];
      candidates.push({ match, picks: ordered.slice(0, 4) });
    }
  }

  // Deterministic tie-breaking with seed rotation
  candidates.sort((a, b) => (b.picks[0]?.estimatedProb || 0) - (a.picks[0]?.estimatedProb || 0));
  if (seed > 0 && candidates.length > 2) {
    const shift = seed % Math.min(6, candidates.length);
    const rotated = [...candidates.slice(shift), ...candidates.slice(0, shift)];
    candidates.splice(0, candidates.length, ...rotated);
  }

  const scopePhrase =
    scheduleScope === 'all' ? '' : `${formatScheduleScopeLabel(scheduleScope)} `;

  const emptyResult = (note: string): BasketballTicketResult => ({
    sport: 'basketball',
    ticketId: `BB-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    ticketMode: mode,
    modeLabel,
    generatedAt: new Date().toISOString(),
    targetOdds: round2(targetOdds),
    actualCombinedOdds: 1,
    estimatedTicketSuccessPct: 0,
    averageLegSuccessPct: 0,
    minLegSuccessPct: 0,
    targetSuccessRate,
    minSuccessRate: targetSuccessRate,
    scheduleScope,
    legCount: 0,
    targetAchieved: false,
    successRateAchieved: isMaxSuccessMode,
    availableMatchesCount: scoped.length,
    qualifyingMatchesCount: candidates.length,
    suggestedLowerRate: null,
    canSwitchToAllGames: scheduleScope !== 'all',
    canLoosenCompetition: Boolean(compFilter && compFilter.length > 0),
    canLowerTargetOdds: targetOdds > 1.5,
    note,
    legs: [],
  });

  if (candidates.length === 0) {
    return emptyResult(
      scoped.length === 0
        ? `No ${scopePhrase}basketball fixtures are available for this filter yet.`
        : `Found ${scoped.length} basketball games, but none met ${targetSuccessRate}%+. Lower the rate or switch to Upcoming Games.`
    );
  }

  interface BState {
    used: Set<string>;
    legs: { match: BasketballMatch; sel: OddsSelection }[];
    odds: number;
    logOdds: number;
    prob: number;
    probSum: number;
  }

  const searchPool = candidates.slice(0, 45);
  const maxLegs = Math.min(12, Math.max(2, Math.ceil(targetLog / 0.14) + 2));
  const deadlineMs = Date.now() + 1200;
  let beam: BState[] = [{ used: new Set(), legs: [], odds: 1, logOdds: 0, prob: 1, probSum: 0 }];
  const completed: BState[] = [];

  for (let step = 0; step < maxLegs; step++) {
    if (Date.now() > deadlineMs) break;
    const next: BState[] = [];
    const seenSig = new Set<string>();
    for (const st of beam) {
      if (Date.now() > deadlineMs) break;
      if (st.odds >= targetOdds * 1.15 && st.legs.length >= 1) continue;
      for (const cg of searchPool) {
        if (st.used.has(cg.match.id)) continue;
        for (const sel of cg.picks) {
          const nextOdds = st.odds * sel.decimalOdds;
          if (st.legs.length > 0 && nextOdds > targetOdds * 1.55 && st.odds >= targetOdds * 0.72) continue;
          const nextLegs = [...st.legs, { match: cg.match, sel }];
          const sig = nextLegs.map((l) => l.sel.id).sort().join('|');
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);

          const used = new Set(st.used);
          used.add(cg.match.id);
          const ns: BState = {
            used,
            legs: nextLegs,
            odds: nextOdds,
            logOdds: st.logOdds + Math.log(sel.decimalOdds),
            prob: st.prob * (sel.estimatedProb / 100),
            probSum: st.probSum + sel.estimatedProb,
          };
          completed.push(ns);
          if (nextOdds < targetOdds * 1.15) next.push(ns);
        }
      }
    }
    if (next.length === 0) break;
    next.sort((a, b) => {
      const aErr = Math.abs(targetLog - a.logOdds);
      const bErr = Math.abs(targetLog - b.logOdds);
      return (aErr - (a.probSum / a.legs.length) * 0.006) - (bErr - (b.probSum / b.legs.length) * 0.006);
    });
    beam = next.slice(0, 48);
  }

  completed.sort((a, b) => {
    const score = (s: BState) => {
      const oddsErr = Math.abs(s.logOdds - targetLog);
      const avgProb = s.probSum / Math.max(1, s.legs.length);
      const ticketPct = s.prob * 100;
      if (isMaxSuccessMode) {
        const targetReachedPenalty = s.logOdds < targetLog - 0.16 ? (targetLog - s.logOdds) * 1.65 : 0;
        const overshootPenalty = s.logOdds > targetLog + 0.18 ? (s.logOdds - targetLog) * 1.25 : 0;
        return oddsErr * 0.95 + targetReachedPenalty + overshootPenalty - s.prob * 1.45 - avgProb * 0.006;
      }
      if (isPerLeg) {
        return oddsErr - avgProb * 0.006;
      }
      const probErr = Math.abs(ticketPct - targetSuccessRate) * 0.02;
      return oddsErr + probErr - avgProb * 0.003;
    };
    return score(a) - score(b);
  });

  const best = completed[0];
  if (!best || best.legs.length === 0) {
    return emptyResult('Could not build a basketball ticket with these constraints. Try lowering target odds or widening competitions.');
  }

  const actualCombinedOdds = round2(best.odds);
  const estimatedTicketSuccessPct = round1(best.prob * 100);
  const averageLegSuccessPct = round1(best.probSum / best.legs.length);
  const minLegSuccessPct = round1(Math.min(...best.legs.map((l) => l.sel.estimatedProb)));
  const targetAchieved = Math.abs(actualCombinedOdds - targetOdds) / targetOdds <= 0.2;
  const successRateAchieved = isMaxSuccessMode
    ? true
    : isPerLeg
      ? minLegSuccessPct >= targetSuccessRate - 0.1
      : estimatedTicketSuccessPct >= targetSuccessRate - 12;

  const legs: GameTicketLeg[] = best.legs.map(({ match, sel }) => ({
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
  }));

  let note: string | null = null;
  if (!targetAchieved && actualCombinedOdds < targetOdds) {
    note = `Reached ${actualCombinedOdds.toFixed(2)}x across ${legs.length} qualifying ${scopePhrase}basketball ${legs.length === 1 ? 'game' : 'games'}.`;
  }

  return {
    sport: 'basketball',
    ticketId: `BB-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    ticketMode: mode,
    modeLabel,
    generatedAt: new Date().toISOString(),
    targetOdds: round2(targetOdds),
    actualCombinedOdds,
    estimatedTicketSuccessPct,
    averageLegSuccessPct,
    minLegSuccessPct,
    targetSuccessRate,
    minSuccessRate: targetSuccessRate,
    scheduleScope,
    legCount: legs.length,
    targetAchieved,
    successRateAchieved,
    availableMatchesCount: scoped.length,
    qualifyingMatchesCount: candidates.length,
    suggestedLowerRate: !isMaxSuccessMode && !successRateAchieved ? Math.max(45, targetSuccessRate - 10) : null,
    canSwitchToAllGames: scheduleScope !== 'all',
    canLoosenCompetition: Boolean(compFilter && compFilter.length > 0),
    canLowerTargetOdds: !targetAchieved && targetOdds > 1.5,
    note,
    legs,
  };
}

export function buildBasketballProjectedScore(match: BasketballMatch): BasketballProjectedScoreResult {
  const baseline = getLeagueBaselineScoring(match.competitionId);
  const proj = computeBasketballProjection(match);
  const homePts = Math.round(proj.projectedHomePts);
  const awayPts = Math.round(proj.projectedAwayPts);
  const totalPts = homePts + awayPts;
  const margin = homePts - awayPts;
  const impliedTotalLine = Math.floor(proj.projectedTotalPts) + 0.5;
  const impliedSpreadLine =
    proj.projectedMargin >= 0
      ? -(Math.round(proj.projectedMargin * 2) / 2 || 0.5)
      : Math.round(Math.abs(proj.projectedMargin) * 2) / 2 || 0.5;

  const abs = computeAbsenceAdjustments(match);

  const favName = margin >= 0 ? match.homeTeam : match.awayTeam;
  const absMargin = Math.abs(margin);
  const scoringOutlook =
    absMargin >= 9
      ? `${favName} projected to pull away by ~${absMargin} points (${totalPts} total projected pts).`
      : absMargin >= 4
        ? `Competitive edge for ${favName} by ~${absMargin} points (${totalPts} total projected pts).`
        : `Tight matchup expected down the stretch (${totalPts} total projected pts).`;

  // Top 3 realistic alternative point-band scenarios derived from margin/total uncertainty
  const altDefs = [
    {
      label: 'Faster Pace',
      dh: 5,
      da: 6,
      pct: clamp(round1(normalCdf(0.35) * 32), 14, 28),
    },
    {
      label: 'Tighter Defense',
      dh: -6,
      da: -5,
      pct: clamp(round1(normalCdf(0.25) * 30), 12, 26),
    },
    {
      label: margin >= 0 ? `${match.awayTeam} Surge` : `${match.homeTeam} Surge`,
      dh: margin >= 0 ? -5 : 6,
      da: margin >= 0 ? 6 : -5,
      pct: clamp(round1(normalCdf(-0.2) * 34), 10, 24),
    },
  ];
  const alternatives: BasketballAlternativeScenario[] = altDefs.map((d) => {
    const hp = Math.max(45, homePts + d.dh);
    const ap = Math.max(45, awayPts + d.da);
    return {
      label: d.label,
      range: `${hp - 2}–${hp + 2} vs ${ap - 2}–${ap + 2} pts`,
      homePoints: hp,
      awayPoints: ap,
      probabilityPct: d.pct,
      estimatedOdds: round2(100 / Math.max(5, d.pct)),
    };
  });

  const whyLines: string[] = [
    `Projected final score: ${match.homeTeam} ${homePts} – ${awayPts} ${match.awayTeam} (${totalPts} total points, ${favName} by ${absMargin}).`,
    `Win outlook: ${match.homeTeam} ${proj.homeWinPct}% vs ${match.awayTeam} ${proj.awayWinPct}% (home-court edge +${proj.homeCourtEdgePts} pts).`,
  ];
  if (match.homeRecord || match.awayRecord) {
    whyLines.push(
      `Season records: ${match.homeTeam} (${match.homeRecord || 'N/A'}) vs ${match.awayTeam} (${match.awayRecord || 'N/A'}).`
    );
  }
  whyLines.push(
    `Data basis: ${proj.usedBookmakerOdds ? `Anchored to ${match.rawOdds?.provider || 'bookmaker'} lines blended with league scoring rates.` : `Derived transparently from league scoring average (~${baseline.teamAvg * 2} pts), team records, and home-court edge.`}`
  );
  if (abs.note) {
    whyLines.push(`Key absence: ${abs.note}`);
  }
  whyLines.push('Main risk: Late intentional fouls, overtime periods, or shooting swings shift final point totals.');

  return {
    sport: 'basketball',
    projectionType: 'PROJECTED_FINAL_SCORE',
    projectionLabel: 'Projected Final Score (Points)',
    matchId: match.id,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    competitionId: match.competitionId,
    competition: match.competition,
    region: match.region,
    date: match.date,
    kickoff: match.kickoff,
    timezone: match.timezone,
    status: match.status,
    minute: match.minute,
    homeScore: match.homeScore,
    awayScore: match.awayScore,
    homeLogo: match.homeLogo,
    awayLogo: match.awayLogo,
    projectedHomePoints: homePts,
    projectedAwayPoints: awayPts,
    projectedTotalPoints: totalPts,
    projectedMargin: margin,
    scoreDisplay: `${homePts} – ${awayPts}`,
    winProbabilities: {
      homeWin: proj.homeWinPct,
      awayWin: proj.awayWinPct,
    },
    impliedTotalLine,
    impliedSpreadLine,
    scoringOutlook,
    alternatives,
    keyAbsences: {
      impacted: Boolean(abs.note),
      summaryNote: abs.note,
      home: abs.homeList,
      away: abs.awayList,
    },
    oddsLabel: 'Est. fair odds',
    sourceProvider: match.sourceProvider,
    usedBookmakerOdds: proj.usedBookmakerOdds,
    whyThisProjection: whyLines.slice(0, 6),
    generatedAt: new Date().toISOString(),
  };
}

export function getBasketballRegionLabel(competitionId: string, competitionName: string): CompetitionRegion {
  return getCompetitionRegion(competitionId, competitionName, 'basketball');
}
