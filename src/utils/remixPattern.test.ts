import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REMIX_MIN_CONFIDENCE_PCT,
  appendRemixPatternExplanation,
  buildSlipBlueprint,
  classifySelectionMarketStyle,
  computeRemixToleranceBand,
  deduplicateDecodedLegs,
  formatRemixComparisonSummary,
  isHardBlockedRemixStyle,
  isSameFixtureAsOriginal,
  isSurePredictShareCode,
  normalizeBookingCode,
  normalizeRemixMarketStyle,
  sanitizeRemixPattern,
} from './remixPattern.ts';

describe('remixPattern helpers', () => {
  it('normalizes exact market styles and detects hard-blocked categories', () => {
    assert.equal(normalizeRemixMarketStyle('Over 1.5 Goals'), 'over_1_5');
    assert.equal(normalizeRemixMarketStyle('1X2 - 1UP'), '1x2_1up');
    assert.equal(normalizeRemixMarketStyle('Double Chance 1X'), 'double_chance_1x');
    assert.equal(normalizeRemixMarketStyle('Double Chance X2'), 'double_chance_x2');
    assert.equal(normalizeRemixMarketStyle('BTTS - Yes'), 'btts_yes');
    assert.equal(normalizeRemixMarketStyle('Draw No Bet'), 'draw_no_bet');
    assert.equal(normalizeRemixMarketStyle('Asian Handicap -1.5'), 'handicap');
    assert.equal(normalizeRemixMarketStyle('Total Corners Over 8.5'), 'corners');
    assert.equal(normalizeRemixMarketStyle('Yellow Cards Over 3.5'), 'cards');

    assert.equal(isHardBlockedRemixStyle('handicap'), true);
    assert.equal(isHardBlockedRemixStyle('corners'), true);
    assert.equal(isHardBlockedRemixStyle('cards'), true);
    assert.equal(isHardBlockedRemixStyle('over_1_5'), false);
  });

  it('classifies generated football and basketball selections accurately', () => {
    assert.equal(classifySelectionMarketStyle('Total Goals', 'Over 1.5', 'football'), 'over_1_5');
    assert.equal(classifySelectionMarketStyle('Double Chance', 'Home or Draw (1X)', 'football'), 'double_chance_1x');
    assert.equal(classifySelectionMarketStyle('Match Result', 'Home Win', 'football'), 'home_win');
    assert.equal(classifySelectionMarketStyle('Total Points', 'Over 215.5', 'basketball'), 'basketball_total_over');
    assert.equal(classifySelectionMarketStyle('Moneyline', 'Boston Celtics Win', 'basketball'), 'basketball_moneyline');
    assert.equal(classifySelectionMarketStyle('Corners', 'Over 9.5', 'football'), 'corners');
  });

  it('strips hard-blocked markets during pattern sanitization and enforces >= 72% floor', () => {
    const clean = sanitizeRemixPattern({
      source: 'image',
      totalOdds: 14.83,
      legCount: 6,
      allowedMarketStyles: ['over_1_5', '1x2_1up', 'double_chance_1x', 'corners', 'handicap', 'cards'],
      marketMix: { over_1_5: 3, double_chance_1x: 2, corners: 1 },
      minConfidencePct: 55,
      originalMatches: ['Arsenal vs Chelsea', 'Arsenal vs Chelsea'],
    });

    assert.ok(clean);
    assert.deepEqual(clean.allowedMarketStyles, ['over_1_5', '1x2_1up', 'double_chance_1x']);
    assert.equal(clean.marketMix.corners, undefined);
    assert.equal(clean.minConfidencePct, REMIX_MIN_CONFIDENCE_PCT);
    assert.equal(clean.originalMatches.length, 1);
    assert.deepEqual(clean.blockedRemoved?.sort(), ['cards', 'corners', 'handicap']);
  });

  it('excludes original slip matches regardless of punctuation or team suffixes', () => {
    assert.equal(
      isSameFixtureAsOriginal('Arsenal FC', 'Chelsea', ['Arsenal vs Chelsea']),
      true,
    );
    assert.equal(
      isSameFixtureAsOriginal('Brentford', 'Newcastle United', ['Brentford v Newcastle']),
      true,
    );
    assert.equal(
      isSameFixtureAsOriginal('Liverpool', 'Everton', ['Arsenal vs Chelsea']),
      false,
    );
  });

  it('builds slip blueprint and deduplicates decoded legs (1 leg per match)', () => {
    const deduped = deduplicateDecodedLegs([
      {
        match: 'Brentford vs Newcastle',
        market: 'Total Goals',
        selection: 'Over 1.5',
        marketStyle: 'over_1_5',
        odds: 1.25,
        supported: true,
      },
      {
        match: 'Brentford vs. Newcastle United',
        market: 'Double Chance',
        selection: '1X',
        marketStyle: 'double_chance_1x',
        odds: 1.4,
        supported: true,
      },
      {
        match: 'Aston Villa vs Fulham',
        market: '1X2 - 1UP',
        selection: 'Home',
        marketStyle: '1x2_1up',
        odds: 1.5,
        supported: true,
      },
    ]);
    assert.equal(deduped.length, 2);

    const bp = buildSlipBlueprint(deduped, 14.83);
    assert.equal(bp.totalOdds, 14.83);
    assert.equal(bp.legCount, 2);
    assert.equal(bp.oddsBandMin, 1.25);
    assert.equal(bp.oddsBandMax, 1.5);
    assert.equal(bp.marketMix.over_1_5, 1);
    assert.equal(bp.marketMix['1x2_1up'], 1);
  });

  it('normalizes booking codes and appends plain-English pattern explanation', () => {
    assert.equal(normalizeBookingCode(' sp-ab12cd '), 'SP-AB12CD');
    assert.equal(isSurePredictShareCode('sp-ab12cd'), true);
    assert.equal(isSurePredictShareCode('B9J4X1'), false);

    const explained = appendRemixPatternExplanation(
      'Strong scoring trend.',
      'over_1_5',
      78.4,
      1.24,
      72,
    );
    assert.match(explained, /Strong scoring trend/);
    assert.match(explained, /Mirrors the locked Over 1\.5 Goals slot/);
    assert.match(explained, /78\.4%/);
  });

  it('computes approximate ±15% leg and ±18% odds tolerance bands and formats comparison copy', () => {
    const band20 = computeRemixToleranceBand(20, 49, 30);
    assert.equal(band20.minLegs, 17);
    assert.equal(band20.maxLegs, 23);
    assert.ok(band20.minOdds >= 40 && band20.minOdds <= 41);
    assert.ok(band20.maxOdds >= 57 && band20.maxOdds <= 58.5);

    const band1 = computeRemixToleranceBand(1, 1.5, 30);
    assert.equal(band1.minLegs, 1);
    assert.equal(band1.maxLegs, 1);

    const summary = formatRemixComparisonSummary(46.2, 19, 49, 20);
    assert.equal(summary, 'Generated ~46.2x (19 legs) vs ~49x (20-leg reference)');
  });
});
