import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsIndex,
  buildGameTicket,
  expandMatchTicketMarkets,
  generateMatchAnalysis,
  parseCompetitionFilter,
  type EspnSummaryEnrichment,
  type NormalizedMatch,
  type OddsSelection,
} from './analyticsEngine.ts';
import { formatWhyProbabilityLines } from './src/utils/formatWhyProbability.ts';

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
      '1X2 & GG/NG',
      'Double Chance & Over/Under 1.5',
      'Handicap 0:1',
      'Handicap 1:0',
      '1st Half Corners',
      'Draw No Bet',
    ]) {
      assert.ok(marketLabels.has(expectedMarket), `Missing expanded SportyBet market: ${expectedMarket}`);
    }

    for (const sel of expanded) {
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

    // Verify ticket generator passes whyProbability down onto legs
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

    // Ensure 1X2 & GG/NG explains both winning AND GG/NG (not just GG/NG)
    const comboGG = expanded.find((s) => s.marketLabel === '1X2 & GG/NG' && s.selectionKey === '1_GG');
    assert.ok(comboGG?.whyProbability?.includes('wins AND both teams score'));
    const comboNG = expanded.find((s) => s.marketLabel === '1X2 & GG/NG' && s.selectionKey === '1_NG');
    assert.ok(comboNG?.whyProbability?.includes('wins AND keeps a clean sheet'));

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
});
