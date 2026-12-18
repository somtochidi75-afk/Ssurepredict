export type LegOutcomeStatus = 'WON' | 'LOST' | 'LIVE' | 'PENDING' | 'VOID';

export interface MatchSettlementSnapshot {
  id: string;
  status: string;
  statusDetail?: string;
  minute?: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeTeam?: string;
  awayTeam?: string;
  stats?: { name: string; label?: string; homeValue: string; awayValue: string }[];
  events?: {
    id?: string;
    type: string;
    minuteNumber?: number;
    teamSide: 'home' | 'away' | 'neutral';
  }[];
}

export interface LegSettlementResult {
  status: LegOutcomeStatus;
  icon: '✅' | '❌' | '⏳' | 'LIVE' | '↩️';
  label: string;
  scoreText: string | null;
}

export interface TicketSettlementSummary {
  wonCount: number;
  lostCount: number;
  liveCount: number;
  pendingCount: number;
  voidCount: number;
  totalLegs: number;
  overallStatus: 'WON' | 'LOST' | 'LIVE' | 'PENDING';
  overallIcon: '✅' | '❌' | '⏳' | 'LIVE';
  overallLabel: string;
  legResults: Record<string, LegSettlementResult>;
}

function getLeadExtremesFromEvents(
  events: MatchSettlementSnapshot['events'] | undefined
): { maxHomeLead: number; maxAwayLead: number } | null {
  if (!Array.isArray(events)) return null;
  const goals = events
    .filter((e) => e.type === 'GOAL')
    .sort((a, b) => (a.minuteNumber ?? 0) - (b.minuteNumber ?? 0));
  if (goals.length === 0) return null;

  let h = 0;
  let a = 0;
  let maxHomeLead = 0;
  let maxAwayLead = 0;
  for (const g of goals) {
    if (g.teamSide === 'home') h += 1;
    else if (g.teamSide === 'away') a += 1;
    maxHomeLead = Math.max(maxHomeLead, h - a);
    maxAwayLead = Math.max(maxAwayLead, a - h);
  }
  return { maxHomeLead, maxAwayLead };
}

function extractLineNumber(leg: any): number | null {
  if (typeof leg.line === 'number' && Number.isFinite(leg.line)) return leg.line;
  const text = `${leg.selectionId || ''} ${leg.predictionLabel || ''} ${leg.selectionLabel || ''} ${leg.shortPick || ''}`;
  const m = text.match(/(\d+\.\d+)/);
  if (m) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) return val;
  }
  return null;
}

export function evaluateLegOutcome(
  leg: any,
  match: MatchSettlementSnapshot | null | undefined
): LegSettlementResult {
  const effectiveStatus = match?.status || leg?.status || 'UPCOMING';
  const h = match ? match.homeScore : (leg?.homeScore ?? null);
  const a = match ? match.awayScore : (leg?.awayScore ?? null);
  const scoreText = h !== null && a !== null ? `${h}-${a}` : null;

  if (
    effectiveStatus === 'POSTPONED' ||
    effectiveStatus === 'CANCELLED' ||
    effectiveStatus === 'SUSPENDED'
  ) {
    return {
      status: 'VOID',
      icon: '↩️',
      label: effectiveStatus,
      scoreText,
    };
  }

  const selId = String(leg?.selectionId || '').toUpperCase();
  const selKey = String(leg?.selectionKey || '').toUpperCase();
  const market = String(leg?.market || '').toUpperCase();
  const marketLabel = String(leg?.marketLabel || '').toUpperCase();
  const label = String(leg?.predictionLabel || leg?.selectionLabel || leg?.shortPick || '').toUpperCase();
  const shortPick = String(leg?.shortPick || '').toUpperCase();
  const hasScores = typeof h === 'number' && typeof a === 'number';
  const tot = hasScores ? h + a : 0;
  const isFinished = effectiveStatus === 'FINISHED';
  const isLive = effectiveStatus === 'LIVE';

  const makeLiveOrPending = (): LegSettlementResult =>
    isLive
      ? {
          status: 'LIVE',
          icon: 'LIVE',
          label: match?.minute ? `LIVE ${match.minute}` : 'LIVE',
          scoreText,
        }
      : {
          status: 'PENDING',
          icon: '⏳',
          label: 'Pending',
          scoreText: null,
        };

  if (!hasScores || (!isFinished && !isLive)) {
    return makeLiveOrPending();
  }

  // Early mathematical settlement during LIVE play for monotonic markets
  if (isLive) {
    const line = extractLineNumber(leg);
    const is1HCorners = market === 'CORNERS' || marketLabel.includes('CORNERS') || selId.includes(':1HC:');

    if (!is1HCorners && (market === 'OVER_UNDER' || marketLabel.includes('OVER/UNDER')) && line !== null) {
      if ((selId.includes(':OVER:') || selKey.startsWith('OVER') || label.includes('OVER ')) && tot > line) {
        return { status: 'WON', icon: '✅', label: 'Won (Early)', scoreText };
      }
      if ((selId.includes(':UNDER:') || selKey.startsWith('UNDER') || label.includes('UNDER ')) && tot > line) {
        return { status: 'LOST', icon: '❌', label: 'Missed', scoreText };
      }
    }

    if (market === 'GG_NG' || marketLabel === 'GG/NG') {
      const isGG = selId.includes(':YES') || selKey === 'GG' || label.includes('GG (BOTH') || shortPick === 'GG';
      if (isGG && h >= 1 && a >= 1) {
        return { status: 'WON', icon: '✅', label: 'Won (Early)', scoreText };
      }
      if (!isGG && h >= 1 && a >= 1) {
        return { status: 'LOST', icon: '❌', label: 'Missed', scoreText };
      }
    }

    if (market === 'EARLY_PAYOUT' || marketLabel.includes('1UP') || marketLabel.includes('2UP')) {
      const extremes = getLeadExtremesFromEvents(match?.events);
      const isHome = selId.includes(':HOME') || selKey.startsWith('HOME') || shortPick.startsWith('1 ');
      const is2Up = marketLabel.includes('2UP') || selId.includes(':2UP:');
      const reqLead = is2Up ? 2 : 1;
      const curLead = isHome ? h - a : a - h;
      const maxLead = extremes ? (isHome ? extremes.maxHomeLead : extremes.maxAwayLead) : curLead;
      if (Math.max(curLead, maxLead) >= reqLead) {
        return { status: 'WON', icon: '✅', label: is2Up ? 'Won (2UP)' : 'Won (1UP)', scoreText };
      }
    }

    return makeLiveOrPending();
  }

  // Full-time settlement (FINISHED)
  const won = (note = 'Won'): LegSettlementResult => ({ status: 'WON', icon: '✅', label: note, scoreText });
  const lost = (note = 'Missed'): LegSettlementResult => ({ status: 'LOST', icon: '❌', label: note, scoreText });

  // 1. 1X2 - 1UP / 2UP (Early Payout)
  if (market === 'EARLY_PAYOUT' || marketLabel.includes('1UP') || marketLabel.includes('2UP')) {
    const extremes = getLeadExtremesFromEvents(match?.events);
    const isHome = selId.includes(':HOME') || selKey.startsWith('HOME') || shortPick.startsWith('1 ');
    const is2Up = marketLabel.includes('2UP') || selId.includes(':2UP:');
    const reqLead = is2Up ? 2 : 1;
    const ftWin = isHome ? h > a : a > h;
    const maxLead = extremes ? (isHome ? extremes.maxHomeLead : extremes.maxAwayLead) : 0;
    if (ftWin || maxLead >= reqLead) {
      return won(ftWin ? 'Won' : is2Up ? 'Won (2UP)' : 'Won (1UP)');
    }
    return lost();
  }

  // 2. 1X2 & GG/NG
  if (selId.includes(':1X2GG:') || marketLabel.includes('1X2 & GG/NG')) {
    const btts = h >= 1 && a >= 1;
    const homeWon = h > a;
    const awayWon = a > h;
    if (selId.endsWith('1_GG') || selKey === '1_GG' || label.includes('WIN & GG')) {
      const isAway = selId.endsWith('2_GG') || selKey === '2_GG' || (match?.awayTeam && label.startsWith(match.awayTeam.toUpperCase()));
      return (isAway ? awayWon : homeWon) && btts ? won() : lost();
    }
    if (selId.endsWith('2_GG') || selKey === '2_GG') {
      return awayWon && btts ? won() : lost();
    }
    if (selId.endsWith('1_NG') || selKey === '1_NG' || label.includes('WIN & NG')) {
      const isAway = selId.endsWith('2_NG') || selKey === '2_NG' || (match?.awayTeam && label.startsWith(match.awayTeam.toUpperCase()));
      return (isAway ? awayWon && h === 0 : homeWon && a === 0) ? won() : lost();
    }
    if (selId.endsWith('2_NG') || selKey === '2_NG') {
      return awayWon && h === 0 ? won() : lost();
    }
  }

  // 3. Double Chance & Over/Under 1.5
  if (selId.includes(':DCOU15:') || marketLabel.includes('DOUBLE CHANCE & OVER/UNDER')) {
    const o15 = tot >= 2;
    if (selId.endsWith(':1X') || selKey === '1X_O15' || shortPick.startsWith('1X')) {
      return h >= a && o15 ? won() : lost();
    }
    if (selId.endsWith(':X2') || selKey === 'X2_O15' || shortPick.startsWith('X2')) {
      return a >= h && o15 ? won() : lost();
    }
    if (selId.endsWith(':12') || selKey === '12_O15' || shortPick.startsWith('12')) {
      return h !== a && o15 ? won() : lost();
    }
  }

  // 4. Double Chance
  if (market === 'DOUBLE_CHANCE' || marketLabel === 'DOUBLE CHANCE') {
    if (selId.includes(':1X') || selKey === '1X' || shortPick === '1X' || label.includes('(1X)')) {
      return h >= a ? won() : lost();
    }
    if (selId.includes(':X2') || selKey === 'X2' || shortPick === 'X2' || label.includes('(X2)')) {
      return a >= h ? won() : lost();
    }
    if (selId.includes(':12') || selKey === '12' || shortPick === '12' || label.includes('(12)')) {
      return h !== a ? won() : lost();
    }
  }

  // 5. Draw No Bet
  if (market === 'DRAW_NO_BET' || marketLabel === 'DRAW NO BET') {
    if (h === a) {
      return { status: 'VOID', icon: '↩️', label: 'Void (Draw)', scoreText };
    }
    const isHome = selId.includes(':HOME') || selKey.includes('HOME') || (match?.homeTeam && label.includes(match.homeTeam.toUpperCase()));
    return (isHome ? h > a : a > h) ? won() : lost();
  }

  // 6. GG/NG
  if (market === 'GG_NG' || marketLabel === 'GG/NG') {
    const isGG = selId.includes(':YES') || selKey === 'GG' || label.includes('GG (BOTH') || shortPick === 'GG';
    return (isGG ? h >= 1 && a >= 1 : h === 0 || a === 0) ? won() : lost();
  }

  // 7. 1st Half Corners
  if (market === 'CORNERS' || marketLabel.includes('CORNERS') || selId.includes(':1HC:')) {
    const cornerStat = match?.stats?.find((s) => s.name === 'wonCorners');
    if (cornerStat) {
      const ftCorners = Number(cornerStat.homeValue) + Number(cornerStat.awayValue);
      const line = extractLineNumber(leg);
      if (Number.isFinite(ftCorners) && line !== null) {
        if ((selId.includes(':O') || label.includes('OVER')) && ftCorners < line) {
          return lost('Missed (FT Corners)');
        }
        if ((selId.includes(':U') || label.includes('UNDER')) && ftCorners < line) {
          return won('Won (FT Corners)');
        }
      }
    }
    return { status: 'PENDING', icon: '⏳', label: 'Awaiting 1H Corner Split', scoreText };
  }

  // 8. Over/Under Goals
  if (market === 'OVER_UNDER' || marketLabel.includes('OVER/UNDER')) {
    const line = extractLineNumber(leg);
    if (line !== null) {
      const isOver = selId.includes(':OVER:') || selKey.startsWith('OVER') || label.includes('OVER ');
      if (tot === line) return { status: 'VOID', icon: '↩️', label: 'Push', scoreText };
      return (isOver ? tot > line : tot < line) ? won() : lost();
    }
  }

  // 9. Handicap (0:1, 1:0, Spread)
  if (market === 'HANDICAP' || marketLabel.includes('HANDICAP')) {
    if (selId.includes(':HC01:HOME') || selKey === 'HC_0_1_HOME') return h - 1 > a ? won() : lost();
    if (selId.includes(':HC01:AWAY') || selKey === 'HC_0_1_AWAY') return a + 1 > h ? won() : lost();
    if (selId.includes(':HC10:HOME') || selKey === 'HC_1_0_HOME') return h + 1 > a ? won() : lost();
    if (selId.includes(':HC10:AWAY') || selKey === 'HC_1_0_AWAY') return a - 1 > h ? won() : lost();

    const line = typeof leg?.line === 'number' ? leg.line : 0;
    const isHome = selId.includes(':HOME') || selKey.includes('HOME');
    const diff = isHome ? h + line - a : a + line - h;
    if (diff === 0) return { status: 'VOID', icon: '↩️', label: 'Push', scoreText };
    return diff > 0 ? won() : lost();
  }

  // 10. Standard 1X2
  if (market === '1X2' || marketLabel === '1X2' || selId.includes(':1X2:')) {
    if (selId.endsWith(':HOME') || selKey === 'HOME' || label.includes('(1)')) {
      return h > a ? won() : lost();
    }
    if (selId.endsWith(':DRAW') || selKey === 'DRAW' || label.includes('(X)')) {
      return h === a ? won() : lost();
    }
    if (selId.endsWith(':AWAY') || selKey === 'AWAY' || label.includes('(2)')) {
      return a > h ? won() : lost();
    }
  }

  return makeLiveOrPending();
}

export function evaluateTicketOutcome(
  legs: any[],
  matchMap: Record<string, MatchSettlementSnapshot>
): TicketSettlementSummary {
  const safeLegs = Array.isArray(legs) ? legs : [];
  let wonCount = 0;
  let lostCount = 0;
  let liveCount = 0;
  let pendingCount = 0;
  let voidCount = 0;
  const legResults: Record<string, LegSettlementResult> = {};

  safeLegs.forEach((leg, idx) => {
    const key = leg?.selectionId || `${leg?.matchId || 'leg'}-${idx}`;
    const snap = leg?.matchId ? matchMap[leg.matchId] : undefined;
    const res = evaluateLegOutcome(leg, snap);
    legResults[key] = res;

    if (res.status === 'WON') wonCount += 1;
    else if (res.status === 'LOST') lostCount += 1;
    else if (res.status === 'LIVE') liveCount += 1;
    else if (res.status === 'VOID') voidCount += 1;
    else pendingCount += 1;
  });

  const totalLegs = safeLegs.length;
  let overallStatus: TicketSettlementSummary['overallStatus'] = 'PENDING';
  let overallIcon: TicketSettlementSummary['overallIcon'] = '⏳';
  let overallLabel = `Pending (${wonCount}/${totalLegs} hit)`;

  if (lostCount > 0) {
    overallStatus = 'LOST';
    overallIcon = '❌';
    overallLabel = `Ticket Missed (${wonCount} ✅ • ${lostCount} ❌)`;
  } else if (totalLegs > 0 && pendingCount === 0 && liveCount === 0) {
    overallStatus = 'WON';
    overallIcon = '✅';
    overallLabel = `Ticket Won! (${wonCount}/${totalLegs} ✅)`;
  } else if (liveCount > 0) {
    overallStatus = 'LIVE';
    overallIcon = 'LIVE';
    overallLabel = `In Play (${wonCount} ✅ • ${liveCount} LIVE • ${pendingCount} ⏳)`;
  } else if (wonCount > 0) {
    overallStatus = 'PENDING';
    overallIcon = '⏳';
    overallLabel = `In Progress (${wonCount} ✅ • ${pendingCount} ⏳)`;
  }

  return {
    wonCount,
    lostCount,
    liveCount,
    pendingCount,
    voidCount,
    totalLegs,
    overallStatus,
    overallIcon,
    overallLabel,
    legResults,
  };
}
