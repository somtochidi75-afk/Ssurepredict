import test from 'node:test';
import assert from 'node:assert/strict';

import {
  americanToDecimalOdds,
  buildBasketballProjectedScore,
  buildBasketballTicket,
  computeBasketballProjection,
  generateBasketballSelections,
  parseRecordWinPct,
  type BasketballMatch,
} from './basketballEngine.ts';
import { isCombinedOutcomeSelection } from './analyticsEngine.ts';
import { getCompetitionRegion } from './src/utils/competitionRegions.ts';

function makeMatch(overrides: Partial<BasketballMatch> = {}): BasketballMatch {
  return {
    id: 'bb-nba-1',
    sport: 'basketball',
    competitionId: 'nba',
    competition: 'NBA',
    region: 'North America',
    competitionLogo: null,
    date: '2026-12-23',
    kickoff: '01:30',
    timezone: 'Africa/Lagos',
    isoTimestamp: '2026-12-23T00:30:00.000Z',
    homeTeam: 'Boston Celtics',
    awayTeam: 'Miami Heat',
    homeLogo: null,
    awayLogo: null,
    homeScore: null,
    awayScore: null,
    status: 'UPCOMING',
    statusDetail: 'Scheduled',
    minute: null,
    homeRecord: '22-6',
    awayRecord: '13-15',
    sourceProvider: 'ESPN',
    lastUpdated: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

test('parseRecordWinPct parses records with mild shrinkage', () => {
  assert.equal(parseRecordWinPct(null), null);
  assert.equal(parseRecordWinPct('bad'), null);
  const strong = parseRecordWinPct('22-6');
  const weak = parseRecordWinPct('6-22');
  assert.ok(strong !== null && weak !== null);
  assert.ok(strong > 0.7 && strong < 0.85);
  assert.ok(weak > 0.15 && weak < 0.35);
  assert.equal(parseRecordWinPct('10-10'), 0.5);
});

test('americanToDecimalOdds converts American, EVEN, and decimal odds', () => {
  assert.equal(americanToDecimalOdds(-110), 1.91);
  assert.equal(americanToDecimalOdds(+150), 2.5);
  assert.equal(americanToDecimalOdds('EVEN'), 2.0);
  assert.equal(americanToDecimalOdds('1.82'), 1.82);
  assert.equal(americanToDecimalOdds(null), null);
});

test('computeBasketballProjection derives transparent probabilities with and without bookmaker odds', () => {
  const noOdds = makeMatch({ rawOdds: null });
  const projNoOdds = computeBasketballProjection(noOdds);
  assert.equal(projNoOdds.usedBookmakerOdds, false);
  assert.ok(projNoOdds.homeWinPct > projNoOdds.awayWinPct);
  assert.ok(projNoOdds.projectedTotalPts > 180 && projNoOdds.projectedTotalPts < 270);
  assert.equal(Math.round(projNoOdds.homeWinPct + projNoOdds.awayWinPct), 100);

  const withOdds = makeMatch({
    rawOdds: {
      provider: 'DraftKings',
      updatedAt: '2026-12-22T12:00:00.000Z',
      isLive: false,
      spreadLine: -7.5,
      overUnderLine: 218.5,
      homeMoneyline: -300,
      awayMoneyline: 245,
      spreadHomeOdds: -110,
      spreadAwayOdds: -110,
      overOdds: -110,
      underOdds: -110,
    },
  });
  const projWithOdds = computeBasketballProjection(withOdds);
  assert.equal(projWithOdds.usedBookmakerOdds, true);
  assert.ok(projWithOdds.homeWinPct > 65);
  assert.ok(Math.abs(projWithOdds.projectedTotalPts - 218.5) < 12);
});

test('generateBasketballSelections emits only standalone single markets with zero combo legs', () => {
  const match = makeMatch({
    rawOdds: {
      provider: 'DraftKings',
      updatedAt: '2026-12-22T12:00:00.000Z',
      isLive: false,
      spreadLine: -6.5,
      overUnderLine: 224.5,
      homeMoneyline: -250,
      awayMoneyline: 205,
    },
  });
  const selections = generateBasketballSelections(match);
  assert.ok(selections.length >= 6);

  const markets = new Set(selections.map((s) => s.market));
  assert.ok(markets.has('1X2')); // Moneyline
  assert.ok(markets.has('HANDICAP')); // Spread / Handicap
  assert.ok(markets.has('OVER_UNDER')); // Totals (Points)

  for (const sel of selections) {
    assert.equal(isCombinedOutcomeSelection(sel, match), false, `Unexpected combo leg: ${sel.selectionLabel}`);
    assert.ok(sel.decimalOdds >= 1.04 && sel.decimalOdds <= 15);
    assert.ok(sel.estimatedProb >= 4 && sel.estimatedProb <= 96);
    assert.ok(sel.whyProbability && sel.whyProbability.length > 0);
  }
});

test('buildBasketballTicket enforces strictly one leg per game across all modes', () => {
  const pool = [
    makeMatch({ id: 'bb-1', homeTeam: 'Lakers', awayTeam: 'Suns', homeRecord: '19-10', awayRecord: '12-16' }),
    makeMatch({ id: 'bb-2', homeTeam: 'Celtics', awayTeam: 'Bulls', homeRecord: '22-6', awayRecord: '10-18' }),
    makeMatch({ id: 'bb-3', homeTeam: 'Nuggets', awayTeam: 'Jazz', homeRecord: '20-9', awayRecord: '8-20' }),
    makeMatch({ id: 'bb-4', homeTeam: 'Bucks', awayTeam: 'Pistons', homeRecord: '18-11', awayRecord: '11-18' }),
    makeMatch({ id: 'bb-5', homeTeam: 'Thunder', awayTeam: 'Spurs', homeRecord: '23-5', awayRecord: '14-14' }),
  ].map((match) => ({ match, selections: generateBasketballSelections(match) }));

  for (const ticketMode of ['combined', 'per-leg', 'auto-surest'] as const) {
    const ticket = buildBasketballTicket(pool, '2026-12-22', {
      ticketMode,
      targetOdds: 3.0,
      minSuccessRate: 60,
      targetSuccessRate: 60,
      scheduleScope: 'all',
    });
    assert.equal(ticket.sport, 'basketball');
    assert.ok(ticket.legs.length >= 1, `Expected legs for mode ${ticketMode}`);
    const matchIds = new Set(ticket.legs.map((l) => l.matchId));
    assert.equal(matchIds.size, ticket.legs.length, `Duplicate match found in mode ${ticketMode}`);
  }
});

test('buildBasketballProjectedScore returns projected points, 3 alternatives, absence note, and <=6 lines', () => {
  const healthy = makeMatch({ keyPlayerAbsences: [] });
  const injured = makeMatch({
    keyPlayerAbsences: [
      {
        playerName: 'Jayson Tatum',
        teamSide: 'home',
        teamName: 'Boston Celtics',
        position: 'SF',
        role: 'top_scorer',
        reason: 'injury',
        statusText: 'Out - Ankle sprain',
        source: 'injuries',
      },
    ],
  });

  const healthyProj = buildBasketballProjectedScore(healthy);
  const injuredProj = buildBasketballProjectedScore(injured);

  assert.equal(healthyProj.projectionType, 'PROJECTED_FINAL_SCORE');
  assert.ok(healthyProj.projectedTotalPoints > 150);
  assert.equal(healthyProj.alternatives.length, 3);
  assert.ok(healthyProj.whyThisProjection.length <= 6);
  assert.equal(healthyProj.keyAbsences.impacted, false);

  assert.equal(injuredProj.keyAbsences.impacted, true);
  assert.ok(injuredProj.projectedHomePoints < healthyProj.projectedHomePoints);
  assert.ok(injuredProj.whyThisProjection.length <= 6);
  assert.ok(
    injuredProj.whyThisProjection.some((line) => line.includes('Jayson Tatum')),
    'Expected absence mention in whyThisProjection'
  );
});

test('getCompetitionRegion classifies expanded football and basketball leagues accurately', () => {
  assert.equal(getCompetitionRegion('ksa.1', 'Saudi Pro League', 'football'), 'Middle East & Asia');
  assert.equal(getCompetitionRegion('afc.champions', 'AFC Champions League', 'football'), 'Middle East & Asia');
  assert.equal(getCompetitionRegion('jpn.1', 'J.League', 'football'), 'Middle East & Asia');

  assert.equal(getCompetitionRegion('bra.1', 'Brasileirao Serie A', 'football'), 'Americas');
  assert.equal(getCompetitionRegion('arg.1', 'Argentine Primera', 'football'), 'Americas');
  assert.equal(getCompetitionRegion('mex.1', 'Liga MX', 'football'), 'Americas');
  assert.equal(getCompetitionRegion('usa.1', 'MLS', 'football'), 'Americas');
  assert.equal(getCompetitionRegion('conmebol.libertadores', 'Copa Libertadores', 'football'), 'Americas');

  assert.equal(getCompetitionRegion('caf.champions', 'CAF Champions League', 'football'), 'Africa');
  assert.equal(getCompetitionRegion('nga.1', 'NPFL', 'football'), 'Africa');
  assert.equal(getCompetitionRegion('rsa.1', 'South African Premiership', 'football'), 'Africa');
  assert.equal(getCompetitionRegion('egy.1', 'Egyptian Premier League', 'football'), 'Africa');
  assert.equal(getCompetitionRegion('mar.1', 'Botola Pro', 'football'), 'Africa');

  assert.equal(getCompetitionRegion('eng.1', 'English Premier League', 'football'), 'Europe');
  assert.equal(getCompetitionRegion('uefa.champions', 'UEFA Champions League', 'football'), 'Europe');

  assert.equal(getCompetitionRegion('nba', 'NBA', 'basketball'), 'North America');
  assert.equal(getCompetitionRegion('nba-development', 'NBA G League', 'basketball'), 'North America');
  assert.equal(getCompetitionRegion('wnba', 'WNBA', 'basketball'), 'North America');
  assert.equal(getCompetitionRegion('mens-college-basketball', 'NCAA Division I', 'basketball'), 'North America');
  assert.equal(getCompetitionRegion('euroleague', 'EuroLeague', 'basketball'), 'Europe');
  assert.equal(getCompetitionRegion('eurocup', 'EuroCup', 'basketball'), 'Europe');
  assert.equal(getCompetitionRegion('nbl', 'NBL', 'basketball'), 'Oceania');
  assert.equal(getCompetitionRegion('fiba', 'FIBA International', 'basketball'), 'International');
});
