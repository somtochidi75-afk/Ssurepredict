import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsIndex,
  buildCorrectScorePrediction,
  buildGameTicket,
  expandMatchTicketMarkets,
  generateMatchAnalysis,
  getUpcomingWeekDays,
  isCombinedOutcomeSelection,
  normalizeScheduleScope,
  parseCompetitionFilter,
  resolveScheduleScopeTargetDate,
  type EspnSummaryEnrichment,
  type NormalizedMatch,
  type OddsSelection,
} from './analyticsEngine.ts';
import { formatWhyProbabilityLines } from './src/utils/formatWhyProbability.ts';
import {
  filterAndRankMatches,
  suggestLeagueSlugsForQuery,
} from './src/utils/fuzzyMatchSearch.ts';

function makeMatch(id: string, date: string, compId = 'eng.1'): NormalizedMatch {
  return {
    id,
    competitionId: compId,
    competition: compId === 'eng.1' ? 'English Premier League' : 'Spanish LALIGA',
    competitionLogo: null,
    season: '2026-27',
    date,
    kickoff: '19:45',
    timezone: 'WAT (Africa/Lagos)',
    isoTimestamp: null,
    homeTeam: `Home ${id}`,
    awayTeam: `Away ${id}`,
    homeLogo: null,
    awayLogo: null,
    homeScore: null,
    awayScore: null,
    homeForm: 'WWDWW',
    awayForm: 'LDLWL',
    status: 'UPCOMING',
    statusDetail: 'Scheduled',
    minute: null,
    venue: 'National Stadium',
    stats: [],
    externalUrl: null,
    source: 'Test Feed',
    lastUpdated: '2026-12-16T00:00:00.000Z',
  };
}

function makeSelections(matchId: string): OddsSelection[] {
  return [
    {
      id: `${matchId}:DC:1X`,
      matchId,
      market: 'DOUBLE_CHANCE',
      marketLabel: 'Double Chance',
      selectionKey: '1X',
      selectionLabel: `Home ${matchId} or Draw (1X)`,
      shortPick: '1X',
      line: 0.5,
      americanOdds: '-600',
      decimalOdds: 1.17,
      impliedProb: 85.5,
      modelProb: 91.0,
      estimatedProb: 91.0,
      provider: 'DraftKings',
      isLiveOdds: false,
    },
    {
      id: `${matchId}:OU:O1.5`,
      matchId,
      market: 'OVER_UNDER',
      marketLabel: 'Over/Under',
      selectionKey: 'OVER_1.5',
      selectionLabel: 'Over 1.5 Goals',
      shortPick: 'Over 1.5',
      line: 1.5,
      americanOdds: '-400',
      decimalOdds: 1.25,
      impliedProb: 80.0,
      modelProb: 82.0,
      estimatedProb: 82.0,
      provider: 'DraftKings',
      isLiveOdds: false,
    },
    {
      id: `${matchId}:1X2:HOME`,
      matchId,
      market: '1X2',
      marketLabel: '1X2',
      selectionKey: 'HOME',
      selectionLabel: `Home ${matchId} Win`,
      shortPick: '1',
      line: null,
      americanOdds: '-160',
      decimalOdds: 1.62,
      impliedProb: 61.7,
      modelProb: 65.0,
      estimatedProb: 65.0,
      provider: 'DraftKings',
      isLiveOdds: false,
    },
  ];
}

describe('buildGameTicket estimated success rate behavior', () => {
  const today = '2026-12-16';
  const tomorrow = '2026-12-17';
  const dataset = [
    { match: makeMatch('m1', today), selections: makeSelections('m1') },
    { match: makeMatch('m2', today), selections: makeSelections('m2') },
    { match: makeMatch('m3', today), selections: makeSelections('m3') },
    { match: makeMatch('m4', today), selections: makeSelections('m4') },
    { match: makeMatch('m5', tomorrow, 'esp.1'), selections: makeSelections('m5') },
  ];

  it('strictly enforces 90% minSuccessRate across all selected legs', () => {
    const ticket = buildGameTicket(dataset, today, {
      targetOdds: 1.8,
      minSuccessRate: 90,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.ok(ticket.legs.length >= 2);
    for (const leg of ticket.legs) {
      assert.ok(leg.probabilityPct >= 90, `Expected leg prob >= 90, got ${leg.probabilityPct}`);
      assert.equal(leg.date, today);
    }
    assert.ok(ticket.estimatedTicketSuccessPct > 65);
  });

  it('allows 60% tier picks and computes combined odds & estimatedTicketSuccessPct', () => {
    const ticket60 = buildGameTicket(dataset, today, {
      targetOdds: 2.5,
      minSuccessRate: 60,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    const ticket80 = buildGameTicket(dataset, today, {
      targetOdds: 2.5,
      minSuccessRate: 80,
      scheduleScope: 'today',
      competition: 'ALL',
    });

    assert.ok(ticket60.legs.length >= 1);
    assert.ok(ticket80.legs.length >= 1);
    assert.ok(ticket80.averageLegSuccessPct >= 80);
    assert.ok(ticket60.actualCombinedOdds > 1);
    assert.ok(ticket80.estimatedTicketSuccessPct > 0);
  });

  it('respects competition filter and all upcoming schedule scope', () => {
    const ticketEsp = buildGameTicket(dataset, today, {
      targetOdds: 1.5,
      minSuccessRate: 70,
      scheduleScope: 'all',
      competition: 'esp.1',
    });
    assert.equal(ticketEsp.legs.length, 1);
    assert.equal(ticketEsp.legs[0].competitionId, 'esp.1');
    assert.equal(ticketEsp.targetSuccessRate, 70);
  });

  it('aligns combined estimatedTicketSuccessPct closer to 80% target instead of over-stacking legs', () => {
    const ticket = buildGameTicket(dataset, today, {
      targetOdds: 1.5,
      minSuccessRate: 80,
      targetSuccessRate: 80,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.ok(ticket.legs.length >= 1);
    assert.equal(ticket.targetSuccessRate, 80);
    assert.ok(
      ticket.estimatedTicketSuccessPct >= 70,
      `Expected combined success near 80%, got ${ticket.estimatedTicketSuccessPct}%`
    );
    assert.equal(ticket.successRateAchieved, true);
  });

  it('supports 50% tier picks and returns clear fallback actions when 90% + high odds cannot both be satisfied', () => {
    const ticket50 = buildGameTicket(dataset, today, {
      targetOdds: 2.5,
      minSuccessRate: 50,
      targetSuccessRate: 50,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.ok(ticket50.legs.length >= 1);
    assert.equal(ticket50.targetSuccessRate, 50);

    // Requesting 10x odds + 90% combined success rate cannot satisfy 90% combined mathematically
    const conflictTicket = buildGameTicket(dataset, today, {
      targetOdds: 10,
      minSuccessRate: 90,
      targetSuccessRate: 90,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.equal(conflictTicket.canSwitchToAllGames, true);
    assert.ok(conflictTicket.note && conflictTicket.note.length > 0);
    assert.ok(conflictTicket.suggestedLowerRate !== null && conflictTicket.suggestedLowerRate < 90);
  });

  it('provides one-tap fallback rate and scope hints when zero matches pass a strict rate', () => {
    const emptyStrict = buildGameTicket(dataset, today, {
      targetOdds: 2.0,
      minSuccessRate: 95,
      targetSuccessRate: 95,
      scheduleScope: 'today',
      competition: 'eng.1',
    });
    assert.equal(emptyStrict.legs.length, 0);
    assert.equal(emptyStrict.suggestedLowerRate, 85);
    assert.ok(emptyStrict.note && emptyStrict.note.includes('Lower the target rate'));
  });

  it('supports per-leg mode enforcing individual leg probability threshold and stacking toward targetOdds', () => {
    const perLegTicket = buildGameTicket(dataset, today, {
      ticketMode: 'per-leg',
      targetOdds: 2.2,
      minSuccessRate: 80,
      targetSuccessRate: 80,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.equal(perLegTicket.ticketMode, 'per-leg');
    assert.equal(perLegTicket.modeLabel, 'Each-Leg Success');
    assert.ok(perLegTicket.legs.length >= 2, 'Expected multiple qualifying high-probability legs stacked');
    for (const leg of perLegTicket.legs) {
      assert.ok(leg.probabilityPct >= 80, `Expected leg probability >= 80, got ${leg.probabilityPct}`);
    }
    assert.ok(perLegTicket.minLegSuccessPct !== undefined && perLegTicket.minLegSuccessPct >= 80);
    assert.equal(perLegTicket.successRateAchieved, true);
  });

  it('supports combined mode labeling and distinguishes it cleanly from per-leg mode', () => {
    const combinedTicket = buildGameTicket(dataset, today, {
      ticketMode: 'combined',
      targetOdds: 2.2,
      minSuccessRate: 60,
      targetSuccessRate: 60,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.equal(combinedTicket.ticketMode, 'combined');
    assert.equal(combinedTicket.modeLabel, 'Estimated Ticket Success');
    assert.ok(combinedTicket.legs.length >= 1);
  });
});

describe('SportyBet market expansion and H2H/form/positional probability calculation', () => {
  it('expands varied SportyBet markets and attaches whyProbability factoring H2H, form, and positional player stats', () => {
    const today = '2026-12-16';
    const match: NormalizedMatch = {
      ...makeMatch('epl1', today, 'eng.1'),
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      odds: {
        provider: 'DraftKings',
        updatedAt: '2026-12-16T10:00:00Z',
        isLive: false,
        summaryLine: 'Arsenal -135 | O/U 2.5',
        selections: [
          {
            id: 'epl1:1X2:HOME',
            matchId: 'epl1',
            market: '1X2',
            marketLabel: '1X2',
            selectionKey: 'HOME',
            selectionLabel: 'Arsenal Win (1)',
            shortPick: 'Arsenal (1)',
            line: null,
            americanOdds: '-135',
            decimalOdds: 1.74,
            impliedProb: 55.0,
            modelProb: 55.0,
            estimatedProb: 55.0,
            provider: 'DraftKings',
            isLiveOdds: false,
          },
          {
            id: 'epl1:1X2:DRAW',
            matchId: 'epl1',
            market: '1X2',
            marketLabel: '1X2',
            selectionKey: 'DRAW',
            selectionLabel: 'Draw (X)',
            shortPick: 'Draw (X)',
            line: null,
            americanOdds: '+260',
            decimalOdds: 3.6,
            impliedProb: 26.5,
            modelProb: 26.5,
            estimatedProb: 26.5,
            provider: 'DraftKings',
            isLiveOdds: false,
          },
          {
            id: 'epl1:1X2:AWAY',
            matchId: 'epl1',
            market: '1X2',
            marketLabel: '1X2',
            selectionKey: 'AWAY',
            selectionLabel: 'Chelsea Win (2)',
            shortPick: 'Chelsea (2)',
            line: null,
            americanOdds: '+420',
            decimalOdds: 5.2,
            impliedProb: 18.5,
            modelProb: 18.5,
            estimatedProb: 18.5,
            provider: 'DraftKings',
            isLiveOdds: false,
          },
          {
            id: 'epl1:OU:OVER:2.5',
            matchId: 'epl1',
            market: 'OVER_UNDER',
            marketLabel: 'Over/Under',
            selectionKey: 'OVER',
            selectionLabel: 'Over 2.5 Goals',
            shortPick: 'Over 2.5',
            line: 2.5,
            americanOdds: '-115',
            decimalOdds: 1.87,
            impliedProb: 53.5,
            modelProb: 53.5,
            estimatedProb: 53.5,
            provider: 'DraftKings',
            isLiveOdds: false,
          },
        ],
      },
    };

    const enrichmentMap = new Map<string, EspnSummaryEnrichment>();
    enrichmentMap.set('epl1', {
      matchId: 'epl1',
      lastFiveHome: [
        {
          date: '2026-12-10',
          isHome: true,
          goalsFor: 3,
          goalsAgainst: 1,
          cornersFor: 7,
          cornersAgainst: 3,
          result: 'W',
          opponent: 'West Ham',
          competition: 'English Premier League',
        },
        {
          date: '2026-12-03',
          isHome: false,
          goalsFor: 2,
          goalsAgainst: 0,
          cornersFor: 6,
          cornersAgainst: 4,
          result: 'W',
          opponent: 'Fulham',
          competition: 'English Premier League',
        },
      ],
      lastFiveAway: [
        {
          date: '2026-12-09',
          isHome: false,
          goalsFor: 1,
          goalsAgainst: 2,
          cornersFor: 4,
          cornersAgainst: 6,
          result: 'L',
          opponent: 'Newcastle',
          competition: 'English Premier League',
        },
      ],
      h2hEvents: [
        {
          date: '2026-04-20',
          competition: 'English Premier League',
          homeTeam: 'Arsenal',
          awayTeam: 'Chelsea',
          homeScore: 3,
          awayScore: 1,
        },
      ],
      playerLeaders: [
        {
          category: 'Goals',
          homeLeader: { name: 'Bukayo Saka', position: 'RW', value: '11' },
          awayLeader: { name: 'Cole Palmer', position: 'AM', value: '9' },
        },
      ],
      liveStats: null,
      events: [],
      playerPerformances: [
        {
          name: 'David Raya',
          teamSide: 'home',
          teamName: 'Arsenal',
          jersey: '22',
          position: 'GK',
          starter: true,
          subbedIn: false,
          subbedOut: false,
          goals: 0,
          assists: 0,
          shots: 0,
          shotsOnTarget: 0,
          saves: 5,
          foulsCommitted: 0,
          yellowCards: 0,
          redCards: 0,
          offsides: 0,
        },
      ],
      fetchedAt: '2026-12-16T10:00:00Z',
    });

    const index = buildAnalyticsIndex([match], {}, enrichmentMap, 'test-v1');
    const report = generateMatchAnalysis(match, index);
    assert.ok(report.factorBreakdown?.h2hSummary.includes('1W-0D-0L'));
    assert.ok(report.factorBreakdown?.positionalSummary.includes('GK (5 saves)'));

    const expanded = expandMatchTicketMarkets(match, report);
    const marketLabels = new Set(expanded.map((s) => s.marketLabel));

    for (const expectedMarket of [
      '1X2',
      '1X2 - 1UP',
      '1X2 - 2UP',
      'Double Chance',
      'Over/Under',
      'GG/NG',
      'Handicap 0:1',
      'Handicap 1:0',
      '1st Half Corners',
      'Draw No Bet',
    ]) {
      assert.ok(marketLabels.has(expectedMarket), `Missing expanded SportyBet market: ${expectedMarket}`);
    }

    // Combined/joined markets must never be generated
    assert.ok(!marketLabels.has('1X2 & GG/NG'));
    assert.ok(!marketLabels.has('Double Chance & Over/Under 1.5'));
    for (const sel of expanded) {
      assert.equal(
        isCombinedOutcomeSelection(sel, match),
        false,
        `Unexpected combined outcome emitted by expandMatchTicketMarkets: ${sel.marketLabel} / ${sel.selectionLabel}`
      );
      const lines = (sel.whyProbability || '').split('\n').filter(Boolean);
      assert.ok(
        sel.whyProbability &&
          lines.length >= 3 &&
          lines.length <= 6 &&
          sel.whyProbability.includes('Needs:') &&
          sel.whyProbability.includes('Why ') &&
          sel.whyProbability.includes('Main risk:') &&
          !sel.whyProbability.includes('Keepers:') &&
          !sel.whyProbability.includes('Wingers') &&
          !sel.whyProbability.includes('Poisson xG'),
        `Unexpected whyProbability breakdown on ${sel.id}: ${sel.whyProbability}`
      );
    }

    // Verify ticket generator passes whyProbability down onto legs and uses standalone markets only
    const ticket = buildGameTicket([{ match, selections: expanded }], today, {
      ticketMode: 'per-leg',
      targetOdds: 1.5,
      minSuccessRate: 70,
      targetSuccessRate: 70,
      scheduleScope: 'today',
      competition: 'ALL',
    });
    assert.ok(ticket.legs.length >= 1);
    assert.ok(
      ticket.legs[0].whyProbability &&
        ticket.legs[0].whyProbability.includes('Needs:') &&
        ticket.legs[0].whyProbability.includes('Main risk:')
    );
    assert.ok(ticket.legs.every((l) => !isCombinedOutcomeSelection({
      id: l.selectionId,
      market: l.market,
      marketLabel: l.marketLabel,
      selectionLabel: l.predictionLabel,
      shortPick: l.shortPick,
    }, { homeTeam: l.homeTeam, awayTeam: l.awayTeam })));

    // Ensure formatWhyProbabilityLines handles team names containing "ng" on 1X2 & GG/NG
    const sportingCombo = formatWhyProbabilityLines({
      homeTeam: 'Sporting CP',
      awayTeam: 'Porto',
      marketLabel: '1X2 & GG/NG',
      selectionLabel: 'Sporting CP Win & GG',
      probabilityPct: 35,
    });
    assert.equal(sportingCombo.length, 3);
    assert.ok(sportingCombo[0].includes('Sporting CP wins AND both teams score'));

    // Ensure legacy jargon/promo copy is replaced and long outputs are capped at 6 lines
    const replacedLegacy = formatWhyProbabilityLines({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      marketLabel: 'Double Chance',
      selectionLabel: 'Arsenal or Draw (1X)',
      probabilityPct: 82,
      whyProbability: 'Guaranteed banker! Keepers: elite. Wingers dominate.\nPoisson xG model agrees.',
    });
    assert.equal(replacedLegacy.length, 3);
    assert.ok(replacedLegacy[0].includes('Arsenal wins or the match ends in a draw'));
    assert.ok(!replacedLegacy.join(' ').toLowerCase().includes('banker'));
    assert.ok(!replacedLegacy.join(' ').toLowerCase().includes('wingers'));

    const cappedLines = formatWhyProbabilityLines({
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      marketLabel: 'Over/Under',
      selectionLabel: 'Over 1.5 Goals',
      probabilityPct: 78,
      whyProbability: Array.from({ length: 12 }, (_, idx) => `Line ${idx + 1}: Simple note.`).join('\n'),
    });
    assert.equal(cappedLines.length, 6);
  });
});

describe('multi-select competition filter & expanded league pool', () => {
  it('parses single, empty, ALL, comma-separated, and array competition filters cleanly', () => {
    assert.equal(parseCompetitionFilter(undefined, undefined), null);
    assert.equal(parseCompetitionFilter('ALL', undefined), null);
    assert.equal(parseCompetitionFilter('', []), null);
    assert.deepEqual(parseCompetitionFilter('eng.1', undefined), ['eng.1']);
    assert.deepEqual(parseCompetitionFilter('eng.2, esp.copa_del_rey , ALL', undefined), [
      'eng.2',
      'esp.copa_del_rey',
    ]);
    assert.deepEqual(parseCompetitionFilter(undefined, ['eng.2', 'uefa.europa', 'eng.2']), [
      'eng.2',
      'uefa.europa',
    ]);
  });

  it('filters buildGameTicket strictly to selected multi-select leagues while drawing from expanded pool when unfiltered', () => {
    const today = '2026-12-21';
    const tomorrow = '2026-12-22';

    const makeItem = (id: string, date: string, compId: string, compName: string) => {
      const m = makeMatch(id, date, compId);
      m.competition = compName;
      const sel: OddsSelection = {
        id: `${id}:DC:1X`,
        matchId: id,
        market: 'DOUBLE_CHANCE',
        marketLabel: 'Double Chance',
        selectionKey: '1X',
        selectionLabel: `${m.homeTeam} or Draw (1X)`,
        shortPick: '1X',
        line: 0.5,
        americanOdds: '-400',
        decimalOdds: 1.25,
        impliedProb: 82,
        modelProb: 84,
        estimatedProb: 83,
        provider: 'ESPN',
        isLiveOdds: false,
      };
      return { match: m, selections: [sel] };
    };

    const pool = [
      makeItem('m1', today, 'eng.1', 'English Premier League'),
      makeItem('m2', today, 'eng.2', 'English League Championship'),
      makeItem('m3', today, 'esp.copa_del_rey', 'Spanish Copa del Rey'),
      makeItem('m4', tomorrow, 'uefa.europa', 'UEFA Europa League'),
    ];

    // Multi-select array restricted to lower division + cup for today
    const filtered = buildGameTicket(pool, today, {
      ticketMode: 'per-leg',
      targetOdds: 1.5,
      minSuccessRate: 80,
      scheduleScope: 'today',
      competitions: ['eng.2', 'esp.copa_del_rey'],
    });
    assert.equal(filtered.legs.length, 2);
    assert.ok(filtered.legs.every((l) => l.competitionId === 'eng.2' || l.competitionId === 'esp.copa_del_rey'));
    assert.equal(filtered.canLoosenCompetition, true);

    // Comma-separated query string form works identically
    const csvFiltered = buildGameTicket(pool, today, {
      ticketMode: 'per-leg',
      targetOdds: 1.5,
      minSuccessRate: 80,
      scheduleScope: 'today',
      competition: 'eng.2,esp.copa_del_rey',
    });
    assert.equal(csvFiltered.legs.length, 2);

    // All Upcoming Games + All Competitions picks up expanded international fixture too
    const allPoolTicket = buildGameTicket(pool, today, {
      ticketMode: 'per-leg',
      targetOdds: 2.4,
      minSuccessRate: 80,
      scheduleScope: 'all',
      competition: 'ALL',
    });
    assert.equal(allPoolTicket.legs.length, 4);
    assert.ok(allPoolTicket.minLegSuccessPct >= 80);
  });

  it('normalizes scheduleScope values and restricts tomorrow scope strictly to next calendar day', () => {
    assert.equal(normalizeScheduleScope('today'), 'today');
    assert.equal(normalizeScheduleScope('tomorrow'), 'tomorrow');
    assert.equal(normalizeScheduleScope('TOMORROW'), 'tomorrow');
    assert.equal(normalizeScheduleScope('upcoming'), 'all');
    assert.equal(normalizeScheduleScope('all'), 'all');
    assert.equal(normalizeScheduleScope(undefined), 'all');

    const dayToday = '2026-12-31';
    const dayTomorrow = '2027-01-01';
    const dayAfter = '2027-01-02';
    const pool = [
      { match: makeMatch('t1', dayToday, 'eng.1'), selections: makeSelections('t1') },
      { match: makeMatch('tm1', dayTomorrow, 'esp.1'), selections: makeSelections('tm1') },
      { match: makeMatch('tm2', dayTomorrow, 'ita.1'), selections: makeSelections('tm2') },
      { match: makeMatch('da1', dayAfter, 'ger.1'), selections: makeSelections('da1') },
    ];

    const tomorrowTicket = buildGameTicket(pool, dayToday, {
      ticketMode: 'per-leg',
      targetOdds: 1.5,
      minSuccessRate: 80,
      scheduleScope: 'tomorrow',
      competition: 'ALL',
    });

    assert.equal(tomorrowTicket.scheduleScope, 'tomorrow');
    assert.ok(tomorrowTicket.legs.length >= 1);
    assert.ok(tomorrowTicket.legs.every((leg) => leg.date === dayTomorrow));
    assert.equal(tomorrowTicket.availableMatchesCount, 2);
    assert.equal(tomorrowTicket.canSwitchToAllGames, true);

    const upcomingAliasTicket = buildGameTicket(pool, dayToday, {
      ticketMode: 'per-leg',
      targetOdds: 1.5,
      minSuccessRate: 80,
      scheduleScope: 'upcoming',
      competition: 'ALL',
    });
    assert.equal(upcomingAliasTicket.scheduleScope, 'all');
    assert.equal(upcomingAliasTicket.availableMatchesCount, 4);
  });

  it('finishes high target odds (25x) across 65 competitions quickly without losing per-leg threshold accuracy', () => {
    const today = '2026-12-22';
    const bigPool = Array.from({ length: 130 }, (_, idx) => {
      const leagueId = `league.${(idx % 65) + 1}`;
      const match = makeMatch(`big-${idx}`, today, leagueId);
      const selections: OddsSelection[] = [
        {
          id: `big-${idx}:DC:1X`,
          matchId: match.id,
          market: 'DOUBLE_CHANCE',
          marketLabel: 'Double Chance',
          selectionKey: '1X',
          selectionLabel: `${match.homeTeam} or Draw`,
          shortPick: '1X',
          line: 0.5,
          americanOdds: '-380',
          decimalOdds: 1.24 + (idx % 7) * 0.02,
          impliedProb: 80,
          modelProb: 83,
          estimatedProb: 81 + (idx % 10),
          provider: 'ESPN',
          isLiveOdds: false,
        },
        {
          id: `big-${idx}:OU:O1.5`,
          matchId: match.id,
          market: 'OVER_UNDER',
          marketLabel: 'Over/Under',
          selectionKey: 'OVER_1.5',
          selectionLabel: 'Over 1.5 Goals',
          shortPick: 'Over 1.5',
          line: 1.5,
          americanOdds: '-330',
          decimalOdds: 1.3 + (idx % 5) * 0.02,
          impliedProb: 78,
          modelProb: 82,
          estimatedProb: 80 + (idx % 8),
          provider: 'ESPN',
          isLiveOdds: false,
        },
        {
          id: `big-${idx}:DNB:H`,
          matchId: match.id,
          market: 'DRAW_NO_BET',
          marketLabel: 'Draw No Bet',
          selectionKey: 'HOME',
          selectionLabel: `${match.homeTeam} DNB`,
          shortPick: 'DNB 1',
          line: 0,
          americanOdds: '-260',
          decimalOdds: 1.38 + (idx % 4) * 0.02,
          impliedProb: 76,
          modelProb: 81,
          estimatedProb: 80 + (idx % 5),
          provider: 'ESPN',
          isLiveOdds: false,
        },
      ];
      return { match, selections };
    });

    const start = Date.now();
    const ticket = buildGameTicket(bigPool, today, {
      ticketMode: 'per-leg',
      targetOdds: 25,
      minSuccessRate: 80,
      targetSuccessRate: 80,
      scheduleScope: 'all',
      competition: 'ALL',
    });
    const elapsedMs = Date.now() - start;

    assert.ok(elapsedMs < 2800, `Expected bounded search under 2800ms, took ${elapsedMs}ms`);
    assert.ok(ticket.legs.length >= 1);
    assert.ok(ticket.actualCombinedOdds > 5);
    assert.ok(ticket.legs.every((l) => l.probabilityPct >= 80));
  });

  it('adjusts probabilities for confirmed key-player absences and mentions them in Why This Probability', () => {
    const match: NormalizedMatch = {
      ...makeMatch('abs-1', '2026-12-22', 'eng.1'),
      odds: {
        provider: 'DraftKings',
        updatedAt: '2026-12-22T00:00:00.000Z',
        isLive: false,
        summaryLine: 'HOME -0.5',
        selections: makeSelections('abs-1'),
      },
    };
    const baseEnrichment: EspnSummaryEnrichment = {
      matchId: match.id,
      lastFiveHome: [],
      lastFiveAway: [],
      h2hEvents: [],
      playerLeaders: [],
      liveStats: null,
      events: [],
      playerPerformances: [],
      fetchedAt: '2026-12-22T00:00:00.000Z',
    };
    const withAbsences: EspnSummaryEnrichment = {
      ...baseEnrichment,
      keyPlayerAbsences: [
        {
          teamSide: 'home',
          teamName: match.homeTeam,
          playerName: 'Alex Striker',
          position: 'Forward',
          role: 'top_scorer',
          reason: 'injury',
          statusText: 'Out (Knee)',
          source: 'injuries',
        },
        {
          teamSide: 'home',
          teamName: match.homeTeam,
          playerName: 'Sam Keeper',
          position: 'Goalkeeper',
          role: 'goalkeeper',
          reason: 'suspension',
          statusText: 'Suspended (Red Card)',
          source: 'injuries',
        },
      ],
    };

    const idxNone = buildAnalyticsIndex([match], {}, new Map(), 'abs-none');
    const idxEmpty = buildAnalyticsIndex(
      [match],
      {},
      new Map([[match.id, { ...baseEnrichment, keyPlayerAbsences: [] }]]),
      'abs-empty'
    );
    const idxAdjusted = buildAnalyticsIndex(
      [match],
      {},
      new Map([[match.id, withAbsences]]),
      'abs-adj'
    );

    const baselineNoEnrichment = generateMatchAnalysis(match, idxNone);
    const baselineEmptyAbsences = generateMatchAnalysis(match, idxEmpty);
    const adjusted = generateMatchAnalysis(match, idxAdjusted);

    // Empty absences leave the base calculation unchanged
    assert.equal(baselineEmptyAbsences.probabilities.homeWin, baselineNoEnrichment.probabilities.homeWin);
    assert.equal(
      baselineEmptyAbsences.goalsAnalysis.expectedHomeGoals,
      baselineNoEnrichment.goalsAnalysis.expectedHomeGoals
    );
    assert.equal(Boolean(baselineEmptyAbsences.keyPlayerAbsences?.impacted), false);

    // Confirmed top scorer + goalkeeper absences lower home win & expected goals and raise away expected goals
    assert.equal(adjusted.keyPlayerAbsences?.impacted, true);
    assert.ok(adjusted.goalsAnalysis.expectedHomeGoals < baselineEmptyAbsences.goalsAnalysis.expectedHomeGoals);
    assert.ok(adjusted.goalsAnalysis.expectedAwayGoals > baselineEmptyAbsences.goalsAnalysis.expectedAwayGoals);
    assert.ok(adjusted.probabilities.homeWin < baselineEmptyAbsences.probabilities.homeWin);

    const expanded = expandMatchTicketMarkets(match, adjusted);
    assert.ok(expanded.length > 0);
    const sampleLeg = expanded[0];
    assert.ok(sampleLeg.whyProbability?.includes('Key absence:'));
    const formattedLines = formatWhyProbabilityLines({
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      marketLabel: sampleLeg.marketLabel,
      predictionLabel: sampleLeg.selectionLabel,
      probabilityPct: sampleLeg.estimatedProb,
      whyProbability: sampleLeg.whyProbability,
    });
    assert.ok(
      formattedLines.some((line) => line.startsWith('Key absence:') && line.includes('Alex Striker')),
      `Expected formatted lines to preserve Key absence note, got: ${JSON.stringify(formattedLines)}`
    );
  });

  it('builds auto-surest tickets prioritizing highest-probability outcomes without a success-rate threshold', () => {
    const today = '2026-12-22';
    const pool = [
      {
        match: makeMatch('as-1', today, 'eng.1'),
        selections: [
          {
            id: 'as-1:DC:1X',
            matchId: 'as-1',
            market: 'DOUBLE_CHANCE' as const,
            marketLabel: 'Double Chance',
            selectionKey: '1X',
            selectionLabel: 'Home as-1 or Draw',
            shortPick: '1X',
            line: 0.5,
            americanOdds: '-250',
            decimalOdds: 1.4,
            impliedProb: 71.4,
            modelProb: 88,
            estimatedProb: 88,
            provider: 'ESPN',
            isLiveOdds: false,
          },
          {
            id: 'as-1:1X2:HOME',
            matchId: 'as-1',
            market: '1X2' as const,
            marketLabel: '1X2',
            selectionKey: 'HOME',
            selectionLabel: 'Home as-1 Win',
            shortPick: '1',
            line: null,
            americanOdds: '+120',
            decimalOdds: 2.2,
            impliedProb: 45.5,
            modelProb: 48,
            estimatedProb: 48,
            provider: 'ESPN',
            isLiveOdds: false,
          },
        ],
      },
      {
        match: makeMatch('as-2', today, 'esp.1'),
        selections: [
          {
            id: 'as-2:DC:1X',
            matchId: 'as-2',
            market: 'DOUBLE_CHANCE' as const,
            marketLabel: 'Double Chance',
            selectionKey: '1X',
            selectionLabel: 'Home as-2 or Draw',
            shortPick: '1X',
            line: 0.5,
            americanOdds: '-220',
            decimalOdds: 1.45,
            impliedProb: 69.0,
            modelProb: 85,
            estimatedProb: 85,
            provider: 'ESPN',
            isLiveOdds: false,
          },
        ],
      },
      {
        match: makeMatch('as-3', today, 'ita.1'),
        selections: [
          {
            id: 'as-3:OU:O1.5',
            matchId: 'as-3',
            market: 'OVER_UNDER' as const,
            marketLabel: 'Over/Under',
            selectionKey: 'OVER_1.5',
            selectionLabel: 'Over 1.5 Goals',
            shortPick: 'Over 1.5',
            line: 1.5,
            americanOdds: '-160',
            decimalOdds: 1.62,
            impliedProb: 61.7,
            modelProb: 60,
            estimatedProb: 60,
            provider: 'ESPN',
            isLiveOdds: false,
          },
        ],
      },
    ];

    const ticket = buildGameTicket(pool, today, {
      ticketMode: 'auto-surest',
      targetOdds: 2.0,
      minSuccessRate: 0,
      targetSuccessRate: 0,
      scheduleScope: 'today',
      competition: 'ALL',
    });

    assert.equal(ticket.ticketMode, 'auto-surest');
    assert.equal(ticket.modeLabel, 'Target Odds Only (Auto-Surest)');
    assert.equal(ticket.targetSuccessRate, 0);
    assert.equal(ticket.successRateAchieved, true);
    assert.ok(ticket.legs.length >= 2);
    // Should prefer the two highest-probability legs (88% @ 1.40 * 85% @ 1.45 = 2.03x) over the single 48% @ 2.20 leg
    const pickedIds = ticket.legs.map((l) => l.selectionId).sort();
    assert.deepEqual(pickedIds, ['as-1:DC:1X', 'as-2:DC:1X']);
  });

  it('supports specific weekday aliases and YYYY-MM-DD date scopes with graceful zero-games results', () => {
    // 2026-12-22 is a Tuesday
    const tuesday = '2026-12-22';
    const saturday = '2026-12-26';
    const sunday = '2026-12-27';

    const week = getUpcomingWeekDays(tuesday, 7);
    assert.equal(week.length, 7);
    assert.equal(week[0].date, tuesday);
    assert.equal(week[0].weekdayShort, 'Tue');
    assert.equal(week[4].date, saturday);
    assert.equal(week[4].weekdayShort, 'Sat');
    assert.equal(week[6].date, '2026-12-28');

    assert.equal(normalizeScheduleScope('sat', tuesday), saturday);
    assert.equal(normalizeScheduleScope('Saturday', tuesday), saturday);
    assert.equal(normalizeScheduleScope(saturday, tuesday), saturday);
    assert.equal(resolveScheduleScopeTargetDate('today', tuesday), tuesday);
    assert.equal(resolveScheduleScopeTargetDate('tomorrow', tuesday), '2026-12-23');
    assert.equal(resolveScheduleScopeTargetDate('all', tuesday), null);
    assert.equal(resolveScheduleScopeTargetDate(saturday, tuesday), saturday);

    const pool = [
      { match: makeMatch('wd-tue', tuesday, 'eng.1'), selections: makeSelections('wd-tue') },
      { match: makeMatch('wd-sat1', saturday, 'eng.1'), selections: makeSelections('wd-sat1') },
      { match: makeMatch('wd-sat2', saturday, 'esp.1'), selections: makeSelections('wd-sat2') },
    ];

    const satTicket = buildGameTicket(pool, tuesday, {
      ticketMode: 'auto-surest',
      targetOdds: 1.5,
      minSuccessRate: 0,
      scheduleScope: 'sat',
      competition: 'ALL',
    });
    assert.equal(satTicket.scheduleScope, saturday);
    assert.equal(satTicket.availableMatchesCount, 2);
    assert.ok(satTicket.legs.length >= 1);
    assert.ok(satTicket.legs.every((l) => l.date === saturday));

    // Empty Sunday returns zero-games ticket cleanly without throwing
    const sunTicket = buildGameTicket(pool, tuesday, {
      ticketMode: 'auto-surest',
      targetOdds: 2.0,
      minSuccessRate: 0,
      scheduleScope: sunday,
      competition: 'ALL',
    });
    assert.equal(sunTicket.scheduleScope, sunday);
    assert.equal(sunTicket.legs.length, 0);
    assert.equal(sunTicket.availableMatchesCount, 0);
    assert.equal(sunTicket.canSwitchToAllGames, true);
    assert.ok(sunTicket.note && sunTicket.note.includes('Sun, Dec 27'));
  });

  it('strictly disallows combined/joined outcomes and duplicate match IDs across all three generator modes', () => {
    const today = '2026-12-22';

    // Reject combo/joined patterns
    assert.equal(
      isCombinedOutcomeSelection({ market: 'COMBO', marketLabel: 'Bet Builder', selectionLabel: 'Home Win' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: '1X2', marketLabel: '1X2 & GG/NG', selectionLabel: 'Home Win & GG' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: 'OVER_UNDER', marketLabel: 'Special', selectionLabel: 'Home Win & Over 1.5 Goals' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: 'GG_NG', marketLabel: 'Match Special', selectionLabel: 'Draw and BTTS' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: 'DOUBLE_CHANCE', marketLabel: 'DC Combo', selectionLabel: '1X & Under 3.5' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: '1X2', marketLabel: 'Multi', selectionLabel: 'Team to Win + BTTS' }),
      true
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: '1X2', marketLabel: 'Multi', shortPick: '1+O1.5' }),
      true
    );

    // Allow standalone markets, signed handicaps, and team names containing '&'
    assert.equal(
      isCombinedOutcomeSelection({ market: 'OVER_UNDER', marketLabel: 'Over/Under', selectionLabel: 'Over 1.5 Goals', shortPick: 'Over 1.5' }),
      false
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: 'EARLY_PAYOUT', marketLabel: '1X2 - 1UP', selectionLabel: 'Home Win (1UP)', shortPick: '1 (1UP)' }),
      false
    );
    assert.equal(
      isCombinedOutcomeSelection({ market: 'HANDICAP', marketLabel: 'Handicap 0:1', selectionLabel: 'Arsenal (+1) Handicap 0:1', shortPick: 'Home (+1)' }),
      false
    );
    assert.equal(
      isCombinedOutcomeSelection(
        { market: '1X2', marketLabel: '1X2', selectionLabel: 'Brighton & Hove Albion Win', shortPick: '1' },
        { homeTeam: 'Brighton & Hove Albion', awayTeam: 'Chelsea' }
      ),
      false
    );

    const makeComboAndStandalone = (matchId: string): OddsSelection[] => [
      {
        id: `${matchId}:COMBO:1_O15`,
        matchId,
        market: 'COMBO',
        marketLabel: '1X2 & Over/Under 1.5',
        selectionKey: '1_O15',
        selectionLabel: `Home ${matchId} Win & Over 1.5 Goals`,
        shortPick: '1 & O1.5',
        line: 1.5,
        americanOdds: '-200',
        decimalOdds: 1.5,
        impliedProb: 90,
        modelProb: 95,
        estimatedProb: 95,
        provider: 'Test',
        isLiveOdds: false,
      },
      {
        id: `${matchId}:JOINED:DRAW_BTTS`,
        matchId,
        market: '1X2',
        marketLabel: 'Special',
        selectionKey: 'X_BTTS',
        selectionLabel: 'Draw and BTTS',
        shortPick: 'X + BTTS',
        line: null,
        americanOdds: '-150',
        decimalOdds: 1.67,
        impliedProb: 88,
        modelProb: 94,
        estimatedProb: 94,
        provider: 'Test',
        isLiveOdds: false,
      },
      ...makeSelections(matchId),
    ];

    // Intentionally include duplicate match entry for dup-1
    const pool = [
      { match: makeMatch('dup-1', today, 'eng.1'), selections: makeComboAndStandalone('dup-1') },
      { match: makeMatch('dup-1', today, 'eng.1'), selections: makeComboAndStandalone('dup-1') },
      { match: makeMatch('dup-2', today, 'esp.1'), selections: makeComboAndStandalone('dup-2') },
    ];

    for (const ticketMode of ['combined', 'per-leg', 'auto-surest'] as const) {
      const ticket = buildGameTicket(pool, today, {
        ticketMode,
        targetOdds: 2.0,
        minSuccessRate: ticketMode === 'auto-surest' ? 0 : 75,
        targetSuccessRate: ticketMode === 'auto-surest' ? 0 : 75,
        scheduleScope: 'today',
        competition: 'ALL',
      });
      const matchIds = ticket.legs.map((l) => l.matchId);
      assert.equal(
        new Set(matchIds).size,
        matchIds.length,
        `Mode ${ticketMode} produced duplicate match IDs: ${matchIds.join(', ')}`
      );
      for (const leg of ticket.legs) {
        assert.equal(
          isCombinedOutcomeSelection(
            {
              id: leg.selectionId,
              market: leg.market,
              marketLabel: leg.marketLabel,
              selectionLabel: leg.predictionLabel,
              shortPick: leg.shortPick,
            },
            { homeTeam: leg.homeTeam, awayTeam: leg.awayTeam }
          ),
          false,
          `Mode ${ticketMode} leaked combined outcome: ${leg.marketLabel} / ${leg.predictionLabel}`
        );
      }
    }
  });
});

describe('correct score fuzzy search & prediction engine', () => {
  it('matches misspelled fixtures, club aliases, and league names accurately', () => {
    const fixtures: NormalizedMatch[] = [
      {
        ...makeMatch('cs-0', '2026-12-26', 'eng.1'),
        competition: 'English Premier League',
        homeTeam: 'Newcastle United',
        awayTeam: 'Manchester City',
      },
      {
        ...makeMatch('cs-1', '2027-01-01', 'ksa.1'),
        competition: 'Saudi Pro League',
        homeTeam: 'Al Nassr',
        awayTeam: 'Al Hilal',
      },
      {
        ...makeMatch('cs-2', '2026-12-26', 'eng.1'),
        competition: 'English Premier League',
        homeTeam: 'Manchester United',
        awayTeam: 'Liverpool',
      },
      {
        ...makeMatch('cs-3', '2026-12-27', 'esp.1'),
        competition: 'Spanish LALIGA',
        homeTeam: 'Barcelona',
        awayTeam: 'Real Madrid',
      },
    ];

    const typoFixture = filterAndRankMatches(fixtures, 'alnasar vs alhihl');
    assert.equal(typoFixture[0]?.id, 'cs-1');

    const manU = filterAndRankMatches(fixtures, 'man u');
    assert.equal(manU[0]?.id, 'cs-2');
    assert.ok(!manU.some((m) => m.id === 'cs-0'), 'man u should not match Newcastle United vs Manchester City');

    const barca = filterAndRankMatches(fixtures, 'barca');
    assert.equal(barca[0]?.id, 'cs-3');

    const saudiLeague = filterAndRankMatches(fixtures, 'saudi pro');
    assert.equal(saudiLeague[0]?.id, 'cs-1');

    assert.ok(suggestLeagueSlugsForQuery('saudi pro').includes('ksa.1'));
  });

  it('produces mostLikely + 3 distinct alternative scorelines, fair odds, and max-6-line Why This Score with key absences', () => {
    const match: NormalizedMatch = {
      ...makeMatch('cs-pred-1', '2027-01-01', 'ksa.1'),
      competition: 'Saudi Pro League',
      homeTeam: 'Al Nassr',
      awayTeam: 'Al Hilal',
    };
    const enrichment: EspnSummaryEnrichment = {
      matchId: match.id,
      lastFiveHome: [],
      lastFiveAway: [],
      h2hEvents: [],
      playerLeaders: [],
      liveStats: null,
      events: [],
      playerPerformances: [],
      keyPlayerAbsences: [
        {
          teamSide: 'home',
          teamName: match.homeTeam,
          playerName: 'Cristiano Ronaldo',
          position: 'FW',
          role: 'top_scorer',
          reason: 'injury',
          statusText: 'Out (Hamstring)',
          source: 'injuries',
        },
      ],
      fetchedAt: '2026-12-22T00:00:00.000Z',
    };

    const idxEmpty = buildAnalyticsIndex([match], {}, new Map(), 'cs-empty');
    const idxAdj = buildAnalyticsIndex(
      [match],
      {},
      new Map([[match.id, enrichment]]),
      'cs-adj'
    );

    const basePred = buildCorrectScorePrediction(match, generateMatchAnalysis(match, idxEmpty));
    const adjPred = buildCorrectScorePrediction(match, generateMatchAnalysis(match, idxAdj));

    assert.equal(adjPred.alternatives.length, 3);
    const allScores = [adjPred.mostLikely.rawScore, ...adjPred.alternatives.map((a) => a.rawScore)];
    assert.equal(new Set(allScores).size, 4);
    assert.ok(adjPred.mostLikely.estimatedOdds > 1);
    assert.equal(adjPred.oddsLabel, 'Est. fair odds');
    assert.ok(adjPred.alternatives.every((a) => a.estimatedOdds > 1));
    assert.ok(adjPred.expectedGoals.home < basePred.expectedGoals.home);
    assert.equal(adjPred.keyAbsences.impacted, true);
    assert.ok(adjPred.whyThisScore.length <= 6);
    assert.ok(
      adjPred.whyThisScore.some((line) => line.startsWith('Key absence:') && line.includes('Cristiano Ronaldo')),
      `Expected Key absence line in whyThisScore, got: ${JSON.stringify(adjPred.whyThisScore)}`
    );
  });

  it('builds remix tickets strictly from selected dates using max-probability standalone single outcomes', () => {
    const day1 = '2026-12-23';
    const day2 = '2026-12-24';
    const day3 = '2026-12-26';

    const makeRemixItem = (id: string, date: string, compId: string, dcProb: number, dcOdds: number) => ({
      match: makeMatch(id, date, compId),
      selections: [
        {
          id: `${id}:COMBO:1_O15`,
          matchId: id,
          market: 'COMBO' as const,
          marketLabel: '1X2 & Over/Under 1.5',
          selectionKey: '1_O15',
          selectionLabel: `Home ${id} Win & Over 1.5 Goals`,
          shortPick: '1 & O1.5',
          line: 1.5,
          americanOdds: '-180',
          decimalOdds: 1.55,
          impliedProb: 90,
          modelProb: 98,
          estimatedProb: 98,
          provider: 'Test',
          isLiveOdds: false,
        },
        {
          id: `${id}:DC:1X`,
          matchId: id,
          market: 'DOUBLE_CHANCE' as const,
          marketLabel: 'Double Chance',
          selectionKey: '1X',
          selectionLabel: `Home ${id} or Draw`,
          shortPick: '1X',
          line: 0.5,
          americanOdds: '-250',
          decimalOdds: dcOdds,
          impliedProb: 71,
          modelProb: dcProb,
          estimatedProb: dcProb,
          provider: 'Test',
          isLiveOdds: false,
        },
        {
          id: `${id}:1X2:HOME`,
          matchId: id,
          market: '1X2' as const,
          marketLabel: '1X2',
          selectionKey: 'HOME',
          selectionLabel: `Home ${id} Win`,
          shortPick: '1',
          line: null,
          americanOdds: '+120',
          decimalOdds: 2.2,
          impliedProb: 45,
          modelProb: 49,
          estimatedProb: 49,
          provider: 'Test',
          isLiveOdds: false,
        },
      ],
    });

    const pool = [
      makeRemixItem('rx-1', day1, 'eng.1', 90, 1.42),
      makeRemixItem('rx-2', day2, 'esp.1', 87, 1.45),
      makeRemixItem('rx-3', day3, 'ita.1', 95, 1.5), // Excluded by selected dates
    ];

    const ticket = buildGameTicket(pool, day1, {
      ticketMode: 'remix',
      targetOdds: 2.05,
      minSuccessRate: 0,
      targetSuccessRate: 0,
      scheduleScope: 'all',
      dates: [day1, day2],
      competition: 'ALL',
    });

    assert.equal(ticket.ticketMode, 'remix');
    assert.equal(ticket.modeLabel, 'Remix (Max Success Rate)');
    assert.equal(ticket.targetSuccessRate, 0);
    assert.equal(ticket.successRateAchieved, true);
    assert.equal(ticket.availableMatchesCount, 2);
    assert.ok(ticket.legs.length >= 2);
    assert.ok(ticket.legs.every((l) => l.date === day1 || l.date === day2));
    assert.equal(new Set(ticket.legs.map((l) => l.matchId)).size, ticket.legs.length);
    assert.deepEqual(
      ticket.legs.map((l) => l.selectionId).sort(),
      ['rx-1:DC:1X', 'rx-2:DC:1X']
    );
    assert.ok(
      ticket.legs.every(
        (l) =>
          !isCombinedOutcomeSelection(
            {
              id: l.selectionId,
              market: l.market,
              marketLabel: l.marketLabel,
              selectionLabel: l.predictionLabel,
              shortPick: l.shortPick,
            },
            { homeTeam: l.homeTeam, awayTeam: l.awayTeam }
          )
      )
    );

    // Empty-date remix returns clean zero-leg result without bogus target rate suggestions
    const emptyRemix = buildGameTicket(pool, day1, {
      ticketMode: 'remix',
      targetOdds: 2.5,
      minSuccessRate: 0,
      targetSuccessRate: 0,
      scheduleScope: 'all',
      dates: ['2026-12-30'],
      competition: 'ALL',
    });
    assert.equal(emptyRemix.ticketMode, 'remix');
    assert.equal(emptyRemix.legs.length, 0);
    assert.equal(emptyRemix.suggestedLowerRate, null);
  });
});

