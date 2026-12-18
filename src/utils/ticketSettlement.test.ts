import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateLegOutcome,
  evaluateTicketOutcome,
  type MatchSettlementSnapshot,
} from './ticketSettlement';

test('evaluates 1X2 won and lost on FINISHED matches', () => {
  const match: MatchSettlementSnapshot = {
    id: 'm1',
    status: 'FINISHED',
    homeScore: 2,
    awayScore: 1,
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
  };

  const homeWin = evaluateLegOutcome(
    { selectionId: 'm1:1X2:HOME', market: '1X2', marketLabel: '1X2', predictionLabel: 'Arsenal Win (1)' },
    match
  );
  assert.equal(homeWin.status, 'WON');
  assert.equal(homeWin.icon, '✅');
  assert.equal(homeWin.scoreText, '2-1');

  const awayWin = evaluateLegOutcome(
    { selectionId: 'm1:1X2:AWAY', market: '1X2', marketLabel: '1X2', predictionLabel: 'Chelsea Win (2)' },
    match
  );
  assert.equal(awayWin.status, 'LOST');
  assert.equal(awayWin.icon, '❌');
});

test('evaluates 1X2 - 1UP and 2UP early payout via goal timeline even if opponent draws later', () => {
  const match: MatchSettlementSnapshot = {
    id: 'm2',
    status: 'FINISHED',
    homeScore: 2,
    awayScore: 2,
    events: [
      { type: 'GOAL', minuteNumber: 12, teamSide: 'home' },
      { type: 'GOAL', minuteNumber: 28, teamSide: 'home' },
      { type: 'GOAL', minuteNumber: 55, teamSide: 'away' },
      { type: 'GOAL', minuteNumber: 88, teamSide: 'away' },
    ],
  };

  const home2Up = evaluateLegOutcome(
    { selectionId: 'm2:2UP:HOME', market: 'EARLY_PAYOUT', marketLabel: '1X2 - 2UP', predictionLabel: 'Home 2UP' },
    match
  );
  assert.equal(home2Up.status, 'WON');
  assert.equal(home2Up.icon, '✅');

  const away1Up = evaluateLegOutcome(
    { selectionId: 'm2:1UP:AWAY', market: 'EARLY_PAYOUT', marketLabel: '1X2 - 1UP', predictionLabel: 'Away 1UP' },
    match
  );
  assert.equal(away1Up.status, 'LOST');
  assert.equal(away1Up.icon, '❌');
});

test('evaluates LIVE monotonic early settlement for Over/Under and GG/NG', () => {
  const liveMatch: MatchSettlementSnapshot = {
    id: 'm3',
    status: 'LIVE',
    minute: "62'",
    homeScore: 2,
    awayScore: 1,
  };

  const over25 = evaluateLegOutcome(
    { selectionId: 'm3:OVER:2.5', market: 'OVER_UNDER', marketLabel: 'Over/Under', predictionLabel: 'Over 2.5 Goals', line: 2.5 },
    liveMatch
  );
  assert.equal(over25.status, 'WON');
  assert.equal(over25.icon, '✅');

  const under25 = evaluateLegOutcome(
    { selectionId: 'm3:UNDER:2.5', market: 'OVER_UNDER', marketLabel: 'Over/Under', predictionLabel: 'Under 2.5 Goals', line: 2.5 },
    liveMatch
  );
  assert.equal(under25.status, 'LOST');
  assert.equal(under25.icon, '❌');

  const bttsYes = evaluateLegOutcome(
    { selectionId: 'm3:GG:YES', market: 'GG_NG', marketLabel: 'GG/NG', shortPick: 'GG' },
    liveMatch
  );
  assert.equal(bttsYes.status, 'WON');
  assert.equal(bttsYes.icon, '✅');

  const liveHome = evaluateLegOutcome(
    { selectionId: 'm3:1X2:HOME', market: '1X2', marketLabel: '1X2', predictionLabel: 'Home Win (1)' },
    liveMatch
  );
  assert.equal(liveHome.status, 'LIVE');
  assert.equal(liveHome.icon, 'LIVE');
});

test('evaluates Double Chance, DNB, Combo, Handicap, and Postponed', () => {
  const drawMatch: MatchSettlementSnapshot = {
    id: 'm4',
    status: 'FINISHED',
    homeScore: 1,
    awayScore: 1,
  };

  assert.equal(
    evaluateLegOutcome({ selectionId: 'm4:DC:1X', market: 'DOUBLE_CHANCE', shortPick: '1X' }, drawMatch).status,
    'WON'
  );
  assert.equal(
    evaluateLegOutcome({ selectionId: 'm4:DNB:HOME', market: 'DRAW_NO_BET' }, drawMatch).status,
    'VOID'
  );
  assert.equal(
    evaluateLegOutcome(
      { selectionId: 'm4:DCOU15:1X', marketLabel: 'Double Chance & Over/Under 1.5', shortPick: '1X & O1.5' },
      drawMatch
    ).status,
    'WON'
  );

  const postponedMatch: MatchSettlementSnapshot = {
    id: 'm5',
    status: 'POSTPONED',
    homeScore: null,
    awayScore: null,
  };
  assert.equal(evaluateLegOutcome({ selectionId: 'm5:1X2:HOME', market: '1X2' }, postponedMatch).icon, '↩️');
});

test('evaluates overall ticket outcome summary correctly', () => {
  const matchMap: Record<string, MatchSettlementSnapshot> = {
    m1: { id: 'm1', status: 'FINISHED', homeScore: 2, awayScore: 0 },
    m2: { id: 'm2', status: 'FINISHED', homeScore: 1, awayScore: 2 },
    m3: { id: 'm3', status: 'UPCOMING', homeScore: null, awayScore: null },
  };

  const wonTicket = evaluateTicketOutcome(
    [
      { selectionId: 'm1:1X2:HOME', matchId: 'm1', market: '1X2' },
      { selectionId: 'm2:GG:YES', matchId: 'm2', market: 'GG_NG', shortPick: 'GG' },
    ],
    matchMap
  );
  assert.equal(wonTicket.overallStatus, 'WON');
  assert.equal(wonTicket.overallIcon, '✅');
  assert.equal(wonTicket.wonCount, 2);
  assert.equal(wonTicket.lostCount, 0);

  const missedTicket = evaluateTicketOutcome(
    [
      { selectionId: 'm1:1X2:HOME', matchId: 'm1', market: '1X2' },
      { selectionId: 'm2:1X2:HOME', matchId: 'm2', market: '1X2' },
      { selectionId: 'm3:1X2:HOME', matchId: 'm3', market: '1X2' },
    ],
    matchMap
  );
  assert.equal(missedTicket.overallStatus, 'LOST');
  assert.equal(missedTicket.overallIcon, '❌');
  assert.equal(missedTicket.wonCount, 1);
  assert.equal(missedTicket.lostCount, 1);
  assert.equal(missedTicket.pendingCount, 1);
});
