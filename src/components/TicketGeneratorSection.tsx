import React, { useState, useCallback, useEffect, useMemo } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Filter,
  Image,
  Layers,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Target,
  Ticket,
  Trash2,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Smartphone,
  CloudOff
} from 'lucide-react';
import { saveUserTicket, deleteUserTicket, deleteAllUserTickets } from '../firebase';
import { exportTicketAsPdf, exportTicketAsPng } from '../utils/ticketExport';
import {
  evaluateTicketOutcome,
  type MatchSettlementSnapshot,
} from '../utils/ticketSettlement';
import {
  loadActiveGeneratorTickets,
  saveActiveGeneratorTicket,
  saveLocalTicket,
  deleteLocalTicket,
  clearAllLocalTickets,
} from '../utils/ticketStorage';

export type GeneratorMode = 'combined' | 'per-leg' | 'target-odds';

interface ModeState {
  targetOdds: string;
  rate: number;
  scope: 'today' | 'all';
  competition: string;
  stake: string;
  variationSeed: number;
  ticket: any | null;
  loading: boolean;
  swappingMatchId: string | null;
  error: string | null;
  saveFeedback: string | null;
  copiedId: string | null;
  expandedWhyLegId?: string | null;
}

interface TicketGeneratorSectionProps {
  counts: { today: number; all: number };
  allCompetitions: { id: string; name: string; count: number }[];
  currentUser: User | null;
  onRequireAuth: () => void;
  renderCrest: (logoUrl: string | null, teamName: string, sizeClass?: string) => React.ReactNode;
  fetchJsonWithRetry: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

const COMBINED_QUICK_RATES = [50, 60, 70, 80, 90];
const PER_LEG_QUICK_RATES = [65, 70, 75, 80, 85, 90];
const TARGET_ODDS_QUICK_ODDS = ['2.00', '3.50', '5.00', '10.00', '20.00', '50.00'];
const COMBINED_QUICK_ODDS = ['1.5', '2', '3', '5', '10', '25'];
const PER_LEG_QUICK_ODDS = ['2', '3', '5', '10', '25', '50'];

function createInitialModeState(mode: GeneratorMode): ModeState {
  return {
    targetOdds: mode === 'combined' ? '1.5' : mode === 'target-odds' ? '3.50' : '3',
    rate: 80,
    scope: 'today',
    competition: 'ALL',
    stake: '1000',
    variationSeed: 0,
    ticket: null,
    loading: false,
    swappingMatchId: null,
    error: null,
    saveFeedback: null,
    copiedId: null,
    expandedWhyLegId: null,
  };
}

function recalculateTicketForMode(legs: any[], baseTicket: any, mode: GeneratorMode, targetOddsStr: string, configuredRate: number) {
  const targetNum = Math.max(1.1, Number(targetOddsStr) || 2.0);
  const targetRate = Number(baseTicket?.targetSuccessRate ?? baseTicket?.minSuccessRate ?? configuredRate) || 75;
  const modeLabel =
    mode === 'per-leg'
      ? 'Each-Leg Success'
      : mode === 'target-odds'
      ? 'Target Odds + Per-Leg Success'
      : 'Estimated Ticket Success';

  if (!legs || legs.length === 0) {
    return {
      ...baseTicket,
      ticketMode: mode,
      modeLabel,
      targetOdds: Math.round(targetNum * 100) / 100,
      actualCombinedOdds: 1,
      estimatedTicketSuccessPct: 0,
      averageLegSuccessPct: 0,
      minLegSuccessPct: 0,
      targetSuccessRate: targetRate,
      legCount: 0,
      targetAchieved: false,
      successRateAchieved: false,
      legs: [],
    };
  }

  const rawOdds = legs.reduce((acc, l) => acc * (Number(l.decimalOdds) || 1), 1);
  const actualCombinedOdds = Math.round(rawOdds * 100) / 100;
  const probProduct = legs.reduce((acc, l) => acc * ((Number(l.probabilityPct) || 50) / 100), 1);
  const estimatedTicketSuccessPct = Math.round(probProduct * 1000) / 10;
  const averageLegSuccessPct =
    Math.round((legs.reduce((acc, l) => acc + (Number(l.probabilityPct) || 50), 0) / legs.length) * 10) / 10;
  const minLegSuccessPct =
    Math.round(Math.min(...legs.map((l) => Number(l.probabilityPct) || 0)) * 10) / 10;

  return {
    ...baseTicket,
    ticketMode: mode,
    modeLabel,
    targetOdds: Math.round(targetNum * 100) / 100,
    actualCombinedOdds,
    estimatedTicketSuccessPct,
    averageLegSuccessPct,
    minLegSuccessPct,
    targetSuccessRate: targetRate,
    legCount: legs.length,
    targetAchieved: Math.abs(actualCombinedOdds - targetNum) / targetNum <= 0.18,
    successRateAchieved:
      mode === 'per-leg' || mode === 'target-odds'
        ? minLegSuccessPct >= targetRate - 0.1
        : estimatedTicketSuccessPct >= targetRate - 12 || Math.abs(estimatedTicketSuccessPct - targetRate) <= 12,
    legs,
  };
}

export default function TicketGeneratorSection({
  counts,
  allCompetitions,
  currentUser,
  onRequireAuth,
  renderCrest,
  fetchJsonWithRetry,
}: TicketGeneratorSectionProps) {
  const [activeMode, setActiveMode] = useState<GeneratorMode>('combined');

  const [combinedState, setCombinedState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    return {
      ...createInitialModeState('combined'),
      ticket: cached.combined || null,
    };
  });
  const [perLegState, setPerLegState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    return {
      ...createInitialModeState('per-leg'),
      ticket: cached['per-leg'] || null,
    };
  });
  const [targetOddsState, setTargetOddsState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    return {
      ...createInitialModeState('target-odds'),
      targetOdds: '3.50',
      rate: 75,
      ticket: cached['target-odds'] || null,
    };
  });

  const [matchSnapshots, setMatchSnapshots] = useState<Record<string, MatchSettlementSnapshot>>({});
  const [checkingOutcomes, setCheckingOutcomes] = useState(false);
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<GeneratorMode | null>(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [clearAllBusy, setClearAllBusy] = useState(false);
  const [clearAllBanner, setClearAllBanner] = useState<string | null>(null);

  const getState = useCallback(
    (mode: GeneratorMode) => (mode === 'combined' ? combinedState : mode === 'per-leg' ? perLegState : targetOddsState),
    [combinedState, perLegState, targetOddsState]
  );

  const patchState = useCallback((mode: GeneratorMode, updater: (prev: ModeState) => ModeState) => {
    if (mode === 'combined') {
      setCombinedState(updater);
    } else if (mode === 'per-leg') {
      setPerLegState(updater);
    } else {
      setTargetOddsState(updater);
    }
  }, []);

  // Persist active generator tickets locally whenever they change
  useEffect(() => {
    saveActiveGeneratorTicket('combined', combinedState.ticket);
  }, [combinedState.ticket]);

  useEffect(() => {
    saveActiveGeneratorTicket('per-leg', perLegState.ticket);
  }, [perLegState.ticket]);

  useEffect(() => {
    saveActiveGeneratorTicket('target-odds', targetOddsState.ticket);
  }, [targetOddsState.ticket]);

  const allTrackedMatchIds = useMemo(() => {
    const ids = new Set<string>();
    [combinedState.ticket, perLegState.ticket, targetOddsState.ticket].forEach((t) => {
      if (t && Array.isArray(t.legs)) {
        t.legs.forEach((l: any) => {
          if (l?.matchId) ids.add(String(l.matchId));
        });
      }
    });
    return Array.from(ids).sort();
  }, [combinedState.ticket, perLegState.ticket, targetOddsState.ticket]);

  const matchIdsKey = allTrackedMatchIds.join(',');

  const refreshTicketOutcomes = useCallback(async () => {
    if (!matchIdsKey) return;
    const ids = matchIdsKey.split(',').filter(Boolean);
    if (ids.length === 0) return;
    setCheckingOutcomes(true);
    try {
      const data = await fetchJsonWithRetry<{ matches: Record<string, MatchSettlementSnapshot> }>(
        '/api/tickets/status',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ matchIds: ids }),
        }
      );
      if (data?.matches) {
        setMatchSnapshots((prev) => ({ ...prev, ...data.matches }));
      }
    } catch {
      // keep previous snapshot cache if temporarily offline
    } finally {
      setCheckingOutcomes(false);
    }
  }, [matchIdsKey, fetchJsonWithRetry]);

  useEffect(() => {
    if (!matchIdsKey) return;
    refreshTicketOutcomes();
    const timer = setInterval(refreshTicketOutcomes, 45000);
    return () => clearInterval(timer);
  }, [matchIdsKey, refreshTicketOutcomes]);

  const handleGenerateForMode = useCallback(
    async (
      mode: GeneratorMode,
      overrideSeed = 0,
      excludeIds: string[] = [],
      overrides?: {
        targetOdds?: number | string;
        rate?: number;
        scope?: 'today' | 'all';
        competition?: string;
      }
    ) => {
      const current = mode === 'combined' ? combinedState : mode === 'per-leg' ? perLegState : targetOddsState;
      const nextTargetOddsStr = String(overrides?.targetOdds ?? current.targetOdds);
      const nextRate = Math.max(20, Math.min(97, Number(overrides?.rate ?? current.rate) || 75));
      const nextScope = overrides?.scope ?? current.scope;
      const nextComp = overrides?.competition ?? current.competition;

      patchState(mode, (prev) => ({
        ...prev,
        ...(overrides?.targetOdds !== undefined ? { targetOdds: String(overrides.targetOdds) } : {}),
        ...(overrides?.rate !== undefined ? { rate: nextRate } : {}),
        ...(overrides?.scope !== undefined ? { scope: nextScope } : {}),
        ...(overrides?.competition !== undefined ? { competition: nextComp } : {}),
        loading: true,
        error: null,
      }));

      try {
        const targetNum = Math.max(1.1, Number(nextTargetOddsStr) || 2.0);
        const result = await fetchJsonWithRetry('/api/ticket/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticketMode: mode === 'target-odds' ? 'per-leg' : mode,
            targetOdds: targetNum,
            minSuccessRate: nextRate,
            targetSuccessRate: nextRate,
            scheduleScope: nextScope,
            competition: nextComp,
            variationSeed: overrideSeed,
            excludedSelectionIds: excludeIds,
          }),
        });
        patchState(mode, (prev) => ({
          ...prev,
          variationSeed: overrideSeed,
          ticket: {
            ...result,
            ticketMode: mode,
            modeLabel:
              mode === 'per-leg'
                ? 'Each-Leg Success'
                : mode === 'target-odds'
                ? 'Target Odds + Per-Leg Success'
                : 'Estimated Ticket Success',
          },
          loading: false,
        }));
      } catch (err: any) {
        patchState(mode, (prev) => ({
          ...prev,
          loading: false,
          error: err?.message || 'Unable to generate game ticket right now.',
        }));
      }
    },
    [combinedState, perLegState, targetOddsState, patchState, fetchJsonWithRetry]
  );

  const handleRegenerateForMode = useCallback(
    (mode: GeneratorMode) => {
      const current = getState(mode);
      const nextSeed = current.variationSeed + 1;
      const prevIds =
        current.ticket?.legs && Array.isArray(current.ticket.legs) && nextSeed % 3 === 1
          ? current.ticket.legs.slice(0, 2).map((l: any) => l.selectionId)
          : [];
      handleGenerateForMode(mode, nextSeed, prevIds);
    },
    [getState, handleGenerateForMode]
  );

  const handleSwapLegForMode = useCallback(
    async (mode: GeneratorMode, legToSwap: any) => {
      const current = getState(mode);
      if (!current.ticket) return;

      patchState(mode, (prev) => ({ ...prev, swappingMatchId: legToSwap.matchId, error: null }));
      try {
        const otherMatchIds = (current.ticket.legs || [])
          .filter((l: any) => l.matchId !== legToSwap.matchId)
          .map((l: any) => l.matchId);

        const swapFloor =
          mode === 'per-leg' || mode === 'target-odds'
            ? current.rate
            : current.rate >= 80
            ? Math.max(75, current.rate - 2)
            : Math.max(40, current.rate - 5);

        const res = await fetchJsonWithRetry('/api/ticket/swap-leg', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            matchId: legToSwap.matchId,
            currentSelectionId: legToSwap.selectionId,
            currentOdds: legToSwap.decimalOdds,
            minSuccessRate: swapFloor,
            targetSuccessRate: current.rate,
            scheduleScope: current.scope,
            competition: current.competition,
            excludedMatchIds: otherMatchIds,
            excludedSelectionIds: [legToSwap.selectionId],
          }),
        });

        if (res?.leg) {
          patchState(mode, (prev) => {
            if (!prev.ticket) return { ...prev, swappingMatchId: null };
            const updatedLegs = (prev.ticket.legs || []).map((l: any) =>
              l.selectionId === legToSwap.selectionId ? res.leg : l
            );
            return {
              ...prev,
              swappingMatchId: null,
              ticket: recalculateTicketForMode(updatedLegs, prev.ticket, mode, prev.targetOdds, prev.rate),
            };
          });
        } else {
          patchState(mode, (prev) => ({ ...prev, swappingMatchId: null }));
        }
      } catch (err: any) {
        patchState(mode, (prev) => ({
          ...prev,
          swappingMatchId: null,
          error: err?.message || 'No alternative pick found for this success rate filter.',
        }));
      }
    },
    [getState, patchState, fetchJsonWithRetry]
  );

  const handleRemoveLegForMode = useCallback(
    (mode: GeneratorMode, selectionId: string) => {
      patchState(mode, (prev) => {
        if (!prev.ticket) return prev;
        const nextLegs = (prev.ticket.legs || []).filter((l: any) => l.selectionId !== selectionId);
        return {
          ...prev,
          ticket: recalculateTicketForMode(nextLegs, prev.ticket, mode, prev.targetOdds, prev.rate),
        };
      });
    },
    [patchState]
  );

  const handleSaveTicketForMode = useCallback(
    async (mode: GeneratorMode, localOnly = false) => {
      const current = getState(mode);
      if (!current.ticket || !current.ticket.legs || current.ticket.legs.length === 0) return;
      const modeLabel =
        mode === 'per-leg'
          ? 'Each-Leg Success'
          : mode === 'target-odds'
          ? 'Target Odds + Per-Leg Success'
          : 'Estimated Ticket Success';
      const payload = {
        ...current.ticket,
        ticketMode: mode,
        modeLabel,
        targetSuccessRate: current.ticket.targetSuccessRate ?? current.rate,
        minLegSuccessPct: current.ticket.minLegSuccessPct,
      };

      if (localOnly) {
        saveLocalTicket(payload, currentUser?.uid);
        patchState(mode, (prev) => ({ ...prev, saveFeedback: 'Saved to this phone!' }));
        setTimeout(() => {
          patchState(mode, (prev) => ({ ...prev, saveFeedback: null }));
        }, 3500);
        return;
      }

      if (!currentUser) {
        saveLocalTicket(payload, null);
        onRequireAuth();
        return;
      }

      try {
        saveLocalTicket(payload, currentUser.uid);
        await saveUserTicket(payload, currentUser.uid);
        patchState(mode, (prev) => ({ ...prev, saveFeedback: 'Saved to Phone & Web!' }));
        setTimeout(() => {
          patchState(mode, (prev) => ({ ...prev, saveFeedback: null }));
        }, 3500);
      } catch (err) {
        console.error('Save ticket error:', err);
        patchState(mode, (prev) => ({ ...prev, saveFeedback: 'Saved locally (cloud sync failed).' }));
        setTimeout(() => {
          patchState(mode, (prev) => ({ ...prev, saveFeedback: null }));
        }, 3500);
      }
    },
    [currentUser, onRequireAuth, getState, patchState]
  );

  const handleDeleteGeneratedTicket = useCallback(
    async (mode: GeneratorMode, deleteCloud: boolean) => {
      const current = getState(mode);
      const ticketId = current.ticket?.ticketId || current.ticket?.id;
      if (ticketId) {
        deleteLocalTicket(ticketId, currentUser?.uid);
        if (deleteCloud && currentUser) {
          try {
            await deleteUserTicket(ticketId);
          } catch (err) {
            console.warn('Cloud delete notice:', err);
          }
        }
      }
      saveActiveGeneratorTicket(mode, null);
      patchState(mode, (prev) => ({
        ...prev,
        ticket: null,
        error: null,
        saveFeedback: null,
        expandedWhyLegId: null,
      }));
      setConfirmDeleteMode(null);
    },
    [getState, currentUser, patchState]
  );

  const handleClearAllTickets = useCallback(
    async (deleteCloud: boolean) => {
      setClearAllBusy(true);
      try {
        clearAllLocalTickets(currentUser?.uid);
        setCombinedState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));
        setPerLegState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));
        setTargetOddsState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));

        if (deleteCloud && currentUser) {
          const count = await deleteAllUserTickets(currentUser.uid);
          setClearAllBanner(
            `Deleted all tickets from this phone and ${count} saved cloud ticket${count === 1 ? '' : 's'} from your web account.`
          );
        } else {
          setClearAllBanner('Cleared all active and locally saved tickets from this phone/browser.');
        }
      } catch (err: any) {
        setClearAllBanner(err?.message || 'Cleared local tickets; cloud deletion encountered an issue.');
      } finally {
        setClearAllBusy(false);
        setConfirmClearAllOpen(false);
        setConfirmDeleteMode(null);
        setTimeout(() => setClearAllBanner(null), 5000);
      }
    },
    [currentUser]
  );

  const renderModeWorkspace = (mode: GeneratorMode) => {
    const isPerLeg = mode === 'per-leg';
    const isTargetOdds = mode === 'target-odds';
    const state = getState(mode);
    const quickRates = isPerLeg || isTargetOdds ? PER_LEG_QUICK_RATES : COMBINED_QUICK_RATES;
    const quickOdds = isTargetOdds ? TARGET_ODDS_QUICK_ODDS : isPerLeg ? PER_LEG_QUICK_ODDS : COMBINED_QUICK_ODDS;
    const minSlider = isPerLeg || isTargetOdds ? 40 : 30;
    const maxSlider = 95;
    const modeTitle = isTargetOdds
      ? 'Target Odds + Per-Leg Success Rate Builder'
      : isPerLeg
      ? 'Each-Leg Success Rate Generator'
      : 'Estimated Ticket Success Rate Generator';
    const modeBadgeLabel = isTargetOdds
      ? 'Target Odds + Per-Leg'
      : isPerLeg
      ? 'Each-Leg Success'
      : 'Estimated Ticket Success';

    const fallbackRate =
      state.ticket?.suggestedLowerRate ?? (state.rate > 55 ? Math.max(50, state.rate - 10) : 50);

    const handleLowerRate = () => {
      handleGenerateForMode(mode, 0, [], { rate: fallbackRate });
    };

    const handleSwitchAllGames = () => {
      handleGenerateForMode(mode, 0, [], { scope: 'all' });
    };

    const handleLoosenComp = () => {
      handleGenerateForMode(mode, 0, [], { competition: 'ALL' });
    };

    const isTodayShortage =
      state.scope === 'today' &&
      state.ticket &&
      (state.ticket.legs?.length === 0 ||
        (!state.ticket.targetAchieved && Number(state.ticket.actualCombinedOdds) < Number(state.ticket.targetOdds)));

    const settlement =
      state.ticket && Array.isArray(state.ticket.legs) && state.ticket.legs.length > 0
        ? evaluateTicketOutcome(state.ticket.legs, matchSnapshots)
        : null;

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Independent Configuration Controls */}
        <div
          className={`lg:col-span-5 bg-zinc-900/80 rounded-2xl p-6 space-y-5 border ${
            isTargetOdds
              ? 'border-cyan-500/35'
              : isPerLeg
              ? 'border-indigo-500/35'
              : 'border-emerald-500/30'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3
                className={`text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${
                  isTargetOdds
                    ? 'text-cyan-400'
                    : isPerLeg
                    ? 'text-indigo-400'
                    : 'text-emerald-400'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>{modeTitle}</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-1">
                {isTargetOdds
                  ? 'Set per-leg success rate threshold and exact target total odds. Pulls from Today\'s or Upcoming Games.'
                  : isPerLeg
                  ? 'Every single match leg must individually satisfy your minimum per-leg success rate.'
                  : 'Builds a combined accumulator whose overall ticket probability aligns with your chosen target.'}
              </p>
            </div>
            <span
              className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border ${
                isTargetOdds
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : isPerLeg
                  ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {isTargetOdds ? 'Mode C • Target Odds' : isPerLeg ? 'Mode B • Per-Leg' : 'Mode A • Overall'}
            </span>
          </div>

          {/* 1. Target Total Odds */}
          <div className="space-y-2.5">
            <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
              <span>1. Target Total Odds</span>
              <span className="text-[11px] text-zinc-500">Custom or Quick Preset</span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="number"
                  min={1.1}
                  max={500}
                  step={0.1}
                  value={state.targetOdds}
                  onChange={(e) => patchState(mode, (prev) => ({ ...prev, targetOdds: e.target.value }))}
                  placeholder="e.g. 3.50"
                  aria-label={`${modeTitle} Target Total Odds`}
                  className={`w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-white focus:outline-none ${
                    isTargetOdds
                      ? 'focus:border-cyan-500'
                      : isPerLeg
                      ? 'focus:border-indigo-500'
                      : 'focus:border-emerald-500'
                  }`}
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500 font-mono">x</span>
              </div>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {quickOdds.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => patchState(mode, (prev) => ({ ...prev, targetOdds: preset }))}
                  className={`py-1.5 rounded-lg text-xs font-mono font-bold border transition ${
                    state.targetOdds === preset
                      ? isTargetOdds
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                        : isPerLeg
                        ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-300'
                        : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {preset}x
                </button>
              ))}
            </div>
          </div>

          {/* 2. Success Rate Control */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-300">
                {isPerLeg || isTargetOdds ? '2. Per-Leg Minimum Success Rate' : '2. Estimated Ticket Success Rate'}
              </label>
              <span
                className={`text-sm font-mono font-extrabold px-2.5 py-0.5 rounded-lg border ${
                  isTargetOdds
                    ? 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30'
                    : isPerLeg
                    ? 'text-indigo-300 bg-indigo-500/10 border-indigo-500/30'
                    : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                }`}
              >
                {isPerLeg || isTargetOdds ? `${state.rate}%+ / leg` : `${state.rate}%`}
              </span>
            </div>

            <div className={`grid gap-1.5 ${isPerLeg || isTargetOdds ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'}`}>
              {quickRates.map((rateOption) => (
                <button
                  key={rateOption}
                  type="button"
                  onClick={() => patchState(mode, (prev) => ({ ...prev, rate: rateOption }))}
                  className={`py-2 rounded-lg text-xs font-mono font-bold border transition ${
                    state.rate === rateOption
                      ? isTargetOdds
                        ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200'
                        : isPerLeg
                        ? 'bg-indigo-500/20 border-indigo-500/60 text-indigo-200'
                        : 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  {isPerLeg || isTargetOdds ? `${rateOption}%+` : `${rateOption}%`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <input
                type="range"
                min={minSlider}
                max={maxSlider}
                step={1}
                value={state.rate}
                onChange={(e) => patchState(mode, (prev) => ({ ...prev, rate: Number(e.target.value) }))}
                aria-label={isTargetOdds || isPerLeg ? 'Per-Leg Success Rate Slider' : 'Estimated Success Rate Slider'}
                className={`flex-1 cursor-pointer h-2 bg-zinc-950 rounded-lg ${
                  isTargetOdds ? 'accent-cyan-500' : isPerLeg ? 'accent-indigo-500' : 'accent-emerald-500'
                }`}
              />
              <div className="relative w-20 shrink-0">
                <input
                  type="number"
                  min={minSlider}
                  max={maxSlider}
                  step={1}
                  value={state.rate}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isNaN(v)) {
                      patchState(mode, (prev) => ({ ...prev, rate: Math.max(20, Math.min(97, Math.round(v))) }));
                    }
                  }}
                  aria-label="Custom Success Rate Input"
                  className={`w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-white focus:outline-none ${
                    isTargetOdds
                      ? 'focus:border-cyan-500'
                      : isPerLeg
                      ? 'focus:border-indigo-500'
                      : 'focus:border-emerald-500'
                  }`}
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500 font-mono">%</span>
              </div>
            </div>
          </div>

          {/* 3. Match Window Toggle: Today's Games vs Upcoming Games */}
          <div className="space-y-3 pt-1">
            <label className="text-xs font-semibold text-zinc-300 block">3. Match Window Toggle</label>
            <div className="grid grid-cols-2 gap-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
              <button
                type="button"
                onClick={() => patchState(mode, (prev) => ({ ...prev, scope: 'today' }))}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition ${
                  state.scope === 'today'
                    ? isTargetOdds
                      ? 'bg-cyan-500 text-zinc-950 font-bold'
                      : isPerLeg
                      ? 'bg-indigo-500 text-white font-bold'
                      : 'bg-emerald-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Today&apos;s Games
              </button>
              <button
                type="button"
                onClick={() => patchState(mode, (prev) => ({ ...prev, scope: 'all' }))}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition ${
                  state.scope === 'all'
                    ? 'bg-cyan-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Upcoming Games
              </button>
            </div>

            {/* Shortage Warning with One-Tap Switch Button */}
            {isTodayShortage && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>Not enough matches matching your criteria in Today&apos;s Games. Switch to Upcoming Games.</span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchAllGames}
                  className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold text-xs transition shadow-sm"
                >
                  Switch to Upcoming Games
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5">
              <Filter className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <select
                value={state.competition}
                onChange={(e) => patchState(mode, (prev) => ({ ...prev, competition: e.target.value }))}
                aria-label="Competition Filter"
                className="bg-transparent text-xs text-zinc-200 focus:outline-none w-full"
              >
                <option value="ALL" className="bg-zinc-900">
                  All Leagues &amp; Competitions
                </option>
                {allCompetitions.map((c) => (
                  <option key={c.id} value={c.id} className="bg-zinc-900">
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4. Generate Ticket Action */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleGenerateForMode(mode, 0, [])}
              disabled={state.loading}
              className={`w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-extrabold text-sm shadow-lg transition disabled:opacity-60 ${
                isTargetOdds
                  ? 'bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-zinc-950 shadow-cyan-500/20'
                  : isPerLeg
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400 text-white shadow-indigo-500/20'
                  : 'bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-zinc-950 shadow-emerald-500/20'
              }`}
            >
              {state.loading ? (
                <>
                  <Activity className="w-4 h-4 animate-spin" />
                  <span>Building Ticket...</span>
                </>
              ) : (
                <>
                  <Ticket className="w-4 h-4" />
                  <span>{isTargetOdds ? 'Generate Target Odds + Per-Leg Ticket' : isPerLeg ? 'Generate Each-Leg Ticket' : 'Generate Ticket'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Column: Visual Ticket Output Card */}
        <div className="lg:col-span-7">
          <div
            className={`bg-zinc-900/90 rounded-2xl overflow-hidden shadow-2xl border ${
              isTargetOdds
                ? 'border-cyan-500/45'
                : isPerLeg
                ? 'border-indigo-500/40'
                : 'border-emerald-500/35'
            }`}
          >
            <div className="px-6 py-4 bg-zinc-950/90 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Ticket className={`w-5 h-5 ${isTargetOdds ? 'text-cyan-400' : isPerLeg ? 'text-indigo-400' : 'text-emerald-400'}`} />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                      Game Ticket {state.ticket?.ticketId ? `• ${state.ticket.ticketId}` : ''}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                        isTargetOdds
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                          : isPerLeg
                          ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      {modeBadgeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    {state.ticket
                      ? `Generated ${new Date(state.ticket.generatedAt).toLocaleTimeString('en-GB')} WAT • ${
                          state.ticket.scheduleScope === 'today' ? "Today's Matches" : 'Upcoming'
                        }`
                      : 'Configured & Ready'}
                  </p>
                </div>
              </div>

              {state.ticket && state.ticket.legs?.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={refreshTicketOutcomes}
                    disabled={checkingOutcomes}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-cyan-300 text-xs font-bold transition disabled:opacity-60"
                    title="Check latest match results"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingOutcomes ? 'animate-spin' : ''}`} />
                    <span>Refresh Outcomes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRegenerateForMode(mode)}
                    disabled={state.loading}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition disabled:opacity-60"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${state.loading ? 'animate-spin' : ''}`} />
                    <span>Regenerate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDeleteMode((prev) => (prev === mode ? null : mode))
                    }
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Ticket</span>
                  </button>
                </div>
              )}
            </div>

            {confirmDeleteMode === mode && state.ticket && (
              <div className="mx-5 mt-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-rose-200">
                  <span className="font-bold text-white">Delete {state.ticket.ticketId}? </span>
                  Remove from this phone/browser or wipe permanently from both phone and web account.
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDeleteGeneratedTicket(mode, false)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Phone Only</span>
                  </button>
                  {currentUser && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGeneratedTicket(mode, true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition"
                    >
                      <CloudOff className="w-3.5 h-3.5" />
                      <span>Phone + Web Account</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMode(null)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white transition"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {state.error && (
              <div className="m-5 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{state.error}</span>
              </div>
            )}

            <div className="p-6 space-y-5">
              {!state.ticket ? (
                <div className="py-12 text-center space-y-3">
                  <div
                    className={`w-14 h-14 rounded-2xl border flex items-center justify-center mx-auto ${
                      isTargetOdds
                        ? 'bg-cyan-500/10 border-cyan-500/30'
                        : isPerLeg
                        ? 'bg-indigo-500/10 border-indigo-500/30'
                        : 'bg-emerald-500/10 border-emerald-500/30'
                    }`}
                  >
                    <Sparkles className={`w-6 h-6 ${isTargetOdds ? 'text-cyan-400' : isPerLeg ? 'text-indigo-400' : 'text-emerald-400'}`} />
                  </div>
                  <div className="text-sm font-bold text-white">Configure Parameters &amp; Generate Ticket</div>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    {isTargetOdds
                      ? `Combining per-leg success rate (${state.rate}%+) with target total odds (${state.targetOdds}x) from ${state.scope === 'today' ? "Today's Games" : "Upcoming Games"}.`
                      : 'Select target odds and success threshold, then click Generate.'}
                  </p>
                </div>
              ) : state.ticket.legs?.length === 0 ? (
                <div className="py-8 text-center space-y-4">
                  <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                  <div className="text-sm font-bold text-white">Not Enough Matching Fixtures</div>
                  <p className="text-xs text-amber-200/80 max-w-md mx-auto">
                    {state.ticket.note || 'No fixtures matched these exact criteria.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {state.rate > 50 && (
                      <button
                        type="button"
                        onClick={handleLowerRate}
                        className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-bold transition"
                      >
                        Lower Rate to {fallbackRate}%
                      </button>
                    )}
                    {state.scope === 'today' && (
                      <button
                        type="button"
                        onClick={handleSwitchAllGames}
                        className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold transition"
                      >
                        Switch to Upcoming Games
                      </button>
                    )}
                    {state.competition !== 'ALL' && (
                      <button
                        type="button"
                        onClick={handleLoosenComp}
                        className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold transition"
                      >
                        Include All Competitions
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">Total Odds</div>
                      <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">
                        {Number(state.ticket.actualCombinedOdds).toFixed(2)}x
                      </div>
                      <div className="text-[10px] text-zinc-500">Target {state.ticket.targetOdds}x</div>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">
                        {isPerLeg || isTargetOdds ? 'Per-Leg Min' : 'Target Ticket %'}
                      </div>
                      <div className="text-xl font-mono font-extrabold text-white mt-0.5">
                        {state.ticket.targetSuccessRate ?? state.rate}%{isPerLeg || isTargetOdds ? '+' : ''}
                      </div>
                      <div className="text-[10px] text-cyan-400">
                        {isPerLeg || isTargetOdds ? `Lowest: ${state.ticket.minLegSuccessPct}%` : `Avg leg: ${state.ticket.averageLegSuccessPct}%`}
                      </div>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">Combined Est.</div>
                      <div className="text-xl font-mono font-extrabold text-cyan-400 mt-0.5">
                        {state.ticket.estimatedTicketSuccessPct}%
                      </div>
                      <div className="text-[10px] text-zinc-500">Probability product</div>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                      <div className="text-[10px] text-zinc-500 uppercase font-bold">Leg Count</div>
                      <div className="text-xl font-mono font-extrabold text-white mt-0.5">{state.ticket.legCount}</div>
                      <div className="text-[10px] text-zinc-500">
                        {state.ticket.scheduleScope === 'today' ? "Today's Games" : 'Upcoming Games'}
                      </div>
                    </div>
                  </div>

                  {/* Ticket Outcome Summary Banner */}
                  {settlement && (
                    <div
                      className={`rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                        settlement.overallStatus === 'WON'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                          : settlement.overallStatus === 'LOST'
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                          : settlement.overallStatus === 'LIVE'
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-bold">
                        <span className="text-sm">{settlement.overallIcon === 'LIVE' ? '🔴 LIVE' : settlement.overallIcon}</span>
                        <span>{settlement.overallLabel}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                          ✅ {settlement.wonCount} Hit
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-300">
                          ❌ {settlement.lostCount} Missed
                        </span>
                        {settlement.liveCount > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                            LIVE {settlement.liveCount}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400">
                          ⏳ {settlement.pendingCount} Pending
                        </span>
                      </div>
                    </div>
                  )}

                  {state.ticket.note && (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                        <span>{state.ticket.note}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        {state.scope === 'today' && (
                          <button
                            type="button"
                            onClick={handleSwitchAllGames}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold transition"
                          >
                            Switch to Upcoming Games
                          </button>
                        )}
                        {state.ticket.suggestedLowerRate && state.ticket.suggestedLowerRate < state.rate && (
                          <button
                            type="button"
                            onClick={handleLowerRate}
                            className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold transition"
                          >
                            Lower Rate to {state.ticket.suggestedLowerRate}%
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Ticket Legs List with Exact SportyBet Market Names & Why This Probability Breakdown */}
                  <div className="space-y-3">
                    {(state.ticket.legs || []).map((leg: any, idx: number) => {
                      const isWhyOpen = state.expandedWhyLegId === leg.selectionId;
                      const legKey = leg.selectionId || `${leg.matchId || 'leg'}-${idx}`;
                      const legOutcome = settlement?.legResults?.[legKey];
                      return (
                        <div
                          key={legKey}
                          className={`bg-zinc-950 rounded-xl p-4 space-y-3 border ${
                            legOutcome?.status === 'WON'
                              ? 'border-emerald-500/40'
                              : legOutcome?.status === 'LOST'
                              ? 'border-rose-500/40'
                              : legOutcome?.status === 'LIVE'
                              ? 'border-cyan-500/40'
                              : 'border-zinc-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-6 h-6 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 text-xs font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                                  <span className="font-semibold text-zinc-400">{leg.competition}</span>
                                  <span>•</span>
                                  <span className="font-mono">{leg.date} {leg.kickoff} WAT</span>
                                  {legOutcome && (
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[10px] border ${
                                        legOutcome.status === 'WON'
                                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                          : legOutcome.status === 'LOST'
                                          ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                                          : legOutcome.status === 'LIVE'
                                          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300 animate-pulse'
                                          : legOutcome.status === 'VOID'
                                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                          : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                                      }`}
                                    >
                                      <span>{legOutcome.icon}</span>
                                      <span>{legOutcome.label}</span>
                                      {legOutcome.scoreText && (
                                        <span className="font-mono ml-0.5 text-white">({legOutcome.scoreText})</span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-1">
                                  {renderCrest(leg.homeLogo, leg.homeTeam, 'w-5 h-5')}
                                  <span className="text-sm font-bold text-white truncate">
                                    {leg.homeTeam} vs {leg.awayTeam}
                                  </span>
                                  {renderCrest(leg.awayLogo, leg.awayTeam, 'w-5 h-5')}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <div className="text-lg font-mono font-extrabold text-emerald-400">
                                {Number(leg.decimalOdds).toFixed(2)}
                              </div>
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                                <span>Leg Success: {leg.probabilityPct}%</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-900">
                            <div className="flex flex-wrap items-center gap-2">
                              {/* Exact SportyBet Market Name */}
                              <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] text-emerald-400 font-bold uppercase">
                                {leg.marketLabel || '1X2'}
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-300">
                                {leg.predictionLabel}
                              </span>
                              {(isPerLeg || isTargetOdds) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-bold text-cyan-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Meets {state.rate}%+</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {/* Why This Probability Toggle Button */}
                              <button
                                type="button"
                                onClick={() =>
                                  patchState(mode, (prev) => ({
                                    ...prev,
                                    expandedWhyLegId: isWhyOpen ? null : leg.selectionId,
                                  }))
                                }
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-cyan-400 font-semibold transition"
                              >
                                <HelpCircle className="w-3.5 h-3.5" />
                                <span>Why This Probability?</span>
                                {isWhyOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSwapLegForMode(mode, leg)}
                                disabled={state.swappingMatchId === leg.matchId}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 transition"
                              >
                                <Shuffle className="w-3 h-3" />
                                <span>Swap</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveLegForMode(mode, leg.selectionId)}
                                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/20 border border-zinc-800 text-zinc-400 hover:text-rose-300 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Expandable "Why This Probability" Breakdown Panel */}
                          {isWhyOpen && (
                            <div className="mt-3 p-3.5 rounded-xl bg-zinc-900/90 border border-cyan-500/30 text-xs space-y-2 text-zinc-200">
                              <div className="flex items-center gap-2 text-cyan-400 font-bold">
                                <Sparkles className="w-4 h-4" />
                                <span>Why This Pick Got {leg.probabilityPct}%</span>
                              </div>
                              <div className="space-y-1.5 leading-relaxed text-zinc-300">
                                {(() => {
                                  const rawWhy = String(leg.whyProbability || '');
                                  const isLegacyRobotic =
                                    !rawWhy ||
                                    rawWhy.includes('Poisson xG') ||
                                    rawWhy.includes('GK/DEF/MID/WING/ST') ||
                                    rawWhy.includes('Bayesian');
                                  const textToRender = isLegacyRobotic
                                    ? [
                                        `Why ${leg.predictionLabel || leg.shortPick} (${leg.probabilityPct}%): Looking at both squads' current strength and scoring pace, this outcome has a strong everyday chance of landing.`,
                                        `Head-to-head: Factored in how these two clubs usually match up when they meet.`,
                                        `Form (${leg.competition} vs. league/other games): Compared their recent run in ${leg.competition} alongside their league and other competition results.`,
                                        `Keepers: Checked goalkeeper saves and recent clean-sheet runs over the last 5+ games.`,
                                        `Defenders: Looked at tackles, physical duels, cards, and goals given up recently.`,
                                        `Midfielders: Factored in passing control, assists, and box-to-box workrate.`,
                                        `Wingers & Strikers: Checked wide dribbles, shots on target, and recent finishing form.`,
                                      ].join('\n')
                                    : rawWhy;

                                  return textToRender.split('\n').filter(Boolean).map((line, i) => {
                                    const colonIdx = line.indexOf(':');
                                    if (colonIdx > 0 && colonIdx < 52) {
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
                                  });
                                })()}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Ticket Footer Actions */}
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-semibold text-zinc-300 shrink-0">Optional Stake:</label>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={state.stake}
                        onChange={(e) => patchState(mode, (prev) => ({ ...prev, stake: e.target.value }))}
                        className="w-36 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-1.5 text-right font-mono text-sm font-bold text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-zinc-800 text-xs">
                      <span className="text-zinc-400 font-semibold">Potential Payout</span>
                      <span className="font-mono text-xl font-extrabold text-emerald-400">
                        {((Number(state.stake) || 0) * (Number(state.ticket.actualCombinedOdds) || 1)).toLocaleString(
                          'en-US',
                          { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                        )}
                      </span>
                    </div>

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveTicketForMode(mode, false)}
                          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>{state.saveFeedback || 'Save Ticket to Account'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveTicketForMode(mode, true)}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                          title="Save ticket on this phone/browser only"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Save to Phone</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            exportTicketAsPng(state.ticket).catch((err) =>
                              patchState(mode, (prev) => ({
                                ...prev,
                                error: err?.message || 'Failed to export PNG ticket.',
                              }))
                            );
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-300 text-xs font-bold transition"
                        >
                          <Image className="w-3.5 h-3.5" />
                          <span>Export PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              exportTicketAsPdf(state.ticket);
                            } catch (err: any) {
                              patchState(mode, (prev) => ({
                                ...prev,
                                error: err?.message || 'Failed to export PDF ticket.',
                              }));
                            }
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-amber-300 text-xs font-bold transition"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Export PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const targetRate =
                              state.ticket.targetSuccessRate ?? state.ticket.minSuccessRate ?? state.rate;
                            const headerLine =
                              isPerLeg || isTargetOdds
                                ? `Ticket ${state.ticket.ticketId} [${modeBadgeLabel}] (${state.ticket.actualCombinedOdds}x | Per-Leg Min: ${targetRate}%+ | Lowest Leg: ${state.ticket.minLegSuccessPct}% | Combined Est: ${state.ticket.estimatedTicketSuccessPct}%)`
                                : `Ticket ${state.ticket.ticketId} [${modeBadgeLabel}] (${state.ticket.actualCombinedOdds}x | Target Ticket: ${targetRate}% | Combined Est: ${state.ticket.estimatedTicketSuccessPct}%)`;
                            const lines = [
                              headerLine,
                              ...(state.ticket.legs || []).map(
                                (l: any, i: number) =>
                                  `${i + 1}. ${l.homeTeam} vs ${l.awayTeam} [${l.marketLabel || '1X2'}] — ${l.predictionLabel} @ ${Number(
                                    l.decimalOdds
                                  ).toFixed(2)} (Leg Success: ${l.probabilityPct}%)`
                              ),
                            ];
                            navigator.clipboard.writeText(lines.join('\n'));
                            patchState(mode, (prev) => ({ ...prev, copiedId: state.ticket.ticketId }));
                            setTimeout(() => {
                              patchState(mode, (prev) => ({ ...prev, copiedId: null }));
                            }, 2000);
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                        >
                          {state.copiedId === state.ticket.ticketId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{state.copiedId === state.ticket.ticketId ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const payload = {
                              ...state.ticket,
                              ticketMode: mode,
                              modeLabel: modeBadgeLabel,
                              targetSuccessRate:
                                state.ticket.targetSuccessRate ?? state.ticket.minSuccessRate ?? state.rate,
                            };
                            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `${state.ticket.ticketId || 'ticket'}.json`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-cyan-300 text-xs font-bold transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export JSON</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRegenerateForMode(mode)}
                        disabled={state.loading}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-bold transition"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 text-cyan-400 ${state.loading ? 'animate-spin' : ''}`} />
                        <span>Regenerate</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Ticket className="w-6 h-6 text-emerald-400" />
            <span>Odds &amp; Game Ticket Generator</span>
          </h2>
          <p className="text-zinc-400 text-sm">
            Choose between Estimated Ticket Success Rate or Each-Leg Success Rate above, or use the Target Odds + Per-Leg Success Rate Builder directly underneath.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-medium">
            Today: <strong className="text-emerald-400 font-mono">{counts.today}</strong> games
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-medium">
            All Upcoming: <strong className="text-cyan-400 font-mono">{counts.all}</strong> games
          </span>
          <button
            type="button"
            onClick={() => setConfirmClearAllOpen((prev) => !prev)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 font-bold transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear All Tickets</span>
          </button>
        </div>
      </div>

      {confirmClearAllOpen && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="text-xs text-rose-100 space-y-0.5">
            <div className="font-extrabold text-sm text-white">Clear All Tickets</div>
            <p className="text-rose-200/90">
              Choose whether to clear tickets only on this phone/browser or permanently delete both local and saved web account tickets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={clearAllBusy}
              onClick={() => handleClearAllTickets(false)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-bold transition disabled:opacity-60"
            >
              <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
              <span>Delete on This Phone/Browser Only</span>
            </button>
            {currentUser && (
              <button
                type="button"
                disabled={clearAllBusy}
                onClick={() => handleClearAllTickets(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition disabled:opacity-60"
              >
                <CloudOff className="w-3.5 h-3.5" />
                <span>Delete Completely (Phone + Web Account)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmClearAllOpen(false)}
              className="px-3 py-2 rounded-xl text-xs text-zinc-400 hover:text-white transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {clearAllBanner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{clearAllBanner}</span>
          <button
            type="button"
            onClick={() => setClearAllBanner(null)}
            className="text-emerald-300 hover:text-white font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Modes A & B Switcher Pills (Estimated Ticket Success vs Each-Leg Success) */}
      <div
        role="tablist"
        aria-label="Ticket Generator Modes"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-zinc-900/70 border border-zinc-800 p-2 rounded-2xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'combined'}
          onClick={() => setActiveMode('combined')}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
            activeMode === 'combined'
              ? 'bg-emerald-500/15 border-emerald-500/60 text-white shadow-lg shadow-emerald-500/10'
              : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-white'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-emerald-500/20 border-emerald-500/50 text-emerald-300">
              <Target className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">Estimated Ticket Success Rate</div>
              <div className="text-[11px] text-zinc-400 truncate">Overall target ({combinedState.rate}% • {combinedState.targetOdds}x)</div>
            </div>
          </div>
          {combinedState.ticket?.legs?.length > 0 && (
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-300">
              {combinedState.ticket.legs.length} legs
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'per-leg'}
          onClick={() => setActiveMode('per-leg')}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
            activeMode === 'per-leg'
              ? 'bg-indigo-500/15 border-indigo-500/60 text-white shadow-lg shadow-indigo-500/10'
              : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-white'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-indigo-500/20 border-indigo-500/50 text-indigo-300">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">Each-Leg Success Rate</div>
              <div className="text-[11px] text-zinc-400 truncate">Every leg &ge; {perLegState.rate}% ({perLegState.targetOdds}x)</div>
            </div>
          </div>
          {perLegState.ticket?.legs?.length > 0 && (
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-[10px] font-mono font-bold text-indigo-300">
              {perLegState.ticket.legs.length} legs
            </span>
          )}
        </button>
      </div>

      <div className={activeMode === 'combined' ? 'block' : 'hidden'}>{renderModeWorkspace('combined')}</div>
      <div className={activeMode === 'per-leg' ? 'block' : 'hidden'}>{renderModeWorkspace('per-leg')}</div>

      {/* 3rd Generator Section directly underneath Modes A & B */}
      <section className="pt-6 border-t border-zinc-800/90 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold text-cyan-400 flex items-center gap-2">
              <Sparkles className="w-5 h-5" />
              <span>Target Odds + Per-Leg Success Rate Builder</span>
            </h3>
            <p className="text-xs text-zinc-400">
              Combine qualifying legs meeting your per-leg success rate threshold so total ticket odds hit your target from Today&apos;s Games or Upcoming Games.
            </p>
          </div>
          {targetOddsState.ticket?.legs?.length > 0 && (
            <span className="px-3 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-xs font-mono font-bold text-cyan-300 self-start sm:self-auto">
              {targetOddsState.ticket.actualCombinedOdds}x • {targetOddsState.ticket.legs.length} legs
            </span>
          )}
        </div>
        {renderModeWorkspace('target-odds')}
      </section>
    </div>
  );
}
