export type RemixMarketStyle =
  | 'HOME_WIN'
  | 'DRAW'
  | 'AWAY_WIN'
  | 'DOUBLE_CHANCE_1X'
  | 'DOUBLE_CHANCE_X2'
  | 'DOUBLE_CHANCE_12'
  | 'EARLY_PAYOUT_1UP'
  | 'EARLY_PAYOUT_2UP'
  | 'DRAW_NO_BET'
  | 'OVER_1_5'
  | 'OVER_2_5'
  | 'OVER_3_5'
  | 'UNDER_2_5'
  | 'UNDER_3_5'
  | 'UNDER_4_5'
  | 'BTTS_YES'
  | 'BTTS_NO'
  | 'HANDICAP'
  | 'CORNERS'
  | 'CARDS'
  | 'MONEYLINE_HOME'
  | 'MONEYLINE_AWAY'
  | 'SPREAD'
  | 'TOTAL_OVER'
  | 'TOTAL_UNDER';

export const ALLOWED_REMIX_MARKET_STYLES: ReadonlySet<RemixMarketStyle> = new Set<RemixMarketStyle>([
  'HOME_WIN',
  'DRAW',
  'AWAY_WIN',
  'DOUBLE_CHANCE_1X',
  'DOUBLE_CHANCE_X2',
  'DOUBLE_CHANCE_12',
  'EARLY_PAYOUT_1UP',
  'EARLY_PAYOUT_2UP',
  'DRAW_NO_BET',
  'OVER_1_5',
  'OVER_2_5',
  'OVER_3_5',
  'UNDER_2_5',
  'UNDER_3_5',
  'UNDER_4_5',
  'BTTS_YES',
  'BTTS_NO',
  'HANDICAP',
  'CORNERS',
  'CARDS',
  'MONEYLINE_HOME',
  'MONEYLINE_AWAY',
  'SPREAD',
  'TOTAL_OVER',
  'TOTAL_UNDER',
]);

/** High-confidence probability floor for Remix legs (blocks 50%-60% weak filler picks). */
export const REMIX_MIN_CONFIDENCE_PCT = 68;
export const REMIX_SAFE_MARKET_MIN_CONFIDENCE_PCT = 70;

export interface RemixLegTemplate {
  index: number;
  marketStyle: RemixMarketStyle;
  marketLabel: string;
  rawText: string;
  decimalOdds: number | null;
  line: number | null;
  originalMatch?: string;
}

export interface RemixPattern {
  legs: RemixLegTemplate[];
  allowedMarketStyles: RemixMarketStyle[];
  originalMatches: string[];
  targetLegCount: number | null;
}

export function getRemixConfidenceFloor(style: RemixMarketStyle): number {
  switch (style) {
    case 'DOUBLE_CHANCE_1X':
    case 'DOUBLE_CHANCE_X2':
    case 'DOUBLE_CHANCE_12':
    case 'EARLY_PAYOUT_1UP':
    case 'DRAW_NO_BET':
    case 'OVER_1_5':
    case 'UNDER_3_5':
    case 'UNDER_4_5':
      return REMIX_SAFE_MARKET_MIN_CONFIDENCE_PCT;
    default:
      return REMIX_MIN_CONFIDENCE_PCT;
  }
}

export function formatRemixMarketStyleLabel(style: RemixMarketStyle): string {
  switch (style) {
    case 'HOME_WIN':
      return 'Home Win';
    case 'DRAW':
      return 'Draw';
    case 'AWAY_WIN':
      return 'Away Win';
    case 'DOUBLE_CHANCE_1X':
      return 'Double Chance 1X';
    case 'DOUBLE_CHANCE_X2':
      return 'Double Chance X2';
    case 'DOUBLE_CHANCE_12':
      return 'Double Chance 12';
    case 'EARLY_PAYOUT_1UP':
      return '1X2 - 1UP';
    case 'EARLY_PAYOUT_2UP':
      return '1X2 - 2UP';
    case 'DRAW_NO_BET':
      return 'Draw No Bet';
    case 'OVER_1_5':
      return 'Over 1.5 Goals';
    case 'OVER_2_5':
      return 'Over 2.5 Goals';
    case 'OVER_3_5':
      return 'Over 3.5 Goals';
    case 'UNDER_2_5':
      return 'Under 2.5 Goals';
    case 'UNDER_3_5':
      return 'Under 3.5 Goals';
    case 'UNDER_4_5':
      return 'Under 4.5 Goals';
    case 'BTTS_YES':
      return 'BTTS - Yes';
    case 'BTTS_NO':
      return 'BTTS - No';
    case 'HANDICAP':
      return 'Handicap';
    case 'CORNERS':
      return 'Corners';
    case 'CARDS':
      return 'Cards';
    case 'MONEYLINE_HOME':
      return 'Moneyline (Home)';
    case 'MONEYLINE_AWAY':
      return 'Moneyline (Away)';
    case 'SPREAD':
      return 'Point Spread';
    case 'TOTAL_OVER':
      return 'Totals Over';
    case 'TOTAL_UNDER':
      return 'Totals Under';
  }
}

function parseNumericLine(text: string, fallback?: number | null): number | null {
  if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback >= 0.5 && fallback <= 400) {
    return fallback;
  }
  const m = text.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0.5 && n <= 400 ? n : null;
}

/**
 * Normalizes an OCR-extracted leg or market label into a strict canonical RemixMarketStyle.
 * Distinguishes Home Win vs Away Win, 1X vs X2 vs 12, Over 1.5 vs Over 2.5, BTTS Yes vs No, etc.
 */
export function normalizeRemixMarketStyle(input: {
  marketStyle?: string | null;
  marketCategory?: string | null;
  marketLabel?: string | null;
  selection?: string | null;
  line?: number | null;
  match?: string | null;
}): RemixMarketStyle | null {
  const direct = String(input.marketStyle || '')
    .trim()
    .toUpperCase() as RemixMarketStyle;
  if (ALLOWED_REMIX_MARKET_STYLES.has(direct)) {
    return direct;
  }

  const cat = String(input.marketCategory || input.marketLabel || '').trim();
  const sel = String(input.selection || '').trim();
  const combined = `${cat} ${sel}`.replace(/\s+/g, ' ').trim();
  const upper = combined.toUpperCase();
  const selUpper = sel.toUpperCase();
  const catUpper = cat.toUpperCase();

  if (!combined) return null;

  // Reject combined/bet-builder descriptions unless clearly a single standalone market
  // (individual legs from a winning slip should be mapped carefully)
  if (/\bCORNERS?\b|\bCNR\b/i.test(combined)) return 'CORNERS';
  if (/\bCARDS?\b|\bBOOKINGS?\b|\bYELLOW\b|\bRED\b/i.test(combined)) return 'CARDS';

  // Basketball markets
  if (/\bSPREAD\b|\bPOINT SPREAD\b/i.test(combined)) return 'SPREAD';
  if (/\bMONEYLINE\b|\bML\b/i.test(combined)) {
    if (/\bAWAY\b|\(2\)|\bROAD\b/i.test(selUpper)) return 'MONEYLINE_AWAY';
    return 'MONEYLINE_HOME';
  }
  if (/\bPOINTS?\b|\bTOTALS?\b/i.test(combined) && /\b(OVER|UNDER)\b/i.test(combined)) {
    return /\bUNDER\b/i.test(upper) ? 'TOTAL_UNDER' : 'TOTAL_OVER';
  }

  // Handicap (European or Asian)
  if (/\bHANDICAP\b|\bAH\b|\bEH\b/i.test(combined) || /\b[012]:[012]\b/.test(catUpper)) {
    return 'HANDICAP';
  }

  // Early payout 1UP / 2UP
  if (/\b2UP\b/i.test(combined)) return 'EARLY_PAYOUT_2UP';
  if (/\b1UP\b/i.test(combined)) return 'EARLY_PAYOUT_1UP';

  // Draw No Bet
  if (/\bDRAW NO BET\b|\bDNB\b/i.test(combined)) return 'DRAW_NO_BET';

  // Both Teams to Score (BTTS / GG / NG)
  if (/\bBTTS\b|\bBOTH TEAMS\b|\bGG\/NG\b|\bGG\b|\bNG\b/i.test(combined)) {
    if (/\bNO\b|\bNG\b|\bCLEAN SHEET\b|\bFALSE\b/i.test(selUpper) && !/\bYES\b|\bGG\b/i.test(selUpper.replace(/GG\/NG/g, ''))) {
      return 'BTTS_NO';
    }
    if (/\bNG\b/i.test(upper.replace(/GG\/NG/g, '')) && !/\bYES\b|\bGG\b/i.test(upper.replace(/GG\/NG/g, ''))) {
      return 'BTTS_NO';
    }
    return 'BTTS_YES';
  }

  // Double Chance (1X, X2, 12)
  if (/\bDOUBLE CHANCE\b|\b1X\b|\bX2\b|\b12\b|\bOR DRAW\b/i.test(combined)) {
    if (/\bX2\b/i.test(selUpper) || (/\bX2\b/i.test(upper) && !/\b1X\b/i.test(upper))) {
      return 'DOUBLE_CHANCE_X2';
    }
    if (/\b12\b/i.test(selUpper) || /\bNO DRAW\b|\bHOME OR AWAY\b|\bEITHER TEAM\b/i.test(upper)) {
      return 'DOUBLE_CHANCE_12';
    }
    if (/\b1X\b/i.test(upper) || /\bOR DRAW\b/i.test(upper)) {
      if (/\bAWAY\b/i.test(selUpper) && !/\bHOME\b/i.test(selUpper)) return 'DOUBLE_CHANCE_X2';
      return 'DOUBLE_CHANCE_1X';
    }
    return 'DOUBLE_CHANCE_1X';
  }

  // Over / Under Goals (check selection text first so "Over/Under" market label never overrides "Under X.5")
  const ouSource = sel || combined;
  if (/\bOVER\b|\bO\s*\d+\.5\b/i.test(ouSource)) {
    const line = parseNumericLine(ouSource, input.line);
    if (line !== null && line >= 3.0) return 'OVER_3_5';
    if (line !== null && line >= 2.0) return 'OVER_2_5';
    return 'OVER_1_5';
  }
  if (/\bUNDER\b|\bU\s*\d+\.5\b/i.test(ouSource)) {
    const line = parseNumericLine(ouSource, input.line);
    if (line !== null && line <= 2.9) return 'UNDER_2_5';
    if (line !== null && line <= 3.9) return 'UNDER_3_5';
    return 'UNDER_4_5';
  }

  // 1X2 (Home Win / Draw / Away Win)
  if (/\bDRAW\b/i.test(selUpper) || selUpper === 'X') return 'DRAW';
  if (/\bAWAY\b|\(2\)|^2$/i.test(selUpper)) return 'AWAY_WIN';
  if (/\bHOME\b|\(1\)|^1$/i.test(selUpper)) return 'HOME_WIN';
  if (/\bWIN\b|\b1X2\b|\bMATCH RESULT\b|\bFULL TIME\b/i.test(upper)) {
    // Check if the selection names the away side from "Home vs Away"
    if (input.match) {
      const parts = input.match.split(/\s+(?:vs\.?|v\.?|@|-|–)\s+/i);
      if (parts.length >= 2) {
        const homeName = parts[0].trim().toLowerCase();
        const awayName = parts[1].trim().toLowerCase();
        const selLow = sel.toLowerCase();
        if (awayName.length >= 3 && selLow.includes(awayName) && !selLow.includes(homeName)) {
          return 'AWAY_WIN';
        }
        if (homeName.length >= 3 && selLow.includes(homeName) && !selLow.includes(awayName)) {
          return 'HOME_WIN';
        }
      }
    }
    return /\bAWAY\b/i.test(upper) ? 'AWAY_WIN' : 'HOME_WIN';
  }

  return null;
}

export interface ClassifiableSelection {
  id?: string;
  market?: string;
  marketLabel?: string;
  selectionKey?: string;
  selectionLabel?: string;
  shortPick?: string;
  line?: number | null;
}

/**
 * Classifies a candidate selection produced by SurePredict's engines into its exact RemixMarketStyle.
 */
export function classifySelectionMarketStyle(
  sel: ClassifiableSelection,
  sport: 'football' | 'basketball' = 'football'
): RemixMarketStyle | null {
  const market = String(sel.market || '').toUpperCase();
  const marketLabel = String(sel.marketLabel || '').toUpperCase();
  const key = String(sel.selectionKey || '').toUpperCase();
  const label = String(sel.selectionLabel || '').toUpperCase();
  const line = typeof sel.line === 'number' ? sel.line : null;

  if (sport === 'basketball') {
    if (market === 'HANDICAP' || marketLabel.includes('SPREAD')) return 'SPREAD';
    if (market === 'OVER_UNDER' || marketLabel.includes('TOTAL')) {
      if (key.startsWith('UNDER') || label.includes('UNDER')) return 'TOTAL_UNDER';
      return 'TOTAL_OVER';
    }
    if (market === '1X2' || marketLabel.includes('MONEYLINE')) {
      if (key === 'AWAY' || label.includes('(2)')) return 'MONEYLINE_AWAY';
      return 'MONEYLINE_HOME';
    }
    return null;
  }

  if (market === 'CORNERS' || marketLabel.includes('CORNER')) return 'CORNERS';
  if (market === 'CARDS' || marketLabel.includes('CARD') || marketLabel.includes('BOOKING')) return 'CARDS';
  if (market === 'HANDICAP' || marketLabel.includes('HANDICAP')) return 'HANDICAP';
  if (market === 'DRAW_NO_BET' || marketLabel.includes('DRAW NO BET') || key.includes('DNB')) {
    return 'DRAW_NO_BET';
  }
  if (market === 'EARLY_PAYOUT') {
    if (marketLabel.includes('2UP') || key.includes('2UP')) return 'EARLY_PAYOUT_2UP';
    return 'EARLY_PAYOUT_1UP';
  }
  if (market === 'DOUBLE_CHANCE' || marketLabel.includes('DOUBLE CHANCE')) {
    if (key === 'X2' || label.includes('(X2)')) return 'DOUBLE_CHANCE_X2';
    if (key === '12' || label.includes('(12)')) return 'DOUBLE_CHANCE_12';
    return 'DOUBLE_CHANCE_1X';
  }
  if (market === 'GG_NG' || marketLabel.includes('GG/NG') || marketLabel.includes('BTTS')) {
    if (key === 'NG' || key === 'NO' || label.startsWith('NG ')) return 'BTTS_NO';
    return 'BTTS_YES';
  }
  if (market === 'OVER_UNDER' || marketLabel.includes('OVER/UNDER')) {
    const effectiveLine = line ?? parseNumericLine(label);
    if (key.startsWith('OVER') || label.includes('OVER')) {
      if (effectiveLine !== null && effectiveLine >= 3.0) return 'OVER_3_5';
      if (effectiveLine !== null && effectiveLine >= 2.0) return 'OVER_2_5';
      return 'OVER_1_5';
    }
    if (key.startsWith('UNDER') || label.includes('UNDER')) {
      if (effectiveLine !== null && effectiveLine <= 2.9) return 'UNDER_2_5';
      if (effectiveLine !== null && effectiveLine <= 3.9) return 'UNDER_3_5';
      return 'UNDER_4_5';
    }
  }
  if (market === '1X2' || marketLabel === '1X2') {
    if (key === 'DRAW' || label.includes('DRAW')) return 'DRAW';
    if (key === 'AWAY' || label.includes('(2)')) return 'AWAY_WIN';
    return 'HOME_WIN';
  }

  return null;
}

export function normalizeFixtureText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|afc|club|united|city|real|sporting|athletic)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if the candidate match appears to be one of the exact games from the original slip.
 */
export function isSameFixtureAsOriginal(
  match: { homeTeam?: string; awayTeam?: string },
  originalMatches?: string[]
): boolean {
  if (!originalMatches || originalMatches.length === 0) return false;
  const h = normalizeFixtureText(match.homeTeam || '');
  const a = normalizeFixtureText(match.awayTeam || '');
  if (!h || !a) return false;

  for (const orig of originalMatches) {
    const parts = String(orig || '').split(/\s+(?:vs\.?|v\.?|@|-|–)\s+/i);
    if (parts.length < 2) continue;
    const oh = normalizeFixtureText(parts[0]);
    const oa = normalizeFixtureText(parts[1]);
    if (!oh || !oa) continue;
    const directMatch =
      (h.includes(oh) || oh.includes(h)) && (a.includes(oa) || oa.includes(a));
    const swappedMatch =
      (h.includes(oa) || oa.includes(h)) && (a.includes(oh) || oh.includes(a));
    if (directMatch || swappedMatch) return true;
  }
  return false;
}

/**
 * Validates and bounds an untrusted RemixPattern payload received by backend API routes.
 */
export function sanitizeRemixPattern(raw: unknown): RemixPattern | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const sanitizedLegs: RemixLegTemplate[] = [];
  if (Array.isArray(obj.legs)) {
    for (let i = 0; i < Math.min(30, obj.legs.length); i++) {
      const leg = obj.legs[i];
      if (!leg || typeof leg !== 'object') continue;
      const l = leg as Record<string, unknown>;
      const style = normalizeRemixMarketStyle({
        marketStyle: typeof l.marketStyle === 'string' ? l.marketStyle : null,
        marketLabel: typeof l.marketLabel === 'string' ? l.marketLabel : null,
        selection: typeof l.rawText === 'string' ? l.rawText : null,
        line: typeof l.line === 'number' ? l.line : null,
        match: typeof l.originalMatch === 'string' ? l.originalMatch : null,
      });
      if (!style || !ALLOWED_REMIX_MARKET_STYLES.has(style)) continue;

      const decOdds =
        typeof l.decimalOdds === 'number' &&
        Number.isFinite(l.decimalOdds) &&
        l.decimalOdds >= 1.01 &&
        l.decimalOdds <= 500
          ? Math.round(l.decimalOdds * 100) / 100
          : null;
      const lineNum =
        typeof l.line === 'number' && Number.isFinite(l.line) && l.line >= 0.5 && l.line <= 400
          ? Math.round(l.line * 10) / 10
          : null;
      const originalMatch =
        typeof l.originalMatch === 'string'
          ? l.originalMatch.trim().slice(0, 120)
          : undefined;
      const rawText =
        typeof l.rawText === 'string'
          ? l.rawText.trim().slice(0, 80)
          : formatRemixMarketStyleLabel(style);

      sanitizedLegs.push({
        index: sanitizedLegs.length,
        marketStyle: style,
        marketLabel: formatRemixMarketStyleLabel(style),
        rawText,
        decimalOdds: decOdds,
        line: lineNum,
        ...(originalMatch ? { originalMatch } : {}),
      });
    }
  }

  const allowedSet = new Set<RemixMarketStyle>();
  for (const leg of sanitizedLegs) allowedSet.add(leg.marketStyle);
  if (Array.isArray(obj.allowedMarketStyles)) {
    for (const s of obj.allowedMarketStyles.slice(0, 30)) {
      const style = normalizeRemixMarketStyle({ marketStyle: String(s || '') });
      if (style && ALLOWED_REMIX_MARKET_STYLES.has(style)) {
        allowedSet.add(style);
      }
    }
  }

  if (allowedSet.size === 0) return null;

  const originalMatchesSet = new Set<string>();
  for (const leg of sanitizedLegs) {
    if (leg.originalMatch) originalMatchesSet.add(leg.originalMatch);
  }
  if (Array.isArray(obj.originalMatches)) {
    for (const m of obj.originalMatches.slice(0, 40)) {
      const clean = String(m || '').trim().slice(0, 120);
      if (clean.length >= 5) originalMatchesSet.add(clean);
    }
  }

  const rawTargetLegCount = Number(obj.targetLegCount);
  const targetLegCount =
    Number.isInteger(rawTargetLegCount) && rawTargetLegCount >= 1 && rawTargetLegCount <= 30
      ? rawTargetLegCount
      : sanitizedLegs.length > 0
        ? sanitizedLegs.length
        : null;

  return {
    legs: sanitizedLegs,
    allowedMarketStyles: Array.from(allowedSet),
    originalMatches: Array.from(originalMatchesSet),
    targetLegCount,
  };
}

/**
 * Ensures the "Why This Probability?" summary explains how the leg mirrors the winning slip pattern
 * while strictly keeping Key absence lines and capping output at 6 lines.
 */
export function appendRemixPatternExplanation(
  existingWhy: string | undefined,
  style: RemixMarketStyle,
  templateOdds: number | null,
  actualOdds: number,
  probPct: number
): string {
  const styleLabel = formatRemixMarketStyleLabel(style);
  const oddsNote =
    templateOdds !== null
      ? `near the original slip's ${templateOdds.toFixed(2)}x leg (${actualOdds.toFixed(2)}x here)`
      : `at ${actualOdds.toFixed(2)}x odds`;
  const patternLine = `Slip pattern: Mirrors your winning slip's ${styleLabel} pick ${oddsNote} with strong ${probPct}% confidence.`;

  const baseLines = String(existingWhy || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => !l.startsWith('Slip pattern:'));

  if (baseLines.length === 0) return patternLine;

  // Preserve Main risk as the final line and Key absence lines whenever present (cap 6 lines total)
  const riskIdx = baseLines.findIndex((l) => l.toLowerCase().startsWith('main risk:'));
  if (riskIdx >= 0 && baseLines.length < 6) {
    return [...baseLines.slice(0, riskIdx), patternLine, ...baseLines.slice(riskIdx)].join('\n');
  }
  if (baseLines.length >= 6) {
    // Replace the least critical middle line without touching Needs, Key absence, or Main risk
    const keep = baseLines.slice(0, 5);
    const last = baseLines[baseLines.length - 1];
    if (last.toLowerCase().startsWith('main risk:')) {
      return [...keep.slice(0, 4), patternLine, last].join('\n');
    }
    return [...keep, patternLine].join('\n');
  }
  return [...baseLines, patternLine].join('\n');
}
