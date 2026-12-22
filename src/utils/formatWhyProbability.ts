export interface LegExplanationInput {
  homeTeam?: string;
  awayTeam?: string;
  marketLabel?: string;
  predictionLabel?: string;
  selectionLabel?: string;
  shortPick?: string;
  probabilityPct?: number;
  estimatedProb?: number;
  whyProbability?: string;
}

const MAX_EXPLANATION_LINES = 6;
const MAX_LINE_CHARS = 220;

const JARGON_OR_FLUFF_PATTERN =
  /keepers:|defenders:|midfielders:|wingers|strikers|formation|lineup|poisson\s*xg|bayesian|gk\/def\/mid|form\s*\(|expected goals model|tactical|backline|\bmidfield\b|attackers|defensive line|possession shape|guaranteed|sure win|lock of the day|free money|banker|can't lose|smash bet/i;

function truncateLine(line: string, maxChars = MAX_LINE_CHARS): string {
  const clean = line.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

function isAwaySelection(pick: string, home: string, away: string): boolean {
  const pUpper = pick.toUpperCase();
  const homeUpper = home.toUpperCase();
  const awayUpper = away.toUpperCase();
  if (/\b\(2\)\b|\(2\)|\bAWAY\b/i.test(pick) && !/\b\(1\)\b|\(1\)|\bHOME\b/i.test(pick)) {
    return true;
  }
  if (pUpper.includes(awayUpper) && !pUpper.includes(homeUpper)) return true;
  return false;
}

function buildCompactFallback(leg: LegExplanationInput): string[] {
  const home = leg.homeTeam || 'Home team';
  const away = leg.awayTeam || 'Away team';
  const pick = leg.predictionLabel || leg.selectionLabel || leg.shortPick || 'this pick';
  const market = leg.marketLabel || '';
  const prob = Number(leg.probabilityPct ?? leg.estimatedProb ?? 0);
  const probText = prob > 0 ? `${prob}%` : 'its rated level';

  const mUpper = market.toUpperCase();
  const pUpper = pick.toUpperCase();
  const awayUpper = away.toUpperCase();
  const homeUpper = home.toUpperCase();

  let needs = `This pick (${pick}) lands based on the 90-minute match result.`;
  let why = `Current team strength and match pricing put this outcome around ${probText}.`;
  let risk = `An unexpected swing or early goal going against ${pick}.`;

  if (mUpper.includes('DOUBLE CHANCE') && mUpper.includes('OVER/UNDER')) {
    const lineMatch = pick.match(/(\d+\.5)/);
    const minGoals = lineMatch ? Math.floor(Number(lineMatch[1])) + 1 : 2;
    const is1X = pUpper.includes('1X');
    const isX2 = pUpper.includes('X2');
    const resultNeed = is1X
      ? `${home} avoids losing`
      : isX2
      ? `${away} avoids losing`
      : `either side wins (no draw)`;
    const resultRisk = is1X ? `${away} wins` : isX2 ? `${home} wins` : `the game ends in a draw`;
    needs = `${resultNeed} AND at least ${minGoals} total goals are scored.`;
    why = `Combining both outcomes narrows the target, leaving roughly a ${probText} chance based on team scoring and match pricing.`;
    risk = `Fewer than ${minGoals} goals are scored, or ${resultRisk}.`;
  } else if (mUpper.includes('DOUBLE CHANCE')) {
    if (pUpper.includes('1X') || (pUpper.includes('DRAW') && pUpper.includes(homeUpper))) {
      needs = `${home} wins or the match ends in a draw.`;
      why = `Two of the three match results win this pick, which keeps the calculated chance around ${probText}.`;
      risk = `${away} wins the match outright.`;
    } else if (pUpper.includes('X2') || (pUpper.includes('DRAW') && pUpper.includes(awayUpper))) {
      needs = `${away} wins or the match ends in a draw.`;
      why = `Two of the three match results win this pick, which keeps the calculated chance around ${probText}.`;
      risk = `${home} wins the match outright.`;
    } else {
      needs = `Either ${home} or ${away} wins (no draw).`;
      why = `Any winning result lands the pick, putting the calculated chance around ${probText}.`;
      risk = `The match finishes level in a draw.`;
    }
  } else if (mUpper.includes('DRAW NO BET') || /\bDNB\b/i.test(pick)) {
    const pickAway = isAwaySelection(pick, home, away);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    needs = `${team} wins. If it ends in a draw, this leg is void (refunded).`;
    why = `Removing the draw outcome leaves ${team} around ${probText} to come out ahead.`;
    risk = `${opp} wins outright (a draw just cancels this leg).`;
  } else if (mUpper.includes('HANDICAP')) {
    const pickAway = isAwaySelection(pick, home, away);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const spreadMatch = pick.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
    const spread = spreadMatch ? Number(spreadMatch[1]) : 0;
    if (spread === 0) {
      needs = `${team} wins. If it ends in a draw, this leg is void (refunded).`;
      why = `The level handicap removes the draw, leaving ${team} around ${probText} to win.`;
      risk = `${opp} wins outright.`;
    } else if (spread < 0) {
      const margin = Math.floor(Math.abs(spread)) + 1;
      needs = `${team} wins by ${margin} or more goal${margin === 1 ? '' : 's'}.`;
      why = `Starting behind on the handicap lowers the margin for error, putting the chance around ${probText}.`;
      risk =
        margin <= 1
          ? `${team} fails to win (draws or loses).`
          : `${team} fails to win, or only wins by ${margin - 1} goal${margin - 1 === 1 ? '' : 's'}.`;
    } else if (spread >= 1 && /0:1|1:0/.test(mUpper)) {
      needs = `${team} wins or draws (with the +1 handicap head start).`;
      why = `The 1-goal head start covers both wins and draws, giving this pick a ${probText} chance.`;
      risk = `${opp} wins the match outright.`;
    } else {
      const maxLoss = Math.floor(spread);
      if (maxLoss === 0) {
        needs = `${team} wins or draws.`;
        why = `The half-goal cushion covers both wins and draws, placing the chance at ${probText}.`;
        risk = `${opp} wins the match outright.`;
      } else {
        needs = `${team} wins, draws, or loses by at most ${maxLoss} goal${maxLoss === 1 ? '' : 's'}.`;
        why = `The goal cushion protects against a tight loss, placing the chance at ${probText}.`;
        risk = `${opp} wins by ${maxLoss + 1} or more goals.`;
      }
    }
  } else if (mUpper.includes('1X2') && mUpper.includes('GG/NG')) {
    const pickAway = isAwaySelection(pick, home, away);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    const wantsGG = /\bGG\b/i.test(pick) && !/\bNG\b/i.test(pick);
    needs = wantsGG
      ? `${team} wins AND both teams score.`
      : `${team} wins AND ${opp} fails to score.`;
    why = `Both conditions have to land together, which places the chance at ${probText}.`;
    risk = wantsGG
      ? `${team} fails to win, or ${opp} fails to score.`
      : `${team} fails to win, or ${opp} scores at least once.`;
  } else if (mUpper.includes('OVER/UNDER') && pUpper.includes('OVER')) {
    const lineMatch = pick.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 1.5;
    const minGoals = Math.floor(line) + 1;
    needs = `At least ${minGoals} total goals scored in the match.`;
    why = `Expected scoring in this fixture puts the chance of clearing ${line} goals around ${probText}.`;
    risk = `A quiet, low-scoring game ending with ${minGoals - 1} or fewer goals.`;
  } else if (mUpper.includes('OVER/UNDER') && pUpper.includes('UNDER')) {
    const lineMatch = pick.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 3.5;
    const maxGoals = Math.floor(line);
    needs = `${maxGoals} or fewer total goals scored in the match.`;
    why = `Expected scoring stays below ${line} goals in roughly ${probText} of projections.`;
    risk = `An open match or early goal rush pushing the total past ${maxGoals}.`;
  } else if (mUpper.includes('GG/NG') && (/\bGG\b/i.test(pick) || pUpper.includes('BOTH'))) {
    needs = `Both ${home} and ${away} score at least 1 goal each.`;
    why = `Both teams carry enough scoring threat to put this around ${probText}.`;
    risk = `Either team keeps a clean sheet (like 1–0, 2–0, or 0–0).`;
  } else if (mUpper.includes('GG/NG')) {
    needs = `At least one team fails to score (a clean sheet).`;
    why = `Clean-sheet tendencies and projected scoring put a shutout around ${probText}.`;
    risk = `Both teams manage to find the net.`;
  } else if (mUpper.includes('1UP') || mUpper.includes('2UP')) {
    const is2Up = mUpper.includes('2UP');
    const pickAway = isAwaySelection(pick, home, away);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    needs = `${team} goes ${is2Up ? '2 goals ahead' : '1 goal ahead'} at any point in the game.`;
    why = `Early payout locks in the win as soon as ${team} hits that lead, putting the chance at ${probText}.`;
    risk = is2Up
      ? `The match stays tight and ${team} never leads by 2 goals.`
      : `${opp} stays in front and never lets ${team} take the lead.`;
  } else if (mUpper.includes('CORNERS')) {
    const lineMatch = pick.match(/(\d+\.5)/);
    const line = lineMatch ? Number(lineMatch[1]) : 3.5;
    const isOver = pUpper.includes('OVER');
    const halfText = pUpper.includes('1ST HALF') || pUpper.includes('1H') ? ' in the first half' : ' in the match';
    needs = isOver
      ? `At least ${Math.floor(line) + 1} corners${halfText}.`
      : `${Math.floor(line)} or fewer corners${halfText}.`;
    why = `Recent corner counts point to roughly a ${probText} chance for this mark.`;
    risk = isOver
      ? `A slow spell with fewer attacks around the box.`
      : `Heavy pressure creating quick back-to-back corners.`;
  } else if (pUpper.includes('DRAW')) {
    needs = `The match finishes level after 90 minutes.`;
    why = `Both sides look evenly matched on current projections, giving the draw a ${probText} chance.`;
    risk = `Either side finds a winning goal.`;
  } else {
    const pickAway = isAwaySelection(pick, home, away);
    const team = pickAway ? away : home;
    const opp = pickAway ? home : away;
    needs = `${team} wins inside 90 minutes.`;
    why = `Current match pricing and projected scoring give ${team} a ${probText} chance to win.`;
    risk = `A draw or a win for ${opp}.`;
  }

  return [
    truncateLine(`Needs: ${needs}`),
    truncateLine(`Why ${probText}: ${why}`),
    truncateLine(`Main risk: ${risk}`),
  ];
}

export function formatWhyProbabilityLines(leg: LegExplanationInput): string[] {
  const raw = String(leg.whyProbability || '').trim();

  if (!raw) {
    return buildCompactFallback(leg);
  }

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // If stored/legacy output contains positional fluff, jargon, or promo text, replace with clean compact summary
  const hasLegacyFluff = lines.some((l) => JARGON_OR_FLUFF_PATTERN.test(l));
  if (hasLegacyFluff) {
    return buildCompactFallback(leg);
  }

  // Keep only clean, concise lines and strictly enforce the line cap
  return lines.slice(0, MAX_EXPLANATION_LINES).map((l) => truncateLine(l));
}
