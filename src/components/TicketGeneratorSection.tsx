import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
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
  Image,
  Layers,
  Radio,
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
  CloudOff,
  Upload,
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
import { formatWhyProbabilityLines } from '../utils/formatWhyProbability';
import {
  encodeScheduleScopeFromDates,
  formatMultiScheduleScopeLabel,
  getTodayIsoInTimezone,
  parseScheduleDates,
  toggleSelectedDate,
} from '../utils/scheduleDates';
import CompetitionMultiSelect from './CompetitionMultiSelect';
import CorrectScorePanel from './CorrectScorePanel';
import {
  formatRemixMarketStyleLabel,
  type RemixMarketStyle,
  type RemixPattern,
} from '../utils/remixPattern';
import { scanSlipImageLocally } from '../utils/localSlipOcr';

const FOOTBALL_REMIX_MARKET_OPTIONS: RemixMarketStyle[] = [
  'HOME_WIN',
  'AWAY_WIN',
  'DRAW',
  'DOUBLE_CHANCE_1X',
  'DOUBLE_CHANCE_X2',
  'DOUBLE_CHANCE_12',
  'EARLY_PAYOUT_1UP',
  'EARLY_PAYOUT_2UP',
  'DRAW_NO_BET',
  'OVER_1_5',
  'OVER_2_5',
  'OVER_3_5',
  'UNDER_2_5',
  'UNDER_3_5',
  'UNDER_4_5',
  'BTTS_YES',
  'BTTS_NO',
];

const BASKETBALL_REMIX_MARKET_OPTIONS: RemixMarketStyle[] = [
  'MONEYLINE_HOME',
  'MONEYLINE_AWAY',
  'SPREAD',
  'TOTAL_OVER',
  'TOTAL_UNDER',
];

export type GeneratorMode = 'combined' | 'per-leg' | 'auto-surest' | 'remix' | 'correct-score';
export type GeneratorSport = 'football' | 'basketball';

export type ScheduleWindowScope = 'today' | 'tomorrow' | 'all' | string;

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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function formatWindowLabel(scope: string): string {
  return formatMultiScheduleScopeLabel(scope);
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

interface ModeState {
  targetOdds: string;
  rate: number;
  scope: ScheduleWindowScope;
  competitions: string[];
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
  counts: { today: number; tomorrow?: number; all: number };
  allCompetitions: { id: string; name: string; count: number }[];
  currentUser: User | null;
  onRequireAuth: () => void;
  onViewLiveCentre?: () => void;
  renderCrest: (logoUrl: string | null, teamName: string, sizeClass?: string) => React.ReactNode;
  fetchJsonWithRetry: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

const COMBINED_QUICK_RATES = [50, 60, 70, 80, 90];
const PER_LEG_QUICK_RATES = [65, 70, 75, 80, 85, 90];
const COMBINED_QUICK_ODDS = ['1.5', '2', '3', '5', '10', '25'];
const PER_LEG_QUICK_ODDS = ['2', '3', '5', '10', '25', '50'];
const AUTO_SUREST_QUICK_ODDS = ['1.5', '2', '3', '5', '10', '25'];

function createInitialModeState(mode: GeneratorMode): ModeState {
  return {
    targetOdds: mode === 'combined' ? '1.5' : mode === 'auto-surest' ? '2' : mode === 'remix' ? '3.5' : '3',
    rate: 80,
    scope: 'today',
    competitions: [],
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

function dedupeTicketLegs(legs: any[]): any[] {
  if (!Array.isArray(legs)) return [];
  const seenSelections = new Set<string>();
  const seenMatches = new Set<string>();
  const unique: any[] = [];
  for (const leg of legs) {
    if (!leg) continue;
    const selId = leg.selectionId ? String(leg.selectionId) : '';
    const matchId = leg.matchId ? String(leg.matchId) : '';
    if (selId && seenSelections.has(selId)) continue;
    if (matchId && seenMatches.has(matchId)) continue;
    if (selId) seenSelections.add(selId);
    if (matchId) seenMatches.add(matchId);
    unique.push(leg);
  }
  return unique;
}

function recalculateTicketForMode(legs: any[], baseTicket: any, mode: GeneratorMode, targetOddsStr: string, configuredRate: number) {
  const targetNum = Math.max(1.1, Number(targetOddsStr) || 2.0);
  const isRemix = mode === 'remix';
  const isAutoSurest = mode === 'auto-surest';
  const isMaxSuccess = isAutoSurest || isRemix;
  const targetRate = isMaxSuccess
    ? 0
    : Number(baseTicket?.targetSuccessRate ?? baseTicket?.minSuccessRate ?? configuredRate) || 75;
  const modeLabel =
    mode === 'per-leg'
      ? 'Each-Leg Success'
      : isRemix
        ? 'Remix (Max Success Rate)'
        : isAutoSurest
          ? 'Target Odds Only (Auto-Surest)'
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
      successRateAchieved: isMaxSuccess,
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
    successRateAchieved: isMaxSuccess
      ? true
      : mode === 'per-leg'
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
  onViewLiveCentre,
  renderCrest,
  fetchJsonWithRetry,
}: TicketGeneratorSectionProps) {
  const [activeSport, setActiveSport] = useState<GeneratorSport>('football');
  const [activeMode, setActiveMode] = useState<GeneratorMode>('combined');

  const [combinedState, setCombinedState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    const ticket = cached.combined || null;
    const base = createInitialModeState('combined');
    if (ticket && Array.isArray(ticket.legs)) {
      const uniqueLegs = dedupeTicketLegs(ticket.legs);
      return {
        ...base,
        ticket:
          uniqueLegs.length !== ticket.legs.length
            ? recalculateTicketForMode(
                uniqueLegs,
                ticket,
                'combined',
                String(ticket.targetOdds ?? base.targetOdds),
                Number(ticket.targetSuccessRate ?? base.rate)
              )
            : ticket,
      };
    }
    return {
      ...base,
      ticket,
    };
  });
  const [perLegState, setPerLegState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    const ticket = cached['per-leg'] || null;
    const base = createInitialModeState('per-leg');
    if (ticket && Array.isArray(ticket.legs)) {
      const uniqueLegs = dedupeTicketLegs(ticket.legs);
      return {
        ...base,
        ticket:
          uniqueLegs.length !== ticket.legs.length
            ? recalculateTicketForMode(
                uniqueLegs,
                ticket,
                'per-leg',
                String(ticket.targetOdds ?? base.targetOdds),
                Number(ticket.targetSuccessRate ?? base.rate)
              )
            : ticket,
      };
    }
    return {
      ...base,
      ticket,
    };
  });

  const [autoSurestState, setAutoSurestState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    const ticket = cached['auto-surest'] || null;
    const base = createInitialModeState('auto-surest');
    if (ticket && Array.isArray(ticket.legs)) {
      const uniqueLegs = dedupeTicketLegs(ticket.legs);
      return {
        ...base,
        ticket:
          uniqueLegs.length !== ticket.legs.length
            ? recalculateTicketForMode(
                uniqueLegs,
                ticket,
                'auto-surest',
                String(ticket.targetOdds ?? base.targetOdds),
                0
              )
            : ticket,
      };
    }
    return {
      ...base,
      ticket,
    };
  });

  const [remixState, setRemixState] = useState<ModeState>(() => {
    const cached = loadActiveGeneratorTickets();
    const ticket = cached['remix'] || null;
    const base = createInitialModeState('remix');
    if (ticket && Array.isArray(ticket.legs)) {
      const uniqueLegs = dedupeTicketLegs(ticket.legs);
      return {
        ...base,
        targetOdds: ticket.targetOdds ? String(ticket.targetOdds) : base.targetOdds,
        ticket:
          uniqueLegs.length !== ticket.legs.length
            ? recalculateTicketForMode(
                uniqueLegs,
                ticket,
                'remix',
                String(ticket.targetOdds ?? base.targetOdds),
                0
              )
            : ticket,
      };
    }
    return {
      ...base,
      ticket,
    };
  });

  // Slip image upload & OCR extraction state for Remix
  const [remixPreviewUrl, setRemixPreviewUrl] = useState<string | null>(null);
  const [remixFileName, setRemixFileName] = useState<string>('');
  const [remixExtracting, setRemixExtracting] = useState(false);
  const [remixScanProgress, setRemixScanProgress] = useState<number>(0);
  const [remixScanStatus, setRemixScanStatus] = useState<string>('');
  const [remixExtractError, setRemixExtractError] = useState<string | null>(null);
  const [remixExtractErrorCode, setRemixExtractErrorCode] = useState<string | null>(null);
  const [remixPartialOddsWarning, setRemixPartialOddsWarning] = useState<string | null>(null);
  const [remixExtractNote, setRemixExtractNote] = useState<string | null>(null);
  const [remixDetectedLegs, setRemixDetectedLegs] = useState<string>('');
  const [remixDetectedMarkets, setRemixDetectedMarkets] = useState<string[]>([]);
  const [remixPattern, setRemixPattern] = useState<RemixPattern | null>(null);
  const [remixMarketToAdd, setRemixMarketToAdd] = useState<RemixMarketStyle>('DOUBLE_CHANCE_1X');
  const remixScanRunIdRef = useRef(0);

  const [matchSnapshots, setMatchSnapshots] = useState<Record<string, MatchSettlementSnapshot>>({});
  const [checkingOutcomes, setCheckingOutcomes] = useState(false);
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<GeneratorMode | null>(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [clearAllBusy, setClearAllBusy] = useState(false);
  const [clearAllBanner, setClearAllBanner] = useState<string | null>(null);
  const [windowCompetitionsByScope, setWindowCompetitionsByScope] = useState<
    Record<string, { id: string; name: string; count: number }[]>
  >({});
  const [liveCounts, setLiveCounts] = useState<{ today: number; tomorrow: number; all: number } | null>(null);
  const [dayCounts, setDayCounts] = useState<Record<string, number>>({});
  const [weekDays, setWeekDays] = useState<WeekDayOption[]>([]);

  const [bballCombinedState, setBballCombinedState] = useState<ModeState>(() =>
    createInitialModeState('combined')
  );
  const [bballPerLegState, setBballPerLegState] = useState<ModeState>(() =>
    createInitialModeState('per-leg')
  );
  const [bballAutoSurestState, setBballAutoSurestState] = useState<ModeState>(() =>
    createInitialModeState('auto-surest')
  );
  const [bballRemixState, setBballRemixState] = useState<ModeState>(() =>
    createInitialModeState('remix')
  );
  const [bballCompetitionsByScope, setBballCompetitionsByScope] = useState<
    Record<string, { id: string; name: string; count: number; region?: string }[]>
  >({});
  const [bballCounts, setBballCounts] = useState<{ today: number; tomorrow: number; all: number }>({
    today: 0,
    tomorrow: 0,
    all: 0,
  });
  const [bballDayCounts, setBballDayCounts] = useState<Record<string, number>>({});
  const [bballWeekDays, setBballWeekDays] = useState<WeekDayOption[]>([]);

  const isBasketball = activeSport === 'basketball';

  const displayCounts = isBasketball
    ? bballCounts
    : liveCounts ?? {
        today: counts.today,
        tomorrow: counts.tomorrow ?? 0,
        all: counts.all,
      };

  const activeDayCounts = isBasketball ? bballDayCounts : dayCounts;
  const displayWeekDays = useMemo(() => {
    const src = isBasketball ? bballWeekDays : weekDays;
    return src.length > 0 ? src : buildFallbackWeekDays(activeDayCounts);
  }, [isBasketball, bballWeekDays, weekDays, activeDayCounts]);

  const fetchWindowMarkets = useCallback(
    async (scope: ScheduleWindowScope, sportOverride?: GeneratorSport) => {
      const targetSport = sportOverride ?? activeSport;
      const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
      const selectedDates = parseScheduleDates(undefined, scope, lagosToday);
      const query = new URLSearchParams({ scope });
      if (selectedDates.length > 0) {
        query.set('dates', selectedDates.join(','));
      }
      const endpoint =
        targetSport === 'basketball'
          ? `/api/basketball/markets?${query.toString()}`
          : `/api/odds/markets?${query.toString()}`;
      try {
        const data = await fetchJsonWithRetry(endpoint);
        if (targetSport === 'basketball') {
          if (data?.counts) {
            setBballCounts({
              today: Number(data.counts.today || 0),
              tomorrow: Number(data.counts.tomorrow || 0),
              all: Number(data.counts.all || 0),
            });
          }
          if (data?.dayCounts && typeof data.dayCounts === 'object') {
            setBballDayCounts(data.dayCounts);
          }
          if (Array.isArray(data?.weekDays) && data.weekDays.length > 0) {
            setBballWeekDays(data.weekDays);
          }
          if (Array.isArray(data?.competitions)) {
            setBballCompetitionsByScope((prev) => ({
              ...prev,
              [scope]: data.competitions,
            }));
          }
        } else {
          if (data?.counts) {
            setLiveCounts({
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
          if (Array.isArray(data?.competitions)) {
            setWindowCompetitionsByScope((prev) => ({
              ...prev,
              [scope]: data.competitions,
            }));
          }
        }
      } catch {
        // retain previous window counts if refresh is temporarily delayed
      }
    },
    [fetchJsonWithRetry, activeSport]
  );

  const getState = useCallback(
    (mode: GeneratorMode) => {
      if (activeSport === 'basketball') {
        return mode === 'combined'
          ? bballCombinedState
          : mode === 'per-leg'
            ? bballPerLegState
            : mode === 'remix'
              ? bballRemixState
              : bballAutoSurestState;
      }
      return mode === 'combined'
        ? combinedState
        : mode === 'per-leg'
          ? perLegState
          : mode === 'remix'
            ? remixState
            : autoSurestState;
    },
    [
      activeSport,
      combinedState,
      perLegState,
      autoSurestState,
      remixState,
      bballCombinedState,
      bballPerLegState,
      bballAutoSurestState,
      bballRemixState,
    ]
  );

  const patchState = useCallback(
    (mode: GeneratorMode, updater: (prev: ModeState) => ModeState) => {
      if (activeSport === 'basketball') {
        if (mode === 'combined') setBballCombinedState(updater);
        else if (mode === 'per-leg') setBballPerLegState(updater);
        else if (mode === 'auto-surest') setBballAutoSurestState(updater);
        else if (mode === 'remix') setBballRemixState(updater);
        return;
      }
      if (mode === 'combined') {
        setCombinedState(updater);
      } else if (mode === 'per-leg') {
        setPerLegState(updater);
      } else if (mode === 'auto-surest') {
        setAutoSurestState(updater);
      } else if (mode === 'remix') {
        setRemixState(updater);
      }
    },
    [activeSport]
  );

  // Persist active generator tickets locally whenever they change (Football stays 100% compatible)
  useEffect(() => {
    saveActiveGeneratorTicket('combined', combinedState.ticket);
  }, [combinedState.ticket]);

  useEffect(() => {
    saveActiveGeneratorTicket('per-leg', perLegState.ticket);
  }, [perLegState.ticket]);

  useEffect(() => {
    saveActiveGeneratorTicket('auto-surest', autoSurestState.ticket);
  }, [autoSurestState.ticket]);

  useEffect(() => {
    saveActiveGeneratorTicket('remix', remixState.ticket);
  }, [remixState.ticket]);

  const handleRemoveRemixImage = useCallback(() => {
    remixScanRunIdRef.current += 1;
    setRemixPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          // ignore
        }
      }
      return null;
    });
    setRemixFileName('');
    setRemixExtracting(false);
    setRemixScanProgress(0);
    setRemixScanStatus('');
    setRemixExtractError(null);
    setRemixExtractErrorCode(null);
    setRemixPartialOddsWarning(null);
    setRemixExtractNote(null);
    setRemixDetectedLegs('');
    setRemixDetectedMarkets([]);
    setRemixPattern(null);
  }, []);

  const remixMarketOptions = isBasketball
    ? BASKETBALL_REMIX_MARKET_OPTIONS
    : FOOTBALL_REMIX_MARKET_OPTIONS;
  const activeRemixMarketToAdd = remixMarketOptions.includes(remixMarketToAdd)
    ? remixMarketToAdd
    : remixMarketOptions[0];

  const handleAddManualRemixMarket = useCallback(() => {
    const styleToAdd = activeRemixMarketToAdd;
    const label = formatRemixMarketStyleLabel(styleToAdd);
    setRemixDetectedMarkets((prev) => (prev.includes(label) ? prev : [...prev, label]));
    setRemixPattern((prev) => {
      const existingStyles = prev?.allowedMarketStyles ?? [];
      if (existingStyles.includes(styleToAdd)) return prev;
      return {
        legs: prev?.legs ?? [],
        allowedMarketStyles: [...existingStyles, styleToAdd],
        originalMatches: prev?.originalMatches ?? [],
        targetLegCount: prev?.targetLegCount ?? (remixDetectedLegs ? Number(remixDetectedLegs) || null : null),
      };
    });
  }, [activeRemixMarketToAdd, remixDetectedLegs]);

  const handleRemoveManualRemixMarket = useCallback((labelToRemove: string) => {
    setRemixDetectedMarkets((prev) => prev.filter((item) => item !== labelToRemove));
    setRemixPattern((prev) => {
      if (!prev) return null;
      const nextStyles = prev.allowedMarketStyles.filter(
        (style) => formatRemixMarketStyleLabel(style) !== labelToRemove
      );
      const nextLegs = prev.legs.filter((leg) => leg.marketLabel !== labelToRemove);
      if (nextStyles.length === 0) return null;
      return {
        ...prev,
        allowedMarketStyles: nextStyles,
        legs: nextLegs,
      };
    });
  }, []);

  const handleClearManualRemixMarkets = useCallback(() => {
    setRemixDetectedMarkets([]);
    setRemixPattern(null);
  }, []);

  const handleRemixImageUpload = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      if (!file.type || !file.type.startsWith('image/')) {
        setRemixExtractErrorCode('UNSUPPORTED_IMAGE_FORMAT');
        setRemixExtractError('Please choose a valid image file (PNG, JPG, or WebP).');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setRemixExtractErrorCode('PAYLOAD_TOO_LARGE');
        setRemixExtractError('Image is larger than 15 MB. Please pick a smaller screenshot or enter Target Total Odds manually.');
        return;
      }

      const runId = ++remixScanRunIdRef.current;

      setRemixPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            // ignore
          }
        }
        return URL.createObjectURL(file);
      });
      setRemixFileName(file.name);
      setRemixExtracting(true);
      setRemixScanProgress(5);
      setRemixScanStatus('Preparing image…');
      setRemixExtractError(null);
      setRemixExtractErrorCode(null);
      setRemixPartialOddsWarning(null);
      setRemixExtractNote(null);
      setRemixDetectedMarkets([]);
      setRemixPattern(null);

      try {
        const result = await scanSlipImageLocally(file, activeSport, (pct, statusLabel) => {
          if (remixScanRunIdRef.current !== runId) return;
          setRemixScanProgress(pct);
          setRemixScanStatus(statusLabel);
        });

        if (remixScanRunIdRef.current !== runId) return;

        if (result.detectedMarkets.length > 0) {
          setRemixDetectedMarkets(result.detectedMarkets);
        }
        if (result.remixPattern) {
          setRemixPattern(result.remixPattern);
        }
        if (result.legCount) {
          setRemixDetectedLegs(String(result.legCount));
        }

        if (result.totalOdds) {
          const extractedOdds = String(result.totalOdds);
          setRemixState((prev) => ({ ...prev, targetOdds: extractedOdds }));
          setBballRemixState((prev) => ({ ...prev, targetOdds: extractedOdds }));
        }

        if (!result.readable) {
          setRemixExtractErrorCode('LOCAL_OCR_LOW_TEXT');
          setRemixExtractError(result.note);
          return;
        }

        if (!result.totalOdds) {
          // Non-blocking warning: keep all detected legs, locked markets, and user's current Target Total Odds intact
          setRemixPartialOddsWarning(result.note);
          return;
        }

        setRemixExtractNote(result.note);
      } catch (err: any) {
        if (remixScanRunIdRef.current !== runId) return;
        setRemixExtractErrorCode('LOCAL_OCR_FAILED');
        setRemixExtractError(
          err?.message ||
            'Could not scan this slip image on your device—please enter Target Total Odds and locked markets manually below.'
        );
      } finally {
        if (remixScanRunIdRef.current === runId) {
          setRemixExtracting(false);
        }
      }
    },
    [activeSport]
  );

  const allTrackedMatchIds = useMemo(() => {
    const ids = new Set<string>();
    [
      combinedState.ticket,
      perLegState.ticket,
      autoSurestState.ticket,
      remixState.ticket,
      bballCombinedState.ticket,
      bballPerLegState.ticket,
      bballAutoSurestState.ticket,
      bballRemixState.ticket,
    ].forEach((t) => {
      if (t && Array.isArray(t.legs)) {
        t.legs.forEach((l: any) => {
          if (l?.matchId) ids.add(String(l.matchId));
        });
      }
    });
    return Array.from(ids).sort();
  }, [
    combinedState.ticket,
    perLegState.ticket,
    autoSurestState.ticket,
    remixState.ticket,
    bballCombinedState.ticket,
    bballPerLegState.ticket,
    bballAutoSurestState.ticket,
    bballRemixState.ticket,
  ]);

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

  const activeScope =
    activeMode === 'correct-score'
      ? 'all'
      : getState(activeMode).scope;
  useEffect(() => {
    if (activeMode === 'correct-score') return;
    fetchWindowMarkets(activeScope, activeSport);
  }, [activeMode, activeScope, activeSport, fetchWindowMarkets]);

  const handleGenerateForMode = useCallback(
    async (
      mode: GeneratorMode,
      overrideSeed = 0,
      excludeIds: string[] = [],
      overrides?: {
        targetOdds?: number | string;
        rate?: number;
        scope?: ScheduleWindowScope;
        competitions?: string[];
      }
    ) => {
      const current = getState(mode);
      const isRemix = mode === 'remix';
      const isAutoSurest = mode === 'auto-surest';
      const isMaxSuccess = isAutoSurest || isRemix;
      const nextTargetOddsStr = String(overrides?.targetOdds ?? current.targetOdds);
      const nextRate = isMaxSuccess
        ? 0
        : Math.max(20, Math.min(97, Number(overrides?.rate ?? current.rate) || 75));
      const nextScope = overrides?.scope ?? current.scope;
      const nextComps = overrides?.competitions ?? current.competitions;
      const compParam = nextComps.length > 0 ? nextComps.join(',') : 'ALL';
      const generateEndpoint =
        activeSport === 'basketball'
          ? '/api/basketball/ticket/generate'
          : '/api/ticket/generate';

      patchState(mode, (prev) => ({
        ...prev,
        ...(overrides?.targetOdds !== undefined ? { targetOdds: String(overrides.targetOdds) } : {}),
        ...(!isMaxSuccess && overrides?.rate !== undefined ? { rate: nextRate } : {}),
        ...(overrides?.scope !== undefined ? { scope: nextScope } : {}),
        ...(overrides?.competitions !== undefined ? { competitions: nextComps } : {}),
        loading: true,
        error: null,
      }));

      try {
        const targetNum = Math.max(1.1, Number(nextTargetOddsStr) || 2.0);
        const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
        const nextDates = parseScheduleDates(undefined, nextScope, lagosToday);
        const parsedLegCount = Number(remixDetectedLegs);
        const activeRemixPattern: RemixPattern | null =
          isRemix && remixPattern
            ? {
                ...remixPattern,
                targetLegCount:
                  Number.isInteger(parsedLegCount) && parsedLegCount >= 1 && parsedLegCount <= 30
                    ? parsedLegCount
                    : remixPattern.targetLegCount,
              }
            : null;
        const result = await fetchJsonWithRetry(generateEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sport: activeSport,
            ticketMode: mode,
            targetOdds: targetNum,
            minSuccessRate: nextRate,
            targetSuccessRate: nextRate,
            scheduleScope: nextScope,
            ...(nextDates.length > 0 ? { dates: nextDates } : {}),
            competition: compParam,
            competitions: nextComps,
            variationSeed: overrideSeed,
            excludedSelectionIds: excludeIds,
            ...(activeRemixPattern ? { remixPattern: activeRemixPattern } : {}),
          }),
        });
        const uniqueLegs = Array.isArray(result?.legs) ? dedupeTicketLegs(result.legs) : [];
        patchState(mode, (prev) => ({
          ...prev,
          variationSeed: overrideSeed,
          expandedWhyLegId: isRemix && uniqueLegs.length > 0 ? uniqueLegs[0].selectionId : prev.expandedWhyLegId,
          ticket: {
            ...result,
            sport: activeSport,
            legs: uniqueLegs,
            legCount: uniqueLegs.length,
            ticketMode: mode,
            modeLabel:
              result?.modeLabel ||
              (mode === 'per-leg'
                ? 'Each-Leg Success'
                : isRemix
                  ? 'Remix (Max Success Rate)'
                  : isAutoSurest
                    ? 'Target Odds Only (Auto-Surest)'
                    : 'Estimated Ticket Success'),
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
    [activeSport, getState, patchState, fetchJsonWithRetry, remixPattern, remixDetectedLegs]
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
        // Scoped only to this single swap action: exclude the swapped-out game + other games on this ticket
        const currentTicketMatchIds = Array.from(
          new Set(
            (current.ticket.legs || [])
              .map((l: any) => String(l.matchId || '').trim())
              .filter(Boolean)
              .concat(legToSwap.matchId ? [String(legToSwap.matchId)] : [])
          )
        );

        const swapFloor =
          mode === 'auto-surest' || mode === 'remix'
            ? 20
            : mode === 'per-leg'
              ? current.rate
              : current.rate >= 80
                ? Math.max(75, current.rate - 2)
                : Math.max(40, current.rate - 5);

        const swapEndpoint =
          activeSport === 'basketball'
            ? '/api/basketball/ticket/swap-leg'
            : '/api/ticket/swap-leg';
        const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
        const swapDates = parseScheduleDates(undefined, current.scope, lagosToday);
        const res = await fetchJsonWithRetry(swapEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sport: activeSport,
            ticketMode: mode,
            matchId: legToSwap.matchId,
            currentSelectionId: legToSwap.selectionId,
            currentOdds: legToSwap.decimalOdds,
            minSuccessRate: swapFloor,
            targetSuccessRate: mode === 'auto-surest' || mode === 'remix' ? 0 : current.rate,
            scheduleScope: current.scope,
            ...(swapDates.length > 0 ? { dates: swapDates } : {}),
            competition: current.competitions.length > 0 ? current.competitions.join(',') : 'ALL',
            competitions: current.competitions,
            excludedMatchIds: currentTicketMatchIds,
            excludedSelectionIds: [legToSwap.selectionId],
            ...(mode === 'remix' && remixPattern ? { remixPattern } : {}),
            ...(mode === 'remix' && legToSwap.mirroredMarketStyle
              ? { swapMarketStyle: legToSwap.mirroredMarketStyle }
              : {}),
          }),
        });

        if (res?.leg) {
          patchState(mode, (prev) => {
            if (!prev.ticket) return { ...prev, swappingMatchId: null };
            const currentLegs = prev.ticket.legs || [];
            const alreadyInOtherLeg = currentLegs.some(
              (l: any) =>
                l.selectionId !== legToSwap.selectionId &&
                (l.selectionId === res.leg.selectionId || l.matchId === res.leg.matchId)
            );
            if (alreadyInOtherLeg) {
              return {
                ...prev,
                swappingMatchId: null,
                error: 'No other unique match is available for this swap right now.',
              };
            }
            const updatedLegs = dedupeTicketLegs(
              currentLegs.map((l: any) =>
                l.selectionId === legToSwap.selectionId ? res.leg : l
              )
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
    [activeSport, getState, patchState, fetchJsonWithRetry, remixPattern]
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
          : mode === 'remix'
            ? 'Remix (Max Success Rate)'
            : mode === 'auto-surest'
              ? 'Target Odds Only (Auto-Surest)'
              : 'Estimated Ticket Success';
      const payload = {
        ...current.ticket,
        ticketMode: mode,
        modeLabel,
        targetSuccessRate: mode === 'auto-surest' || mode === 'remix' ? 0 : (current.ticket.targetSuccessRate ?? current.rate),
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
      if (mode === 'correct-score') return;
      if (activeSport === 'football') {
        saveActiveGeneratorTicket(mode, null);
      }
      patchState(mode, (prev) => ({
        ...prev,
        ticket: null,
        error: null,
        saveFeedback: null,
        expandedWhyLegId: null,
      }));
      setConfirmDeleteMode(null);
    },
    [activeSport, getState, currentUser, patchState]
  );

  const handleClearAllTickets = useCallback(
    async (deleteCloud: boolean) => {
      setClearAllBusy(true);
      try {
        clearAllLocalTickets(currentUser?.uid);
        setCombinedState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));
        setPerLegState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));
        setAutoSurestState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));
        setRemixState((prev) => ({ ...prev, ticket: null, error: null, saveFeedback: null }));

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
    const isRemix = mode === 'remix';
    const isAutoSurest = mode === 'auto-surest';
    const isMaxSuccess = isAutoSurest || isRemix;
    const state = getState(mode);
    const quickRates = isPerLeg ? PER_LEG_QUICK_RATES : COMBINED_QUICK_RATES;
    const quickOdds = isMaxSuccess
      ? AUTO_SUREST_QUICK_ODDS
      : isPerLeg
        ? PER_LEG_QUICK_ODDS
        : COMBINED_QUICK_ODDS;
    const minSlider = isPerLeg ? 40 : 30;
    const maxSlider = 95;
    const modeTitle = isRemix
      ? 'Remix Slip Generator'
      : isAutoSurest
        ? 'Target Odds Only (Auto-Surest)'
        : isPerLeg
          ? 'Each-Leg Success Rate Generator'
          : 'Estimated Ticket Success Rate Generator';
    const modeBadgeLabel = isRemix
      ? 'Remix'
      : isAutoSurest
        ? 'Auto-Surest'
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
      handleGenerateForMode(mode, 0, [], { competitions: [] });
    };

    const lagosToday = displayWeekDays[0]?.date || getTodayIsoInTimezone('Africa/Lagos');
    const lagosTomorrow = displayWeekDays[1]?.date || '';
    const selectedDates = parseScheduleDates(undefined, state.scope, lagosToday);
    const selectedDateSet = new Set(selectedDates);
    const isAllUpcomingSelected = selectedDates.length === 0;
    const isTodaySelected = selectedDateSet.has(lagosToday);
    const isTomorrowSelected = Boolean(lagosTomorrow && selectedDateSet.has(lagosTomorrow));

    const combinedSelectedGames = isAllUpcomingSelected
      ? displayCounts.all
      : selectedDates.reduce((sum, d) => {
          if (d === lagosToday && activeDayCounts[d] === undefined) return sum + displayCounts.today;
          if (d === lagosTomorrow && activeDayCounts[d] === undefined) return sum + displayCounts.tomorrow;
          return sum + (activeDayCounts[d] ?? 0);
        }, 0);

    const handleToggleDate = (isoDate: string) => {
      if (!isoDate) return;
      const nextDates = toggleSelectedDate(selectedDates, isoDate);
      const nextScope = encodeScheduleScopeFromDates(nextDates, lagosToday);
      patchState(mode, (prev) => ({ ...prev, scope: nextScope }));
      fetchWindowMarkets(nextScope);
    };

    const handleSelectAllUpcoming = () => {
      patchState(mode, (prev) => ({ ...prev, scope: 'all' }));
      fetchWindowMarkets('all');
    };

    const isSelectedDaysEmpty =
      !isAllUpcomingSelected &&
      combinedSelectedGames === 0 &&
      Object.keys(activeDayCounts).length > 0;

    const isWindowShortage =
      !isAllUpcomingSelected &&
      (isSelectedDaysEmpty ||
        (state.ticket &&
          (state.ticket.legs?.length === 0 ||
            (!state.ticket.targetAchieved && Number(state.ticket.actualCombinedOdds) < Number(state.ticket.targetOdds)))));
    const activeWindowCompetitions = isBasketball
      ? bballCompetitionsByScope[state.scope] ?? []
      : windowCompetitionsByScope[state.scope] ?? (selectedDates.length > 0 ? [] : allCompetitions);

    const settlement =
      state.ticket && Array.isArray(state.ticket.legs) && state.ticket.legs.length > 0
        ? evaluateTicketOutcome(state.ticket.legs, matchSnapshots)
        : null;

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Independent Configuration Controls */}
        <div
          className={`lg:col-span-5 bg-zinc-900/80 rounded-2xl p-6 space-y-5 border ${
            isRemix
              ? 'border-fuchsia-500/35'
              : isAutoSurest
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
                  isRemix
                    ? 'text-fuchsia-400'
                    : isAutoSurest
                      ? 'text-cyan-400'
                      : isPerLeg
                        ? 'text-indigo-400'
                        : 'text-emerald-400'
                }`}
              >
                {isRemix ? <Upload className="w-4 h-4" /> : <SlidersHorizontal className="w-4 h-4" />}
                <span>{modeTitle}</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-1">
                {isRemix
                  ? "Upload a winning slip image — we'll extract its odds and rebuild a new slip with max success rate using your selected dates."
                  : isAutoSurest
                    ? "Enter your target odds — we'll pick the surest qualifying outcomes automatically."
                    : isPerLeg
                      ? 'Every single match leg must individually satisfy your minimum per-leg success rate.'
                      : 'Builds a combined accumulator whose overall ticket probability aligns with your chosen target.'}
              </p>
            </div>
            <span
              className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border ${
                isRemix
                  ? 'bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-300'
                  : isAutoSurest
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : isPerLeg
                      ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {isRemix ? 'Max Success' : isAutoSurest ? 'Auto-Surest' : isPerLeg ? 'Per-Leg Target' : 'Overall Target'}
            </span>
          </div>

          {/* Remix Slip Image Uploader */}
          {isRemix && (
            <div className="space-y-3 rounded-xl bg-zinc-950/80 border border-zinc-800 p-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-zinc-200">
                  1. Upload Winning Slip Image
                </label>
                <span className="text-[10px] text-fuchsia-300 font-semibold">On-device OCR</span>
              </div>

              {remixPreviewUrl ? (
                <div className="flex items-start gap-3">
                  <img
                    src={remixPreviewUrl}
                    alt="Uploaded slip preview"
                    className="w-20 h-24 object-cover rounded-lg border border-zinc-700 bg-zinc-900 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="text-xs text-zinc-300 font-medium truncate">
                      {remixFileName || 'Slip image'}
                    </div>
                    {remixExtracting ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-fuchsia-300">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <Activity className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span className="truncate">{remixScanStatus || 'Scanning slip locally…'}</span>
                          </span>
                          <span className="font-mono font-bold text-fuchsia-200 shrink-0">
                            {remixScanProgress}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-indigo-400 transition-all duration-200"
                            style={{ width: `${Math.max(4, Math.min(100, remixScanProgress))}%` }}
                          />
                        </div>
                      </div>
                    ) : remixExtractNote ? (
                      <div className="text-[11px] text-emerald-300 leading-snug">{remixExtractNote}</div>
                    ) : null}
                    <div className="flex items-center gap-2 pt-0.5">
                      <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold transition">
                        Replace
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            handleRemixImageUpload(f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleRemoveRemixImage}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-semibold transition"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-1.5 py-5 px-3 rounded-xl border border-dashed border-fuchsia-500/40 bg-fuchsia-500/5 hover:bg-fuchsia-500/10 cursor-pointer transition text-center">
                  <Upload className="w-5 h-5 text-fuchsia-400" />
                  <span className="text-xs font-semibold text-fuchsia-200">
                    Tap to upload slip screenshot
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    PNG, JPG, or WebP — scanned locally on your device (no API key needed)
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleRemixImageUpload(f);
                    }}
                  />
                </label>
              )}

              {remixPartialOddsWarning && !remixExtractError && (
                <div
                  role="status"
                  className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200 text-[11px] flex items-start gap-2"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" />
                  <p className="text-amber-200/95 leading-snug break-words">{remixPartialOddsWarning}</p>
                </div>
              )}

              {remixExtractError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-200 text-[11px] flex items-start gap-2"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" />
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-amber-100">Extraction failed</span>
                      {remixExtractErrorCode && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 font-mono text-[10px] font-bold text-amber-300">
                          {remixExtractErrorCode}
                        </span>
                      )}
                    </div>
                    <p className="text-amber-200/95 leading-snug break-words">{remixExtractError}</p>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-bold uppercase tracking-wider text-fuchsia-300">
                    Locked Slip Markets (exact match only)
                  </span>
                  {remixDetectedMarkets.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleClearManualRemixMarkets}
                      className="text-zinc-400 hover:text-rose-300 transition font-semibold"
                    >
                      Clear
                    </button>
                  ) : (
                    <span className="text-zinc-500">Optional manual lock</span>
                  )}
                </div>

                {remixDetectedMarkets.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {remixDetectedMarkets.map((mkt, idx) => (
                      <span
                        key={`${mkt}-${idx}`}
                        className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-fuchsia-500/10 border border-fuchsia-500/35 text-[10px] font-semibold text-fuchsia-200"
                      >
                        <span>{mkt}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveManualRemixMarket(mkt)}
                          aria-label={`Remove ${mkt}`}
                          className="w-3.5 h-3.5 rounded hover:bg-fuchsia-500/30 text-fuchsia-300 hover:text-white inline-flex items-center justify-center transition"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-zinc-500">
                    No markets locked yet — lock exact markets manually below or upload a slip screenshot.
                  </p>
                )}

                <div className="flex items-center gap-1.5">
                  <select
                    value={activeRemixMarketToAdd}
                    onChange={(e) => setRemixMarketToAdd(e.target.value as RemixMarketStyle)}
                    aria-label="Select locked market style"
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1.5 text-[11px] text-zinc-100 focus:outline-none focus:border-fuchsia-500"
                  >
                    {remixMarketOptions.map((style) => (
                      <option key={style} value={style}>
                        {formatRemixMarketStyleLabel(style)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddManualRemixMarket}
                    className="px-2.5 py-1.5 rounded-lg bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-500/40 text-fuchsia-200 text-[11px] font-semibold transition shrink-0"
                  >
                    Add
                  </button>
                </div>

                {remixPattern && remixPattern.legs.length > 0 && (
                  <div className="text-[10px] text-zinc-400 space-y-1 pt-0.5">
                    {remixPattern.legs.slice(0, 6).map((leg, i) => (
                      <div key={`${leg.marketStyle}-${i}`} className="flex items-center justify-between gap-2 truncate">
                        <span className="truncate">
                          {i + 1}. {leg.marketLabel}
                          {leg.originalMatch ? ` (${leg.originalMatch})` : ''}
                        </span>
                        {leg.decimalOdds !== null && (
                          <span className="font-mono text-zinc-300 shrink-0">{leg.decimalOdds.toFixed(2)}x</span>
                        )}
                      </div>
                    ))}
                    {remixPattern.legs.length > 6 && (
                      <div className="text-zinc-500">+{remixPattern.legs.length - 6} more legs locked</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 1. Target Total Odds (editable fallback in Remix mode) */}
          <div className="space-y-2.5">
            <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
              <span>{isRemix ? '2. Target Total Odds (Editable)' : '1. Target Total Odds'}</span>
              <span className="text-[11px] text-zinc-500">
                {isRemix ? 'Confirm or tweak' : 'Custom or Quick Preset'}
              </span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="number"
                  min={1.1}
                  max={5000}
                  step={0.1}
                  value={state.targetOdds}
                  onChange={(e) => patchState(mode, (prev) => ({ ...prev, targetOdds: e.target.value }))}
                  placeholder="e.g. 3.50"
                  aria-label={`${modeTitle} Target Total Odds`}
                  className={`w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-white focus:outline-none ${
                    isRemix
                      ? 'focus:border-fuchsia-500'
                      : isAutoSurest
                        ? 'focus:border-cyan-500'
                        : isPerLeg
                          ? 'focus:border-indigo-500'
                          : 'focus:border-emerald-500'
                  }`}
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500 font-mono">x</span>
              </div>
              {isRemix && (
                <div className="w-28 shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    value={remixDetectedLegs}
                    onChange={(e) => setRemixDetectedLegs(e.target.value)}
                    placeholder="Legs (opt)"
                    aria-label="Detected Leg Count"
                    title="Optional detected leg count from slip"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-fuchsia-500 rounded-xl px-3 py-2.5 text-sm font-mono font-bold text-white focus:outline-none placeholder:text-zinc-600"
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {quickOdds.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => patchState(mode, (prev) => ({ ...prev, targetOdds: preset }))}
                  className={`py-1.5 rounded-lg text-xs font-mono font-bold border transition ${
                    state.targetOdds === preset
                      ? isRemix
                        ? 'bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-300'
                        : isAutoSurest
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

          {/* 2. Success Rate Control (hidden for Auto-Surest and Remix modes) */}
          {!isMaxSuccess && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-300">
                {isPerLeg ? '2. Per-Leg Minimum Success Rate' : '2. Estimated Ticket Success Rate'}
              </label>
              <span
                className={`text-sm font-mono font-extrabold px-2.5 py-0.5 rounded-lg border ${
                  isPerLeg
                    ? 'text-indigo-300 bg-indigo-500/10 border-indigo-500/30'
                    : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                }`}
              >
                {isPerLeg ? `${state.rate}%+ / leg` : `${state.rate}%`}
              </span>
            </div>

            <div className={`grid gap-1.5 ${isPerLeg ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'}`}>
              {quickRates.map((rateOption) => (
                <button
                  key={rateOption}
                  type="button"
                  onClick={() => patchState(mode, (prev) => ({ ...prev, rate: rateOption }))}
                  className={`py-2 rounded-lg text-xs font-mono font-bold border transition ${
                    state.rate === rateOption
                      ? isPerLeg
                        ? 'bg-indigo-500/20 border-indigo-500/60 text-indigo-200'
                        : 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  {isPerLeg ? `${rateOption}%+` : `${rateOption}%`}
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
                aria-label={isPerLeg ? 'Per-Leg Success Rate Slider' : 'Estimated Success Rate Slider'}
                className={`flex-1 cursor-pointer h-2 bg-zinc-950 rounded-lg ${
                  isPerLeg ? 'accent-indigo-500' : 'accent-emerald-500'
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
                    isPerLeg ? 'focus:border-indigo-500' : 'focus:border-emerald-500'
                  }`}
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500 font-mono">%</span>
              </div>
            </div>
          </div>
          )}

          {/* Multi-Select Match Window Toggle: Today, Tomorrow, All Upcoming & Days of the Week */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-300 block">
                {isAutoSurest ? '2. Match Window Toggle' : '3. Match Window Toggle'}
              </label>
              <span className="text-[10px] font-mono text-zinc-400">
                {isAllUpcomingSelected
                  ? `Selected: All Upcoming • ${combinedSelectedGames} games`
                  : `Selected: ${selectedDates.length} ${selectedDates.length === 1 ? 'day' : 'days'} • ${combinedSelectedGames} games`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
              <button
                type="button"
                aria-pressed={isTodaySelected}
                onClick={() => handleToggleDate(lagosToday)}
                className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                  isTodaySelected
                    ? isAutoSurest
                      ? 'bg-cyan-500 text-zinc-950 font-bold'
                      : isPerLeg
                        ? 'bg-indigo-500 text-white font-bold'
                        : 'bg-emerald-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Today ({displayCounts.today})
              </button>
              <button
                type="button"
                aria-pressed={isTomorrowSelected}
                onClick={() => handleToggleDate(lagosTomorrow)}
                className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                  isTomorrowSelected
                    ? 'bg-amber-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Tomorrow ({displayCounts.tomorrow})
              </button>
              <button
                type="button"
                aria-pressed={isAllUpcomingSelected}
                onClick={handleSelectAllUpcoming}
                className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition ${
                  isAllUpcomingSelected
                    ? 'bg-cyan-500 text-zinc-950 font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Upcoming
              </button>
            </div>

            {/* Upcoming 7-Day Multi-Select Weekday Selector (mobile-safe horizontal scroll) */}
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-0.5">
                <span>Days of the Week (Tap to Multi-Select)</span>
                <span className="font-mono text-zinc-400 truncate max-w-[160px]">
                  {isAllUpcomingSelected ? 'WAT' : formatWindowLabel(state.scope)}
                </span>
              </div>
              <div
                role="group"
                aria-label="Multi-select Days of the Week"
                className="flex gap-1.5 overflow-x-auto pb-1 max-w-full"
              >
                {displayWeekDays.map((day) => {
                  const isSelected = selectedDateSet.has(day.date);
                  const activeDayClass = isAutoSurest
                    ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 font-bold'
                    : isPerLeg
                      ? 'bg-indigo-500/20 border-indigo-400/70 text-indigo-200 font-bold'
                      : 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 font-bold';
                  return (
                    <button
                      key={day.date}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleToggleDate(day.date)}
                      title={`${day.weekdayLong}, ${day.monthShort} ${day.dayNum} (${day.count} games) — tap to toggle`}
                      className={`shrink-0 flex flex-col items-center justify-center min-w-[54px] px-2 py-1.5 rounded-lg border text-[11px] leading-tight transition whitespace-nowrap ${
                        isSelected
                          ? activeDayClass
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

            {/* Shortage / Zero-Games Warning with One-Tap Switch Button */}
            {isWindowShortage && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>
                    {isSelectedDaysEmpty
                      ? `No fixtures with odds are scheduled for ${formatWindowLabel(state.scope)} yet. Switch to All Upcoming.`
                      : `Not enough matches matching your criteria in ${formatWindowLabel(state.scope)}. Switch to All Upcoming.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchAllGames}
                  className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold text-xs transition shadow-sm"
                >
                  Switch to All Upcoming
                </button>
              </div>
            )}

            <CompetitionMultiSelect
              competitions={activeWindowCompetitions}
              selectedIds={state.competitions}
              onChange={(nextIds) => patchState(mode, (prev) => ({ ...prev, competitions: nextIds }))}
              accent={isAutoSurest ? 'cyan' : isPerLeg ? 'indigo' : 'emerald'}
              sport={activeSport}
            />
          </div>

          {/* Generate Ticket Action */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleGenerateForMode(mode, 0, [])}
              disabled={state.loading || (isRemix && remixExtracting)}
              className={`w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-extrabold text-sm shadow-lg transition disabled:opacity-60 ${
                isRemix
                  ? 'bg-gradient-to-r from-fuchsia-500 to-pink-500 hover:from-fuchsia-400 hover:to-pink-400 text-white shadow-fuchsia-500/20'
                  : isAutoSurest
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-zinc-950 shadow-cyan-500/20'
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
                  <span>
                    {isRemix
                      ? 'Generate Remix Slip (Max Success)'
                      : isAutoSurest
                        ? 'Generate Auto-Surest Ticket'
                        : isPerLeg
                          ? 'Generate Each-Leg Ticket'
                          : 'Generate Ticket'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Column: Visual Ticket Output Card */}
        <div className="lg:col-span-7">
          <div
            className={`bg-zinc-900/90 rounded-2xl overflow-hidden shadow-2xl border ${
              isRemix
                ? 'border-fuchsia-500/40'
                : isAutoSurest
                  ? 'border-cyan-500/40'
                  : isPerLeg
                    ? 'border-indigo-500/40'
                    : 'border-emerald-500/35'
            }`}
          >
            <div className="px-6 py-4 bg-zinc-950/90 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Ticket
                  className={`w-5 h-5 ${
                    isRemix
                      ? 'text-fuchsia-400'
                      : isAutoSurest
                        ? 'text-cyan-400'
                        : isPerLeg
                          ? 'text-indigo-400'
                          : 'text-emerald-400'
                  }`}
                />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                      {state.ticket?.sport === 'basketball' || isBasketball ? 'Basketball Ticket' : 'Game Ticket'}{' '}
                      {state.ticket?.ticketId ? `• ${state.ticket.ticketId}` : ''}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                        isRemix
                          ? 'bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-300'
                          : isAutoSurest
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
                      ? `Generated ${new Date(state.ticket.generatedAt).toLocaleTimeString('en-GB')} WAT • ${formatWindowLabel(
                          state.ticket.scheduleScope
                        )}`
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
                      isRemix
                        ? 'bg-fuchsia-500/10 border-fuchsia-500/30'
                        : isAutoSurest
                          ? 'bg-cyan-500/10 border-cyan-500/30'
                          : isPerLeg
                            ? 'bg-indigo-500/10 border-indigo-500/30'
                            : 'bg-emerald-500/10 border-emerald-500/30'
                    }`}
                  >
                    <Sparkles
                      className={`w-6 h-6 ${
                        isRemix
                          ? 'text-fuchsia-400'
                          : isAutoSurest
                            ? 'text-cyan-400'
                            : isPerLeg
                              ? 'text-indigo-400'
                              : 'text-emerald-400'
                      }`}
                    />
                  </div>
                  <div className="text-sm font-bold text-white">Configure Parameters &amp; Generate Ticket</div>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    {isRemix
                      ? 'Upload a winning slip image or enter target total odds, then click Generate Remix Slip.'
                      : isAutoSurest
                        ? "Enter your target odds — we'll pick the surest qualifying outcomes automatically."
                        : isPerLeg
                          ? `Select target odds and minimum per-leg success rate (${state.rate}%+ / leg), then click Generate.`
                          : 'Select target odds and estimated ticket success threshold, then click Generate.'}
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
                    {!isMaxSuccess && state.rate > 50 && (
                      <button
                        type="button"
                        onClick={handleLowerRate}
                        className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-bold transition"
                      >
                        Lower Rate to {fallbackRate}%
                      </button>
                    )}
                    {state.scope !== 'all' && (
                      <button
                        type="button"
                        onClick={handleSwitchAllGames}
                        className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold transition"
                      >
                        Switch to Upcoming Games
                      </button>
                    )}
                    {state.competitions.length > 0 && (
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
                        {isMaxSuccess ? 'Selection Mode' : isPerLeg ? 'Per-Leg Min' : 'Target Ticket %'}
                      </div>
                      <div className="text-xl font-mono font-extrabold text-white mt-0.5">
                        {isRemix
                          ? 'Remix Max'
                          : isAutoSurest
                            ? 'Auto-Surest'
                            : `${state.ticket.targetSuccessRate ?? state.rate}%${isPerLeg ? '+' : ''}`}
                      </div>
                      <div className="text-[10px] text-cyan-400">
                        {isMaxSuccess
                          ? `Avg leg: ${state.ticket.averageLegSuccessPct}%`
                          : isPerLeg
                            ? `Lowest: ${state.ticket.minLegSuccessPct}%`
                            : `Avg leg: ${state.ticket.averageLegSuccessPct}%`}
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
                        {formatWindowLabel(state.ticket.scheduleScope)}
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
                        {state.scope !== 'all' && (
                          <button
                            type="button"
                            onClick={handleSwitchAllGames}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold transition"
                          >
                            Switch to Upcoming Games
                          </button>
                        )}
                        {!isMaxSuccess && state.ticket.suggestedLowerRate && state.ticket.suggestedLowerRate < state.rate && (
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
                          key={`${legKey}-${idx}`}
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
                              {isPerLeg && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-bold text-cyan-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Meets {state.rate}%+</span>
                                </span>
                              )}
                              {isRemix && leg.mirroredMarketLabel && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-fuchsia-500/10 border border-fuchsia-500/30 text-[10px] font-bold text-fuchsia-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Mirrored: {leg.mirroredMarketLabel}</span>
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
                                {formatWhyProbabilityLines(leg).map((line, i) => {
                                  const colonIdx = line.indexOf(':');
                                  if (colonIdx > 0 && colonIdx < 28) {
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
                            exportTicketAsPng(state.ticket)
                              .then((res) => {
                                if (res === 'shared') {
                                  patchState(mode, (prev) => ({ ...prev, saveFeedback: 'PNG shared!' }));
                                  setTimeout(() => patchState(mode, (prev) => ({ ...prev, saveFeedback: null })), 3000);
                                } else if (res === 'downloaded') {
                                  patchState(mode, (prev) => ({ ...prev, saveFeedback: 'PNG exported!' }));
                                  setTimeout(() => patchState(mode, (prev) => ({ ...prev, saveFeedback: null })), 3000);
                                }
                              })
                              .catch((err) =>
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
                            const targetRate = isMaxSuccess
                              ? 0
                              : (state.ticket.targetSuccessRate ?? state.ticket.minSuccessRate ?? state.rate);
                            const headerLine = isRemix
                              ? `Ticket ${state.ticket.ticketId} [${modeBadgeLabel}] (${state.ticket.actualCombinedOdds}x | Selection Mode: Remix Max Success | Avg Leg: ${state.ticket.averageLegSuccessPct}% | Combined Est: ${state.ticket.estimatedTicketSuccessPct}%)`
                              : isAutoSurest
                                ? `Ticket ${state.ticket.ticketId} [${modeBadgeLabel}] (${state.ticket.actualCombinedOdds}x | Selection Mode: Auto-Surest | Avg Leg: ${state.ticket.averageLegSuccessPct}% | Combined Est: ${state.ticket.estimatedTicketSuccessPct}%)`
                                : isPerLeg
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
                              ...(isMaxSuccess
                                ? { selectionMode: isRemix ? 'Remix (Max Success Rate)' : 'Auto-Surest' }
                                : {
                                    targetSuccessRate:
                                      state.ticket.targetSuccessRate ?? state.ticket.minSuccessRate ?? state.rate,
                                  }),
                            };
                            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `${state.ticket.ticketId || 'ticket'}.json`;
                            a.rel = 'noopener';
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            setTimeout(() => URL.revokeObjectURL(url), 10000);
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
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold text-white flex items-center gap-2.5">
              <Ticket className="w-6 h-6 text-emerald-400" />
              <span>Odds &amp; Game Ticket Generator</span>
            </h2>
            {/* Sport Switcher (Football default keeps existing slips & routes 100% compatible) */}
            <div
              role="tablist"
              aria-label="Select Sport"
              className="inline-flex items-center p-1 rounded-xl bg-zinc-900 border border-zinc-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeSport === 'football'}
                onClick={() => setActiveSport('football')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeSport === 'football'
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Football
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSport === 'basketball'}
                onClick={() => setActiveSport('basketball')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeSport === 'basketball'
                    ? 'bg-amber-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Basketball
              </button>
            </div>
          </div>
          <p className="text-zinc-400 text-sm">
            {isBasketball
              ? 'Basketball single markets (Moneyline, Spread / Handicap, Totals Over/Under) & Projected Final Score across NBA, WNBA, G League, NCAA D1, EuroLeague, NBL & global tournaments.'
              : 'Choose Estimated Ticket Success Rate, Each-Leg Success Rate, Target Odds Only (Auto-Surest), or Correct Score Prediction.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {onViewLiveCentre && (
            <button
              type="button"
              onClick={onViewLiveCentre}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 font-semibold transition"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
              <span>View Live Match Centre</span>
            </button>
          )}
          <span className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-medium">
            Today: <strong className="text-emerald-400 font-mono">{displayCounts.today}</strong> games
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-medium">
            Tomorrow: <strong className="text-amber-400 font-mono">{displayCounts.tomorrow}</strong> games
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 font-medium">
            All Upcoming: <strong className="text-cyan-400 font-mono">{displayCounts.all}</strong> games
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

      {/* CHOOSE GENERATOR TYPE */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-1">
          CHOOSE GENERATOR TYPE
        </div>
        <div
          role="tablist"
          aria-label="Choose Generator Type"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 bg-zinc-900/70 border border-zinc-800 p-2 rounded-2xl"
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
                <div className="text-[11px] text-zinc-400 truncate">
                  Overall target ({combinedState.rate}% • {combinedState.targetOdds}x)
                </div>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-300">
              {combinedState.ticket?.legs?.length > 0
                ? `${combinedState.ticket.legs.length} ${combinedState.ticket.legs.length === 1 ? 'leg' : 'legs'}`
                : '2 legs'}
            </span>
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
                <div className="text-[11px] text-zinc-400 truncate">
                  Every leg &ge; {perLegState.rate}% ({perLegState.targetOdds}x)
                </div>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-[10px] font-mono font-bold text-indigo-300">
              {perLegState.ticket?.legs?.length > 0
                ? `${perLegState.ticket.legs.length} ${perLegState.ticket.legs.length === 1 ? 'leg' : 'legs'}`
                : '4 legs'}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'auto-surest'}
            onClick={() => setActiveMode('auto-surest')}
            className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
              activeMode === 'auto-surest'
                ? 'bg-cyan-500/15 border-cyan-500/60 text-white shadow-lg shadow-cyan-500/10'
                : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-cyan-500/20 border-cyan-500/50 text-cyan-300">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate">Target Odds Only (Auto-Surest)</div>
                <div className="text-[11px] text-zinc-400 line-clamp-1">
                  Enter your target odds — we&apos;ll pick the surest qualifying outcomes automatically.
                </div>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-500/40 text-[10px] font-mono font-bold text-cyan-300">
              {autoSurestState.ticket?.legs?.length > 0
                ? `${autoSurestState.ticket.legs.length} ${autoSurestState.ticket.legs.length === 1 ? 'leg' : 'legs'}`
                : `${autoSurestState.targetOdds}x`}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'correct-score'}
            onClick={() => setActiveMode('correct-score')}
            className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
              activeMode === 'correct-score'
                ? 'bg-amber-500/15 border-amber-500/60 text-white shadow-lg shadow-amber-500/10'
                : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-amber-500/20 border-amber-500/50 text-amber-300">
                <Target className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate">
                  {isBasketball ? 'Projected Final Score' : 'Correct Score Prediction'}
                </div>
                <div className="text-[11px] text-zinc-400 line-clamp-1">
                  {isBasketball
                    ? 'Search any basketball game to view projected final points & totals.'
                    : 'Search any match, club, or league to get the top predicted exact scorelines.'}
                </div>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300">
              {isBasketball ? 'Pts' : 'Score'}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'remix'}
            onClick={() => setActiveMode('remix')}
            className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border text-left transition ${
              activeMode === 'remix'
                ? 'bg-fuchsia-500/15 border-fuchsia-500/60 text-white shadow-lg shadow-fuchsia-500/10'
                : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-300">
                <Upload className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate">Remix</div>
                <div className="text-[11px] text-zinc-400 line-clamp-1">
                  Upload a winning slip image — we&apos;ll extract its odds and rebuild a new slip with max success rate using your selected dates.
                </div>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 rounded-md bg-fuchsia-500/20 border border-fuchsia-500/40 text-[10px] font-mono font-bold text-fuchsia-300">
              {remixState.ticket?.legs?.length > 0
                ? `${remixState.ticket.legs.length} ${remixState.ticket.legs.length === 1 ? 'leg' : 'legs'}`
                : 'Slip'}
            </span>
          </button>
        </div>
      </div>

      <div className={activeMode === 'combined' ? 'block' : 'hidden'}>{renderModeWorkspace('combined')}</div>
      <div className={activeMode === 'per-leg' ? 'block' : 'hidden'}>{renderModeWorkspace('per-leg')}</div>
      <div className={activeMode === 'auto-surest' ? 'block' : 'hidden'}>{renderModeWorkspace('auto-surest')}</div>
      <div className={activeMode === 'remix' ? 'block' : 'hidden'}>{renderModeWorkspace('remix')}</div>
      <div className={activeMode === 'correct-score' ? 'block' : 'hidden'}>
        <CorrectScorePanel
          sport={activeSport}
          counts={displayCounts}
          renderCrest={renderCrest}
          fetchJsonWithRetry={fetchJsonWithRetry}
        />
      </div>
    </div>
  );
}
