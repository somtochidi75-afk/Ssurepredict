import {
  formatRemixMarketStyleLabel,
  normalizeRemixMarketStyle,
  type RemixLegTemplate,
  type RemixMarketStyle,
  type RemixPattern,
} from './remixPattern';

export interface LocalSlipParseResult {
  readable: boolean;
  totalOdds: number | null;
  totalOddsEstimated: boolean;
  legCount: number | null;
  detectedMarkets: string[];
  remixPattern: RemixPattern | null;
  rawText: string;
  note: string;
}

const MONEY_OR_SUMMARY_RE =
  /\b(stake|payout|potential\s*win|possible\s*win|to\s*win|total\s*return|est\.?\s*return|max\s*win|balance|deposit|bonus|tax|winnings?|cash\s*out|ticket\s*id|booking\s*code|share\s*code)\b|[₦$€£]\s*\d/i;

const HIGH_PRIORITY_TOTAL_ODDS_RE =
  /\b(total\s*odds?|combined\s*odds?|odds?\s*total|overall\s*odds?|est\.?\s*odds?|accum(?:ulated|ulator)?(?:\s*odds?)?|max\s*odds?|total\s*odd|acca\s*odds?)\b/i;

const BARE_ODDS_LABEL_RE = /(?:^|\s)odds\s*(?:[:=@-]|$)/i;

const LEG_COUNT_RE =
  /\b(\d{1,2})\s*(?:selections?|events?|legs?|matches?|picks?|games?|folds?)\b|\b(?:multiple|accumulator|acca)\s*\(\s*(\d{1,2})\s*\)|\btotal\s*(?:selections?|events?|legs?)\s*[:=-]?\s*(\d{1,2})\b/i;

const FIXTURE_RE =
  /([A-Za-z][A-Za-z0-9.'&\-\s]{1,34}?)\s+(?:vs\.?|v\.?|-)\s+([A-Za-z][A-Za-z0-9.'&\-\s]{1,34}?)(?=$|\s*\||\s*@|\s{2,}|\s+\d{1,2}\.\d{2})/;

const BASKETBALL_STYLES = new Set<RemixMarketStyle>([
  'MONEYLINE_HOME',
  'MONEYLINE_AWAY',
  'SPREAD',
  'TOTAL_OVER',
  'TOTAL_UNDER',
]);

const FOOTBALL_EXCLUDED_BASKETBALL = new Set<RemixMarketStyle>([
  'MONEYLINE_HOME',
  'MONEYLINE_AWAY',
  'SPREAD',
  'TOTAL_OVER',
  'TOTAL_UNDER',
]);

function normalizeOcrLine(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    // Fix common OCR digit confusions inside decimal odds (e.g., "l.43", "I.18", "1 . 18", "1,43")
    .replace(/(^|[\s@])[lI|]\s*[.,]\s*(\d)\s*(\d)\b/g, '$11.$2$3')
    .replace(/(^|[\s@])[Oo]\s*[.,]\s*([05])\b/g, '$10.$2')
    .replace(/(\d)\s*,\s*(\d{1,2})(?=x?\b|\s|$)/gi, '$1.$2')
    .replace(/(\d)\s*\.\s*(\d)\s+(\d)(?=x?\b|\s|$)/gi, '$1.$2$3')
    .replace(/(\d)\s*\.\s*(\d{1,2})(?=x?\b|\s|$)/gi, '$1.$2')
    .replace(/@\s+/g, '@')
    .replace(/\b1\s+X\b/gi, '1X')
    .replace(/\bX\s+2\b/gi, 'X2')
    .replace(/\b1\s+UP\b/gi, '1UP')
    .replace(/\b2\s+UP\b/gi, '2UP')
    .replace(/\bO\s*\/\s*U\b/gi, 'Over/Under')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeFixtureKey(fixture: string): string {
  return fixture
    .toLowerCase()
    .replace(/\b(?:vs\.?|v\.?)\b/g, 'vs')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyFixtureText(home: string, away: string): boolean {
  const combined = `${home} ${away}`.toLowerCase();
  if (home.trim().length < 2 || away.trim().length < 2) return false;
  if (
    /\b(over|under|btts|gg|ng|double\s*chance|draw\s*no\s*bet|full\s*time|half\s*time|1x2|1up|2up|moneyline|spread|total|odds?|stake|payout|selection|result|won|lost|settled|pending|live|goals?|points?|corners?|cards?|handicap|accumulator|multiple)\b/i.test(
      combined
    )
  ) {
    return false;
  }
  return true;
}

function extractFixtureFromLine(line: string): string | null {
  const m = line.match(FIXTURE_RE);
  if (!m) return null;
  const home = m[1].trim().replace(/^[^A-Za-z]+/, '');
  const away = m[2].trim().replace(/[^A-Za-z0-9.)']+$/, '');
  if (!isLikelyFixtureText(home, away)) return null;
  return `${home} vs ${away}`;
}

function extractDecimalOddsCandidates(line: string, options?: { allowLarge?: boolean }): number[] {
  const allowLarge = Boolean(options?.allowLarge);
  // Strip explicit goal/point line tokens (e.g., "Over 1.5", "Under 3.5", "O 2.5"), dates, and times
  const scrubbed = line
    .replace(/\b(?:over|under|o|u)\s*[0-9]+(?:\.[0-9]+)?(?:\s*goals?)?/gi, ' ')
    .replace(/\b(?:spread|line|hcp|ah|eh)\s*[+-]?[0-9]+(?:\.[0-9]+)?/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ');

  // Catch SportyBet "@1.18", "@ 1.43", "1.20x", and standard decimal odds "1.43" / "14.83"
  const pattern = /(?:@\s*)?(\d{1,4}\.\d{2})(?:x\b|\b)/gi;
  const results: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(scrubbed)) !== null) {
    const val = Number(match[1]);
    if (!Number.isFinite(val)) continue;
    if (allowLarge) {
      if (val >= 1.05 && val <= 50000) results.push(Math.round(val * 100) / 100);
    } else if (val >= 1.01 && val <= 100) {
      results.push(Math.round(val * 100) / 100);
    }
  }
  return results;
}

function extractExplicitTotalOdds(lines: string[]): number | null {
  let highPriorityTotal: number | null = null;
  let bareOddsCandidate: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (MONEY_OR_SUMMARY_RE.test(line)) continue;

    const isHighPriority = HIGH_PRIORITY_TOTAL_ODDS_RE.test(line);
    const isBareOdds = !isHighPriority && BARE_ODDS_LABEL_RE.test(line);
    if (!isHighPriority && !isBareOdds) continue;

    // Collect decimals on the same line, or on the next 1-2 lines if label is stacked
    let candidates = extractDecimalOddsCandidates(line, { allowLarge: true });
    if (candidates.length === 0) {
      for (let offset = 1; offset <= 2 && i + offset < lines.length; offset++) {
        const nextLine = lines[i + offset];
        if (MONEY_OR_SUMMARY_RE.test(nextLine)) break;
        if (extractFixtureFromLine(nextLine)) break;
        const nextCandidates = extractDecimalOddsCandidates(nextLine, { allowLarge: true });
        if (nextCandidates.length > 0) {
          candidates = nextCandidates;
          break;
        }
      }
    }

    if (candidates.length === 0) continue;
    const picked = candidates[candidates.length - 1];
    if (isHighPriority) {
      highPriorityTotal = picked;
    } else if (picked >= 1.05 && (bareOddsCandidate === null || picked > bareOddsCandidate)) {
      bareOddsCandidate = picked;
    }
  }

  return highPriorityTotal ?? bareOddsCandidate;
}

function detectMarketStylesInLine(line: string, sport: 'football' | 'basketball'): RemixMarketStyle[] {
  const styles: RemixMarketStyle[] = [];
  const add = (s: RemixMarketStyle | null) => {
    if (!s) return;
    if (sport === 'basketball' && !BASKETBALL_STYLES.has(s)) return;
    if (sport === 'football' && FOOTBALL_EXCLUDED_BASKETBALL.has(s)) return;
    if (!styles.includes(s)) styles.push(s);
  };

  const upper = line.toUpperCase();

  // Explicit-only non-standard markets: never invent them unless literally present
  if (/\bCORNERS?\b|\bCNR\b/i.test(line)) add('CORNERS');
  if (/\bCARDS?\b|\bBOOKINGS?\b/i.test(line)) add('CARDS');
  if (/\bHANDICAP\b|\bASIAN\s*HCP\b/i.test(line)) add('HANDICAP');

  if (sport === 'basketball') {
    if (/\bSPREAD\b|\bPOINT\s*SPREAD\b/i.test(line)) {
      add('SPREAD');
      return styles;
    }
    if (/\bMONEYLINE\b|\bML\b/i.test(line)) {
      add(/\bAWAY\b|\(2\)|\bROAD\b/i.test(upper) ? 'MONEYLINE_AWAY' : 'MONEYLINE_HOME');
      return styles;
    }
    if (/\b(?:POINTS?|TOTALS?|OVER\/UNDER)\b/i.test(line) && /\b(OVER|UNDER)\b/i.test(line)) {
      add(/\bUNDER\b/i.test(upper) ? 'TOTAL_UNDER' : 'TOTAL_OVER');
      return styles;
    }
    return styles;
  }

  // Football standalone market patterns (strictly exact style matching)
  if (/\b2UP\b/i.test(line)) add('EARLY_PAYOUT_2UP');
  if (/\b1UP\b/i.test(line)) add('EARLY_PAYOUT_1UP');

  if (/\bDRAW\s*NO\s*BET\b|\bDNB\b/i.test(line)) {
    add('DRAW_NO_BET');
  }

  // Both Teams to Score (GG / NG / BTTS)
  if (/\bBTTS\b|\bBOTH\s*TEAMS\s*(?:TO\s*)?SCORE\b/i.test(line)) {
    if (/\bNO\b|\bNG\b|\bFALSE\b/i.test(line) && !/\bYES\b|\bGG\b/i.test(line)) {
      add('BTTS_NO');
    } else if (/\bYES\b|\bGG\b|\bTRUE\b/i.test(line)) {
      add('BTTS_YES');
    }
  } else if (/(^|\s)(GG|NG)(\s|$|[:\-|])/i.test(line) && !/\bGG\s*\/\s*NG\b/i.test(line)) {
    add(/\bNG\b/i.test(line) ? 'BTTS_NO' : 'BTTS_YES');
  }

  // Double Chance (strictly distinguish 1X vs X2 vs 12)
  const hasDoubleChanceLabel = /\bDOUBLE\s*CHANCE\b|\bDC\b|\bOR\s*DRAW\b/i.test(line);
  if (/\b1X\b/i.test(line)) {
    add('DOUBLE_CHANCE_1X');
  }
  if (/\bX2\b/i.test(line)) {
    add('DOUBLE_CHANCE_X2');
  }
  if (hasDoubleChanceLabel && (/\b12\b/i.test(line) || /\bHOME\s*OR\s*AWAY\b|\bEITHER\s*TEAM\b|\bNO\s*DRAW\b/i.test(line))) {
    add('DOUBLE_CHANCE_12');
  }

  // Over / Under Goals (exact numeric line preserved!)
  const overMatches = line.matchAll(/\b(?:OVER|O)\s*(\d+(?:\.\d+)?)(?:\s*GOALS?)?\b/gi);
  for (const m of overMatches) {
    const val = Number(m[1]);
    if (!Number.isFinite(val)) continue;
    if (val >= 3.0) add('OVER_3_5');
    else if (val >= 2.0) add('OVER_2_5');
    else if (val >= 1.0) add('OVER_1_5');
  }
  const underMatches = line.matchAll(/\b(?:UNDER|U)\s*(\d+(?:\.\d+)?)(?:\s*GOALS?)?\b/gi);
  for (const m of underMatches) {
    const val = Number(m[1]);
    if (!Number.isFinite(val)) continue;
    if (val <= 2.9) add('UNDER_2_5');
    else if (val <= 3.9) add('UNDER_3_5');
    else if (val >= 4.0) add('UNDER_4_5');
  }

  // Standalone Home Win / Away Win / Draw (avoid false positives when 1UP/2UP already matched)
  if (!styles.includes('EARLY_PAYOUT_1UP') && !styles.includes('EARLY_PAYOUT_2UP')) {
    if (/\bHOME\s*(?:TEAM\s*)?WIN\b/i.test(line)) {
      add('HOME_WIN');
    } else if (/\bAWAY\s*(?:TEAM\s*)?WIN\b/i.test(line)) {
      add('AWAY_WIN');
    } else if (/\b(?:1X2|FULL\s*TIME|MATCH\s*RESULT|3[\s-]*WAY)\b/i.test(line)) {
      if (/\bHOME\b/i.test(line) && !/\bOR\s*DRAW\b/i.test(line)) add('HOME_WIN');
      else if (/\bAWAY\b/i.test(line) && !/\bOR\s*DRAW\b/i.test(line)) add('AWAY_WIN');
      else if (/\bDRAW\b/i.test(line) && !/\bDRAW\s*NO\s*BET\b/i.test(line) && !/\bOR\s*DRAW\b/i.test(line)) {
        add('DRAW');
      } else if (/(?:1X2|FULL\s*TIME|MATCH\s*RESULT)\s*[:\-|]?\s*1\b/i.test(line)) {
        add('HOME_WIN');
      } else if (/(?:1X2|FULL\s*TIME|MATCH\s*RESULT)\s*[:\-|]?\s*2\b/i.test(line)) {
        add('AWAY_WIN');
      } else if (/(?:1X2|FULL\s*TIME|MATCH\s*RESULT)\s*[:\-|]?\s*X\b/i.test(line)) {
        add('DRAW');
      }
    } else if (/^\s*(?:DRAW|X)\s+(?:@?\d{1,2}\.\d{2}x?)\s*$/i.test(line)) {
      add('DRAW');
    } else if (/^\s*HOME\s+(?:@?\d{1,2}\.\d{2}x?)\s*$/i.test(line)) {
      add('HOME_WIN');
    } else if (/^\s*AWAY\s+(?:@?\d{1,2}\.\d{2}x?)\s*$/i.test(line)) {
      add('AWAY_WIN');
    }
  }

  // Fallback check via canonical normalizer for compact market strings like "GG - Yes"
  if (
    styles.length === 0 &&
    !HIGH_PRIORITY_TOTAL_ODDS_RE.test(line) &&
    !BARE_ODDS_LABEL_RE.test(line) &&
    !MONEY_OR_SUMMARY_RE.test(line)
  ) {
    const isMarketLine =
      /\b(OVER|UNDER|DOUBLE\s*CHANCE|DRAW\s*NO\s*BET|BTTS|HOME\s*WIN|AWAY\s*WIN|1UP|2UP|1X|X2)\b/i.test(line);
    if (isMarketLine) {
      add(normalizeRemixMarketStyle({ selection: line }));
    }
  }

  return styles;
}

function extractLineNumberForStyle(line: string, style: RemixMarketStyle): number | null {
  if (style === 'OVER_1_5') return 1.5;
  if (style === 'OVER_2_5' || style === 'UNDER_2_5') return 2.5;
  if (style === 'OVER_3_5' || style === 'UNDER_3_5') return 3.5;
  if (style === 'UNDER_4_5') return 4.5;
  const m = line.match(/\b(?:over|under|spread|line)\s*([+-]?\d+(?:\.\d+)?)\b/i);
  if (m) {
    const n = Math.abs(Number(m[1]));
    if (Number.isFinite(n) && n >= 0.5 && n <= 400) return n;
  }
  return null;
}

/**
 * Deterministic, zero-API-key parser for OCR text extracted from winning bet slips.
 * - Reads explicit Total Odds summary lines FIRST before ever multiplying leg odds.
 * - Deduplicates legs strictly (max 1 leg per normalized match fixture).
 * - Mirrors exact standalone market styles and never invents unrequested markets.
 */
export function parseSlipOcrText(
  rawText: string,
  sport: 'football' | 'basketball' = 'football'
): LocalSlipParseResult {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(normalizeOcrLine)
    .filter((l) => l.length > 0);

  // Pass 1: Read explicit summary Total Odds and explicit leg count first
  const explicitTotalOdds = extractExplicitTotalOdds(lines);
  let explicitLegCount: number | null = null;
  for (const line of lines) {
    const countMatch = line.match(LEG_COUNT_RE);
    if (countMatch) {
      const countVal = Number(countMatch[1] || countMatch[2] || countMatch[3]);
      if (Number.isInteger(countVal) && countVal >= 1 && countVal <= 60) {
        explicitLegCount = countVal;
      }
    }
  }

  // Pass 2: Extract unique match legs (strictly 1 leg per normalized fixture)
  let currentFixture: string | null = null;
  const legs: RemixLegTemplate[] = [];
  const legIndexByFixtureKey = new Map<string, number>();
  const allowedStyleSet = new Set<RemixMarketStyle>();
  const originalMatchesByKey = new Map<string, string>();
  const orphanLegOdds: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip summary/money/total-odds lines during per-leg extraction
    if (MONEY_OR_SUMMARY_RE.test(line)) continue;
    if (HIGH_PRIORITY_TOTAL_ODDS_RE.test(line)) continue;
    if (BARE_ODDS_LABEL_RE.test(line) && !detectMarketStylesInLine(line, sport).length) continue;

    // Detect fixture header ("Brentford vs Newcastle")
    const detectedFixture = extractFixtureFromLine(line);
    if (detectedFixture) {
      const key = normalizeFixtureKey(detectedFixture);
      currentFixture = detectedFixture;
      if (!originalMatchesByKey.has(key)) {
        originalMatchesByKey.set(key, detectedFixture);
      }
    }

    const lineStyles = detectMarketStylesInLine(line, sport);
    const lineOdds = extractDecimalOddsCandidates(line, { allowLarge: false });

    if (lineStyles.length > 0) {
      let matchedOdds = lineOdds.length > 0 ? lineOdds[lineOdds.length - 1] : null;
      if (
        matchedOdds === null &&
        lines[i + 1] &&
        !MONEY_OR_SUMMARY_RE.test(lines[i + 1]) &&
        !HIGH_PRIORITY_TOTAL_ODDS_RE.test(lines[i + 1])
      ) {
        const nextLine = lines[i + 1];
        const nextStyles = detectMarketStylesInLine(nextLine, sport);
        const nextOdds = extractDecimalOddsCandidates(nextLine, { allowLarge: false });
        if (nextStyles.length === 0 && nextOdds.length === 1 && nextLine.length <= 16) {
          matchedOdds = nextOdds[0];
          i += 1;
        }
      }

      const style = lineStyles[0];
      allowedStyleSet.add(style);

      // Deduplicate strictly by normalized fixture key (never add the same match twice)
      const fixtureForLeg = detectedFixture || currentFixture;
      const fixtureKey = fixtureForLeg ? normalizeFixtureKey(fixtureForLeg) : '';

      if (fixtureKey && legIndexByFixtureKey.has(fixtureKey)) {
        const existingIdx = legIndexByFixtureKey.get(fixtureKey)!;
        const existing = legs[existingIdx];
        if (existing.decimalOdds === null && matchedOdds !== null) {
          existing.decimalOdds = matchedOdds;
        }
        // Keep the existing leg — do not inflate leg count with duplicate headers/rows
        if (detectedFixture) {
          currentFixture = detectedFixture;
        }
        continue;
      }

      const newLeg: RemixLegTemplate = {
        index: legs.length,
        marketStyle: style,
        marketLabel: formatRemixMarketStyleLabel(style),
        rawText: line.slice(0, 80),
        decimalOdds: matchedOdds,
        line: extractLineNumberForStyle(line, style),
        ...(fixtureForLeg ? { originalMatch: fixtureForLeg } : {}),
      };
      const newIdx = legs.length;
      legs.push(newLeg);
      if (fixtureKey) {
        legIndexByFixtureKey.set(fixtureKey, newIdx);
      }
      // If fixture and market appeared on the same line, reset currentFixture for the next leg
      if (detectedFixture) {
        currentFixture = null;
      }
      continue;
    }

    // Attach bare odds line (e.g., "@1.18" or "1.43x") to the latest leg missing odds
    if (!detectedFixture && lineOdds.length === 1 && line.replace(/@?\d+\.\d{2}x?/gi, '').trim().length <= 4) {
      const targetLeg =
        currentFixture && legIndexByFixtureKey.has(normalizeFixtureKey(currentFixture))
          ? legs[legIndexByFixtureKey.get(normalizeFixtureKey(currentFixture))!]
          : legs.length > 0 && legs[legs.length - 1].decimalOdds === null
            ? legs[legs.length - 1]
            : null;
      if (targetLeg && targetLeg.decimalOdds === null) {
        targetLeg.decimalOdds = lineOdds[0];
      } else if (!targetLeg) {
        orphanLegOdds.push(lineOdds[0]);
      }
    }
  }

  // Re-index deduplicated legs cleanly
  for (let i = 0; i < legs.length; i++) {
    legs[i].index = i;
  }

  const detectedMarkets = Array.from(allowedStyleSet).map((s) => formatRemixMarketStyleLabel(s));
  const legCount = explicitLegCount || (legs.length > 0 ? legs.length : null);

  // Only multiply individual leg odds as a fallback when NO explicit Total Odds line was found
  let totalOdds: number | null = explicitTotalOdds;
  let totalOddsEstimated = false;
  let oddsWarning = '';

  const legOddsValues = legs
    .map((l) => l.decimalOdds)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 1.01 && v <= 100);
  const fallbackOddsList = legOddsValues.length > 0 ? legOddsValues : orphanLegOdds;

  if (totalOdds !== null) {
    totalOdds = Math.min(5000, Math.round(totalOdds * 100) / 100);
  } else if (fallbackOddsList.length > 0) {
    const denominator = legCount ?? fallbackOddsList.length;
    const minRequired = Math.ceil(denominator / 2);
    if (fallbackOddsList.length >= minRequired) {
      const product = fallbackOddsList.reduce((acc, o) => acc * o, 1);
      if (Number.isFinite(product) && product >= 1.05 && product <= 50000) {
        totalOdds = Math.min(5000, Math.round(product * 100) / 100);
        totalOddsEstimated = true;
      }
    } else {
      oddsWarning = `Only ${fallbackOddsList.length} of ${denominator} legs had readable odds — please confirm Target Total Odds manually below.`;
    }
  }

  const remixPattern: RemixPattern | null =
    allowedStyleSet.size > 0
      ? {
          legs,
          allowedMarketStyles: Array.from(allowedStyleSet),
          originalMatches: Array.from(originalMatchesByKey.values()),
          targetLegCount: legCount,
        }
      : null;

  const readable = totalOdds !== null || detectedMarkets.length > 0;
  let note = '';
  if (totalOdds !== null && detectedMarkets.length > 0) {
    note = `${totalOddsEstimated ? 'Estimated' : 'Scanned'} ${totalOdds.toFixed(2)}x${legCount ? ` (${legCount} legs)` : ''} locally across exact markets: ${detectedMarkets.join(', ')}. Review or tweak below before generating.`;
  } else if (totalOdds !== null) {
    note = `${totalOddsEstimated ? 'Estimated' : 'Scanned'} ${totalOdds.toFixed(2)}x${legCount ? ` (${legCount} legs)` : ''} total odds locally. Add exact locked markets below if needed.`;
  } else if (detectedMarkets.length > 0) {
    note =
      oddsWarning ||
      `Detected exact markets locally (${detectedMarkets.join(', ')}), but Total Odds looked blurry — enter Target Total Odds manually below.`;
  } else {
    note = 'No clear odds or market names found in this screenshot. Enter Target Total Odds and lock exact markets manually below.';
  }

  return {
    readable,
    totalOdds,
    totalOddsEstimated,
    legCount,
    detectedMarkets,
    remixPattern,
    rawText: lines.join('\n'),
    note,
  };
}

/**
 * Pre-processes a slip screenshot on an HTML canvas (downscale, grayscale, contrast boost,
 * and automatic inversion for dark-mode SportyBet/Bet9ja screenshots).
 */
export async function preprocessSlipImageForOcr(file: File): Promise<Blob | File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode slip image.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    const MAX_WIDTH = 1600;
    const scale = srcW > MAX_WIDTH ? MAX_WIDTH / srcW : 1;
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const imageData = ctx.getImageData(0, 0, targetW, targetH);
    const data = imageData.data;

    // First pass: measure mean luminance to detect dark-mode slips (SportyBet / Bet9ja)
    let lumSum = 0;
    const pixelCount = targetW * targetH;
    for (let i = 0; i < data.length; i += 4) {
      lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const isDarkMode = pixelCount > 0 && lumSum / pixelCount < 128;

    // Second pass: grayscale + gentle contrast boost (+ auto-invert dark-mode text)
    const contrast = 1.35;
    for (let i = 0; i < data.length; i += 4) {
      let gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (isDarkMode) gray = 255 - gray;
      gray = (gray - 128) * contrast + 128;
      if (gray < 0) gray = 0;
      else if (gray > 255) gray = 255;
      data[i] = gray;
      data[i + 1] = gray;
      data[i + 2] = gray;
      data[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    return blob || file;
  } catch {
    return file;
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignore
    }
  }
}

export async function scanSlipImageLocally(
  file: File,
  sport: 'football' | 'basketball',
  onProgress?: (pct: number, statusLabel: string) => void
): Promise<LocalSlipParseResult> {
  onProgress?.(5, 'Preparing image…');
  const preprocessed = await preprocessSlipImageForOcr(file);

  onProgress?.(12, 'Loading OCR engine…');
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      const p = typeof msg.progress === 'number' ? msg.progress : 0;
      if (msg.status === 'recognizing text') {
        const mapped = Math.min(96, Math.max(25, Math.round(25 + p * 70)));
        onProgress?.(mapped, 'Scanning slip locally…');
      } else if (msg.status === 'loading tesseract core' || msg.status === 'loading language traineddata') {
        const mapped = Math.min(24, Math.max(12, Math.round(12 + p * 12)));
        onProgress?.(mapped, 'Loading OCR engine…');
      }
    },
  });

  try {
    const result = await worker.recognize(preprocessed);
    const rawText = result?.data?.text || '';
    onProgress?.(98, 'Parsing slip markets…');
    const parsed = parseSlipOcrText(rawText, sport);
    onProgress?.(100, 'Done');
    return parsed;
  } finally {
    await worker.terminate().catch(() => {
      // ignore termination cleanup error
    });
  }
}
