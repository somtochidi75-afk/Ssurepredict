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

const TOTAL_ODDS_LABEL_RE =
  /\b(total\s*odds?|combined\s*odds?|odds?\s*total|overall\s*odds?|est\.?\s*odds?|accum(?:ulated|ulator)?\s*odds?|max\s*odds?|total\s*odd)\b/i;

const LEG_COUNT_RE =
  /\b(\d{1,2})\s*(?:selections?|events?|legs?|matches?|picks?|games?|folds?)\b|\b(?:multiple|accumulator|acca)\s*\(\s*(\d{1,2})\s*\)/i;

const FIXTURE_RE =
  /([A-Za-z][A-Za-z0-9.'&\-\s]{1,34}?)\s+(?:vs\.?|v\.?|-)\s+([A-Za-z][A-Za-z0-9.'&\-\s]{1,34}?)(?=$|\s*\||\s{2,}|\s+\d{1,2}\.\d{2})/;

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
    .replace(/\b[lI|]\s*[.,]\s*(\d{1,2})\b/g, '1.$1')
    .replace(/\b[Oo]\s*[.,]\s*([05])\b/g, '0.$1')
    .replace(/(\d)\s*,\s*(\d{1,2})\b/g, '$1.$2')
    .replace(/(\d)\s*\.\s*(\d{2})\b/g, '$1.$2')
    .replace(/\b1\s+X\b/gi, '1X')
    .replace(/\bX\s+2\b/gi, 'X2')
    .replace(/\b1\s+UP\b/gi, '1UP')
    .replace(/\b2\s+UP\b/gi, '2UP')
    .replace(/\bO\s*\/\s*U\b/gi, 'Over/Under')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyFixtureText(home: string, away: string): boolean {
  const combined = `${home} ${away}`.toLowerCase();
  if (home.trim().length < 2 || away.trim().length < 2) return false;
  if (
    /\b(over|under|btts|gg|ng|double\s*chance|draw\s*no\s*bet|full\s*time|half\s*time|1x2|moneyline|spread|total|odds?|stake|payout|selection|result|won|lost|settled|pending|live|goals?|points?|corners?|cards?|handicap)\b/i.test(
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
  // Strip explicit goal/point line tokens (e.g., "Over 1.5", "Under 3.5", "O 2.5") and times ("19:30")
  const scrubbed = line
    .replace(/\b(?:over|under|o|u)\s*[0-9]+(?:\.[0-9]+)?(?:\s*goals?)?/gi, ' ')
    .replace(/\b(?:spread|line|hcp|ah|eh)\s*[+-]?[0-9]+(?:\.[0-9]+)?/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/@\s*/g, ' ');

  const matches = scrubbed.match(/\b(\d{1,4}\.\d{2})\b/g) || [];
  const results: number[] = [];
  for (const token of matches) {
    const val = Number(token);
    if (!Number.isFinite(val)) continue;
    if (allowLarge) {
      if (val >= 1.05 && val <= 50000) results.push(Math.round(val * 100) / 100);
    } else if (val >= 1.01 && val <= 100) {
      results.push(Math.round(val * 100) / 100);
    }
  }
  return results;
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

  // Standalone Home Win / Away Win / Draw (avoid false positives on generic words)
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
  } else if (/^\s*(?:DRAW|X)\s+(?:\d{1,2}\.\d{2})\s*$/i.test(line)) {
    add('DRAW');
  } else if (/^\s*HOME\s+(?:\d{1,2}\.\d{2})\s*$/i.test(line)) {
    add('HOME_WIN');
  } else if (/^\s*AWAY\s+(?:\d{1,2}\.\d{2})\s*$/i.test(line)) {
    add('AWAY_WIN');
  }

  // Fallback check via canonical normalizer for compact market strings like "GG - Yes"
  if (styles.length === 0 && !TOTAL_ODDS_LABEL_RE.test(line) && !MONEY_OR_SUMMARY_RE.test(line)) {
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
 * Mirrors exact standalone market styles and never invents unrequested markets.
 */
export function parseSlipOcrText(
  rawText: string,
  sport: 'football' | 'basketball' = 'football'
): LocalSlipParseResult {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(normalizeOcrLine)
    .filter((l) => l.length > 0);

  let explicitTotalOdds: number | null = null;
  let explicitLegCount: number | null = null;
  let lastFixture: string | null = null;

  const legs: RemixLegTemplate[] = [];
  const allowedStyleSet = new Set<RemixMarketStyle>();
  const originalMatchesSet = new Set<string>();
  const standaloneLegOdds: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 1. Check explicit leg count (e.g., "5 Selections", "Multiple (4)")
    const countMatch = line.match(LEG_COUNT_RE);
    if (countMatch) {
      const countVal = Number(countMatch[1] || countMatch[2]);
      if (Number.isInteger(countVal) && countVal >= 1 && countVal <= 60) {
        explicitLegCount = countVal;
      }
    }

    // 2. Check explicit total odds (on same line or next line)
    if (TOTAL_ODDS_LABEL_RE.test(line)) {
      const sameLineOdds = extractDecimalOddsCandidates(line, { allowLarge: true });
      if (sameLineOdds.length > 0) {
        explicitTotalOdds = sameLineOdds[sameLineOdds.length - 1];
        continue;
      }
      const nextLine = lines[i + 1];
      if (nextLine && !TOTAL_ODDS_LABEL_RE.test(nextLine)) {
        const nextLineOdds = extractDecimalOddsCandidates(nextLine, { allowLarge: true });
        if (nextLineOdds.length > 0) {
          explicitTotalOdds = nextLineOdds[0];
          i += 1;
          continue;
        }
      }
      continue;
    }

    // Skip currency / stake / payout summary lines so amounts aren't mistaken for odds
    if (MONEY_OR_SUMMARY_RE.test(line)) {
      continue;
    }

    // 3. Track fixture headers ("Arsenal vs Chelsea")
    const detectedFixture = extractFixtureFromLine(line);
    if (detectedFixture) {
      lastFixture = detectedFixture;
      originalMatchesSet.add(detectedFixture);
    }

    // 4. Detect exact market style(s) on this line
    const lineStyles = detectMarketStylesInLine(line, sport);
    const lineOdds = extractDecimalOddsCandidates(line, { allowLarge: false });

    if (lineStyles.length > 0) {
      // If odds appear on the next short line (common on stacked mobile slips), attach it
      let matchedOdds = lineOdds.length > 0 ? lineOdds[lineOdds.length - 1] : null;
      if (matchedOdds === null && lines[i + 1] && !MONEY_OR_SUMMARY_RE.test(lines[i + 1]) && !TOTAL_ODDS_LABEL_RE.test(lines[i + 1])) {
        const nextStyles = detectMarketStylesInLine(lines[i + 1], sport);
        const nextOdds = extractDecimalOddsCandidates(lines[i + 1], { allowLarge: false });
        if (nextStyles.length === 0 && nextOdds.length === 1 && lines[i + 1].length <= 14) {
          matchedOdds = nextOdds[0];
          i += 1;
        }
      }

      const style = lineStyles[0];
      allowedStyleSet.add(style);
      if (matchedOdds !== null) standaloneLegOdds.push(matchedOdds);
      legs.push({
        index: legs.length,
        marketStyle: style,
        marketLabel: formatRemixMarketStyleLabel(style),
        rawText: line.slice(0, 80),
        decimalOdds: matchedOdds,
        line: extractLineNumberForStyle(line, style),
        ...(lastFixture ? { originalMatch: lastFixture } : {}),
      });
      // Reset fixture after consuming it for this leg unless another line has no fixture
      if (detectedFixture) {
        lastFixture = null;
      }
      continue;
    }

    // Track standalone leg odds lines that weren't matched to a market label
    if (!detectedFixture && lineOdds.length === 1 && line.replace(/\d+\.\d{2}/g, '').trim().length <= 4) {
      standaloneLegOdds.push(lineOdds[0]);
      if (legs.length > 0 && legs[legs.length - 1].decimalOdds === null) {
        legs[legs.length - 1].decimalOdds = lineOdds[0];
      }
    }
  }

  let totalOdds: number | null = explicitTotalOdds;
  let totalOddsEstimated = false;
  if (!totalOdds && standaloneLegOdds.length >= 1) {
    const product = standaloneLegOdds.reduce((acc, o) => acc * o, 1);
    if (Number.isFinite(product) && product >= 1.05 && product <= 50000) {
      totalOdds = Math.min(5000, Math.round(product * 100) / 100);
      totalOddsEstimated = true;
    }
  } else if (totalOdds !== null) {
    totalOdds = Math.min(5000, Math.round(totalOdds * 100) / 100);
  }

  const detectedMarkets = Array.from(allowedStyleSet).map((s) => formatRemixMarketStyleLabel(s));
  const legCount = explicitLegCount || (legs.length > 0 ? legs.length : null);
  const remixPattern: RemixPattern | null =
    allowedStyleSet.size > 0
      ? {
          legs,
          allowedMarketStyles: Array.from(allowedStyleSet),
          originalMatches: Array.from(originalMatchesSet),
          targetLegCount: legCount,
        }
      : null;

  const readable = totalOdds !== null || detectedMarkets.length > 0;
  let note = '';
  if (totalOdds !== null && detectedMarkets.length > 0) {
    note = `${totalOddsEstimated ? 'Estimated' : 'Scanned'} ${totalOdds.toFixed(2)}x locally across exact markets: ${detectedMarkets.join(', ')}. Review or tweak below before generating.`;
  } else if (totalOdds !== null) {
    note = `${totalOddsEstimated ? 'Estimated' : 'Scanned'} ${totalOdds.toFixed(2)}x total odds locally. Add exact locked markets below if needed.`;
  } else if (detectedMarkets.length > 0) {
    note = `Detected exact markets locally (${detectedMarkets.join(', ')}), but Total Odds looked blurry — enter Target Total Odds manually below.`;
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
