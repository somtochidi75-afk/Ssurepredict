import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Copy,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { filterAndRankMatches, type SearchableMatchLike } from '../utils/fuzzyMatchSearch';

export interface CorrectScoreSearchMatch extends SearchableMatchLike {
  competitionLogo: string | null;
  date: string;
  kickoff: string;
  timezone: string;
  homeLogo: string | null;
  awayLogo: string | null;
  status: string;
  statusDetail?: string | null;
  minute?: string | null;
  homeScore: number | null;
  awayScore: number | null;
}

interface CorrectScoreOption {
  score: string;
  rawScore: string;
  homeGoals: number;
  awayGoals: number;
  probabilityPct: number;
  estimatedOdds: number;
}

interface KeyPlayerAbsenceItem {
  teamSide: 'home' | 'away';
  teamName: string;
  playerName: string;
  position: string | null;
  role: string;
  reason: string;
  statusText: string;
  source: string;
}

interface CorrectScorePrediction {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  competitionId: string;
  competition: string;
  date: string;
  kickoff: string;
  timezone: string;
  status: string;
  minute: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeLogo: string | null;
  awayLogo: string | null;
  mostLikely: CorrectScoreOption;
  alternatives: CorrectScoreOption[];
  expectedGoals: {
    home: number;
    away: number;
    total: number;
  };
  scoringOutlook: string;
  probabilities: {
    homeWin: number;
    draw: number;
    awayWin: number;
    bttsYes: number;
    over15: number;
    over25: number;
  };
  keyAbsences: {
    impacted: boolean;
    summaryNote: string | null;
    home: KeyPlayerAbsenceItem[];
    away: KeyPlayerAbsenceItem[];
  };
  oddsLabel: string;
  whyThisScore: string[];
  generatedAt: string;
}

interface WeekDayOption {
  date: string;
  weekdayShort: string;
  weekdayLong: string;
  dayNum: number;
  monthShort: string;
  offset: number;
  label: string;
  count: number;
}

interface CorrectScorePanelProps {
  counts: { today: number; tomorrow?: number; all: number };
  renderCrest: (logoUrl: string | null, teamName: string, sizeClass?: string) => React.ReactNode;
  fetchJsonWithRetry: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function formatWindowLabel(scope: string): string {
  if (scope === 'today') return "Today's Games";
  if (scope === 'tomorrow') return "Tomorrow's Games";
  if (scope === 'all') return 'All Upcoming';
  if (ISO_DATE_RE.test(scope)) {
    const d = new Date(`${scope}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      return `${WEEKDAY_SHORT[d.getUTCDay()]}, ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
    }
  }
  return 'All Upcoming';
}

function buildFallbackWeekDays(countsMap: Record<string, number>): WeekDayOption[] {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const baseStr = formatter.format(new Date());
  const days: WeekDayOption[] = [];
  for (let offset = 0; offset < 7; offset++) {
    const d = new Date(`${baseStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    const date = d.toISOString().slice(0, 10);
    const weekdayShort = WEEKDAY_SHORT[d.getUTCDay()];
    const monthShort = MONTH_SHORT[d.getUTCMonth()];
    const dayNum = d.getUTCDate();
    days.push({
      date,
      weekdayShort,
      weekdayLong: d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
      dayNum,
      monthShort,
      offset,
      label: `${weekdayShort} ${dayNum}`,
      count: countsMap[date] || 0,
    });
  }
  return days;
}

export default function CorrectScorePanel({
  counts,
  renderCrest,
  fetchJsonWithRetry,
}: CorrectScorePanelProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<string>('all');
  const [results, setResults] = useState<CorrectScoreSearchMatch[]>([]);
  const [cachedPool, setCachedPool] = useState<CorrectScoreSearchMatch[]>([]);
  const [allScopeMatchCount, setAllScopeMatchCount] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [windowCounts, setWindowCounts] = useState<{ today: number; tomorrow: number; all: number }>({
    today: counts.today,
    tomorrow: counts.tomorrow ?? 0,
    all: counts.all,
  });
  const [dayCounts, setDayCounts] = useState<Record<string, number>>({});
  const [weekDays, setWeekDays] = useState<WeekDayOption[]>([]);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [prediction, setPrediction] = useState<CorrectScorePrediction | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const requestSeqRef = useRef(0);
  const displayWeekDays = useMemo(
    () => (weekDays.length > 0 ? weekDays : buildFallbackWeekDays(dayCounts)),
    [weekDays, dayCounts]
  );

  const runSearch = useCallback(
    async (rawQ: string, rawScope: string) => {
      const seq = ++requestSeqRef.current;
      setSearching(true);
      setSearchError(null);
      try {
        const params = new URLSearchParams();
        if (rawQ.trim()) params.set('q', rawQ.trim());
        params.set('scope', rawScope);
        const data = await fetchJsonWithRetry(`/api/correct-score/search?${params.toString()}`);
        if (seq !== requestSeqRef.current) return;

        const matches: CorrectScoreSearchMatch[] = Array.isArray(data?.matches) ? data.matches : [];
        setResults(matches);
        setAllScopeMatchCount(Number(data?.allScopeMatchCount ?? matches.length));
        if (matches.length > 0) {
          setCachedPool((prev) => {
            const map = new Map<string, CorrectScoreSearchMatch>();
            for (const item of prev) map.set(item.id, item);
            for (const item of matches) map.set(item.id, item);
            return Array.from(map.values()).slice(-200);
          });
        }
        if (data?.counts) {
          setWindowCounts({
            today: Number(data.counts.today || 0),
            tomorrow: Number(data.counts.tomorrow || 0),
            all: Number(data.counts.all || 0),
          });
        }
        if (data?.dayCounts && typeof data.dayCounts === 'object') {
          setDayCounts(data.dayCounts);
        }
        if (Array.isArray(data?.weekDays) && data.weekDays.length > 0) {
          setWeekDays(data.weekDays);
        }
        setHasSearched(true);
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        setSearchError(err?.message || 'Unable to search matches right now. Please try again.');
        setHasSearched(true);
      } finally {
        if (seq === requestSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [fetchJsonWithRetry]
  );

  // Debounced search as user types or changes match window
  useEffect(() => {
    const timer = setTimeout(() => {
      runSearch(query, scope);
    }, query.trim() ? 280 : 0);
    return () => clearTimeout(timer);
  }, [query, scope, runSearch]);

  // Instant typo-tolerant local feedback while waiting on live ESPN search
  const displayedMatches = useMemo(() => {
    if (!searching || !query.trim() || cachedPool.length === 0) return results;
    const localHits = filterAndRankMatches(
      cachedPool.filter((m) => (ISO_DATE_RE.test(scope) ? m.date === scope : true)),
      query,
      15
    );
    return localHits.length > 0 ? localHits : results;
  }, [searching, query, cachedPool, results, scope]);

  const handlePredict = useCallback(
    async (matchId: string, forceRefresh = false) => {
      setSelectedMatchId(matchId);
      setPredicting(true);
      setPredictError(null);
      try {
        const data = await fetchJsonWithRetry<CorrectScorePrediction>('/api/correct-score/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ matchId, forceRefresh }),
        });
        setPrediction(data);
      } catch (err: any) {
        setPredictError(err?.message || 'Could not generate score prediction for this match.');
      } finally {
        setPredicting(false);
      }
    },
    [fetchJsonWithRetry]
  );

  const handleCopyPrediction = useCallback(() => {
    if (!prediction) return;
    const lines = [
      `Correct Score Prediction: ${prediction.homeTeam} vs ${prediction.awayTeam}`,
      `${prediction.competition} • ${prediction.date} ${prediction.kickoff} WAT`,
      `Most Likely Score: ${prediction.mostLikely.score} (${prediction.mostLikely.probabilityPct}% | ${prediction.oddsLabel}: ${prediction.mostLikely.estimatedOdds.toFixed(2)})`,
      `Top Alternatives: ${prediction.alternatives
        .map((a) => `${a.score} (${a.probabilityPct}%, ~${a.estimatedOdds.toFixed(2)})`)
        .join(' | ')}`,
      `Expected Goals (xG): ${prediction.expectedGoals.home.toFixed(2)} – ${prediction.expectedGoals.away.toFixed(2)} (Total ${prediction.expectedGoals.total.toFixed(2)})`,
      ...prediction.whyThisScore.map((w) => `- ${w}`),
    ];
    navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [prediction]);

  const isSpecificDayScope = ISO_DATE_RE.test(scope);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Smart Search & Match Window Filter */}
      <div className="lg:col-span-5 bg-zinc-900/80 rounded-2xl p-6 space-y-5 border border-amber-500/35">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2 text-amber-400">
              <Target className="w-4 h-4" />
              <span>Correct Score Prediction</span>
            </h3>
            <p className="text-[11px] text-zinc-400 mt-1">
              Search any match, club, or league to get the top predicted exact scorelines.
            </p>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border bg-amber-500/15 border-amber-500/40 text-amber-300">
            Exact Score
          </span>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(query, scope);
          }}
          className="space-y-2"
        >
          <label htmlFor="correct-score-search" className="text-xs font-semibold text-zinc-300 block">
            1. Search Match, Club, or League
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="correct-score-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search match, club, or league (e.g., Al-Nassr vs Al-Hilal)..."
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-500 rounded-xl pl-10 pr-16 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none transition"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {searching && <Activity className="w-3.5 h-3.5 text-amber-400 animate-spin" />}
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-zinc-500">
            Typo-tolerant across global leagues &amp; cups (e.g., &ldquo;alnasar vs alhihl&rdquo;, &ldquo;man u&rdquo;, &ldquo;barca&rdquo;, &ldquo;saudi pro&rdquo;).
          </p>
        </form>

        {/* Match Window Filter */}
        <div className="space-y-3 pt-1">
          <label className="text-xs font-semibold text-zinc-300 block">
            2. Match Window (Optional)
          </label>
          <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setScope('today')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                scope === 'today'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Today ({windowCounts.today})
            </button>
            <button
              type="button"
              onClick={() => setScope('tomorrow')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                scope === 'tomorrow'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Tomorrow ({windowCounts.tomorrow})
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                scope === 'all'
                  ? 'bg-amber-500 text-zinc-950 font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              All Upcoming
            </button>
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-0.5">
              <span>Days of the Week (7-Day Window)</span>
              <span className="font-mono text-zinc-400">
                {isSpecificDayScope ? formatWindowLabel(scope) : 'WAT'}
              </span>
            </div>
            <div
              role="group"
              aria-label="Filter score search by day of the week"
              className="flex gap-1.5 overflow-x-auto pb-1 max-w-full"
            >
              {displayWeekDays.map((day) => {
                const isSelected = scope === day.date;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setScope(day.date)}
                    title={`${day.weekdayLong}, ${day.monthShort} ${day.dayNum} (${day.count} games)`}
                    className={`shrink-0 flex flex-col items-center justify-center min-w-[54px] px-2 py-1.5 rounded-lg border text-[11px] leading-tight transition whitespace-nowrap ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 font-bold'
                        : day.count > 0
                          ? 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-white'
                          : 'bg-zinc-950/60 border-zinc-900 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                    }`}
                  >
                    <span className="font-bold tracking-wide">{day.weekdayShort}</span>
                    <span className="text-[10px] font-mono opacity-85">
                      {day.dayNum} · {day.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Search Error */}
        {searchError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Match Results List */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-semibold text-zinc-300">
              {query.trim() ? 'Matching Fixtures' : `Fixtures (${formatWindowLabel(scope)})`}
            </span>
            <span className="font-mono text-[11px] text-zinc-500">
              {searching ? 'Searching...' : `${displayedMatches.length} shown`}
            </span>
          </div>

          {displayedMatches.length === 0 && hasSearched && !searching ? (
            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-2.5">
              <div className="text-xs font-semibold text-zinc-300">
                No matches found in {formatWindowLabel(scope)}
                {query.trim() ? ` for "${query.trim()}"` : ''}.
              </div>
              {scope !== 'all' && allScopeMatchCount > 0 && (
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs transition"
                >
                  Search All Upcoming ({allScopeMatchCount} found)
                </button>
              )}
              {scope === 'all' && (
                <p className="text-[11px] text-zinc-500">
                  Try searching by club name, league name, or shorter spelling.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {displayedMatches.map((m) => {
                const isSelected = selectedMatchId === m.id;
                const isLive = m.status === 'LIVE';
                const isFinished = m.status === 'FINISHED';
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handlePredict(m.id)}
                    className={`w-full text-left p-3 rounded-xl border transition space-y-2 ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-500/60'
                        : 'bg-zinc-950 border-zinc-800 hover:border-amber-500/40 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-zinc-400 truncate">{m.competition}</span>
                      <span
                        className={`shrink-0 font-mono font-bold px-1.5 py-0.5 rounded border ${
                          isLive
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            : isFinished
                              ? 'bg-zinc-900 border-zinc-700 text-zinc-400'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                        }`}
                      >
                        {isLive
                          ? `LIVE ${m.minute || ''}`.trim()
                          : isFinished
                            ? `FT ${m.homeScore ?? 0}-${m.awayScore ?? 0}`
                            : `${m.date} ${m.kickoff}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-xs font-bold text-white">
                          {renderCrest(m.homeLogo, m.homeTeam, 'w-4 h-4')}
                          <span className="truncate">{m.homeTeam}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs font-bold text-white">
                          {renderCrest(m.awayLogo, m.awayTeam, 'w-4 h-4')}
                          <span className="truncate">{m.awayTeam}</span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                          isSelected
                            ? 'bg-amber-500 text-zinc-950 border-amber-400'
                            : 'bg-zinc-900 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {predicting && isSelected ? 'Loading...' : 'Predict Score'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Exact Score Prediction Output Card */}
      <div className="lg:col-span-7">
        <div className="bg-zinc-900/90 rounded-2xl overflow-hidden shadow-2xl border border-amber-500/40">
          <div className="px-6 py-4 bg-zinc-950/90 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Target className="w-5 h-5 text-amber-400" />
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    Correct Score Forecast
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border bg-amber-500/15 border-amber-500/40 text-amber-300">
                    Exact Score
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {prediction
                    ? `${prediction.competition} • ${prediction.date} ${prediction.kickoff} WAT`
                    : 'Pick any match from the search list'}
                </p>
              </div>
            </div>

            {prediction && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPrediction}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePredict(prediction.matchId, true)}
                  disabled={predicting}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-300 text-xs font-bold transition disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${predicting ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            )}
          </div>

          {predictError && (
            <div className="m-5 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{predictError}</span>
            </div>
          )}

          <div className="p-6 space-y-5">
            {predicting && !prediction ? (
              <div className="py-14 text-center space-y-3">
                <Activity className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
                <div className="text-sm font-bold text-white">Calculating Exact Scorelines...</div>
                <p className="text-xs text-zinc-400">Checking scoring rates, recent form, and confirmed absences.</p>
              </div>
            ) : !prediction ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl border flex items-center justify-center mx-auto bg-amber-500/10 border-amber-500/30">
                  <Sparkles className="w-6 h-6 text-amber-400" />
                </div>
                <div className="text-sm font-bold text-white">Search &amp; Select a Match</div>
                <p className="text-xs text-zinc-400 max-w-md mx-auto">
                  Search any match, club, or league on the left and tap <strong className="text-amber-300">Predict Score</strong> to view the most likely exact scoreline, top 3 alternatives, expected goals (xG), and a plain-English summary.
                </p>
              </div>
            ) : (
              <>
                {/* Fixture Header */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {renderCrest(prediction.homeLogo, prediction.homeTeam, 'w-8 h-8')}
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-extrabold text-white truncate">
                        {prediction.homeTeam}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400">
                        xG {prediction.expectedGoals.home.toFixed(2)}
                      </div>
                    </div>
                  </div>
                  <div className="text-center shrink-0 px-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      {prediction.status === 'LIVE'
                        ? `LIVE ${prediction.minute || ''}`
                        : prediction.status === 'FINISHED'
                          ? 'Full Time'
                          : 'Kickoff'}
                    </div>
                    <div className="text-xs font-mono font-bold text-zinc-300 mt-0.5">
                      {prediction.status === 'LIVE' || prediction.status === 'FINISHED'
                        ? `${prediction.homeScore ?? 0} – ${prediction.awayScore ?? 0}`
                        : `${prediction.kickoff} WAT`}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2.5 min-w-0 flex-1 text-right">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-extrabold text-white truncate">
                        {prediction.awayTeam}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400">
                        xG {prediction.expectedGoals.away.toFixed(2)}
                      </div>
                    </div>
                    {renderCrest(prediction.awayLogo, prediction.awayTeam, 'w-8 h-8')}
                  </div>
                </div>

                {/* Most Likely Exact Scoreline Hero */}
                <div className="bg-gradient-to-br from-amber-500/15 via-zinc-950 to-zinc-950 border border-amber-500/45 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Most Likely Exact Score
                    </div>
                    <div className="text-4xl sm:text-5xl font-mono font-black tracking-tight text-white">
                      {prediction.mostLikely.score}
                    </div>
                    <p className="text-xs text-zinc-300">{prediction.scoringOutlook}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 shrink-0 sm:w-52">
                    <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">Est. Chance</div>
                      <div className="text-xl font-mono font-extrabold text-amber-400 mt-0.5">
                        {prediction.mostLikely.probabilityPct}%
                      </div>
                    </div>
                    <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">{prediction.oddsLabel}</div>
                      <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">
                        ~{prediction.mostLikely.estimatedOdds.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Top 3 Alternative Exact Scorelines */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-zinc-400">
                      Top 3 Alternative Scorelines
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      Odds shown are {prediction.oddsLabel.toLowerCase()}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {prediction.alternatives.map((alt, idx) => {
                      const barPct = Math.min(100, Math.max(8, (alt.probabilityPct / Math.max(1, prediction.mostLikely.probabilityPct)) * 100));
                      return (
                        <div
                          key={alt.rawScore}
                          className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase text-zinc-500">
                              Option {idx + 2}
                            </span>
                            <span className="text-xs font-mono font-bold text-emerald-400">
                              ~{alt.estimatedOdds.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-2xl font-mono font-black text-white">{alt.score}</span>
                            <span className="text-sm font-mono font-bold text-amber-300">
                              {alt.probabilityPct}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-500/80 rounded-full transition-all"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Expected Goals & Quick Probabilities */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold">Total xG</div>
                    <div className="text-lg font-mono font-extrabold text-white mt-0.5">
                      {prediction.expectedGoals.total.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono">
                      {prediction.expectedGoals.home.toFixed(2)} – {prediction.expectedGoals.away.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold">1 / X / 2</div>
                    <div className="text-xs font-mono font-bold text-cyan-300 mt-1">
                      {prediction.probabilities.homeWin}% · {prediction.probabilities.draw}% · {prediction.probabilities.awayWin}%
                    </div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">Result outlook</div>
                  </div>
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold">Both Score</div>
                    <div className="text-lg font-mono font-extrabold text-emerald-400 mt-0.5">
                      {prediction.probabilities.bttsYes}%
                    </div>
                    <div className="text-[10px] text-zinc-500">BTTS Yes</div>
                  </div>
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold">Over 2.5</div>
                    <div className="text-lg font-mono font-extrabold text-amber-300 mt-0.5">
                      {prediction.probabilities.over25}%
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      Over 1.5: {prediction.probabilities.over15}%
                    </div>
                  </div>
                </div>

                {/* Confirmed Key-Player Absences Callout */}
                {prediction.keyAbsences?.impacted && prediction.keyAbsences.summaryNote && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-100 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                    <div>
                      <span className="font-bold text-amber-300">Key Player Absences Factored In: </span>
                      <span>{prediction.keyAbsences.summaryNote}</span>
                    </div>
                  </div>
                )}

                {/* Why This Score? Plain-English Summary (Max 6 lines) */}
                <div className="p-4 rounded-xl bg-zinc-950 border border-amber-500/30 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-400 font-bold">
                    <Sparkles className="w-4 h-4" />
                    <span>Why This Score?</span>
                  </div>
                  <div className="space-y-1.5 leading-relaxed text-zinc-300">
                    {prediction.whyThisScore.slice(0, 6).map((line, i) => {
                      const colonIdx = line.indexOf(':');
                      if (colonIdx > 0 && colonIdx < 24) {
                        const prefix = line.slice(0, colonIdx);
                        const rest = line.slice(colonIdx + 1).trim();
                        return (
                          <p key={i}>
                            <strong className="text-white font-semibold">{prefix}:</strong>{' '}
                            <span>{rest}</span>
                          </p>
                        );
                      }
                      return <p key={i}>{line}</p>;
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
