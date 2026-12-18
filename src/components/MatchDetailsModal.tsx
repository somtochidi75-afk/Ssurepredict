import React, { useState } from 'react';
import {
  X,
  BarChart3,
  Users,
  Award,
  Calendar,
  Sparkles,
  Shield,
  Target,
  Activity
} from 'lucide-react';

interface MatchDetailsModalProps {
  match: any;
  report: any;
  loading?: boolean;
  onClose: () => void;
  renderCrest: (logoUrl: string | null, teamName: string, sizeClass?: string) => React.ReactNode;
}

function mapPositionRole(pos: string | null | undefined): string {
  const p = String(pos || '').toUpperCase();
  if (p === 'G' || p === 'GK') return 'GK';
  if (p.includes('D') || p === 'CB' || p === 'LB' || p === 'RB' || p === 'WB') return 'DEF';
  if (p === 'LW' || p === 'RW' || p === 'W' || p === 'LM' || p === 'RM') return 'WING';
  if (p.includes('M') || p === 'AM' || p === 'DM' || p === 'CM') return 'MID';
  if (p.includes('F') || p.includes('S') || p === 'CF' || p === 'ST') return 'ST';
  return p || 'XI';
}

function computePlayerImpactRating(p: any): string {
  const base = p.starter ? 6.4 : 6.1;
  const delta =
    (Number(p.goals) || 0) * 1.1 +
    (Number(p.assists) || 0) * 0.75 +
    (Number(p.shotsOnTarget) || 0) * 0.22 +
    (Number(p.saves) || 0) * 0.28 -
    (Number(p.yellowCards) || 0) * 0.25 -
    (Number(p.redCards) || 0) * 1.4 -
    (Number(p.foulsCommitted) || 0) * 0.06;
  const clamped = Math.max(4.5, Math.min(9.9, base + delta));
  return clamped.toFixed(1);
}

export default function MatchDetailsModal({
  match,
  report,
  loading = false,
  onClose,
  renderCrest,
}: MatchDetailsModalProps) {
  const [activeTab, setActiveTab] = useState<'stats' | 'lineups' | 'players' | 'h2h'>('stats');

  const fixture = report?.fixture || match;
  const status = fixture?.status || match?.status || 'UPCOMING';
  const isLive = status === 'LIVE';
  const isUpcoming = status === 'UPCOMING';
  const statsRows = report?.liveIntelligence?.statistics?.rows || [];
  const events = report?.liveIntelligence?.events || match?.quickEvents || [];
  const playerPerformances: any[] = report?.liveIntelligence?.playerPerformances || [];
  const playerComparisons: any[] = report?.playerComparisons?.categories || [];
  const h2hMeetings: any[] = report?.h2hAnalysis?.recentMeetings || [];
  const homeRecent: any[] = report?.formAndSplits?.homeRecentMatches || [];
  const awayRecent: any[] = report?.formAndSplits?.awayRecentMatches || [];

  const compName = String(fixture?.competition || match?.competition || '');
  const isHotOrMarqueeMatch = Boolean(
    compName &&
      /premier league|champions league|europa league|conference league|laliga|la liga|serie a|bundesliga|ligue 1|world cup|euro|afcon|nations league|copa america/i.test(
        compName
      )
  );
  // Strictly upcoming hot/marquee matches only get Predicted Lineups
  const showPredictedLineups = isUpcoming && isHotOrMarqueeMatch;

  const homePerf = playerPerformances.filter((p) => p.teamSide === 'home');
  const awayPerf = playerPerformances.filter((p) => p.teamSide === 'away');
  const homeStarters = homePerf.filter((p) => p.starter);
  const awayStarters = awayPerf.filter((p) => p.starter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative bg-gradient-to-r from-zinc-900 via-zinc-950 to-zinc-900 border-b border-zinc-800 p-6">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-5 right-5 p-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white transition border border-zinc-800"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-10">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {compName || 'Global Fixture'}
              </span>
              <span className="text-xs text-zinc-400 font-mono">
                {fixture?.date || match?.date} • {fixture?.kickoff || match?.kickoff} WAT
              </span>
              {fixture?.venue && (
                <span className="text-xs text-zinc-500 hidden sm:inline">• {fixture.venue}</span>
              )}
            </div>
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>LIVE {fixture?.minute || match?.minute || ''}</span>
              </span>
            ) : (
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-zinc-900 text-zinc-300 border border-zinc-800">
                {status}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 mt-6">
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              {renderCrest(fixture?.homeLogo || match?.homeLogo, fixture?.homeTeam || match?.homeTeam, 'w-12 h-12')}
              <div className="min-w-0">
                <h3 className="text-lg sm:text-2xl font-extrabold text-white truncate">
                  {fixture?.homeTeam || match?.homeTeam}
                </h3>
                {report?.formAndSplits?.homeStanding && (
                  <p className="text-[11px] text-zinc-400 font-mono">
                    Rank #{report.formAndSplits.homeStanding.rank} • {report.formAndSplits.homeStanding.pts} pts
                  </p>
                )}
              </div>
            </div>

            <div className="text-center font-mono text-2xl sm:text-3xl font-black text-emerald-400 px-5 py-2 rounded-2xl bg-zinc-900 border border-zinc-800 shrink-0">
              {isUpcoming
                ? 'VS'
                : `${fixture?.homeScore ?? match?.homeScore ?? 0} - ${fixture?.awayScore ?? match?.awayScore ?? 0}`}
            </div>

            <div className="flex items-center justify-end gap-3.5 min-w-0 flex-1 text-right">
              <div className="min-w-0">
                <h3 className="text-lg sm:text-2xl font-extrabold text-white truncate">
                  {fixture?.awayTeam || match?.awayTeam}
                </h3>
                {report?.formAndSplits?.awayStanding && (
                  <p className="text-[11px] text-zinc-400 font-mono">
                    Rank #{report.formAndSplits.awayStanding.rank} • {report.formAndSplits.awayStanding.pts} pts
                  </p>
                )}
              </div>
              {renderCrest(fixture?.awayLogo || match?.awayLogo, fixture?.awayTeam || match?.awayTeam, 'w-12 h-12')}
            </div>
          </div>

          {report?.probabilities && (
            <div className="mt-4 pt-3 border-t border-zinc-800/80 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="bg-zinc-900/70 rounded-xl py-1.5 px-2 border border-zinc-800/80">
                <span className="text-zinc-400">Home Win: </span>
                <span className="font-mono font-bold text-emerald-400">{report.probabilities.homeWin}%</span>
              </div>
              <div className="bg-zinc-900/70 rounded-xl py-1.5 px-2 border border-zinc-800/80">
                <span className="text-zinc-400">Draw: </span>
                <span className="font-mono font-bold text-zinc-200">{report.probabilities.draw}%</span>
              </div>
              <div className="bg-zinc-900/70 rounded-xl py-1.5 px-2 border border-zinc-800/80">
                <span className="text-zinc-400">Away Win: </span>
                <span className="font-mono font-bold text-cyan-400">{report.probabilities.awayWin}%</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex border-b border-zinc-800 bg-zinc-900/60 px-6 overflow-x-auto">
          {[
            { id: 'stats', label: 'In-Match Stats', icon: BarChart3 },
            {
              id: 'lineups',
              label: showPredictedLineups ? 'Predicted Lineups & Formations' : 'Lineups & Formations',
              icon: Users,
            },
            { id: 'players', label: 'Player Ratings & Key Stats', icon: Award },
            { id: 'h2h', label: 'Head-to-Head & Recent Form', icon: Calendar },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-5 py-3.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                  isActive
                    ? 'border-emerald-500 text-emerald-400 bg-emerald-500/5'
                    : 'border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 max-h-[60vh] overflow-y-auto space-y-6">
          {loading && !report ? (
            <div className="py-12 text-center space-y-3">
              <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-zinc-400">
                Loading real-time match stats, lineups, player performance &amp; H2H data...
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'stats' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                        Core Match Statistics
                      </h4>
                      {statsRows.filter((r: any) => r.available).length === 0 ? (
                        <div className="space-y-3 text-xs text-zinc-400 py-3">
                          <p>
                            Live box-score telemetry updates here once kickoff begins. Pre-match projection benchmarks:
                          </p>
                          {report?.goalsAnalysis && (
                            <div className="grid grid-cols-2 gap-2.5 pt-1">
                              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                                <div className="text-[10px] text-zinc-500 uppercase">Expected Goals (xG)</div>
                                <div className="font-mono font-bold text-emerald-400 mt-0.5">
                                  {report.goalsAnalysis.expectedHomeGoals} – {report.goalsAnalysis.expectedAwayGoals}
                                </div>
                              </div>
                              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                                <div className="text-[10px] text-zinc-500 uppercase">Expected Corners</div>
                                <div className="font-mono font-bold text-cyan-400 mt-0.5">
                                  {report.cornersAnalysis?.expectedTotalCorners ?? 'N/A'}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {statsRows.map((row: any) => {
                            const total = (row.homeNum ?? 0) + (row.awayNum ?? 0);
                            const hPct =
                              row.available && total > 0 ? Math.round(((row.homeNum ?? 0) / total) * 100) : 50;
                            const aPct = row.available && total > 0 ? 100 - hPct : 50;
                            return (
                              <div key={row.key} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-mono font-bold text-emerald-400">{row.homeDisplay}</span>
                                  <span className="text-zinc-300 font-semibold">{row.label}</span>
                                  <span className="font-mono font-bold text-cyan-400">{row.awayDisplay}</span>
                                </div>
                                <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-zinc-800">
                                  <div className="bg-emerald-500 h-full" style={{ width: `${hPct}%` }} />
                                  <div className="bg-cyan-500 h-full" style={{ width: `${aPct}%` }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                        Match Events Timeline
                      </h4>
                      {events.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-6 text-center">
                          No goals, cards, or substitutions recorded yet.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                          {events.map((ev: any) => (
                            <div
                              key={ev.id}
                              className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono font-bold text-emerald-400 shrink-0">{ev.minute}</span>
                                <span className="text-zinc-200 font-semibold truncate">{ev.text || ev.player}</span>
                              </div>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-zinc-900 text-zinc-400 shrink-0">
                                {ev.type}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {report?.liveIntelligence?.momentum && (
                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-2">
                          <Activity className="w-4 h-4" />
                          <span>Attack Pressure &amp; Defensive Control</span>
                        </h4>
                        <span className="text-xs font-semibold text-white">
                          {report.liveIntelligence.momentum.momentumLeader}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400">{report.liveIntelligence.momentum.summary}</p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'lineups' && (
                <div className="space-y-5">
                  {showPredictedLineups && (
                    <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-2xl p-4 text-xs text-indigo-200 flex items-start gap-2.5">
                      <Sparkles className="w-4 h-4 shrink-0 text-indigo-400 mt-0.5" />
                      <div>
                        <div className="font-bold text-indigo-300">Predicted Lineups &amp; Tactical Setup (Marquee Upcoming Match)</div>
                        <p className="text-indigo-200/80 mt-0.5">
                          Official starting XIs lock ~60 minutes before kickoff. Below are verified squad statistical anchors and projected tactical roles across Goalkeepers, Defenders, Midfielders, Wingers, and Strikers for this marquee fixture.
                        </p>
                      </div>
                    </div>
                  )}

                  {playerPerformances.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {[
                        { team: fixture?.homeTeam || match?.homeTeam, list: homePerf, starters: homeStarters, accent: 'text-emerald-400' },
                        { team: fixture?.awayTeam || match?.awayTeam, list: awayPerf, starters: awayStarters, accent: 'text-cyan-400' },
                      ].map((side) => (
                        <div key={side.team} className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3">
                          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                            <h4 className={`text-xs font-bold uppercase ${side.accent}`}>{side.team}</h4>
                            <span className="px-2.5 py-0.5 rounded bg-zinc-950 text-[11px] font-mono text-zinc-300 border border-zinc-800">
                              {side.starters.length > 0 ? `${side.starters.length} Starters` : `${side.list.length} Players`}
                            </span>
                          </div>
                          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                            {side.list.map((p: any, idx: number) => (
                              <div
                                key={`${p.name}-${idx}`}
                                className="bg-zinc-950 border border-zinc-800/80 rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="w-7 text-center py-0.5 rounded bg-zinc-900 text-[10px] font-mono font-bold text-zinc-400 border border-zinc-800 shrink-0">
                                    {mapPositionRole(p.position)}
                                  </span>
                                  {p.jersey && (
                                    <span className="font-mono text-[11px] text-zinc-500 shrink-0">#{p.jersey}</span>
                                  )}
                                  <span className="font-semibold text-white truncate">{p.name}</span>
                                  {!p.starter && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 uppercase">Sub</span>
                                  )}
                                </div>
                                <span className="font-mono font-bold text-emerald-400 shrink-0">
                                  {computePlayerImpactRating(p)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {[
                        {
                          team: fixture?.homeTeam || match?.homeTeam,
                          sideKey: 'homeLeader',
                          attack: report?.goalsAnalysis?.expectedHomeGoals,
                          cleanSheet: report?.cleanSheetAnalysis?.homeCleanSheetRate,
                          accent: 'text-emerald-400',
                        },
                        {
                          team: fixture?.awayTeam || match?.awayTeam,
                          sideKey: 'awayLeader',
                          attack: report?.goalsAnalysis?.expectedAwayGoals,
                          cleanSheet: report?.cleanSheetAnalysis?.awayCleanSheetRate,
                          accent: 'text-cyan-400',
                        },
                      ].map((side) => (
                        <div key={side.team} className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3">
                          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                            <h4 className={`text-xs font-bold uppercase ${side.accent}`}>{side.team}</h4>
                            <span className="px-2.5 py-0.5 rounded bg-zinc-950 text-[11px] font-mono text-zinc-300 border border-zinc-800">
                              {showPredictedLineups ? 'Predicted XI Watch' : isUpcoming ? 'Pre-Match Squad Overview' : 'Lineup Feed Pending'}
                            </span>
                          </div>
                          {playerComparisons.length > 0 ? (
                            <div className="space-y-2 text-xs">
                              {playerComparisons.slice(0, 5).map((cat: any) => {
                                const leader = cat[side.sideKey];
                                if (!leader?.name) return null;
                                return (
                                  <div
                                    key={cat.category}
                                    className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800 flex items-center justify-between gap-2"
                                  >
                                    <span className="text-zinc-400 truncate">{cat.category}</span>
                                    <span className="font-semibold text-white truncate">
                                      {leader.name}{' '}
                                      <span className="font-mono text-emerald-400">({leader.value})</span>
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-xs text-zinc-400 space-y-2">
                              <p>
                                Official matchday lineups are not published by the data feed yet for this fixture.
                              </p>
                              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-zinc-800/70">
                                <span>Unit Projection: Attack xG {side.attack ?? 'N/A'}</span>
                                <span>Clean Sheet Rate: {side.cleanSheet !== null && side.cleanSheet !== undefined ? `${side.cleanSheet}%` : 'N/A'}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'players' && (
                <div className="space-y-6">
                  {playerPerformances.length > 0 && (
                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                        Matchday Player Ratings &amp; Positional Impact (GK / DEF / MID / WING / ST)
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
                        {playerPerformances.slice(0, 14).map((p: any, idx: number) => (
                          <div
                            key={`${p.name}-${idx}`}
                            className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-300">
                                  {mapPositionRole(p.position)}
                                </span>
                                <span className="font-bold text-white truncate">{p.name}</span>
                              </div>
                              <div className="text-[11px] text-zinc-400 mt-1 flex flex-wrap gap-2">
                                <span>{p.teamName}</span>
                                {p.goals > 0 && <span className="text-emerald-400 font-bold">⚽ {p.goals}G</span>}
                                {p.assists > 0 && <span className="text-cyan-400 font-bold">🅰 {p.assists}A</span>}
                                {p.shotsOnTarget > 0 && <span>{p.shotsOnTarget} SOT</span>}
                                {p.saves > 0 && <span className="text-amber-300">{p.saves} Saves</span>}
                              </div>
                            </div>
                            <div className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 font-mono font-extrabold text-emerald-300 shrink-0">
                              {computePlayerImpactRating(p)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
                    <h4 className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                      Season Squad Leaders &amp; Key Player Comparisons
                    </h4>
                    {playerComparisons.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-4 text-center">
                        Individual player leader metrics are populated when competition summary feeds expose squad leaders.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {playerComparisons.map((cat: any) => (
                          <div key={cat.category} className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2">
                            <div className="text-xs font-bold text-emerald-400">{cat.category}</div>
                            <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                              <div className="bg-zinc-900 p-2 rounded-lg">
                                <div className="text-[10px] text-zinc-500 truncate">{fixture?.homeTeam || 'Home'}</div>
                                <div className="font-bold text-white truncate">{cat.homeLeader?.name || 'N/A'}</div>
                                <div className="font-mono text-emerald-400 text-[11px]">{cat.homeLeader?.value || ''}</div>
                              </div>
                              <div className="bg-zinc-900 p-2 rounded-lg text-right">
                                <div className="text-[10px] text-zinc-500 truncate">{fixture?.awayTeam || 'Away'}</div>
                                <div className="font-bold text-white truncate">{cat.awayLeader?.name || 'N/A'}</div>
                                <div className="font-mono text-cyan-400 text-[11px]">{cat.awayLeader?.value || ''}</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'h2h' && (
                <div className="space-y-6">
                  {report?.h2hAnalysis?.summary && (
                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 text-xs text-zinc-300 flex items-start gap-2.5">
                      <Target className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{report.h2hAnalysis.summary}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase">Head-to-Head History</h4>
                      {h2hMeetings.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4">
                          No head-to-head fixtures recorded in recent archives.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {h2hMeetings.map((m: any, idx: number) => (
                            <div
                              key={idx}
                              className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs flex items-center justify-between gap-2"
                            >
                              <span className="text-zinc-400 font-mono shrink-0">{m.date}</span>
                              <span className="font-bold text-white truncate px-2">
                                {m.homeTeam} vs {m.awayTeam}
                              </span>
                              <span className="font-mono font-extrabold text-emerald-400 bg-zinc-900 px-2.5 py-1 rounded-lg shrink-0">
                                {m.homeScore} - {m.awayScore}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
                      <h4 className="text-xs font-bold text-cyan-400 uppercase">Recent Form (Last 5 Matches)</h4>
                      <div className="space-y-4 text-xs">
                        <div>
                          <div className="text-zinc-300 font-semibold mb-1.5 flex items-center justify-between">
                            <span>{fixture?.homeTeam || match?.homeTeam}</span>
                            {report?.formAndSplits?.homeFormString && (
                              <span className="font-mono text-[11px] text-emerald-400">
                                Form: {report.formAndSplits.homeFormString}
                              </span>
                            )}
                          </div>
                          {homeRecent.length === 0 ? (
                            <span className="text-zinc-500 text-[11px]">No recent matches found.</span>
                          ) : (
                            <div className="space-y-1.5">
                              {homeRecent.map((r: any, i: number) => (
                                <div key={i} className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`w-5 h-5 rounded font-mono font-bold flex items-center justify-center text-[10px] shrink-0 ${
                                        r.result === 'W'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : r.result === 'D'
                                            ? 'bg-zinc-800 text-zinc-300'
                                            : 'bg-rose-500/20 text-rose-300'
                                      }`}
                                    >
                                      {r.result}
                                    </span>
                                    <span className="truncate text-zinc-200">{r.isHome ? 'vs' : '@'} {r.opponent}</span>
                                  </div>
                                  <span className="font-mono font-bold text-zinc-300 shrink-0">
                                    {r.goalsFor}-{r.goalsAgainst}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="text-zinc-300 font-semibold mb-1.5 flex items-center justify-between">
                            <span>{fixture?.awayTeam || match?.awayTeam}</span>
                            {report?.formAndSplits?.awayFormString && (
                              <span className="font-mono text-[11px] text-cyan-400">
                                Form: {report.formAndSplits.awayFormString}
                              </span>
                            )}
                          </div>
                          {awayRecent.length === 0 ? (
                            <span className="text-zinc-500 text-[11px]">No recent matches found.</span>
                          ) : (
                            <div className="space-y-1.5">
                              {awayRecent.map((r: any, i: number) => (
                                <div key={i} className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`w-5 h-5 rounded font-mono font-bold flex items-center justify-center text-[10px] shrink-0 ${
                                        r.result === 'W'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : r.result === 'D'
                                            ? 'bg-zinc-800 text-zinc-300'
                                            : 'bg-rose-500/20 text-rose-300'
                                      }`}
                                    >
                                      {r.result}
                                    </span>
                                    <span className="truncate text-zinc-200">{r.isHome ? 'vs' : '@'} {r.opponent}</span>
                                  </div>
                                  <span className="font-mono font-bold text-zinc-300 shrink-0">
                                    {r.goalsFor}-{r.goalsAgainst}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-zinc-900 border-t border-zinc-800 p-4 px-6 flex items-center justify-between">
          <span className="text-xs text-zinc-500 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Powered by Global Football Intelligence Multi-Factor Poisson Engine</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-bold px-5 py-2 rounded-xl text-xs transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
