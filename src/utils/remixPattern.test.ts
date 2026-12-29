import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendRemixPatternExplanation,
  classifySelectionMarketStyle,
  isSameFixtureAsOriginal,
  normalizeRemixMarketStyle,
  sanitizeRemixPattern,
  type RemixPattern,
} from './remixPattern.ts';
import { buildGameTicket, type NormalizedMatch, type OddsSelection } from '../../analyticsEngine.ts';
import { buildBasketballTicket, type BasketballMatch } from '../../basketballEngine.ts';

function makeFootballMatch(id: string, homeTeam: string, awayTeam: string, date: string): NormalizedMatch {
  return {
    id,
    competitionId: 'eng.1',
    competition: 'English Premier League',
    competitionLogo: null,
    season: '2026-27',
    date,
    kickoff: '18:00',
    timezone: 'WAT (Africa/Lagos)',
    isoTimestamp: null,
    homeTeam,
    awayTeam,
    homeLogo: null,
    awayLogo: null,
    homeScore: null,
    awayScore: null,
    homeForm: 'WWDWW',
    awayForm: 'LDLLD',
    status: 'UPCOMING',
    statusDetail: 'Scheduled',
    minute: null,
    venue: 'Stadium',
    stats: [],
    externalUrl: null,
    source: 'Test',
    lastUpdated: '2026-12-29T00:00:00.000Z',
  };
}

function makeSel(
  matchId: string,
  suffix: string,
  market: OddsSelection['market'],
  marketLabel: string,
  selectionKey: string,
  selectionLabel: string,
  shortPick: string,
  decimalOdds: number,
  estimatedProb: number,
  line: number | null = null,
  whyProbability?: string
): OddsSelection {
  return {
    id: `${matchId}:${suffix}`,
    matchId,
    market,
    marketLabel,
    selectionKey,
    selectionLabel,
    shortPick,
    line,
    americanOdds: '-200',
    decimalOdds,
    impliedProb: estimatedProb,
    modelProb: estimatedProb,
    estimatedProb,
    provider: 'Test',
    isLiveOdds: false,
    whyProbability,
  };
}

describe('remixPattern exact market-style normalization & sanitization', () => {
  it('distinguishes exact market styles without conflating sides or goal lines', () => {
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Double Chance', selection: 'Home or Draw (1X)' }), 'DOUBLE_CHANCE_1X');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Double Chance', selection: 'Away or Draw (X2)' }), 'DOUBLE_CHANCE_X2');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Over/Under', selection: 'Over 1.5 Goals', line: 1.5 }), 'OVER_1_5');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Over/Under', selection: 'Over 2.5 Goals', line: 2.5 }), 'OVER_2_5');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Over/Under', selection: 'Under 3.5 Goals', line: 3.5 }), 'UNDER_3_5');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'BTTS', selection: 'Yes' }), 'BTTS_YES');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'BTTS', selection: 'No' }), 'BTTS_NO');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Draw No Bet', selection: 'Home DNB' }), 'DRAW_NO_BET');
    assert.equal(
      normalizeRemixMarketStyle({ marketLabel: '1X2', selection: 'Chelsea Win', match: 'Arsenal vs Chelsea' }),
      'AWAY_WIN'
    );
    assert.equal(
      normalizeRemixMarketStyle({ marketLabel: '1X2', selection: 'Arsenal Win', match: 'Arsenal vs Chelsea' }),
      'HOME_WIN'
    );
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Corners', selection: 'Over 9.5 Corners' }), 'CORNERS');
    assert.equal(normalizeRemixMarketStyle({ marketLabel: 'Asian Handicap', selection: 'Home -1.5' }), 'HANDICAP');
  });

  it('classifies candidate engine selections and detects original fixtures reliably', () => {
    assert.equal(
      classifySelectionMarketStyle(
        makeSel('m1', 'dc1x', 'DOUBLE_CHANCE', 'Double Chance', '1X', 'Team or Draw (1X)', '1X', 1.25, 82, 0.5),
        'football'
      ),
      'DOUBLE_CHANCE_1X'
    );
    assert.equal(
      classifySelectionMarketStyle(
        makeSel('m1', 'cnr', 'CORNERS', '1st Half Corners', '1H_CORNERS_O3.5', '1st Half Corners Over 3.5', '1H Cnr O3.5', 1.4, 95, 3.5),
        'football'
      ),
      'CORNERS'
    );
    assert.equal(
      isSameFixtureAsOriginal({ homeTeam: 'Arsenal FC', awayTeam: 'Chelsea' }, ['Arsenal vs Chelsea']),
      true
    );
    assert.equal(
      isSameFixtureAsOriginal({ homeTeam: 'Liverpool', awayTeam: 'Everton' }, ['Arsenal vs Chelsea']),
      false
    );
  });

  it('sanitizes untrusted remixPattern payloads strictly', () => {
    const clean = sanitizeRemixPattern({
      legs: [
        { marketStyle: 'DOUBLE_CHANCE_1X', rawText: '1X', decimalOdds: 1.28, originalMatch: 'Arsenal vs Chelsea' },
        { marketStyle: 'FAKE_MARKET', rawText: 'Bogus', decimalOdds: 99999 },
      ],
      allowedMarketStyles: ['DOUBLE_CHANCE_1X', 'INVALID_STYLE'],
      targetLegCount: 2,
    });
    assert.ok(clean);
    assert.deepEqual(clean.allowedMarketStyles, ['DOUBLE_CHANCE_1X']);
    assert.equal(clean.legs.length, 1);
    assert.equal(clean.targetLegCount, 2);
  });
});

describe('strict Remix market-style mirroring in Football & Basketball engines', () => {
  it('blocks corners/handicaps/other markets, excludes original slip fixtures, skips 50-60% fillers, and retains Key absence + Slip pattern lines', () => {
    const day = '2026-12-30';
    const originalMatch = makeFootballMatch('orig', 'Arsenal', 'Chelsea', day);
    const strong1 = makeFootballMatch('s1', 'Barcelona', 'Sevilla', day);
    const strong2 = makeFootballMatch('s2', 'Inter Milan', 'Lecce', day);
    const weakOnly = makeFootballMatch('w1', 'Wolves', 'Fulham', day);

    const pool = [
      {
        match: originalMatch,
        selections: [
          makeSel('orig', 'dc1x', 'DOUBLE_CHANCE', 'Double Chance', '1X', 'Arsenal or Draw (1X)', '1X', 1.2, 92, 0.5),
          makeSel('orig', 'o15', 'OVER_UNDER', 'Over/Under', 'OVER_1.5', 'Over 1.5 Goals', 'Over 1.5', 1.22, 91, 1.5),
        ],
      },
      {
        match: strong1,
        selections: [
          // Distractor unrequested markets with artificially huge 99% probability!
          makeSel('s1', 'cnr', 'CORNERS', '1st Half Corners', '1H_CORNERS_O3.5', '1st Half Corners Over 3.5', '1H Cnr O3.5', 1.35, 99, 3.5),
          makeSel('s1', 'hc', 'HANDICAP', 'Handicap 0:1', 'HC_0_1_AWAY', 'Sevilla (+1)', 'Away (+1)', 1.3, 98, 1),
          makeSel('s1', 'gg', 'GG_NG', 'GG/NG', 'GG', 'GG (Both Teams Score)', 'GG', 1.4, 97),
          makeSel(
            's1',
            'dc1x',
            'DOUBLE_CHANCE',
            'Double Chance',
            '1X',
            'Barcelona or Draw (1X)',
            '1X',
            1.28,
            84,
            0.5,
            'Needs: Barcelona wins or draws.\nWhy 84%: Strong scoring profile.\nKey absence: Away top scorer is out.\nMain risk: Sevilla wins outright.'
          ),
        ],
      },
      {
        match: strong2,
        selections: [
          makeSel('s2', 'cnr', 'CORNERS', '1st Half Corners', '1H_CORNERS_O3.5', '1st Half Corners Over 3.5', '1H Cnr O3.5', 1.35, 99, 3.5),
          makeSel('s2', 'o15', 'OVER_UNDER', 'Over/Under', 'OVER_1.5', 'Over 1.5 Goals', 'Over 1.5', 1.26, 81, 1.5),
        ],
      },
      {
        match: weakOnly,
        selections: [
          // Weak 58% pick that MUST be skipped rather than forced into leg 3
          makeSel('w1', 'dc1x', 'DOUBLE_CHANCE', 'Double Chance', '1X', 'Wolves or Draw (1X)', '1X', 1.55, 58, 0.5),
        ],
      },
    ];

    const pattern: RemixPattern = {
      legs: [
        { index: 0, marketStyle: 'DOUBLE_CHANCE_1X', marketLabel: 'Double Chance 1X', rawText: '1X', decimalOdds: 1.25, line: 0.5, originalMatch: 'Arsenal vs Chelsea' },
        { index: 1, marketStyle: 'OVER_1_5', marketLabel: 'Over 1.5 Goals', rawText: 'Over 1.5', decimalOdds: 1.24, line: 1.5 },
        { index: 2, marketStyle: 'DOUBLE_CHANCE_1X', marketLabel: 'Double Chance 1X', rawText: '1X', decimalOdds: 1.3, line: 0.5 },
      ],
      allowedMarketStyles: ['DOUBLE_CHANCE_1X', 'OVER_1_5'],
      originalMatches: ['Arsenal vs Chelsea'],
      targetLegCount: 3,
    };

    const ticket = buildGameTicket(pool, day, {
      ticketMode: 'remix',
      targetOdds: 2.02,
      minSuccessRate: 0,
      targetSuccessRate: 0,
      scheduleScope: 'all',
      dates: [day],
      competition: 'ALL',
      remixPattern: pattern,
    });

    assert.equal(ticket.ticketMode, 'remix');
    assert.equal(ticket.legCount, 2, 'Weak 58% filler leg must be skipped');
    assert.equal(ticket.remixShortfall, true);
    assert.ok(ticket.note?.includes('50%–60%'));
    assert.ok(ticket.legs.every((l) => l.matchId !== 'orig'), 'Original winning slip fixture must be excluded');
    assert.ok(ticket.legs.every((l) => l.matchId !== 'w1'), 'Weak 58% fixture must be excluded');
    assert.ok(
      ticket.legs.every((l) => l.market === 'DOUBLE_CHANCE' || l.market === 'OVER_UNDER'),
      'NO corners, handicaps, or BTTS allowed'
    );
    assert.ok(ticket.legs.every((l) => l.whyProbability?.includes('Slip pattern:')));
    assert.ok(
      ticket.legs[0].whyProbability?.includes('Key absence:'),
      'Key absence line must be retained alongside Slip pattern line'
    );
  });

  it('keeps basketball Remix strictly locked to exact requested market styles and skips weak fillers', () => {
    const day = '2026-12-30';
    const makeBball = (id: string, home: string, away: string): BasketballMatch => ({
      id,
      sport: 'basketball',
      competitionId: 'nba',
      competition: 'NBA',
      region: 'Americas',
      competitionLogo: null,
      date: day,
      kickoff: '22:00',
      timezone: 'WAT (Africa/Lagos)',
      isoTimestamp: null,
      homeTeam: home,
      awayTeam: away,
      homeLogo: null,
      awayLogo: null,
      homeScore: null,
      awayScore: null,
      homeRecord: '20-10',
      awayRecord: '12-18',
      status: 'UPCOMING',
      statusDetail: 'Scheduled',
      minute: null,
      sourceProvider: 'ESPN',
      rawOdds: null,
      keyPlayerAbsences: [],
      lastUpdated: '2026-12-29T00:00:00.000Z',
    });

    const bPool = [
      {
        match: makeBball('b1', 'Celtics', 'Heat'),
        selections: [
          makeSel('b1', 'ml', '1X2', 'Moneyline', 'HOME', 'Celtics Win', 'Celtics', 1.25, 92),
          makeSel('b1', 'tot', 'OVER_UNDER', 'Totals (Points)', 'OVER_212.5', 'Over 212.5 Points', 'O 212.5', 1.38, 79, 212.5),
        ],
      },
      {
        match: makeBball('b2', 'Lakers', 'Jazz'),
        selections: [
          makeSel('b2', 'tot', 'OVER_UNDER', 'Totals (Points)', 'OVER_220.5', 'Over 220.5 Points', 'O 220.5', 1.65, 56, 220.5),
        ],
      },
    ];

    const bbTicket = buildBasketballTicket(bPool, day, {
      ticketMode: 'remix',
      targetOdds: 2.2,
      minSuccessRate: 0,
      targetSuccessRate: 0,
      scheduleScope: 'all',
      dates: [day],
      competition: 'ALL',
      remixPattern: {
        legs: [
          { index: 0, marketStyle: 'TOTAL_OVER', marketLabel: 'Totals Over', rawText: 'Over 212.5', decimalOdds: 1.4, line: 212.5 },
          { index: 1, marketStyle: 'TOTAL_OVER', marketLabel: 'Totals Over', rawText: 'Over 220.5', decimalOdds: 1.6, line: 220.5 },
        ],
        allowedMarketStyles: ['TOTAL_OVER'],
        originalMatches: [],
        targetLegCount: 2,
      },
    });

    assert.equal(bbTicket.legCount, 1);
    assert.equal(bbTicket.remixShortfall, true);
    assert.equal(bbTicket.legs[0].market, 'OVER_UNDER');
    assert.ok(bbTicket.legs[0].whyProbability?.includes('Slip pattern:'));
  });

  it('caps appendRemixPatternExplanation at 6 lines without dropping Key absence or Main risk', () => {
    const out = appendRemixPatternExplanation(
      'Needs: X.\nWhy 80%: Y.\nKey absence: Star out.\nNote A.\nNote B.\nMain risk: Z.',
      'DOUBLE_CHANCE_1X',
      1.3,
      1.28,
      80
    );
    const lines = out.split('\n');
    assert.equal(lines.length, 6);
    assert.ok(lines.some((l) => l.startsWith('Key absence:')));
    assert.ok(lines.some((l) => l.startsWith('Slip pattern:')));
    assert.ok(lines[lines.length - 1].startsWith('Main risk:'));
  });
});
