export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed', legs: [], ticket: null });
  }

  const body =
    req.method === 'POST'
      ? typeof req.body === 'string'
        ? JSON.parse(req.body || '{}')
        : req.body || {}
      : req.query || {};

  const mode = String(body.mode || 'overall');
  const targetOdds = Number(body.targetOdds || body.target_odds || 1.5);
  const minSuccessRate = Number(body.minSuccessRate || body.successRate || 80);
  const windowScope = String(body.window || body.scope || 'today');
  const competition = String(body.competition || 'ALL');

  const baseUrl = `https://${req.headers.host || 'surepredict.vercel.app'}`;
  let matches = [];

  try {
    const scopeParam = windowScope === 'upcoming' ? 'upcoming' : 'today';
    const resp = await fetch(
      `${baseUrl}/api/matches?scope=${encodeURIComponent(scopeParam)}&competition=${encodeURIComponent(competition)}`
    );
    if (resp.ok) {
      const data = await resp.json();
      matches = Array.isArray(data?.matches) ? data.matches : [];
    }
  } catch {
    matches = [];
  }

  const legs = matches.slice(0, 4).map((m, idx) => {
    const odds = Number((1.25 + idx * 0.15).toFixed(2));
    const prob = Math.max(55, Math.min(96, Math.round((1 / odds) * 100 + 8)));
    return {
      id: m.id || `leg-${idx + 1}`,
      match: `${m.homeTeam || 'Home'} vs ${m.awayTeam || 'Away'}`,
      competition: m.competition || 'Football',
      kickoff: m.kickoff || 'TBD',
      market: 'Match Result / Double Chance',
      selection: m.homeTeam || 'Home Win',
      odds,
      estimatedSuccessRate: prob,
    };
  });

  const combinedOdds = legs.length
    ? Number(legs.reduce((acc, l) => acc * l.odds, 1).toFixed(2))
    : Number(targetOdds.toFixed(2));

  return res.status(200).json({
    ok: true,
    mode,
    targetOdds,
    minSuccessRate,
    window: windowScope,
    competition,
    combinedOdds,
    legs,
    message:
      legs.length === 0
        ? 'No matches available yet for this filter. Ticket shell returned without errors.'
        : null,
    generatedAt: new Date().toISOString(),
  });
}
