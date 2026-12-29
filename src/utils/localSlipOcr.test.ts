import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlipOcrText } from './localSlipOcr';

describe('localSlipOcr deterministic slip parser', () => {
  it('parses SportyBet-style football OCR text into exact market styles, leg odds, and total odds', () => {
    const ocrSample = `
      Multiple (4)
      Arsenal vs Chelsea
      Over 1.5 Goals @ 1.24
      Liverpool vs Everton
      Double Chance 1X @1.18
      Barcelona vs Sevilla
      1X2 - 1UP 1 . 32
      Inter vs Milan
      BTTS - Yes 1.65x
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
    assert.equal(res.remixPattern?.legs.length, 4);
    assert.deepEqual(
      res.remixPattern?.legs.map((l) => l.decimalOdds),
      [1.24, 1.18, 1.32, 1.65]
    );
    // Must never invent corners, cards, or handicap
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('CORNERS'));
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('CARDS'));
    assert.ok(!res.remixPattern?.allowedMarketStyles.includes('HANDICAP'));
  });

  it('deduplicates repeated fixture lines (1 leg per match) and reads explicit Total Odds 14.83 on a 20-leg slip', () => {
    const lines = ['Accumulator (20)', 'Total Odds 14.83'];
    for (let i = 1; i <= 20; i++) {
      const home = `ClubA${i}`;
      const away = `ClubB${i}`;
      if (i === 1) {
        lines.push('Brentford vs Newcastle');
        lines.push('1X2 - 1UP');
        lines.push('brentford vs. newcastle');
        lines.push('1X2 - 1UP @ 1.18');
      } else {
        lines.push(`${home} vs ${away}`);
        lines.push(i % 2 === 0 ? `Over 1.5 Goals @1.14` : `Double Chance 1X 1 . 15`);
        // Repeat the same match row to simulate OCR duplicating header/summary lines
        lines.push(`${home} vs ${away}`);
        lines.push(i % 2 === 0 ? `Over 1.5 Goals` : `Double Chance 1X`);
      }
    }
    lines.push('Stake ₦1000.00');
    lines.push('Potential Win ₦14,830.00');

    const res = parseSlipOcrText(lines.join('\n'), 'football');
    assert.equal(res.readable, true);
    assert.equal(res.totalOdds, 14.83);
    assert.equal(res.totalOddsEstimated, false);
    assert.equal(res.legCount, 20);
    assert.equal(res.remixPattern?.legs.length, 20);
    assert.equal(res.remixPattern?.originalMatches.length, 20);
    // Ensure Brentford vs Newcastle kept its @ 1.18 odds without creating a duplicate leg
    const brentfordLegs = (res.remixPattern?.legs || []).filter((l) =>
      String(l.originalMatch || '').toLowerCase().includes('brentford')
    );
    assert.equal(brentfordLegs.length, 1);
    assert.equal(brentfordLegs[0].decimalOdds, 1.18);
  });

  it('emits a non-blocking partial-odds warning without guessing when no explicit Total Odds line is present', () => {
    const partial = `
      10 Selections
      Team1 vs Team2
      Over 1.5 Goals @1.18
      Team3 vs Team4
      Over 1.5 Goals 1.20x
      Team5 vs Team6
      Double Chance 1X
      Team7 vs Team8
      Double Chance X2
    `;
    const res = parseSlipOcrText(partial, 'football');
    assert.equal(res.readable, true);
    assert.equal(res.totalOdds, null);
    assert.equal(res.totalOddsEstimated, false);
    assert.equal(res.legCount, 10);
    assert.equal(res.remixPattern?.legs.length, 4);
    assert.match(res.note, /Partial odds read by OCR — confirm Target Total Odds below/i);
    assert.deepEqual(res.detectedMarkets, [
      'Over 1.5 Goals',
      'Double Chance 1X',
      'Double Chance X2',
    ]);
  });

  it('handles Bet9ja-style OCR quirks (commas, l.43, stacked odds) without inventing Total Odds when absent', () => {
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
    assert.equal(res.totalOdds, null);
    assert.equal(res.totalOddsEstimated, false);
    assert.equal(res.legCount, 3);
    assert.deepEqual(
      res.remixPattern?.legs.map((l) => l.decimalOdds),
      [1.43, 1.18, 1.38]
    );
    assert.deepEqual(res.detectedMarkets, [
      'Over 2.5 Goals',
      'Draw No Bet',
      'Under 3.5 Goals',
    ]);
  });

  it('reads stacked Total Odds lines even when labeled "Odds" or "Combined Odds"', () => {
    const ocrSample = `
      Arsenal vs Fulham
      Over 1.5 Goals @1.19
      Combined Odds
      14.83x
    `;
    const res = parseSlipOcrText(ocrSample, 'football');
    assert.equal(res.totalOdds, 14.83);
    assert.equal(res.totalOddsEstimated, false);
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
