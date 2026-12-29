import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlipOcrText } from './localSlipOcr';

describe('localSlipOcr deterministic slip parser', () => {
  it('parses SportyBet-style football OCR text into exact market styles, leg odds, and total odds', () => {
    const ocrSample = `
      Multiple (4)
      Arsenal vs Chelsea
      Over 1.5 Goals 1.24
      Liverpool vs Everton
      Double Chance 1X 1.18
      Barcelona vs Sevilla
      1X2 - 1UP 1.32
      Inter vs Milan
      BTTS - Yes 1.65
      Total Odds 3.19
      Stake ₦500.00
      Potential Win ₦1,595.00
    `;
    const res = parseSlipOcrText(ocrSample, 'football');
    assert.equal(res.readable, true);
    assert.equal(res.totalOdds, 3.19);
    assert.equal(res.totalOddsEstimated, false);
    assert.equal(res.legCount, 4);
    assert.deepEqual(res.detectedMarkets, [
      'Over 1.5 Goals',
      'Double Chance 1X',
      '1X2 - 1UP',
      'BTTS - Yes',
    ]);
    assert.ok(res.remixPattern);
    assert.deepEqual(res.remixPattern?.allowedMarketStyles, [
      'OVER_1_5',
      'DOUBLE_CHANCE_1X',
      'EARLY_PAYOUT_1UP',
      'BTTS_YES',
    ]);
    assert.equal(res.remixPattern?.originalMatches.length, 4);
    // Must never invent corners, cards, or handicap
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('CORNERS'));
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('CARDS'));
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('HANDICAP'));
  });

  it('handles Bet9ja-style OCR quirks (commas, l.43, stacked odds, estimated total odds)', () => {
    const ocrSample = `
      Real Madrid v Valencia
      Over 2,5 Goals
      l.43
      Bayern Munich vs Bremen
      Draw No Bet 1,18
      Ajax vs PSV
      Under 3.5 Goals 1.38
    `;
    const res = parseSlipOcrText(ocrSample, 'football');
    assert.equal(res.readable, true);
    assert.equal(res.totalOddsEstimated, true);
    // 1.43 * 1.18 * 1.38 = 2.3286... => 2.33
    assert.equal(res.totalOdds, 2.33);
    assert.equal(res.legCount, 3);
    assert.deepEqual(res.detectedMarkets, [
      'Over 2.5 Goals',
      'Draw No Bet',
      'Under 3.5 Goals',
    ]);
  });

  it('distinguishes Double Chance 1X/X2/12, Home Win/Away Win, and BTTS Yes/No strictly', () => {
    const ocrSample = `
      Home Win 1.45
      Away Win 1.90
      Double Chance X2 1.28
      Double Chance 12 1.22
      BTTS - No 1.74
      Total Odds 7.45
      5 Selections
    `;
    const res = parseSlipOcrText(ocrSample, 'football');
    assert.equal(res.totalOdds, 7.45);
    assert.equal(res.legCount, 5);
    assert.deepEqual(res.remixPattern?.allowedMarketStyles, [
      'HOME_WIN',
      'AWAY_WIN',
      'DOUBLE_CHANCE_X2',
      'DOUBLE_CHANCE_12',
      'BTTS_NO',
    ]);
  });

  it('ignores currency stake/payout amounts and returns readable=false on blurry text', () => {
    const blurry = `
      Ticket ID 982311
      Stake ₦2000.00
      Potential Win ₦8450.50
      Bonus 100.00
    `;
    const res = parseSlipOcrText(blurry, 'football');
    assert.equal(res.readable, false);
    assert.equal(res.totalOdds, null);
    assert.deepEqual(res.detectedMarkets, []);
    assert.equal(res.remixPattern, null);
  });

  it('parses basketball slips cleanly without leaking football markets', () => {
    const ocrSample = `
      Lakers vs Celtics
      Moneyline (Home) 1.55
      Bucks vs Heat
      Point Spread -4.5 1.88
      Nuggets vs Suns
      Totals Over 224.5 1.91
      Total Odds 5.57
      3 Legs
    `;
    const res = parseSlipOcrText(ocrSample, 'basketball');
    assert.equal(res.readable, true);
    assert.equal(res.totalOdds, 5.57);
    assert.equal(res.legCount, 3);
    assert.deepEqual(res.remixPattern?.allowedMarketStyles, [
      'MONEYLINE_HOME',
      'SPREAD',
      'TOTAL_OVER',
    ]);
  });
});
