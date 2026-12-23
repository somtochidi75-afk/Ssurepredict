import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeScheduleScopeFromDates,
  formatMultiScheduleScopeLabel,
  parseScheduleDates,
  toggleSelectedDate,
} from './scheduleDates.ts';
import {
  buildGameTicket,
  normalizeScheduleScope,
  type NormalizedMatch,
  type OddsSelection,
} from '../../analyticsEngine.ts';
import {
  buildBasketballTicket,
  generateBasketballSelections,
  type BasketballMatch,
} from '../../basketballEngine.ts';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const DAY_AFTER = '2026-12-25';

function makeFootballEntry(id: string, date: string, home: string, away: string) {
  const match: NormalizedMatch = {
    id,
    competitionId: 'eng.1',
    competition: 'English Premier League',
    competitionLogo: null,
    season: '2026',
    date,
    kickoff: '15:00',
    timezone: 'Africa/Lagos',
    isoTimestamp: `${date}T14:00:00.000Z`,
    homeTeam: home,
    awayTeam: away,
    homeLogo: null,
    awayLogo: null,
    homeScore: null,
    awayScore: null,
    status: 'UPCOMING',
    statusDetail: 'Scheduled',
    minute: null,
    venue: null,
    homeForm: null,
    awayForm: null,
    odds: null,
    stats: [],
    externalUrl: null,
    source: 'ESPN',
    lastUpdated: `${TODAY}T10:00:00.000Z`,
  };
  const selections: OddsSelection[] = [
    {
      id: `${id}:DC:1X`,
      matchId: id,
      market: 'DOUBLE_CHANCE',
      marketLabel: 'Double Chance',
      selectionKey: '1X',
      selectionLabel: `${home} or Draw (1X)`,
      shortPick: '1X',
      line: null,
      americanOdds: '-350',
      decimalOdds: 1.29,
      impliedProb: 77.5,
      modelProb: 79,
      estimatedProb: 79,
      provider: 'DraftKings',
      isLiveOdds: false,
    },
  ];
  return { match, selections };
}

function makeBasketballEntry(id: string, date: string, home: string, away: string) {
  const match: BasketballMatch = {
    id,
    sport: 'basketball',
    competitionId: 'nba',
    competition: 'NBA',
    region: 'North America',
    competitionLogo: null,
    date,
    kickoff: '01:00',
    timezone: 'Africa/Lagos',
    isoTimestamp: `${date}T00:00:00.000Z`,
    homeTeam: home,
    awayTeam: away,
    homeLogo: null,
    awayLogo: null,
    homeScore: null,
    awayScore: null,
    status: 'UPCOMING',
    statusDetail: 'Scheduled',
    minute: null,
    homeRecord: '20-8',
    awayRecord: '12-16',
    sourceProvider: 'ESPN',
    lastUpdated: `${TODAY}T10:00:00.000Z`,
  };
  return { match, selections: generateBasketballSelections(match) };
}

test('parseScheduleDates supports arrays, comma-separated strings, aliases, and deduplication', () => {
  assert.deepEqual(parseScheduleDates(undefined, 'all', TODAY), []);
  assert.deepEqual(parseScheduleDates(undefined, 'upcoming', TODAY), []);
  assert.deepEqual(parseScheduleDates(undefined, 'today', TODAY), [TODAY]);
  assert.deepEqual(parseScheduleDates(undefined, 'tomorrow', TODAY), [TOMORROW]);
  assert.deepEqual(parseScheduleDates(['2026-12-25', '2026-12-23', '2026-12-23'], undefined, TODAY), [
    TODAY,
    DAY_AFTER,
  ]);
  assert.deepEqual(parseScheduleDates(undefined, '2026-12-24,2026-12-23', TODAY), [TODAY, TOMORROW]);
  assert.deepEqual(parseScheduleDates(['today', 'tomorrow'], undefined, TODAY), [TODAY, TOMORROW]);
});

test('toggleSelectedDate toggles dates on/off and returns empty array when last date is deselected', () => {
  let sel = toggleSelectedDate([], TODAY);
  assert.deepEqual(sel, [TODAY]);
  sel = toggleSelectedDate(sel, TOMORROW);
  assert.deepEqual(sel, [TODAY, TOMORROW]);
  sel = toggleSelectedDate(sel, TODAY);
  assert.deepEqual(sel, [TOMORROW]);
  sel = toggleSelectedDate(sel, TOMORROW);
  assert.deepEqual(sel, []);
});

test('encodeScheduleScopeFromDates and formatMultiScheduleScopeLabel keep clean canonical labels', () => {
  assert.equal(encodeScheduleScopeFromDates([], TODAY), 'all');
  assert.equal(encodeScheduleScopeFromDates([TODAY], TODAY), 'today');
  assert.equal(encodeScheduleScopeFromDates([TOMORROW], TODAY), 'tomorrow');
  assert.equal(encodeScheduleScopeFromDates([DAY_AFTER], TODAY), DAY_AFTER);
  assert.equal(encodeScheduleScopeFromDates([TOMORROW, TODAY], TODAY), `${TODAY},${TOMORROW}`);

  assert.equal(formatMultiScheduleScopeLabel(`${TODAY},${TOMORROW}`, TODAY), 'Today + Tomorrow');
  const twoLater = formatMultiScheduleScopeLabel('2026-12-26,2026-12-27', TODAY);
  assert.ok(twoLater.startsWith('2 days ('));
  const fourLater = formatMultiScheduleScopeLabel(
    '2026-12-26,2026-12-27,2026-12-28,2026-12-29',
    TODAY
  );
  assert.ok(fourLater.includes('+1'));
  assert.equal(normalizeScheduleScope(undefined, TODAY, [TOMORROW, TODAY]), `${TODAY},${TOMORROW}`);
});

test('buildGameTicket pools qualifying matches across multiple selected dates and deduplicates by match ID', () => {
  const mToday = makeFootballEntry('f-today', TODAY, 'Arsenal', 'Chelsea');
  const mTomorrow = makeFootballEntry('f-tom', TOMORROW, 'Liverpool', 'Everton');
  const mLater = makeFootballEntry('f-later', DAY_AFTER, 'Spurs', 'Villa');

  // Include intentional duplicate of mTomorrow to confirm match-ID deduplication
  const ticket = buildGameTicket([mToday, mTomorrow, mTomorrow, mLater], TODAY, {
    ticketMode: 'auto-surest',
    targetOdds: 1.65,
    minSuccessRate: 0,
    targetSuccessRate: 0,
    scheduleScope: 'all',
    dates: [TODAY, TOMORROW],
  });

  assert.equal(ticket.availableMatchesCount, 2);
  const legMatchIds = new Set(ticket.legs.map((l) => l.matchId));
  assert.equal(legMatchIds.size, ticket.legs.length);
  assert.ok(!legMatchIds.has('f-later'), 'Should exclude fixtures outside selected dates');
  assert.equal(ticket.scheduleScope, `${TODAY},${TOMORROW}`);
});

test('buildBasketballTicket pools qualifying matches across multiple selected dates and excludes unselected days', () => {
  const bToday = makeBasketballEntry('b-1', TODAY, 'Lakers', 'Suns');
  const bTom = makeBasketballEntry('b-2', TOMORROW, 'Celtics', 'Heat');
  const bOther = makeBasketballEntry('b-3', '2026-12-28', 'Nuggets', 'Jazz');

  const ticket = buildBasketballTicket([bToday, bTom, bTom, bOther], TODAY, {
    ticketMode: 'auto-surest',
    targetOdds: 2.2,
    minSuccessRate: 0,
    targetSuccessRate: 0,
    scheduleScope: `${TODAY},${TOMORROW}`,
  });

  assert.equal(ticket.availableMatchesCount, 2);
  const legMatchIds = new Set(ticket.legs.map((l) => l.matchId));
  assert.equal(legMatchIds.size, ticket.legs.length);
  assert.ok(!legMatchIds.has('b-3'), 'Should exclude basketball games outside selected dates');
});
