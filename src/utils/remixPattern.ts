export type RemixMarketStyle =
  | 'home_win'
  | 'away_win'
  | 'draw'
  | 'double_chance_1x'
  | 'double_chance_x2'
  | 'double_chance_12'
  | '1x2_1up'
  | 'over_0_5'
  | 'over_1_5'
  | 'over_2_5'
  | 'over_3_5'
  | 'under_1_5'
  | 'under_2_5'
  | 'under_3_5'
  | 'under_4_5'
  | 'btts_yes'
  | 'btts_no'
  | 'draw_no_bet'
  | 'basketball_moneyline'
  | 'basketball_total_over'
  | 'basketball_total_under'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'unknown';

export type SupportedBookingSportsbook =
  | 'auto'
  | 'surepredict'
  | 'sportybet_ng'
  | 'bet9ja'
  | 'msport'
  | '1xbet';

export const ALLOWED_REMIX_STYLE_VALUES: RemixMarketStyle[] = [
  'home_win',
  'away_win',
  'draw',
  'double_chance_1x',
  'double_chance_x2',
  'double_chance_12',
  '1x2_1up',
  'over_0_5',
  'over_1_5',
  'over_2_5',
  'over_3_5',
  'under_1_5',
  'under_2_5',
  'under_3_5',
  'under_4_5',
  'btts_yes',
  'btts_no',
  'draw_no_bet',
  'basketball_moneyline',
  'basketball_total_over',
  'basketball_total_under',
];

export const HARD_BLOCKED_REMIX_STYLES: ReadonlySet<RemixMarketStyle> = new Set([
  'corners',
  'cards',
  'handicap',
  'unknown',
]);

export const REMIX_MIN_CONFIDENCE_PCT = 72;
export const REMIX_LEG_TOLERANCE_RATIO = 0.15;
export const REMIX_ODDS_TOLERANCE_RATIO = 0.18;

export interface RemixToleranceBand {
  targetLegs: number;
  minLegs: number;
  maxLegs: number;
  targetOdds: number;
  minOdds: number;
  maxOdds: number;
}

export function computeRemixToleranceBand(
  targetLegs: number,
  targetOdds: number,
  maxAllowedLegs = 30,
): RemixToleranceBand {
  const safeTargetLegs = Math.max(1, Math.min(maxAllowedLegs, Math.round(Number(targetLegs) || 1)));
  const minLegs =
    safeTargetLegs === 1
      ? 1
      : Math.max(1, Math.floor(safeTargetLegs * (1 - REMIX_LEG_TOLERANCE_RATIO)));
  const maxLegs =
    safeTargetLegs === 1
      ? 1
      : Math.min(maxAllowedLegs, Math.ceil(safeTargetLegs * (1 + REMIX_LEG_TOLERANCE_RATIO)));
  const safeTargetOdds = Math.max(1.05, Number(targetOdds) || 2.0);
  const minOdds = Math.round(Math.max(1.05, safeTargetOdds * (1 - REMIX_ODDS_TOLERANCE_RATIO)) * 100) / 100;
  const maxOdds = Math.round(Math.max(minOdds + 0.05, safeTargetOdds * (1 + REMIX_ODDS_TOLERANCE_RATIO)) * 100) / 100;
  return {
    targetLegs: safeTargetLegs,
    minLegs,
    maxLegs,
    targetOdds: Math.round(safeTargetOdds * 100) / 100,
    minOdds,
    maxOdds,
  };
}

export function formatRemixOddsCompact(odds: number): string {
  const val = Number(odds);
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (Math.abs(val - Math.round(val)) < 0.005) return String(Math.round(val));
  if (val >= 10) return val.toFixed(1).replace(/\.0$/, '');
  return val.toFixed(2).replace(/0$/, '').replace(/\.$/, '');
}

export function formatRemixComparisonSummary(
  actualOdds: number,
  actualLegs: number,
  referenceOdds: number,
  referenceLegs: number,
): string {
  const actualLegsLabel = `${actualLegs} leg${actualLegs === 1 ? '' : 's'}`;
  return `Generated ~${formatRemixOddsCompact(actualOdds)}x (${actualLegsLabel}) vs ~${formatRemixOddsCompact(referenceOdds)}x (${referenceLegs}-leg reference)`;
}

export const REMIX_MARKET_STYLE_LABELS: Record<RemixMarketStyle, string> = {
  home_win: 'Home Win',
  away_win: 'Away Win',
  draw: 'Draw',
  double_chance_1x: 'Double Chance 1X',
  double_chance_x2: 'Double Chance X2',
  double_chance_12: 'Double Chance 12',
  '1x2_1up': '1X2 - 1UP',
  over_0_5: 'Over 0.5 Goals',
  over_1_5: 'Over 1.5 Goals',
  over_2_5: 'Over 2.5 Goals',
  over_3_5: 'Over 3.5 Goals',
  under_1_5: 'Under 1.5 Goals',
  under_2_5: 'Under 2.5 Goals',
  under_3_5: 'Under 3.5 Goals',
  under_4_5: 'Under 4.5 Goals',
  btts_yes: 'BTTS - Yes',
  btts_no: 'BTTS - No',
  draw_no_bet: 'Draw No Bet',
  basketball_moneyline: 'Moneyline',
  basketball_total_over: 'Total Over',
  basketball_total_under: 'Total Under',
  corners: 'Corners',
  cards: 'Cards',
  handicap: 'Handicap',
  unknown: 'Other Market',
};

export interface RemixLegTemplate {
  match?: string;
  competition?: string;
  market?: string;
  selection?: string;
  marketStyle: RemixMarketStyle;
  odds?: number | null;
}

export interface SlipBlueprint {
  totalOdds: number | null;
  legCount: number;
  marketMix: Record<string, number>;
  oddsBandMin: number | null;
  oddsBandMax: number | null;
}

export interface RemixPattern {
  source: 'image' | 'booking_code' | 'manual';
  sourceLabel?: string;
  totalOdds: number | null;
  legCount: number;
  allowedMarketStyles: RemixMarketStyle[];
  marketMix: Record<string, number>;
  minConfidencePct: number;
  oddsBandMin: number | null;
  oddsBandMax: number | null;
  originalMatches: string[];
  blockedRemoved?: RemixMarketStyle[];
  blueprint?: SlipBlueprint;
  notes?: string;
}

export interface DecodedBookingSelection {
  match: string;
  competition?: string;
  market: string;
  selection: string;
  marketStyle: RemixMarketStyle;
  odds: number | null;
  supported: boolean;
}

export interface BookingCodeLookupResult {
  ok: boolean;
  code: string;
  sportsbook: SupportedBookingSportsbook;
  sourceLabel?: string;
  totalOdds?: number | null;
  legCount?: number;
  oddsNote?: string;
  detectedMarkets?: RemixMarketStyle[];
  legs?: DecodedBookingSelection[];
  blueprint?: SlipBlueprint;
  remixPattern?: RemixPattern;
  errorCode?: string;
  errorMessage?: string;
  createdAt?: string;
  sport?: 'football' | 'basketball';
}

export function normalizeFixtureText(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|afc|bc|utd|united|club|sporting)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMatchTokens(raw: string | undefined | null): string[] {
  const norm = normalizeFixtureText(raw);
  if (!norm) return [];
  const parts = norm.split(/\s+(?:vs|v|at|versus|-)\s+/i).filter(Boolean);
  if (parts.length >= 2) {
    return [parts[0].trim(), parts[1].trim()].filter(Boolean);
  }
  return [norm];
}

export function isSameFixtureAsOriginal(
  homeTeam: string,
  awayTeam: string,
  originalMatches: string[] | undefined | null,
): boolean {
  if (!originalMatches || originalMatches.length === 0) return false;
  const h = normalizeFixtureText(homeTeam);
  const a = normalizeFixtureText(awayTeam);
  if (!h || !a) return false;

  const combinedDirect = `${h} ${a}`;
  const combinedReverse = `${a} ${h}`;

  for (const orig of originalMatches) {
    const oNorm = normalizeFixtureText(orig);
    if (!oNorm) continue;
    if (oNorm === combinedDirect || oNorm === combinedReverse) return true;

    const parts = orig
      .toLowerCase()
      .split(/\s*(?:vs\.?|v\.?|versus|@|\s-\s|–|—)\s*/i)
      .map((p) => normalizeFixtureText(p))
      .filter((p) => p.length >= 3);

    if (parts.length >= 2) {
      const [o1, o2] = parts;
      const directMatch =
        (h.includes(o1) || o1.includes(h)) && (a.includes(o2) || o2.includes(a));
      const reverseMatch =
        (h.includes(o2) || o2.includes(h)) && (a.includes(o1) || o1.includes(a));
      if (directMatch || reverseMatch) return true;
    } else if (oNorm.includes(h) && oNorm.includes(a)) {
      return true;
    }
  }
  return false;
}

export function isHardBlockedRemixStyle(style: RemixMarketStyle | string | undefined): boolean {
  if (!style) return true;
  return HARD_BLOCKED_REMIX_STYLES.has(style as RemixMarketStyle);
}

export function formatRemixMarketStyleLabel(style: RemixMarketStyle | string): string {
  return REMIX_MARKET_STYLE_LABELS[style as RemixMarketStyle] || String(style);
}

export function normalizeRemixMarketStyle(raw: string | undefined | null): RemixMarketStyle {
  if (!raw) return 'unknown';
  const s = raw.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

  if (ALLOWED_REMIX_STYLE_VALUES.includes(raw as RemixMarketStyle)) {
    return raw as RemixMarketStyle;
  }

  // Hard-blocked categories MUST be detected first so they never slip through
  if (/\b(corner|corners|ck)\b/.test(s)) return 'corners';
  if (/\b(card|cards|booking|bookings|yellow card|red card|foul|fouls)\b/.test(s)) return 'cards';
  if (/\b(handicap|asian|ah|eh|spread|runline|puckline)\b/.test(s) || /[+-]\d+\.5\b/.test(s)) {
    return 'handicap';
  }

  // Basketball styles
  if (/\b(moneyline|money line|ml|match winner|winner incl|incl\.? ot|to win.*ot)\b/.test(s)) {
    return 'basketball_moneyline';
  }
  if (/\b(basketball total over|points over|total points over)\b/.test(s)) {
    return 'basketball_total_over';
  }
  if (/\b(basketball total under|points under|total points under)\b/.test(s)) {
    return 'basketball_total_under';
  }

  // 1X2 - 1UP (SportyBet early payout market)
  if (/\b(1up|1 up|early payout|2up|2 up)\b/.test(s)) return '1x2_1up';

  // Double Chance
  if (/\b(double chance)\b.*\b(1x|home or draw|home\/draw)\b/.test(s) || /\bdc\s*1x\b/.test(s) || s === '1x' || s === 'home or draw') {
    return 'double_chance_1x';
  }
  if (/\b(double chance)\b.*\b(x2|draw or away|draw\/away|away or draw)\b/.test(s) || /\bdc\s*x2\b/.test(s) || s === 'x2' || s === 'draw or away') {
    return 'double_chance_x2';
  }
  if (/\b(double chance)\b.*\b(12|home or away|home\/away)\b/.test(s) || /\bdc\s*12\b/.test(s) || s === '12' || s === 'home or away') {
    return 'double_chance_12';
  }

  // BTTS / GG-NG
  if (/\b(btts|both teams to score|gg\/ng|gg)\b/.test(s)) {
    if (/\b(no|ng|false)\b/.test(s)) return 'btts_no';
    return 'btts_yes';
  }
  if (s === 'ng') return 'btts_no';

  // Draw No Bet
  if (/\b(draw no bet|dnb)\b/.test(s)) return 'draw_no_bet';

  // Totals Over / Under (Goals)
  const overMatch = s.match(/\bover\s*(0\.5|1\.5|2\.5|3\.5|4\.5|\d{2,3}\.5)\b/);
  if (overMatch) {
    const line = overMatch[1];
    if (parseFloat(line) >= 100) return 'basketball_total_over';
    if (line === '0.5') return 'over_0_5';
    if (line === '1.5') return 'over_1_5';
    if (line === '2.5') return 'over_2_5';
    if (line === '3.5') return 'over_3_5';
    return 'over_2_5';
  }
  const underMatch = s.match(/\bunder\s*(1\.5|2\.5|3\.5|4\.5|5\.5|\d{2,3}\.5)\b/);
  if (underMatch) {
    const line = underMatch[1];
    if (parseFloat(line) >= 100) return 'basketball_total_under';
    if (line === '1.5') return 'under_1_5';
    if (line === '2.5') return 'under_2_5';
    if (line === '3.5') return 'under_3_5';
    if (line === '4.5') return 'under_4_5';
    return 'under_3_5';
  }

  // 1X2 / Match Result
  if (/\b(home win|home to win|1x2 home|^1$|\(1\)|w1)\b/.test(s)) return 'home_win';
  if (/\b(away win|away to win|1x2 away|^2$|\(2\)|w2)\b/.test(s)) return 'away_win';
  if (/\b(draw|^x$|\(x\)|tie)\b/.test(s)) return 'draw';

  return 'unknown';
}

export function classifySelectionMarketStyle(
  market: string | undefined | null,
  selection: string | undefined | null,
  sport: 'football' | 'basketball' = 'football',
): RemixMarketStyle {
  const m = (market || '').toLowerCase().trim();
  const sel = (selection || '').toLowerCase().trim();
  const combined = `${m} ${sel}`.trim();

  // Check hard-blocked markets first
  if (/\b(corner|corners)\b/.test(combined)) return 'corners';
  if (/\b(card|cards|booking|bookings|yellow|red card)\b/.test(combined)) return 'cards';
  if (/\b(handicap|asian|european handicap|ah|eh|spread)\b/.test(combined)) return 'handicap';

  if (sport === 'basketball') {
    if (/\b(moneyline|money line|winner|to win|1x2|match result)\b/.test(m) || /\b(win|moneyline|ml)\b/.test(sel)) {
      if (!/\b(over|under|total)\b/.test(combined)) {
        return 'basketball_moneyline';
      }
    }
    if (/\b(total|points|o\/u|over\/under)\b/.test(m) || /\b(over|under)\b/.test(sel)) {
      if (/\bover\b/.test(sel) || /\bover\b/.test(m)) return 'basketball_total_over';
      if (/\bunder\b/.test(sel) || /\bunder\b/.test(m)) return 'basketball_total_under';
    }
    return 'unknown';
  }

  // Football 1X2 - 1UP
  if (/\b(1up|1 up|early payout|2up|2 up)\b/.test(combined)) return '1x2_1up';

  // Football Double Chance
  if (/\b(double chance|dc)\b/.test(m) || /\b(or draw|or away|1x|x2|12)\b/.test(sel)) {
    if (/\b1x\b/.test(sel) || /\bhome or draw\b/.test(sel) || /\bhome\/draw\b/.test(sel)) return 'double_chance_1x';
    if (/\bx2\b/.test(sel) || /\bdraw or away\b/.test(sel) || /\baway or draw\b/.test(sel) || /\bdraw\/away\b/.test(sel)) return 'double_chance_x2';
    if (/\b12\b/.test(sel) || /\bhome or away\b/.test(sel) || /\bhome\/away\b/.test(sel)) return 'double_chance_12';
  }

  // Football BTTS
  if (/\b(btts|both teams|gg\/ng|gg)\b/.test(combined)) {
    if (/\b(no|ng)\b/.test(sel) || /\bbtts\s*-\s*no\b/.test(combined)) return 'btts_no';
    return 'btts_yes';
  }

  // Football Draw No Bet
  if (/\b(draw no bet|dnb)\b/.test(combined)) return 'draw_no_bet';

  // Football Over / Under Goals
  if (/\b(total|goals|over\/under|o\/u|over|under)\b/.test(combined)) {
    const overMatch = combined.match(/\bover\s*(0\.5|1\.5|2\.5|3\.5)\b/);
    if (overMatch) {
      return `over_${overMatch[1].replace('.', '_')}` as RemixMarketStyle;
    }
    const underMatch = combined.match(/\bunder\s*(1\.5|2\.5|3\.5|4\.5)\b/);
    if (underMatch) {
      return `under_${underMatch[1].replace('.', '_')}` as RemixMarketStyle;
    }
  }

  // Football 1X2 / Match Result
  if (/\b(1x2|match result|full time result|moneyline|win)\b/.test(m) || /\b(home win|away win|draw|to win)\b/.test(sel)) {
    if (/\b(draw|tie)\b/.test(sel) || /^x$/i.test(sel)) return 'draw';
    if (/\b(away|w2)\b/.test(sel) || /^2$/i.test(sel)) return 'away_win';
    if (/\b(home|w1)\b/.test(sel) || /^1$/i.test(sel)) return 'home_win';
  }

  return normalizeRemixMarketStyle(combined);
}

export function getRemixConfidenceFloor(pattern?: RemixPattern | null): number {
  const configured = Number(pattern?.minConfidencePct);
  if (Number.isFinite(configured) && configured >= REMIX_MIN_CONFIDENCE_PCT && configured <= 95) {
    return Math.round(configured);
  }
  return REMIX_MIN_CONFIDENCE_PCT;
}

export function buildSlipBlueprint(
  legs: RemixLegTemplate[],
  explicitTotalOdds?: number | null,
): SlipBlueprint {
  const marketMix: Record<string, number> = {};
  const oddsValues: number[] = [];

  for (const leg of legs) {
    if (isHardBlockedRemixStyle(leg.marketStyle)) continue;
    marketMix[leg.marketStyle] = (marketMix[leg.marketStyle] || 0) + 1;
    if (typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds >= 1.01 && leg.odds <= 100) {
      oddsValues.push(Number(leg.odds.toFixed(2)));
    }
  }

  let totalOdds: number | null = null;
  if (typeof explicitTotalOdds === 'number' && Number.isFinite(explicitTotalOdds) && explicitTotalOdds >= 1.01) {
    totalOdds = Number(explicitTotalOdds.toFixed(2));
  } else if (oddsValues.length > 0 && oddsValues.length >= Math.ceil(legs.length * 0.5)) {
    const product = oddsValues.reduce((acc, o) => acc * o, 1);
    if (Number.isFinite(product) && product >= 1.01) {
      totalOdds = Number(Math.min(product, 10000).toFixed(2));
    }
  }

  return {
    totalOdds,
    legCount: legs.filter((l) => !isHardBlockedRemixStyle(l.marketStyle)).length,
    marketMix,
    oddsBandMin: oddsValues.length > 0 ? Math.min(...oddsValues) : null,
    oddsBandMax: oddsValues.length > 0 ? Math.max(...oddsValues) : null,
  };
}

export function sanitizeRemixPattern(input: Partial<RemixPattern> | null | undefined): RemixPattern | null {
  if (!input) return null;

  const rawStyles = Array.isArray(input.allowedMarketStyles) ? input.allowedMarketStyles : [];
  const allowedSet = new Set<RemixMarketStyle>();
  const blockedRemovedSet = new Set<RemixMarketStyle>(Array.isArray(input.blockedRemoved) ? input.blockedRemoved : []);

  for (const s of rawStyles) {
    const norm = normalizeRemixMarketStyle(String(s));
    if (isHardBlockedRemixStyle(norm)) {
      if (norm !== 'unknown') blockedRemovedSet.add(norm);
    } else {
      allowedSet.add(norm);
    }
  }

  const marketMix: Record<string, number> = {};
  if (input.marketMix && typeof input.marketMix === 'object') {
    for (const [k, v] of Object.entries(input.marketMix)) {
      const norm = normalizeRemixMarketStyle(k);
      const count = Math.max(0, Math.min(40, Math.round(Number(v) || 0)));
      if (count === 0) continue;
      if (isHardBlockedRemixStyle(norm)) {
        if (norm !== 'unknown') blockedRemovedSet.add(norm);
      } else {
        marketMix[norm] = (marketMix[norm] || 0) + count;
        allowedSet.add(norm);
      }
    }
  }

  const allowedMarketStyles = Array.from(allowedSet);
  if (allowedMarketStyles.length === 0) return null;

  const legCountRaw = Number(input.legCount);
  const legCount = Number.isFinite(legCountRaw) && legCountRaw >= 1
    ? Math.max(1, Math.min(30, Math.round(legCountRaw)))
    : Math.max(
        1,
        Math.min(
          30,
          Object.values(marketMix).reduce((a, b) => a + b, 0) || allowedMarketStyles.length,
        ),
      );

  const totalOddsRaw = Number(input.totalOdds);
  const totalOdds = Number.isFinite(totalOddsRaw) && totalOddsRaw >= 1.05
    ? Number(Math.min(totalOddsRaw, 10000).toFixed(2))
    : null;

  const oddsBandMinRaw = Number(input.oddsBandMin);
  const oddsBandMaxRaw = Number(input.oddsBandMax);
  const oddsBandMin = Number.isFinite(oddsBandMinRaw) && oddsBandMinRaw >= 1.01
    ? Number(oddsBandMinRaw.toFixed(2))
    : null;
  const oddsBandMax = Number.isFinite(oddsBandMaxRaw) && oddsBandMaxRaw >= 1.01
    ? Number(oddsBandMaxRaw.toFixed(2))
    : null;

  const originalMatches = Array.from(
    new Set(
      (Array.isArray(input.originalMatches) ? input.originalMatches : [])
        .map((m) => String(m || '').trim())
        .filter((m) => m.length >= 3)
        .slice(0, 60),
    ),
  );

  const minConfidencePct = Math.max(
    REMIX_MIN_CONFIDENCE_PCT,
    Math.min(95, Math.round(Number(input.minConfidencePct) || REMIX_MIN_CONFIDENCE_PCT)),
  );

  return {
    source: input.source === 'booking_code' || input.source === 'manual' ? input.source : 'image',
    sourceLabel: input.sourceLabel ? String(input.sourceLabel).slice(0, 80) : undefined,
    totalOdds,
    legCount,
    allowedMarketStyles,
    marketMix,
    minConfidencePct,
    oddsBandMin,
    oddsBandMax,
    originalMatches,
    blockedRemoved: blockedRemovedSet.size > 0 ? Array.from(blockedRemovedSet) : undefined,
    blueprint: {
      totalOdds,
      legCount,
      marketMix,
      oddsBandMin,
      oddsBandMax,
    },
    notes: input.notes ? String(input.notes).slice(0, 280) : undefined,
  };
}

export function appendRemixPatternExplanation(
  baseWhy: string | undefined,
  style: RemixMarketStyle,
  estimatedProb: number,
  odds: number,
  minConfidencePct = REMIX_MIN_CONFIDENCE_PCT,
): string {
  const label = formatRemixMarketStyleLabel(style);
  const patternNote = `Mirrors the locked ${label} slot (${estimatedProb.toFixed(1)}% model confidence vs ${minConfidencePct}%+ floor, ~${odds.toFixed(2)}x odds) from your reference slip pattern.`;
  const cleanBase = (baseWhy || '').trim();
  if (!cleanBase) return patternNote;
  if (cleanBase.includes(`Mirrors the locked ${label}`)) return cleanBase;
  return `${cleanBase} ${patternNote}`;
}

export function normalizeBookingCode(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').trim().slice(0, 32);
}

export function isSurePredictShareCode(code: string | undefined | null): boolean {
  const norm = normalizeBookingCode(code);
  return /^SP-[A-Z0-9]{4,12}$/.test(norm);
}

export function generateShareCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `SP-${suffix}`;
}

export function deduplicateDecodedLegs(legs: DecodedBookingSelection[]): DecodedBookingSelection[] {
  const seen = new Set<string>();
  const unique: DecodedBookingSelection[] = [];
  for (const leg of legs) {
    const key = normalizeFixtureText(leg.match);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(leg);
  }
  return unique;
}
