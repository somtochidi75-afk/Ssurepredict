import React, { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Activity,
  RefreshCw,
  Zap,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Terminal,
  ExternalLink,
  Filter,
  Database,
  Info,
  Shield,
  Clock,
  MapPin,
  Calendar,
  BarChart3,
  Target,
  Users,
  TrendingUp,
  Flag,
  Layers,
  Radio,
  Gauge,
  Receipt,
  Shuffle,
  Trash2,
  Sparkles,
  Ticket,
  LogIn,
  LogOut,
  Sliders,
  BookmarkPlus,
  ShieldAlert,
  Send,
  FileText,
  Download
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  auth,
  getRedirectResult,
  syncUserProfile,
  checkEmailBlocked,
  subscribeSiteSettings,
  DEFAULT_SITE_SETTINGS,
  type SiteSettingsData,
  type UserProfile,
  saveUserTicket,
  signOut,
  ADMIN_EMAIL,
  isAdminEmail
} from './firebase';
import AuthModal, {
  type AuthModalStep,
  markOtpSessionVerified,
  clearOtpSessionVerified,
  hasOtpSessionVerified,
  isGoogleRedirectPending,
  clearGoogleRedirectPending
} from './components/AuthModal';
import SavedSlipsModal from './components/SavedSlipsModal';
import AdminDashboard from './components/AdminDashboard';
import TermsModal from './components/TermsModal';
import TicketGeneratorSection from './components/TicketGeneratorSection';
import MatchDetailsModal from './components/MatchDetailsModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

interface LeagueInfo {
  id: string;
  name: string;
  country: string;
  sofascorePageUrl: string;
  sofascoreOfficialWidgetUrl: string;
}

interface CompetitionSummary {
  id: string;
  name: string;
  logo: string | null;
  count: number;
}

interface SofascoreCheck {
  leagueId: string;
  leagueName: string;
  officialWidgetUrl: string;
  sofascorePageUrl: string;
  embedAvailable: boolean;
  httpStatus: number | null;
  contentType: string | null;
  xFrameOptions: string | null;
  contentSecurityPolicy: string | null;
  serverHeader: string | null;
  responseSnippet: string | null;
  exactReason: string;
  checkedAt: string;
}

type FixtureScope = 'today' | 'live' | 'tomorrow' | 'upcoming' | 'finished' | 'all';

const SERVER_BUSY_MESSAGE =
  'Server is busy or timed out—please retry with a lower target odds or fewer competitions.';

async function fetchJsonWithRetry<T = any>(
  url: string,
  options?: RequestInit,
  retries = 3,
  delayMs = 800
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);
      const isGatewayTimeout = res.status === 502 || res.status === 503 || res.status === 504;
      if (isGatewayTimeout) {
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
          continue;
        }
        throw new Error(SERVER_BUSY_MESSAGE);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const isJsonResponse = contentType.includes('application/json') || contentType.includes('+json');

      if (!res.ok) {
        if (isJsonResponse) {
          const parsedErr = await res.json().catch(() => null);
          const msg = parsedErr?.error || `Request failed with HTTP ${res.status}`;
          const err = new Error(msg);
          if (res.status >= 400 && res.status < 500) {
            throw Object.assign(err, { noRetry: true });
          }
          throw err;
        }
        throw new Error(
          res.status >= 500
            ? SERVER_BUSY_MESSAGE
            : `Request failed with HTTP ${res.status}`
        );
      }

      if (!isJsonResponse) {
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
          continue;
        }
        throw new Error(SERVER_BUSY_MESSAGE);
      }

      try {
        return (await res.json()) as T;
      } catch {
        throw new Error(SERVER_BUSY_MESSAGE);
      }
    } catch (err: any) {
      lastError = err;
      if (err?.noRetry) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(SERVER_BUSY_MESSAGE);
}

export default function App() {
  const initialIsAdminPath =
    typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/admin');

  const [activeTab, setActiveTab] = useState<
    'live-centre' | 'fixtures' | 'ticket-generator' | 'sofascore-live' | 'predictions' | 'diagnostic' | 'admin'
  >('live-centre');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // User Authentication & Site Customizer state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [attemptedAdminRoute, setAttemptedAdminRoute] = useState<boolean>(initialIsAdminPath);
  const [adminRestrictedNotice, setAdminRestrictedNotice] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSettingsData>(DEFAULT_SITE_SETTINGS);
  const [authInitialTab, setAuthInitialTab] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [authModalStep, setAuthModalStep] = useState<AuthModalStep>('auth');
  const [pendingAuthProfile, setPendingAuthProfile] = useState<UserProfile | null>(null);
  const [authExternalError, setAuthExternalError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSavedSlipsModalOpen, setIsSavedSlipsModalOpen] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);
  const [savingSlipFeedback, setSavingSlipFeedback] = useState<string | null>(null);

  const isAuthModalOpenRef = React.useRef(isAuthModalOpen);
  useEffect(() => {
    isAuthModalOpenRef.current = isAuthModalOpen;
  }, [isAuthModalOpen]);

  const isAdmin = Boolean(currentUser?.email && isAdminEmail(currentUser.email));
  const [fixtureScope, setFixtureScope] = useState<FixtureScope>('today');
  const [featuredLeagues, setFeaturedLeagues] = useState<LeagueInfo[]>([]);
  const [allCompetitions, setAllCompetitions] = useState<CompetitionSummary[]>([]);

  const [matchesData, setMatchesData] = useState<{
    matches: any[];
    total: number;
    counts: {
      all: number;
      live: number;
      today: number;
      tomorrow: number;
      upcoming: number;
      finished: number;
      postponed: number;
    };
    timezone: string;
    lagosToday: string;
    lagosTomorrow: string;
    errors: string[];
    message: string | null;
    lastUpdated: string;
  }>({
    matches: [],
    total: 0,
    counts: { all: 0, live: 0, today: 0, tomorrow: 0, upcoming: 0, finished: 0, postponed: 0 },
    timezone: 'Africa/Lagos',
    lagosToday: '',
    lagosTomorrow: '',
    errors: [],
    message: null,
    lastUpdated: '',
  });
  const [loadingMatches, setLoadingMatches] = useState(false);

  // Filters
  const [dateFilter, setDateFilter] = useState('');
  const [compFilter, setCompFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Sofascore Live Centre state
  const [selectedCompetition, setSelectedCompetition] = useState('eng.1');
  const [standingsData, setStandingsData] = useState<{
    standings: any[];
    source: string;
    lastUpdated: string | null;
  }>({ standings: [], source: '', lastUpdated: null });
  const [sofascoreMatches, setSofascoreMatches] = useState<any[]>([]);
  const [sofascoreCheck, setSofascoreCheck] = useState<SofascoreCheck | null>(null);
  const [checkingWidget, setCheckingWidget] = useState(false);
  const [iframeLoadError, setIframeLoadError] = useState(false);

  // Diagnostic & Sync state
  const [diagnostic, setDiagnostic] = useState<any>({});
  const [testing, setTesting] = useState(false);

  // Autonomous Analysis & Report state
  const [analysisIndex, setAnalysisIndex] = useState<{
    engine: string;
    dataVersion: string;
    lastAnalysisRun: string | null;
    totalAnalyzed: number;
    enrichedFixtures: number;
    items: any[];
  }>({
    engine: 'Autonomous Internal Poisson & Statistical Football Engine',
    dataVersion: '',
    lastAnalysisRun: null,
    totalAnalyzed: 0,
    enrichedFixtures: 0,
    items: [],
  });
  const [analysisScope, setAnalysisScope] = useState<'priority' | 'live' | 'today' | 'tomorrow' | 'upcoming'>('priority');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [fullReport, setFullReport] = useState<any>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Live Match Centre state
  const [liveCentreData, setLiveCentreData] = useState<{
    liveMatches: any[];
    recentlyFinishedMatches: any[];
    upcomingMatches: any[];
    totalLive: number;
    totalRecentlyFinished: number;
    totalUpcoming: number;
    lastUpdated: string | null;
  }>({
    liveMatches: [],
    recentlyFinishedMatches: [],
    upcomingMatches: [],
    totalLive: 0,
    totalRecentlyFinished: 0,
    totalUpcoming: 0,
    lastUpdated: null,
  });
  const [loadingLiveCentre, setLoadingLiveCentre] = useState(false);
  const [liveFocusMatchId, setLiveFocusMatchId] = useState<string | null>(null);
  const [liveFocusReport, setLiveFocusReport] = useState<any>(null);
  const [loadingLiveFocus, setLoadingLiveFocus] = useState(false);
  const [detailsModalMatch, setDetailsModalMatch] = useState<any | null>(null);
  const [detailsModalReport, setDetailsModalReport] = useState<any | null>(null);
  const [loadingDetailsModal, setLoadingDetailsModal] = useState(false);

  // Live Odds & Target Odds Accumulator Builder state
  const [oddsMarketsData, setOddsMarketsData] = useState<{
    matches: any[];
    totalAvailable: number;
    counts: { today: number; tomorrow: number; live: number; all: number };
    competitions: { id: string; name: string; count: number }[];
    providers: string[];
    timezone: string;
    lagosToday: string;
    lastUpdated: string | null;
  }>({
    matches: [],
    totalAvailable: 0,
    counts: { today: 0, tomorrow: 0, live: 0, all: 0 },
    competitions: [],
    providers: [],
    timezone: 'Africa/Lagos',
    lagosToday: '',
    lastUpdated: null,
  });
  const [loadingOddsMarkets, setLoadingOddsMarkets] = useState(false);
  const [oddsScope, setOddsScope] = useState<'today' | 'tomorrow' | 'all'>('today');
  const [oddsCompFilter, setOddsCompFilter] = useState<string>('ALL');
  const [targetOddsInput, setTargetOddsInput] = useState<string>('3.00');
  const [riskMode, setRiskMode] = useState<'safe' | 'balanced'>('safe');
  const [reduceRiskMoreSafeLegs, setReduceRiskMoreSafeLegs] = useState<boolean>(true);
  const [maxLegsInput, setMaxLegsInput] = useState<string>('auto');
  const [stakeInput, setStakeInput] = useState<string>('1000');
  const [betSlip, setBetSlip] = useState<any | null>(null);
  const [buildingSlip, setBuildingSlip] = useState(false);
  const [swappingMatchId, setSwappingMatchId] = useState<string | null>(null);
  const [slipError, setSlipError] = useState<string | null>(null);

  const fetchMetadata = useCallback(async () => {
    try {
      const [lRes, diagRes] = await Promise.all([
        fetchJsonWithRetry('/api/leagues'),
        fetchJsonWithRetry('/api/diagnostic'),
      ]);
      setFeaturedLeagues(Array.isArray(lRes?.featured) ? lRes.featured : []);
      setAllCompetitions(Array.isArray(lRes?.allCompetitions) ? lRes.allCompetitions : []);
      setDiagnostic(diagRes || {});
      setConnectionError(null);
    } catch (err: any) {
      console.warn('Metadata fetch delayed/unavailable:', err?.message || err);
      setConnectionError(err?.message || 'Unable to reach backend data engine. Retrying automatically...');
    }
  }, []);

  const fetchFilteredMatches = useCallback(async () => {
    setLoadingMatches(true);
    try {
      const params = new URLSearchParams();
      if (dateFilter) {
        params.set('date', dateFilter);
      } else {
        params.set('scope', fixtureScope);
      }
      if (compFilter !== 'ALL') params.set('competition', compFilter);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);

      const data = await fetchJsonWithRetry(`/api/matches?${params.toString()}`);
      setMatchesData(data);
      setConnectionError(null);
    } catch (err: any) {
      console.warn('Matches fetch delayed/unavailable:', err?.message || err);
      setConnectionError(err?.message || 'Unable to load match fixtures right now.');
    } finally {
      setLoadingMatches(false);
    }
  }, [fixtureScope, dateFilter, compFilter, statusFilter]);

  const loadFullMatchReport = useCallback(async (matchId: string, switchTab = false) => {
    setSelectedMatchId(matchId);
    if (switchTab) setActiveTab('predictions');
    setLoadingReport(true);
    setReportError(null);
    try {
      const data = await fetchJsonWithRetry(`/api/analysis/${encodeURIComponent(matchId)}`);
      setFullReport(data);
      setConnectionError(null);
    } catch (err: any) {
      setReportError(err?.message || 'Failed to load autonomous match report.');
    } finally {
      setLoadingReport(false);
    }
  }, []);

  const fetchAnalysisIndex = useCallback(async () => {
    try {
      const data = await fetchJsonWithRetry(`/api/analysis?scope=${encodeURIComponent(analysisScope)}&limit=80`);
      setAnalysisIndex(data);
      setConnectionError(null);
      if (Array.isArray(data?.items) && data.items.length > 0) {
        setSelectedMatchId((prev) => {
          if (prev && data.items.some((it: any) => it.matchId === prev)) {
            return prev;
          }
          return data.items[0].matchId;
        });
      }
    } catch (err: any) {
      console.warn('Autonomous analysis index fetch delayed/unavailable:', err?.message || err);
    }
  }, [analysisScope]);

  const fetchCompetitionDetails = useCallback(async (leagueId: string) => {
    setCheckingWidget(true);
    setIframeLoadError(false);
    try {
      const [sofaRes, standRes, compMatchRes] = await Promise.all([
        fetchJsonWithRetry(`/api/sofascore/check?league=${encodeURIComponent(leagueId)}`),
        fetchJsonWithRetry(`/api/standings/${encodeURIComponent(leagueId)}`),
        fetchJsonWithRetry(`/api/matches?competition=${encodeURIComponent(leagueId)}`),
      ]);
      setSofascoreCheck(sofaRes);
      setStandingsData(standRes);
      setSofascoreMatches(Array.isArray(compMatchRes?.matches) ? compMatchRes.matches : []);
      setConnectionError(null);
    } catch (err: any) {
      console.warn('Competition details fetch delayed/unavailable:', err?.message || err);
    } finally {
      setCheckingWidget(false);
    }
  }, []);

  const fetchLiveCentre = useCallback(async () => {
    setLoadingLiveCentre(true);
    try {
      const data = await fetchJsonWithRetry('/api/live-centre');
      setLiveCentreData({
        liveMatches: Array.isArray(data?.liveMatches) ? data.liveMatches : [],
        recentlyFinishedMatches: Array.isArray(data?.recentlyFinishedMatches) ? data.recentlyFinishedMatches : [],
        upcomingMatches: Array.isArray(data?.upcomingMatches) ? data.upcomingMatches : [],
        totalLive: Number(data?.totalLive || 0),
        totalRecentlyFinished: Number(data?.totalRecentlyFinished || 0),
        totalUpcoming: Number(data?.totalUpcoming || 0),
        lastUpdated: data?.lastUpdated || null,
      });
      setConnectionError(null);

      const liveList = Array.isArray(data?.liveMatches) ? data.liveMatches : [];
      const upcomingList = Array.isArray(data?.upcomingMatches) ? data.upcomingMatches : [];
      const fallbackFirst = liveList[0]?.id || upcomingList[0]?.id || null;

      setLiveFocusMatchId((prev) => {
        if (prev && (liveList.some((m: any) => m.id === prev) || upcomingList.some((m: any) => m.id === prev))) {
          return prev;
        }
        return fallbackFirst;
      });
    } catch (err: any) {
      console.warn('Live Match Centre fetch delayed/unavailable:', err?.message || err);
      setConnectionError(err?.message || 'Unable to connect to Live Match Centre.');
    } finally {
      setLoadingLiveCentre(false);
    }
  }, []);

  const loadLiveFocusMatch = useCallback(async (matchId: string) => {
    setLiveFocusMatchId(matchId);
    setActiveTab('live-centre');
    setLoadingLiveFocus(true);
    try {
      const data = await fetchJsonWithRetry(`/api/analysis/${encodeURIComponent(matchId)}`);
      setLiveFocusReport(data);
    } catch (err: any) {
      console.warn('Focused live match report fetch failed:', err?.message || err);
    } finally {
      setLoadingLiveFocus(false);
    }
  }, []);

  const openMatchDetailsModal = useCallback(async (matchObj: any) => {
    if (!matchObj?.id) return;
    setDetailsModalMatch(matchObj);
    setLiveFocusMatchId(matchObj.id);
    if (matchObj.report) {
      setDetailsModalReport(matchObj.report);
      setLiveFocusReport(matchObj.report);
      setLoadingDetailsModal(false);
      return;
    }
    setDetailsModalReport(null);
    setLoadingDetailsModal(true);
    setLoadingLiveFocus(true);
    try {
      const data = await fetchJsonWithRetry(`/api/analysis/${encodeURIComponent(matchObj.id)}`);
      setDetailsModalReport(data);
      setLiveFocusReport(data);
    } catch (err: any) {
      console.warn('Match details modal report fetch failed:', err?.message || err);
    } finally {
      setLoadingDetailsModal(false);
      setLoadingLiveFocus(false);
    }
  }, []);

  const fetchOddsMarkets = useCallback(async () => {
    setLoadingOddsMarkets(true);
    try {
      const params = new URLSearchParams();
      params.set('scope', oddsScope);
      if (oddsCompFilter !== 'ALL') params.set('competition', oddsCompFilter);
      const data = await fetchJsonWithRetry(`/api/odds/markets?${params.toString()}`);
      setOddsMarketsData({
        matches: Array.isArray(data?.matches) ? data.matches : [],
        totalAvailable: Number(data?.totalAvailable || 0),
        counts: data?.counts || { today: 0, tomorrow: 0, live: 0, all: 0 },
        competitions: Array.isArray(data?.competitions) ? data.competitions : [],
        providers: Array.isArray(data?.providers) ? data.providers : [],
        timezone: data?.timezone || 'Africa/Lagos',
        lagosToday: data?.lagosToday || '',
        lastUpdated: data?.lastUpdated || null,
      });
    } catch (err: any) {
      console.warn('Odds markets fetch delayed/unavailable:', err?.message || err);
    } finally {
      setLoadingOddsMarkets(false);
    }
  }, [oddsScope, oddsCompFilter]);

  const recalculateSlip = useCallback(
    (legs: any[], baseNote: string | null = null) => {
      const targetNum = Math.max(1.05, Number(targetOddsInput) || 2.0);
      if (!legs || legs.length === 0) {
        return {
          targetOdds: Math.round(targetNum * 100) / 100,
          totalOdds: 1,
          combinedProbability: 0,
          averageLegProbability: 0,
          riskMode,
          riskBadge: riskMode === 'safe' ? 'LOW RISK' : 'MODERATE RISK',
          scheduleScope: oddsScope,
          reduceRiskMoreSafeLegs,
          legCount: 0,
          targetAchieved: false,
          availablePoolMatches: oddsMarketsData.totalAvailable,
          qualifyingPoolMatches: oddsMarketsData.totalAvailable,
          note: baseNote,
          legs: [],
          generatedAt: new Date().toISOString(),
        };
      }
      const totalOddsRaw = legs.reduce((acc, l) => acc * (Number(l.decimalOdds) || 1), 1);
      const totalOdds = Math.round(totalOddsRaw * 100) / 100;
      const probProduct = legs.reduce((acc, l) => acc * ((Number(l.estimatedProb) || 50) / 100), 1);
      const combinedProbability = Math.round(probProduct * 1000) / 10;
      const averageLegProbability =
        Math.round((legs.reduce((acc, l) => acc + (Number(l.estimatedProb) || 50), 0) / legs.length) * 10) / 10;
      const riskBadge =
        averageLegProbability >= 72 && combinedProbability >= 30
          ? 'LOW RISK'
          : averageLegProbability >= 70 || (averageLegProbability >= 55 && combinedProbability >= 12)
            ? 'MODERATE RISK'
            : 'HIGH RISK';
      const targetAchieved = Math.abs(totalOdds - targetNum) / targetNum <= 0.18;
      return {
        targetOdds: Math.round(targetNum * 100) / 100,
        totalOdds,
        combinedProbability,
        averageLegProbability,
        riskMode,
        riskBadge,
        scheduleScope: oddsScope,
        reduceRiskMoreSafeLegs,
        legCount: legs.length,
        targetAchieved,
        availablePoolMatches: oddsMarketsData.totalAvailable,
        qualifyingPoolMatches: oddsMarketsData.totalAvailable,
        note: baseNote,
        legs,
        generatedAt: new Date().toISOString(),
      };
    },
    [targetOddsInput, riskMode, oddsScope, reduceRiskMoreSafeLegs, oddsMarketsData.totalAvailable]
  );

  const handleGenerateSlip = useCallback(async () => {
    setBuildingSlip(true);
    setSlipError(null);
    try {
      const targetNum = Math.max(1.05, Number(targetOddsInput) || 2.0);
      const payload = {
        targetOdds: targetNum,
        scheduleScope: oddsScope,
        competition: oddsCompFilter,
        riskMode,
        reduceRiskMoreSafeLegs,
        maxLegs: maxLegsInput === 'auto' ? null : Number(maxLegsInput),
      };
      const result = await fetchJsonWithRetry('/api/odds/build-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setBetSlip(result);
    } catch (err: any) {
      setSlipError(err?.message || 'Unable to generate accumulator slip right now.');
    } finally {
      setBuildingSlip(false);
    }
  }, [targetOddsInput, oddsScope, oddsCompFilter, riskMode, reduceRiskMoreSafeLegs, maxLegsInput]);

  const handleSwapLeg = useCallback(
    async (legToSwap: any) => {
      if (!betSlip) return;
      setSwappingMatchId(legToSwap.matchId);
      setSlipError(null);
      try {
        const otherMatchIds = (betSlip.legs || [])
          .filter((l: any) => l.matchId !== legToSwap.matchId)
          .map((l: any) => l.matchId);
        const res = await fetchJsonWithRetry('/api/odds/swap-leg', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            matchId: legToSwap.matchId,
            currentSelectionId: legToSwap.selectionId,
            scheduleScope: oddsScope,
            competition: oddsCompFilter,
            riskMode,
            excludedMatchIds: otherMatchIds,
            excludedSelectionIds: [legToSwap.selectionId],
          }),
        });
        if (res?.leg) {
          setBetSlip((prev: any) => {
            if (!prev) return prev;
            const currentLegs = Array.isArray(prev.legs) ? prev.legs : [];
            const alreadyPresent = currentLegs.some(
              (l: any) =>
                l.selectionId !== legToSwap.selectionId &&
                (l.selectionId === res.leg.selectionId || l.matchId === res.leg.matchId)
            );
            if (alreadyPresent) return prev;
            const updatedLegs = currentLegs.map((l: any) =>
              l.selectionId === legToSwap.selectionId ? res.leg : l
            );
            return recalculateSlip(updatedLegs);
          });
        }
      } catch (err: any) {
        setSlipError(err?.message || 'No alternative selection available to swap this leg.');
      } finally {
        setSwappingMatchId(null);
      }
    },
    [betSlip, oddsScope, oddsCompFilter, riskMode, recalculateSlip]
  );

  const handleRemoveLeg = useCallback(
    (selectionId: string) => {
      if (!betSlip) return;
      const nextLegs = (betSlip.legs || []).filter((l: any) => l.selectionId !== selectionId);
      setBetSlip(recalculateSlip(nextLegs));
    },
    [betSlip, recalculateSlip]
  );

  const handleAddSelectionToSlip = useCallback(
    (match: any, sel: any, switchToBuilder = false) => {
      const newLeg = {
        selectionId: sel.id,
        matchId: match.id,
        competitionId: match.competitionId,
        competition: match.competition,
        date: match.date,
        kickoff: match.kickoff,
        timezone: match.timezone,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeLogo: match.homeLogo,
        awayLogo: match.awayLogo,
        status: match.status,
        minute: match.minute,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        market: sel.market,
        marketLabel: sel.marketLabel,
        selectionLabel: sel.selectionLabel,
        shortPick: sel.shortPick,
        americanOdds: sel.americanOdds,
        decimalOdds: sel.decimalOdds,
        impliedProb: sel.impliedProb,
        modelProb: sel.modelProb,
        estimatedProb: sel.estimatedProb,
        provider: sel.provider,
        isLiveOdds: sel.isLiveOdds,
      };
      const existingLegs: any[] = betSlip?.legs ? [...betSlip.legs] : [];
      const existingIdx = existingLegs.findIndex((l) => l.matchId === match.id);
      if (existingIdx >= 0) {
        existingLegs[existingIdx] = newLeg;
      } else {
        existingLegs.push(newLeg);
      }
      setBetSlip(recalculateSlip(existingLegs));
      setSlipError(null);
      if (switchToBuilder) setActiveTab('ticket-generator');
    },
    [betSlip, recalculateSlip]
  );

  const handleSaveSlipToAccount = useCallback(async () => {
    if (!currentUser) {
      setAuthInitialTab('signin');
      setIsAuthModalOpen(true);
      return;
    }
    if (!betSlip || !betSlip.legs || betSlip.legs.length === 0) return;
    try {
      await saveUserTicket(
        {
          ticketId: `SLIP-${Date.now().toString(36).toUpperCase()}`,
          targetOdds: betSlip.targetOdds,
          actualCombinedOdds: betSlip.totalOdds,
          targetSuccessRate: betSlip.riskMode === 'safe' ? 70 : 50,
          estimatedTicketSuccessPct: betSlip.combinedProbability,
          averageLegSuccessPct: betSlip.averageLegProbability,
          scheduleScope: oddsScope,
          legCount: betSlip.legCount,
          legs: betSlip.legs,
        },
        currentUser.uid
      );
      setSavingSlipFeedback('Accumulator slip saved to your account!');
      setTimeout(() => setSavingSlipFeedback(null), 3500);
    } catch (err: any) {
      console.error('Save slip error:', err);
      setSavingSlipFeedback('Failed to save slip.');
      setTimeout(() => setSavingSlipFeedback(null), 3500);
    }
  }, [currentUser, betSlip, oddsScope]);

  // Sync & strictly guard /admin URL route
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.toLowerCase().startsWith('/admin')) {
        if (isAdmin) {
          setActiveTab('admin');
          setAdminRestrictedNotice(null);
        } else {
          window.history.replaceState(null, '', '/');
          setActiveTab('live-centre');
          setAdminRestrictedNotice('Access denied: The Admin section is strictly restricted to the authorized administrator.');
        }
      } else if (activeTab === 'admin') {
        setActiveTab('live-centre');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeTab, isAdmin]);

  useEffect(() => {
    if (!authInitialized) return;
    if (attemptedAdminRoute) {
      if (isAdmin) {
        setActiveTab('admin');
        setAdminRestrictedNotice(null);
      } else {
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', '/');
        }
        setActiveTab('live-centre');
        setAdminRestrictedNotice('Access denied: The Admin section is strictly restricted to the authorized administrator.');
      }
      setAttemptedAdminRoute(false);
    }
  }, [authInitialized, isAdmin, attemptedAdminRoute]);

  useEffect(() => {
    if (typeof window === 'undefined' || !authInitialized || attemptedAdminRoute) return;
    const isAdminPath = window.location.pathname.toLowerCase().startsWith('/admin');
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('live-centre');
      if (isAdminPath) {
        window.history.replaceState(null, '', '/');
      }
      setAdminRestrictedNotice('Access denied: The Admin section is strictly restricted to the authorized administrator.');
      return;
    }
    if (activeTab === 'admin' && isAdmin && !isAdminPath) {
      window.history.pushState(null, '', '/admin');
    } else if (activeTab !== 'admin' && isAdminPath) {
      window.history.replaceState(null, '', '/');
    }
  }, [activeTab, isAdmin, authInitialized, attemptedAdminRoute]);

  const redirectCheckPromiseRef = React.useRef<Promise<void> | null>(null);

  // Handle Google signInWithRedirect return on app load before finalizing auth state
  useEffect(() => {
    const wasRedirectPending = isGoogleRedirectPending();
    const isInPreviewIframe = typeof window !== 'undefined' && window.self !== window.top;

    const runRedirectCheck = (async () => {
      try {
        const result = await getRedirectResult(auth);
        clearGoogleRedirectPending();
        if (result?.user) {
          const user = result.user;
          const cleanEmail = (user.email || '').trim().toLowerCase();
          const blockStatus = await checkEmailBlocked(cleanEmail);
          if (blockStatus.blocked) {
            clearOtpSessionVerified(user.uid);
            await signOut(auth);
            setCurrentUser(null);
            setUserProfile(null);
            setAuthExternalError(`Account blocked: ${blockStatus.reason || 'Access denied by administrator.'}`);
            setAuthInitialTab('signin');
            setAuthModalStep('auth');
            isAuthModalOpenRef.current = true;
            setIsAuthModalOpen(true);
            return;
          }

          clearOtpSessionVerified(user.uid);
          const profile = await syncUserProfile(user);
          if (profile.status === 'blocked' || profile.status === 'deactivated') {
            clearOtpSessionVerified(user.uid);
            await signOut(auth);
            setCurrentUser(null);
            setUserProfile(null);
            setAuthExternalError(
              profile.status === 'blocked'
                ? 'This account has been blocked by an administrator.'
                : 'This account has been deactivated by an administrator.'
            );
            setAuthInitialTab('signin');
            setAuthModalStep('auth');
            isAuthModalOpenRef.current = true;
            setIsAuthModalOpen(true);
            return;
          }

          setCurrentUser(null);
          setUserProfile(null);
          setPendingAuthProfile(profile);
          setAuthExternalError(null);
          setAuthModalStep(profile.hasLocalPassword !== true ? 'create-password' : 'otp');
          isAuthModalOpenRef.current = true;
          setIsAuthModalOpen(true);
        } else if (wasRedirectPending && !auth.currentUser) {
          setAuthExternalError(
            isInPreviewIframe
              ? 'Google sign-in redirect was blocked by this preview iframe or third-party browser storage. Open the app in a full browser tab, or sign in / sign up directly with Gmail & Password.'
              : 'Google sign-in redirect did not return an active session. Please try again or use Gmail & Password below.'
          );
          setAuthInitialTab('signin');
          setAuthModalStep('auth');
          isAuthModalOpenRef.current = true;
          setIsAuthModalOpen(true);
        }
      } catch (err: any) {
        clearGoogleRedirectPending();
        const code = err?.code || '';
        console.warn('Google redirect result notice:', code || err?.message);
        setAuthExternalError(
          isInPreviewIframe ||
            code === 'auth/unauthorized-domain' ||
            code === 'auth/operation-not-supported-in-this-environment' ||
            code === 'auth/web-storage-unsupported'
            ? 'This preview iframe blocked third-party Google sign-in. Open the app in a full browser tab, or sign in / sign up directly with Gmail & Password.'
            : err?.message || 'Google sign-in redirect failed. Please use Gmail & Password below.'
        );
        setAuthInitialTab('signin');
        setAuthModalStep('auth');
        isAuthModalOpenRef.current = true;
        setIsAuthModalOpen(true);
      }
    })();

    redirectCheckPromiseRef.current = runRedirectCheck;
  }, []);

  // Firebase Auth Observer with mandatory local password & OTP gate
  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      try {
        if (redirectCheckPromiseRef.current) {
          await redirectCheckPromiseRef.current;
        }
        if (!user) {
          setCurrentUser(null);
          setUserProfile(null);
          return;
        }

        const cleanEmail = (user.email || '').trim().toLowerCase();
        const blockStatus = await checkEmailBlocked(cleanEmail);
        if (blockStatus.blocked) {
          clearOtpSessionVerified(user.uid);
          await signOut(auth);
          setCurrentUser(null);
          setUserProfile(null);
          setAuthExternalError(`Account blocked: ${blockStatus.reason || 'Access denied by administrator.'}`);
          setAuthInitialTab('signin');
          setAuthModalStep('auth');
          setIsAuthModalOpen(true);
          return;
        }

        const profile = await syncUserProfile(user);
        if (profile.status === 'blocked' || profile.status === 'deactivated') {
          clearOtpSessionVerified(user.uid);
          await signOut(auth);
          setCurrentUser(null);
          setUserProfile(null);
          setAuthExternalError(
            profile.status === 'blocked'
              ? 'This account has been blocked by an administrator.'
              : 'This account has been deactivated by an administrator.'
          );
          setAuthInitialTab('signin');
          setAuthModalStep('auth');
          setIsAuthModalOpen(true);
          return;
        }

        if (isAuthModalOpenRef.current && !hasOtpSessionVerified(user.uid)) {
          // Auth modal is actively stepping through password setup / OTP verification
          setCurrentUser(null);
          setUserProfile(null);
          return;
        }

        const userIsAdmin = isAdminEmail(cleanEmail);
        if (!userIsAdmin) {
          if (profile.hasLocalPassword !== true) {
            setCurrentUser(null);
            setUserProfile(null);
            setPendingAuthProfile(profile);
            setAuthModalStep('create-password');
            setIsAuthModalOpen(true);
            return;
          }
          if (profile.otpVerified !== true || profile.status !== 'active') {
            setCurrentUser(null);
            setUserProfile(null);
            setPendingAuthProfile(profile);
            setAuthModalStep('otp');
            setIsAuthModalOpen(true);
            return;
          }
        } else {
          markOtpSessionVerified(user.uid);
        }

        setCurrentUser(user);
        setUserProfile(profile);
      } catch (e) {
        console.warn('User profile sync notice:', e);
      } finally {
        setAuthInitialized(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // Firebase Live Site Settings Listener
  useEffect(() => {
    const unsubscribe = subscribeSiteSettings((newSettings) => {
      setSiteSettings(newSettings);
    });
    return () => unsubscribe();
  }, []);

  // Apply Live Customizer Theme CSS Variables
  useEffect(() => {
    const root = document.documentElement;
    const t = siteSettings?.theme;
    if (t) {
      root.style.setProperty('--color-primary', t.primaryColor || '#10b981');
      root.style.setProperty('--color-accent', t.accentColor || '#06b6d4');
      root.style.setProperty('--color-bg', t.backgroundColor || '#09090b');
      root.style.setProperty('--color-card', t.cardColor || '#18181b');
      root.style.setProperty('--color-header', t.headerBg || '#09090b');
      root.style.setProperty('--color-footer', t.footerBg || '#09090b');
      root.style.setProperty('--color-text', t.textColor || '#f4f4f5');
    }
  }, [siteSettings?.theme]);

  useEffect(() => {
    fetchMetadata();
  }, [fetchMetadata]);

  useEffect(() => {
    fetchFilteredMatches();
  }, [fetchFilteredMatches]);

  useEffect(() => {
    fetchOddsMarkets();
  }, [fetchOddsMarkets]);

  useEffect(() => {
    fetchLiveCentre();
  }, [fetchLiveCentre]);

  useEffect(() => {
    fetchAnalysisIndex();
  }, [fetchAnalysisIndex]);

  useEffect(() => {
    if (selectedMatchId && (!fullReport || fullReport.matchId !== selectedMatchId)) {
      loadFullMatchReport(selectedMatchId, false);
    }
  }, [selectedMatchId, fullReport, loadFullMatchReport]);

  useEffect(() => {
    if (!liveFocusMatchId) return;
    const inlineLive = liveCentreData.liveMatches.find((m) => m.id === liveFocusMatchId);
    if (inlineLive?.report) {
      setLiveFocusReport(inlineLive.report);
      return;
    }
    let cancelled = false;
    setLoadingLiveFocus(true);
    fetchJsonWithRetry(`/api/analysis/${encodeURIComponent(liveFocusMatchId)}`)
      .then((d) => {
        if (!cancelled && d?.matchId) setLiveFocusReport(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingLiveFocus(false);
      });
    return () => {
      cancelled = true;
    };
  }, [liveFocusMatchId, liveCentreData.liveMatches]);

  useEffect(() => {
    fetchCompetitionDetails(selectedCompetition);
  }, [selectedCompetition, fetchCompetitionDetails]);

  // Periodic live refresh every 30 seconds (updates live centre, fixtures, odds & active report automatically)
  useEffect(() => {
    const timer = setInterval(() => {
      fetchFilteredMatches();
      fetchMetadata();
      fetchLiveCentre();
      fetchAnalysisIndex();
      fetchOddsMarkets();
      if (selectedMatchId && activeTab === 'predictions') {
        loadFullMatchReport(selectedMatchId, false);
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [fetchFilteredMatches, fetchMetadata, fetchLiveCentre, fetchAnalysisIndex, fetchOddsMarkets, selectedMatchId, activeTab, loadFullMatchReport]);

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      await fetchJsonWithRetry('/api/test-connection', { method: 'POST' }, 2, 1000);
      await Promise.all([
        fetchMetadata(),
        fetchFilteredMatches(),
        fetchLiveCentre(),
        fetchAnalysisIndex(),
        fetchOddsMarkets(),
        fetchCompetitionDetails(selectedCompetition),
      ]);
      if (selectedMatchId) {
        await loadFullMatchReport(selectedMatchId, false);
      }
      setConnectionError(null);
    } catch (err: any) {
      console.warn('Test connection failed:', err?.message || err);
      setConnectionError(err?.message || 'Backend refresh failed. Please try again.');
    } finally {
      setTesting(false);
    }
  };

  const currentLeague = featuredLeagues.find((l) => l.id === selectedCompetition) || {
    id: 'eng.1',
    name: 'English Premier League',
    country: 'England',
    sofascorePageUrl: 'https://www.sofascore.com/tournament/football/england/premier-league/17',
    sofascoreOfficialWidgetUrl: '',
  };

  const diagnosticEntries = diagnostic.sourceDiagnostics ? Object.entries(diagnostic.sourceDiagnostics) : [];

  const renderCrest = (logoUrl: string | null, teamName: string, sizeClass = 'w-7 h-7') => {
    if (logoUrl) {
      return (
        <img
          src={logoUrl}
          alt={teamName}
          className={`${sizeClass} object-contain shrink-0`}
          loading="lazy"
        />
      );
    }
    return <Shield className="w-6 h-6 text-zinc-500 shrink-0" />;
  };

  const statusBadgeClass = (status: string) => {
    switch (status) {
      case 'LIVE':
        return 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 animate-pulse';
      case 'UPCOMING':
        return 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30';
      case 'FINISHED':
        return 'bg-zinc-800 text-zinc-300 border border-zinc-700';
      case 'POSTPONED':
        return 'bg-amber-500/20 text-amber-400 border border-amber-500/30';
      case 'CANCELLED':
        return 'bg-rose-500/20 text-rose-400 border border-rose-500/30';
      case 'SUSPENDED':
        return 'bg-orange-500/20 text-orange-400 border border-orange-500/30';
      default:
        return 'bg-zinc-800 text-zinc-300';
    }
  };

  const confidenceBadgeClass = (level: string) => {
    switch (level) {
      case 'HIGH':
        return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
      case 'MODERATE':
        return 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30';
      case 'LIMITED':
        return 'bg-amber-500/20 text-amber-300 border border-amber-500/30';
      default:
        return 'bg-zinc-800 text-zinc-400 border border-zinc-700';
    }
  };

  return (
    <div
      style={{
        backgroundColor: siteSettings.theme.backgroundColor || '#09090b',
        color: siteSettings.theme.textColor || '#f4f4f5',
      }}
      className="min-h-screen flex flex-col font-sans selection:bg-emerald-500 selection:text-zinc-950"
    >
      {/* Top Announcement Banner (Configurable in Admin Dashboard) */}
      {siteSettings.header.showAnnouncement && (
        <div
          style={{
            backgroundColor: `${siteSettings.theme.primaryColor}15`,
            borderColor: `${siteSettings.theme.primaryColor}30`,
            color: siteSettings.theme.primaryColor,
          }}
          className="border-b px-4 py-2 text-center text-xs font-semibold flex items-center justify-center gap-2 tracking-wide"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-current animate-ping" />
          <span>{siteSettings.header.announcementText}</span>
        </div>
      )}

      {/* Top Header */}
      <header
        style={{ backgroundColor: siteSettings.theme.headerBg || '#09090b' }}
        className="backdrop-blur-md border-b border-zinc-800 sticky top-0 z-40 px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4"
      >
        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 flex-1">
          <div
            style={{
              background: `linear-gradient(135deg, ${siteSettings.theme.primaryColor}, ${siteSettings.theme.accentColor})`,
            }}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0"
          >
            <Trophy className="w-5 h-5 sm:w-6 sm:h-6 text-zinc-950 font-extrabold" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-bold tracking-tight text-white flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="truncate">{siteSettings.header.brandName}</span>
              <span className="hidden sm:inline-block text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full font-semibold uppercase tracking-wider shrink-0">
                Africa/Lagos (WAT)
              </span>
            </h1>
            <p className="hidden sm:block text-xs text-zinc-400 truncate">
              Live scores, today&apos;s &amp; upcoming fixtures across all global competitions, standings, and AI analysis.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
          {matchesData.counts.live > 0 && (
            <button
              onClick={() => setActiveTab('live-centre')}
              className="hidden lg:flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 px-3 py-1.5 rounded-xl text-xs font-bold hover:bg-emerald-500/25 transition"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{matchesData.counts.live} LIVE NOW</span>
            </button>
          )}

          <PWAInstallButton />

          <button
            onClick={handleTestConnection}
            disabled={testing}
            className="hidden sm:flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-bold px-4 py-2 rounded-xl text-xs transition shadow-md shadow-emerald-600/20"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>{testing ? 'Refreshing...' : 'REFRESH'}</span>
          </button>

          {/* Authentication & Admin Header Controls */}
          {currentUser ? (
            <div className="flex items-center gap-2">
              {/* Saved Slips Button */}
              <button
                type="button"
                onClick={() => setIsSavedSlipsModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 transition"
                title="View your saved slips"
              >
                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden md:inline">Saved Slips</span>
              </button>

              {/* Admin Dashboard Button (Strictly shown only for somtochidi75@gmail.com) */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold transition border ${
                    activeTab === 'admin'
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400 shadow-md shadow-emerald-500/20'
                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                  }`}
                  title="Open Admin Dashboard & Live Site Customizer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Admin Dashboard</span>
                </button>
              )}

              {/* User Profile Info */}
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
                <div className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-extrabold text-[10px]">
                  {(userProfile?.displayName || currentUser.email || 'U')[0].toUpperCase()}
                </div>
                <span className="font-semibold text-white max-w-[110px] truncate">
                  {userProfile?.displayName || currentUser.email?.split('@')[0]}
                </span>
                {isAdmin && (
                  <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                    Admin
                  </span>
                )}
              </div>

              {/* Sign Out */}
              <button
                type="button"
                onClick={() => {
                  clearOtpSessionVerified(currentUser?.uid);
                  if (activeTab === 'admin') {
                    setActiveTab('live-centre');
                  }
                  signOut(auth);
                }}
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 border border-transparent hover:border-zinc-800 transition"
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsSavedSlipsModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 transition"
                title="View tickets saved on this phone"
              >
                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden md:inline">Saved Slips</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthExternalError(null);
                  setAuthModalStep('auth');
                  setAuthInitialTab('signin');
                  setIsAuthModalOpen(true);
                }}
                className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white font-extrabold px-4 py-2 rounded-xl text-xs transition shadow-sm"
              >
                <LogIn className="w-3.5 h-3.5 text-emerald-400" />
                <span>Sign In</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex flex-col md:flex-row">
        {/* Sidebar */}
        <aside className="w-full md:w-64 bg-zinc-950/50 border-r border-zinc-800 p-4 space-y-1 shrink-0 overflow-y-auto">
          <div className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase px-3 mb-2">
            Platform Navigation
          </div>

          {[
            { id: 'live-centre', label: siteSettings.header.navLabels.liveCentre || 'Live Match Centre', icon: Radio, count: liveCentreData.totalLive || matchesData.counts.live },
            { id: 'fixtures', label: siteSettings.header.navLabels.fixtures || 'Fixtures & Live Scores', icon: Database, count: matchesData.counts.all },
            { id: 'ticket-generator', label: siteSettings.header.navLabels.ticketGenerator || 'Odds & Game Ticket Generator', icon: Ticket, count: oddsMarketsData.counts.today || undefined },
            { id: 'sofascore-live', label: siteSettings.header.navLabels.sofascore || 'Match Centre', icon: Activity },
            { id: 'predictions', label: siteSettings.header.navLabels.predictions || 'Autonomous Match Reports', icon: Zap, count: analysisIndex.totalAnalyzed || undefined },
            { id: 'diagnostic', label: siteSettings.header.navLabels.diagnostic || 'Source Diagnostic Panel', icon: Terminal },
            ...(isAdmin ? [{ id: 'admin', label: 'Admin Dashboard', icon: Sliders, count: undefined }] : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'
                }`}
              >
                <div className="flex items-center space-x-3 min-w-0 flex-1">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-zinc-500'}`} />
                  <span className="truncate">{tab.label}</span>
                </div>
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="bg-emerald-500 text-zinc-950 font-bold text-[10px] px-2 py-0.5 rounded-full shrink-0">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}


          <div className="pt-6 px-3 space-y-2 border-t border-zinc-800/60 mt-4">
            <div className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
              Africa/Lagos Summary
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Live Matches</span>
              <span className="font-mono text-emerald-400 font-bold">{matchesData.counts.live}</span>
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Today ({matchesData.lagosToday || '...'})</span>
              <span className="font-mono text-white font-bold">{matchesData.counts.today}</span>
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Tomorrow ({matchesData.lagosTomorrow || '...'})</span>
              <span className="font-mono text-cyan-400 font-bold">{matchesData.counts.tomorrow}</span>
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Upcoming Total</span>
              <span className="font-mono text-cyan-300 font-bold">{matchesData.counts.upcoming}</span>
            </div>
            <div className="flex justify-between text-xs text-zinc-400">
              <span>Finished Results</span>
              <span className="font-mono text-zinc-300 font-bold">{matchesData.counts.finished}</span>
            </div>
          </div>
        </aside>

        {/* Content Area */}
        <main
          style={{ backgroundColor: siteSettings.theme.backgroundColor || '#09090b' }}
          className="flex-1 p-6 md:p-8 overflow-y-auto space-y-6"
        >
          {/* Dynamic Hero Banner (Customizable in Admin Dashboard) */}
          {siteSettings.landingSections.showHeroBanner && activeTab !== 'admin' && (
            <div
              style={{
                backgroundImage: siteSettings.hero.bgImageUrl ? `url(${siteSettings.hero.bgImageUrl})` : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
              className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-gradient-to-r from-zinc-950 via-zinc-900/90 to-zinc-950 p-6 md:p-8 shadow-2xl space-y-4"
            >
              <div className="space-y-2 max-w-2xl">
                <span
                  style={{
                    backgroundColor: `${siteSettings.theme.primaryColor}20`,
                    borderColor: `${siteSettings.theme.primaryColor}40`,
                    color: siteSettings.theme.primaryColor,
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{siteSettings.hero.badgeText}</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight">
                  {siteSettings.hero.headline}
                </h2>
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  {siteSettings.hero.subheadline}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab(siteSettings.hero.primaryCtaTab || 'ticket-generator')}
                  style={{
                    backgroundColor: siteSettings.theme.primaryColor,
                    boxShadow: `0 10px 25px -5px ${siteSettings.theme.primaryColor}40`,
                  }}
                  className="px-5 py-2.5 rounded-xl text-zinc-950 font-extrabold text-xs transition hover:brightness-110 flex items-center gap-2"
                >
                  <Ticket className="w-4 h-4" />
                  <span>{siteSettings.hero.primaryCtaText}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab(siteSettings.hero.secondaryCtaTab || 'live-centre')}
                  className="px-5 py-2.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 text-white font-bold text-xs border border-zinc-700 transition flex items-center gap-2"
                >
                  <Radio className="w-4 h-4 text-cyan-400" />
                  <span>{siteSettings.hero.secondaryCtaText}</span>
                </button>
              </div>
            </div>
          )}

          {/* Dynamic Feature Highlights (Customizable in Admin Dashboard) */}
          {siteSettings.landingSections.showFeatureHighlights && activeTab !== 'admin' && (activeTab === 'live-centre' || activeTab === 'fixtures') && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-1.5">
                <div className="text-xs font-extrabold text-white flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>{siteSettings.landingSections.feature1Title}</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {siteSettings.landingSections.feature1Desc}
                </p>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-1.5">
                <div className="text-xs font-extrabold text-white flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-cyan-400" />
                  <span>{siteSettings.landingSections.feature2Title}</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {siteSettings.landingSections.feature2Desc}
                </p>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-1.5">
                <div className="text-xs font-extrabold text-white flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  <span>{siteSettings.landingSections.feature3Title}</span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {siteSettings.landingSections.feature3Desc}
                </p>
              </div>
            </div>
          )}

          {adminRestrictedNotice && (
            <div className="mb-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-rose-200">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{adminRestrictedNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAdminRestrictedNotice(null)}
                className="text-rose-300 hover:text-white font-bold text-[11px] shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {connectionError && (
            <div className="mb-6 bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-amber-200">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{connectionError}</span>
              </div>
              <button
                onClick={handleTestConnection}
                disabled={testing}
                className="bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold px-3 py-1.5 rounded-lg transition shrink-0"
              >
                {testing ? 'Retrying...' : 'Retry Now'}
              </button>
            </div>
          )}
          {/* LIVE MATCH INTELLIGENCE CENTRE TAB (7 Dedicated Sections) */}
          {activeTab === 'live-centre' && (
            <div className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                    <Radio className="w-6 h-6 text-emerald-400" />
                    <span>Live Match Intelligence Centre</span>
                  </h2>
                  <p className="text-zinc-400 text-sm">
                    Real-time live scores, match events, 12-metric box scores, momentum analytics, historical trends &amp; player performance ({matchesData.timezone}).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {liveCentreData.lastUpdated && (
                    <div className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-xl text-zinc-300 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>
                        Last Update: {new Date(liveCentreData.lastUpdated).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos' })} WAT
                      </span>
                    </div>
                  )}
                  <button
                    onClick={fetchLiveCentre}
                    disabled={loadingLiveCentre}
                    className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-400 px-3 py-1.5 rounded-xl font-semibold flex items-center gap-1.5 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingLiveCentre ? 'animate-spin' : ''}`} />
                    <span>Sync Live Feed</span>
                  </button>
                </div>
              </div>

              {/* SECTION 1: LIVE NOW */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>1. Live Now ({liveCentreData.totalLive})</span>
                  </h3>
                  <span className="text-xs text-zinc-400">Auto-refreshes every 30s across all connected competitions</span>
                </div>

                {liveCentreData.liveMatches.length === 0 ? (
                  <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <AlertCircle className="w-6 h-6 text-amber-400 shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-white">No Live Matches Currently In Play</div>
                        <div className="text-xs text-zinc-400">
                          No fixtures are live at this exact minute from the authorized provider. Inspecting upcoming fixture intelligence below.
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {liveCentreData.liveMatches.map((m: any) => {
                      const isSelected = liveFocusMatchId === m.id;
                      const events = m.report?.liveIntelligence?.events || m.quickEvents || [];
                      return (
                        <div
                          key={m.id}
                          onClick={() => openMatchDetailsModal(m)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openMatchDetailsModal(m);
                            }
                          }}
                          className={`cursor-pointer rounded-2xl p-5 border transition space-y-3 shadow-xl ${
                            isSelected
                              ? 'bg-emerald-500/10 border-emerald-500/50'
                              : 'bg-zinc-900/80 border-zinc-800 hover:border-emerald-500/40'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              {m.competitionLogo && <img src={m.competitionLogo} alt={m.competition} className="w-4 h-4 object-contain" />}
                              <span className="font-bold text-emerald-400">{m.competition}</span>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse">
                              LIVE • {m.minute || m.statusDetail}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 items-center gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderCrest(m.homeLogo, m.homeTeam, 'w-8 h-8')}
                              <span className="font-bold text-white truncate text-sm">{m.homeTeam}</span>
                            </div>
                            <div className="text-center font-mono text-2xl font-extrabold text-white bg-zinc-950 py-2 rounded-xl border border-zinc-800">
                              {m.homeScore ?? 0} - {m.awayScore ?? 0}
                            </div>
                            <div className="flex items-center justify-end gap-2.5 min-w-0 text-right">
                              <span className="font-bold text-white truncate text-sm">{m.awayTeam}</span>
                              {renderCrest(m.awayLogo, m.awayTeam, 'w-8 h-8')}
                            </div>
                          </div>

                          {events.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-zinc-800/80 text-[11px]">
                              {events.slice(0, 6).map((ev: any) => (
                                <span
                                  key={ev.id}
                                  className={`px-2 py-0.5 rounded-lg font-mono border ${
                                    ev.type === 'GOAL'
                                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                      : ev.type === 'RED_CARD'
                                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                                        : ev.type === 'YELLOW_CARD'
                                          ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                                          : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                                  }`}
                                >
                                  {ev.minute} {ev.type === 'GOAL' ? '⚽' : ev.type === 'RED_CARD' ? '🟥' : ev.type === 'YELLOW_CARD' ? '🟨' : '🔄'} {ev.player}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Live-to-Finished Matches (30-Minute Auto-Clear Timer) */}
                {liveCentreData.recentlyFinishedMatches.length > 0 && (
                  <div className="pt-2 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-amber-300 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Recently Finished from Live ({liveCentreData.recentlyFinishedMatches.length})</span>
                      </span>
                      <span className="text-[11px] text-zinc-500">Auto-clears 30m after full-time</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {liveCentreData.recentlyFinishedMatches.map((fm: any) => (
                        <div
                          key={fm.id}
                          onClick={() => openMatchDetailsModal(fm)}
                          className="cursor-pointer rounded-2xl p-3.5 bg-zinc-900/60 border border-zinc-800 hover:border-emerald-500/40 space-y-2 transition"
                        >
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-zinc-400 font-semibold truncate">{fm.competition}</span>
                            <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-amber-300 border border-zinc-700 font-mono font-bold">
                              FT • clears in {fm.remainingMinutes}m
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs font-bold text-white gap-2">
                            <span className="truncate">{fm.homeTeam}</span>
                            <span className="font-mono px-2 py-0.5 rounded-lg bg-zinc-950 border border-zinc-800 shrink-0">
                              {fm.homeScore ?? 0} - {fm.awayScore ?? 0}
                            </span>
                            <span className="truncate text-right">{fm.awayTeam}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* SECTION 2: UPCOMING MATCHES */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    <span>2. Upcoming Matches ({liveCentreData.totalUpcoming})</span>
                  </h3>
                  <button
                    onClick={() => {
                      setActiveTab('fixtures');
                      setDateFilter('');
                      setFixtureScope('upcoming');
                    }}
                    className="text-xs text-cyan-400 hover:underline font-semibold"
                  >
                    View Full Schedule →
                  </button>
                </div>

                <div className="flex gap-3 overflow-x-auto pb-2">
                  {liveCentreData.upcomingMatches.slice(0, 16).map((um: any) => {
                    const selected = liveFocusMatchId === um.id;
                    return (
                      <button
                        key={um.id}
                        onClick={() => openMatchDetailsModal(um)}
                        className={`shrink-0 text-left w-[250px] rounded-2xl p-3.5 border transition space-y-2 ${
                          selected
                            ? 'bg-cyan-500/10 border-cyan-500/40 text-white'
                            : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-cyan-500/40'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-zinc-400">
                          <span className="truncate max-w-[140px] text-emerald-400 font-bold">{um.competition}</span>
                          <span className="font-mono">{um.date} {um.kickoff}</span>
                        </div>
                        <div className="space-y-1 text-xs font-bold text-white">
                          <div className="flex items-center gap-2 truncate">
                            {renderCrest(um.homeLogo, um.homeTeam, 'w-4 h-4')}
                            <span className="truncate">{um.homeTeam}</span>
                          </div>
                          <div className="flex items-center gap-2 truncate">
                            {renderCrest(um.awayLogo, um.awayTeam, 'w-4 h-4')}
                            <span className="truncate">{um.awayTeam}</span>
                          </div>
                        </div>
                        {um.autoAnalysis && (
                          <div className="flex items-center justify-between text-[10px] font-mono pt-1 border-t border-zinc-800/80 text-zinc-400">
                            <span>{um.autoAnalysis.homeWinProb}% / {um.autoAnalysis.drawProb}% / {um.autoAnalysis.awayWinProb}%</span>
                            <span className="text-cyan-400 font-bold">Proj {um.autoAnalysis.mostLikelyScore}</span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* SELECTED MATCH INTELLIGENCE PANELS (Sections 3–7) */}
              {loadingLiveFocus && !liveFocusReport ? (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-12 text-center space-y-3">
                  <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs text-zinc-400">Loading real-time match statistics, momentum &amp; player intelligence...</p>
                </div>
              ) : liveFocusReport ? (
                <div className="space-y-6">
                  {/* Active Focused Match Banner */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
                    <div className="flex items-center gap-4">
                      {renderCrest(liveFocusReport.fixture.homeLogo, liveFocusReport.fixture.homeTeam, 'w-9 h-9')}
                      <div>
                        <div className="text-xs font-bold text-emerald-400">
                          {liveFocusReport.fixture.competition} • {liveFocusReport.fixture.date} {liveFocusReport.fixture.kickoff} ({liveFocusReport.fixture.timezone})
                        </div>
                        <h3 className="text-xl font-bold text-white">
                          {liveFocusReport.fixture.homeTeam} {liveFocusReport.fixture.homeScore !== null ? liveFocusReport.fixture.homeScore : ''} vs {liveFocusReport.fixture.awayScore !== null ? liveFocusReport.fixture.awayScore : ''} {liveFocusReport.fixture.awayTeam}
                        </h3>
                      </div>
                      {renderCrest(liveFocusReport.fixture.awayLogo, liveFocusReport.fixture.awayTeam, 'w-9 h-9')}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-3 py-1 rounded-full font-bold text-xs ${statusBadgeClass(liveFocusReport.fixture.status)}`}>
                        {liveFocusReport.fixture.status === 'LIVE'
                          ? `LIVE • ${liveFocusReport.fixture.minute || liveFocusReport.fixture.statusDetail}`
                          : liveFocusReport.fixture.statusDetail}
                      </span>
                      <button
                        onClick={() => loadFullMatchReport(liveFocusReport.matchId, true)}
                        className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 px-3 py-1.5 rounded-xl text-xs font-semibold transition"
                      >
                        Open 8-Section AI Report
                      </button>
                    </div>
                  </div>

                  {/* SECTION 3: MATCH STATISTICS & SECTION 4: MATCH MOMENTUM */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* 3. Match Statistics (All 12 Metrics) */}
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                        <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                          <BarChart3 className="w-4 h-4" /> 3. Match Statistics (12 Core Metrics)
                        </h4>
                        <span className="text-[11px] text-zinc-400 font-mono">
                          {liveFocusReport.liveIntelligence.statistics.source}
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {liveFocusReport.liveIntelligence.statistics.rows.map((row: any) => {
                          const total = (row.homeNum ?? 0) + (row.awayNum ?? 0);
                          const hPct = row.available && total > 0 ? Math.round(((row.homeNum ?? 0) / total) * 100) : 50;
                          const aPct = row.available && total > 0 ? 100 - hPct : 50;
                          return (
                            <div key={row.key} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className={`font-mono font-bold ${row.available ? 'text-emerald-400' : 'text-zinc-500'}`}>
                                  {row.homeDisplay}
                                </span>
                                <span className="text-zinc-300 font-medium text-[11px]">
                                  {row.label}
                                  {row.note ? <span className="text-zinc-500 ml-1">({row.note})</span> : null}
                                </span>
                                <span className={`font-mono font-bold ${row.available ? 'text-cyan-400' : 'text-zinc-500'}`}>
                                  {row.awayDisplay}
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-zinc-800/80">
                                {row.available ? (
                                  <>
                                    <div className="bg-emerald-500 h-full" style={{ width: `${hPct}%` }} />
                                    <div className="bg-cyan-500 h-full" style={{ width: `${aPct}%` }} />
                                  </>
                                ) : (
                                  <div className="bg-zinc-800 w-full h-full" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {Array.isArray(liveFocusReport.liveIntelligence.statistics.extras) &&
                        liveFocusReport.liveIntelligence.statistics.extras.length > 0 && (
                          <div className="pt-3 border-t border-zinc-800 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                            {liveFocusReport.liveIntelligence.statistics.extras.map((ex: any) => (
                              <div key={ex.key} className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-2 text-center">
                                <div className="text-zinc-500">{ex.label}</div>
                                <div className="font-mono font-bold text-white">
                                  {ex.homeDisplay} - {ex.awayDisplay}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                    </div>

                    {/* 4. Match Momentum, Attacking Pressure, Defensive Strength & Live Events */}
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                        <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                          <Gauge className="w-4 h-4" /> 4. Match Momentum &amp; Live Events
                        </h4>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-300">
                          {liveFocusReport.liveIntelligence.momentum.mode === 'LIVE_BOX_SCORE' ? 'LIVE DATA MODEL' : 'PRE-MATCH MODEL'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-300 leading-relaxed">
                        {liveFocusReport.liveIntelligence.momentum.summary}
                      </p>

                      {/* Momentum, Attacking Pressure & Defensive Strength Meters */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="text-[10px] uppercase text-zinc-500 font-bold">Current Momentum</div>
                          <div className="flex justify-between font-mono font-bold">
                            <span className="text-emerald-400">{liveFocusReport.liveIntelligence.momentum.homeMomentumPct}%</span>
                            <span className="text-cyan-400">{liveFocusReport.liveIntelligence.momentum.awayMomentumPct}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full overflow-hidden flex bg-zinc-800">
                            <div className="bg-emerald-500" style={{ width: `${liveFocusReport.liveIntelligence.momentum.homeMomentumPct}%` }} />
                            <div className="bg-cyan-500" style={{ width: `${liveFocusReport.liveIntelligence.momentum.awayMomentumPct}%` }} />
                          </div>
                        </div>

                        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="text-[10px] uppercase text-zinc-500 font-bold">Attacking Pressure</div>
                          <div className="flex justify-between font-mono font-bold">
                            <span className="text-emerald-400">{liveFocusReport.liveIntelligence.momentum.homeAttackPressure}</span>
                            <span className="text-cyan-400">{liveFocusReport.liveIntelligence.momentum.awayAttackPressure}</span>
                          </div>
                          <div className="text-[10px] text-zinc-500">Index (0–100)</div>
                        </div>

                        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="text-[10px] uppercase text-zinc-500 font-bold">Defensive Strength</div>
                          <div className="flex justify-between font-mono font-bold">
                            <span className="text-emerald-400">{liveFocusReport.liveIntelligence.momentum.homeDefensiveStrength}</span>
                            <span className="text-cyan-400">{liveFocusReport.liveIntelligence.momentum.awayDefensiveStrength}</span>
                          </div>
                          <div className="text-[10px] text-zinc-500">Index (0–100)</div>
                        </div>
                      </div>

                      {/* 15-Minute Momentum Timeline Chart */}
                      <div className="space-y-2 pt-1">
                        <div className="text-[11px] font-bold text-zinc-400 uppercase">15-Minute Pressure Timeline</div>
                        <div className="grid grid-cols-6 gap-2 items-end bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                          {liveFocusReport.liveIntelligence.momentum.timelineBuckets.map((b: any) => (
                            <div key={b.label} className="flex flex-col items-center gap-1">
                              <div className="w-full h-20 flex flex-col justify-end rounded overflow-hidden bg-zinc-900">
                                <div className="bg-emerald-500/80 w-full" style={{ height: `${b.homePressure}%` }} title={`Home ${b.homePressure}%`} />
                                <div className="bg-cyan-500/80 w-full" style={{ height: `${b.awayPressure}%` }} title={`Away ${b.awayPressure}%`} />
                              </div>
                              <span className="text-[10px] font-mono text-zinc-400">{b.label}</span>
                              {b.events.length > 0 && (
                                <span className="text-[9px] text-amber-300 font-mono truncate max-w-full" title={b.events.join(', ')}>
                                  {b.events.length} evt
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Goals, Yellow/Red Cards & Substitutions Feed */}
                      <div className="space-y-2 pt-2 border-t border-zinc-800">
                        <div className="text-[11px] font-bold text-zinc-400 uppercase">
                          Match Events — Goals, Cards &amp; Substitutions ({liveFocusReport.liveIntelligence.events.length})
                        </div>
                        {liveFocusReport.liveIntelligence.events.length === 0 ? (
                          <div className="text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800/80 rounded-xl p-3">
                            No goals, cards, or substitutions recorded yet for this fixture.
                          </div>
                        ) : (
                          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                            {liveFocusReport.liveIntelligence.events.map((ev: any) => (
                              <div key={ev.id} className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-bold text-emerald-400 shrink-0">{ev.minute}</span>
                                  <span>
                                    {ev.type === 'GOAL' ? '⚽' : ev.type === 'RED_CARD' ? '🟥' : ev.type === 'YELLOW_CARD' ? '🟨' : '🔄'}
                                  </span>
                                  <div className="truncate">
                                    <span className="font-bold text-white">{ev.player}</span>
                                    {ev.secondaryPlayer && (
                                      <span className="text-zinc-400"> ({ev.type === 'SUBSTITUTION' ? `for ${ev.secondaryPlayer}` : ev.secondaryPlayer})</span>
                                    )}
                                    <span className="text-zinc-500 ml-1.5">• {ev.teamName}</span>
                                  </div>
                                </div>
                                <span className="text-[10px] font-mono text-zinc-400 shrink-0">{ev.rawType}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* SECTION 5: TEAM COMPARISON & SECTION 6: HISTORICAL TRENDS */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* 5. Team Comparison */}
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Target className="w-4 h-4" /> 5. Team Comparison (Home vs Away)
                      </h4>

                      <div className="grid grid-cols-3 gap-3 text-center text-xs">
                        <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800">
                          <div className="text-zinc-400 truncate">{liveFocusReport.fixture.homeTeam}</div>
                          <div className="font-mono text-2xl font-bold text-emerald-400">{liveFocusReport.probabilities.homeWin}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">xG: {liveFocusReport.goalsAnalysis.expectedHomeGoals}</div>
                        </div>
                        <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800">
                          <div className="text-zinc-400">Draw</div>
                          <div className="font-mono text-2xl font-bold text-white">{liveFocusReport.probabilities.draw}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">Proj: {liveFocusReport.probabilities.mostLikelyScore}</div>
                        </div>
                        <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800">
                          <div className="text-zinc-400 truncate">{liveFocusReport.fixture.awayTeam}</div>
                          <div className="font-mono text-2xl font-bold text-cyan-400">{liveFocusReport.probabilities.awayWin}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">xG: {liveFocusReport.goalsAnalysis.expectedAwayGoals}</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3.5 space-y-1.5">
                          <div className="font-bold text-white truncate">{liveFocusReport.fixture.homeTeam} (Home Split)</div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Record:</span>
                            <span className="font-mono text-zinc-200">
                              {liveFocusReport.formAndSplits.homeSplit.wins}W-{liveFocusReport.formAndSplits.homeSplit.draws}D-{liveFocusReport.formAndSplits.homeSplit.losses}L
                            </span>
                          </div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>GF / GA per game:</span>
                            <span className="font-mono text-emerald-400">
                              {liveFocusReport.formAndSplits.homeSplit.gfPerGame ?? 'N/A'} / {liveFocusReport.formAndSplits.homeSplit.gaPerGame ?? 'N/A'}
                            </span>
                          </div>
                          {liveFocusReport.formAndSplits.homeStanding && (
                            <div className="text-zinc-400 flex justify-between">
                              <span>League Rank:</span>
                              <span className="font-mono text-white">#{liveFocusReport.formAndSplits.homeStanding.rank} ({liveFocusReport.formAndSplits.homeStanding.pts} pts)</span>
                            </div>
                          )}
                        </div>

                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3.5 space-y-1.5">
                          <div className="font-bold text-white truncate">{liveFocusReport.fixture.awayTeam} (Away Split)</div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Record:</span>
                            <span className="font-mono text-zinc-200">
                              {liveFocusReport.formAndSplits.awaySplit.wins}W-{liveFocusReport.formAndSplits.awaySplit.draws}D-{liveFocusReport.formAndSplits.awaySplit.losses}L
                            </span>
                          </div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>GF / GA per game:</span>
                            <span className="font-mono text-cyan-400">
                              {liveFocusReport.formAndSplits.awaySplit.gfPerGame ?? 'N/A'} / {liveFocusReport.formAndSplits.awaySplit.gaPerGame ?? 'N/A'}
                            </span>
                          </div>
                          {liveFocusReport.formAndSplits.awayStanding && (
                            <div className="text-zinc-400 flex justify-between">
                              <span>League Rank:</span>
                              <span className="font-mono text-white">#{liveFocusReport.formAndSplits.awayStanding.rank} ({liveFocusReport.formAndSplits.awayStanding.pts} pts)</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 6. Historical Trends */}
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <TrendingUp className="w-4 h-4" /> 6. Historical Trends (Goals, Corners, H2H &amp; Form)
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Over 2.5 Prob</div>
                          <div className="font-mono text-lg font-bold text-white">{liveFocusReport.goalsAnalysis.over25Probability}%</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">BTTS Prob</div>
                          <div className="font-mono text-lg font-bold text-emerald-400">{liveFocusReport.bttsAnalysis.modelProbability}%</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">H2H Meetings</div>
                          <div className="font-mono text-lg font-bold text-cyan-400">{liveFocusReport.h2hAnalysis.meetingsCount}</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Hist Corners</div>
                          <div className="font-mono text-lg font-bold text-white">
                            {liveFocusReport.cornersAnalysis.expectedTotalCorners ?? 'N/A'}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-zinc-300 leading-relaxed">{liveFocusReport.h2hAnalysis.summary}</p>
                      <p className="text-xs text-zinc-400 leading-relaxed">{liveFocusReport.cornersAnalysis.summary}</p>

                      <div className="grid grid-cols-2 gap-3 text-[11px]">
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-1">
                          <div className="font-bold text-white truncate">{liveFocusReport.fixture.homeTeam} Form</div>
                          {liveFocusReport.formAndSplits.homeRecentMatches.length === 0 ? (
                            <div className="text-zinc-500">No recent results stored.</div>
                          ) : (
                            liveFocusReport.formAndSplits.homeRecentMatches.map((rm: any, i: number) => (
                              <div key={i} className="flex justify-between font-mono">
                                <span className={rm.result === 'W' ? 'text-emerald-400 font-bold' : rm.result === 'D' ? 'text-zinc-300' : 'text-rose-400'}>
                                  {rm.result} {rm.goalsFor}-{rm.goalsAgainst}
                                </span>
                                <span className="text-zinc-400 truncate max-w-[115px]">{rm.isHome ? 'vs' : '@'} {rm.opponent}</span>
                              </div>
                            ))
                          )}
                        </div>
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-1">
                          <div className="font-bold text-white truncate">{liveFocusReport.fixture.awayTeam} Form</div>
                          {liveFocusReport.formAndSplits.awayRecentMatches.length === 0 ? (
                            <div className="text-zinc-500">No recent results stored.</div>
                          ) : (
                            liveFocusReport.formAndSplits.awayRecentMatches.map((rm: any, i: number) => (
                              <div key={i} className="flex justify-between font-mono">
                                <span className={rm.result === 'W' ? 'text-cyan-400 font-bold' : rm.result === 'D' ? 'text-zinc-300' : 'text-rose-400'}>
                                  {rm.result} {rm.goalsFor}-{rm.goalsAgainst}
                                </span>
                                <span className="text-zinc-400 truncate max-w-[115px]">{rm.isHome ? 'vs' : '@'} {rm.opponent}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* SECTION 7: PLAYER PERFORMANCE */}
                  <section className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Users className="w-4 h-4" /> 7. Player Performance (Live Match Box Score &amp; Squad Leaders)
                      </h4>
                      <span className="text-[11px] text-zinc-400">
                        {liveFocusReport.liveIntelligence.playerPerformances.length > 0
                          ? `${liveFocusReport.liveIntelligence.playerPerformances.length} active squad players tracked`
                          : liveFocusReport.playerComparisons.source}
                      </span>
                    </div>

                    {liveFocusReport.liveIntelligence.playerPerformances.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-zinc-800 text-zinc-400 uppercase text-[10px]">
                              <th className="py-2 px-2">Player</th>
                              <th className="py-2 px-2">Club</th>
                              <th className="py-2 px-2 text-center">Pos</th>
                              <th className="py-2 px-2 text-center">G</th>
                              <th className="py-2 px-2 text-center">A</th>
                              <th className="py-2 px-2 text-center">Shots (SOT)</th>
                              <th className="py-2 px-2 text-center">Saves</th>
                              <th className="py-2 px-2 text-center">Fouls</th>
                              <th className="py-2 px-2 text-center">Cards</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {liveFocusReport.liveIntelligence.playerPerformances.slice(0, 16).map((p: any, idx: number) => (
                              <tr key={`${p.name}-${idx}`} className="hover:bg-zinc-800/40">
                                <td className="py-2 px-2 font-semibold text-white">
                                  {p.name}{' '}
                                  {p.subbedIn && <span className="text-[10px] text-emerald-400 font-mono">SUB IN</span>}
                                  {p.subbedOut && <span className="text-[10px] text-amber-400 font-mono">SUB OUT</span>}
                                </td>
                                <td className={`py-2 px-2 text-[11px] ${p.teamSide === 'home' ? 'text-emerald-400' : 'text-cyan-400'}`}>
                                  {p.teamName}
                                </td>
                                <td className="py-2 px-2 text-center font-mono text-zinc-400">{p.position || '-'}</td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-white">{p.goals}</td>
                                <td className="py-2 px-2 text-center font-mono text-zinc-300">{p.assists}</td>
                                <td className="py-2 px-2 text-center font-mono text-zinc-300">{p.shots} ({p.shotsOnTarget})</td>
                                <td className="py-2 px-2 text-center font-mono text-zinc-300">{p.saves}</td>
                                <td className="py-2 px-2 text-center font-mono text-zinc-400">{p.foulsCommitted}</td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {p.yellowCards > 0 ? `🟨${p.yellowCards} ` : ''}
                                  {p.redCards > 0 ? `🟥${p.redCards}` : p.yellowCards === 0 ? '—' : ''}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {liveFocusReport.playerComparisons.available && liveFocusReport.playerComparisons.categories.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                        {liveFocusReport.playerComparisons.categories.map((cat: any) => (
                          <div key={cat.category} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5 text-xs">
                            <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold">{cat.category} Leader</div>
                            <div className="flex justify-between gap-2">
                              <div>
                                <div className="font-semibold text-white">{cat.homeLeader?.name || 'Unavailable'}</div>
                                <div className="font-mono text-zinc-400 text-[11px]">{cat.homeLeader?.value || '—'}</div>
                              </div>
                              <div className="text-right">
                                <div className="font-semibold text-white">{cat.awayLeader?.name || 'Unavailable'}</div>
                                <div className="font-mono text-zinc-400 text-[11px]">{cat.awayLeader?.value || '—'}</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : liveFocusReport.liveIntelligence.playerPerformances.length === 0 ? (
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs text-amber-200/90">
                        {liveFocusReport.playerComparisons.note}
                      </div>
                    ) : null}
                  </section>
                </div>
              ) : null}
            </div>
          )}

          {/* FIXTURES & LIVE SCORES TAB */}
          {activeTab === 'fixtures' && (
            <div className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                    <Database className="w-6 h-6 text-emerald-400" />
                    <span>Fixtures, Live Scores &amp; Results</span>
                  </h2>
                  <p className="text-zinc-400 text-sm">
                    Real-time global fixtures converted accurately to <span className="text-zinc-200 font-semibold">Africa/Lagos (WAT)</span>. Auto-refreshes every 30s.
                  </p>
                </div>

                {matchesData.lastUpdated && (
                  <div className="text-xs text-zinc-400 bg-zinc-900/80 border border-zinc-800 px-3 py-1.5 rounded-xl flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Updated: {new Date(matchesData.lastUpdated).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos' })} WAT</span>
                  </div>
                )}
              </div>

              {/* Scope Tabs: Live, Today, Tomorrow, Upcoming, Finished, All */}
              <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-4">
                {[
                  { id: 'live', label: 'Live Matches', count: matchesData.counts.live },
                  { id: 'today', label: "Today's Matches", count: matchesData.counts.today },
                  { id: 'tomorrow', label: "Tomorrow's Matches", count: matchesData.counts.tomorrow },
                  { id: 'upcoming', label: 'Upcoming Matches', count: matchesData.counts.upcoming },
                  { id: 'finished', label: 'Finished Matches', count: matchesData.counts.finished },
                  { id: 'all', label: 'All Matches', count: matchesData.counts.all },
                ].map((s) => {
                  const active = !dateFilter && fixtureScope === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => {
                        setDateFilter('');
                        setFixtureScope(s.id as FixtureScope);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                        active
                          ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                          : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800'
                      }`}
                    >
                      <span>{s.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                          active ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {s.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Filters Bar: Date, Competition, Match Status */}
              <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-xs text-zinc-400 font-semibold">
                  <Filter className="w-4 h-4 text-emerald-400" />
                  <span>Filters:</span>
                </div>

                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                  <input
                    type="date"
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    aria-label="Filter by date"
                  />
                  {dateFilter && (
                    <button
                      onClick={() => setDateFilter('')}
                      className="text-xs text-zinc-400 hover:text-white underline"
                    >
                      Clear Date
                    </button>
                  )}
                </div>

                <select
                  value={compFilter}
                  onChange={(e) => setCompFilter(e.target.value)}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500 max-w-xs"
                  aria-label="Filter by league"
                >
                  <option value="ALL">All Leagues &amp; Competitions ({allCompetitions.length})</option>
                  {allCompetitions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.count})
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  aria-label="Filter by status"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="LIVE">LIVE</option>
                  <option value="UPCOMING">UPCOMING</option>
                  <option value="FINISHED">FINISHED</option>
                  <option value="POSTPONED">POSTPONED</option>
                  <option value="CANCELLED">CANCELLED</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>

                <span className="ml-auto text-xs text-zinc-400 font-mono">
                  Showing {matchesData.matches.length} {matchesData.matches.length === 1 ? 'match' : 'matches'}
                </span>
              </div>

              {Array.isArray(matchesData.errors) && matchesData.errors.length > 0 && (
                <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 text-xs text-rose-300 space-y-1">
                  <div className="font-bold">Provider Request Error:</div>
                  {matchesData.errors.map((e, i) => (
                    <div key={i}>{e}</div>
                  ))}
                </div>
              )}

              {loadingMatches && matchesData.matches.length === 0 ? (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-16 text-center space-y-3">
                  <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs text-zinc-400">Retrieving fixtures from authorized providers...</p>
                </div>
              ) : matchesData.matches.length === 0 ? (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-14 text-center space-y-3 shadow-xl">
                  <AlertCircle className="w-10 h-10 text-amber-400 mx-auto" />
                  <h3 className="text-lg font-bold text-white">No Fixtures Available</h3>
                  <p className="text-zinc-400 text-sm max-w-md mx-auto">
                    {matchesData.message || 'No matches match the current date, competition, or status filters.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {matchesData.matches.slice(0, 120).map((match: any) => (
                    <div key={match.id} className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 shadow-xl space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3 text-xs">
                        <div className="flex items-center gap-2">
                          {match.competitionLogo && (
                            <img src={match.competitionLogo} alt={match.competition} className="w-4 h-4 object-contain" />
                          )}
                          <span className="font-bold text-emerald-400">{match.competition}</span>
                          {match.venue && (
                            <span className="text-zinc-500 flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {match.venue}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center space-x-3 text-zinc-400">
                          <span className="hidden sm:inline">{match.source}</span>
                          <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${statusBadgeClass(match.status)}`}>
                            {match.status === 'LIVE'
                              ? `LIVE • ${match.minute || match.statusDetail}`
                              : `${match.status}${match.statusDetail && match.statusDetail !== match.status ? ` (${match.statusDetail})` : ''}`}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-4 py-1">
                        <div className="flex items-center space-x-3">
                          {renderCrest(match.homeLogo, match.homeTeam)}
                          <div>
                            <span className="font-bold text-white block">{match.homeTeam}</span>
                            {match.homeForm && <span className="text-[10px] text-zinc-500 font-mono">Form: {match.homeForm}</span>}
                          </div>
                        </div>

                        <div className="text-center font-mono text-2xl font-bold text-white bg-zinc-950 py-2 rounded-xl border border-zinc-800">
                          {match.homeScore !== null && match.awayScore !== null
                            ? `${match.homeScore} - ${match.awayScore}`
                            : match.kickoff !== 'TBD'
                              ? match.kickoff
                              : 'VS'}
                        </div>

                        <div className="flex items-center justify-end space-x-3 text-right">
                          <div>
                            <span className="font-bold text-white block">{match.awayTeam}</span>
                            {match.awayForm && <span className="text-[10px] text-zinc-500 font-mono">Form: {match.awayForm}</span>}
                          </div>
                          {renderCrest(match.awayLogo, match.awayTeam)}
                        </div>
                      </div>

                      {Array.isArray(match.stats) && match.stats.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-zinc-800/60 text-[11px]">
                          {match.stats.map((st: any) => (
                            <div key={st.name} className="bg-zinc-950/70 border border-zinc-800/80 rounded-lg px-2.5 py-1.5 text-center">
                              <div className="text-zinc-500">{st.label}</div>
                              <div className="font-mono font-bold text-zinc-200">
                                {st.homeValue} - {st.awayValue}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {match.autoAnalysis && (
                        <div className="bg-zinc-950/80 border border-zinc-800/90 rounded-xl p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-2">
                              <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
                              <span className="font-bold text-emerald-400 uppercase tracking-wider">Autonomous Poisson Analysis</span>
                              <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${confidenceBadgeClass(match.autoAnalysis.confidenceLevel)}`}>
                                {match.autoAnalysis.confidenceLevel} ({match.autoAnalysis.confidenceScore}%)
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 font-mono text-zinc-300">
                              <span>
                                Proj: <strong className="text-white">{match.autoAnalysis.mostLikelyScore}</strong>
                              </span>
                              <span>
                                xG: <strong className="text-emerald-400">{match.autoAnalysis.expectedHomeGoals}</strong> - <strong className="text-cyan-400">{match.autoAnalysis.expectedAwayGoals}</strong>
                              </span>
                              <span>
                                O2.5: <strong className="text-white">{match.autoAnalysis.over25Prob}%</strong>
                              </span>
                              <span>
                                BTTS: <strong className="text-white">{match.autoAnalysis.bttsYesProb}%</strong>
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="text-emerald-400 font-bold">
                                Home {match.autoAnalysis.homeWinProb}%
                              </span>
                              <span className="text-zinc-300 font-bold">
                                Draw {match.autoAnalysis.drawProb}%
                              </span>
                              <span className="text-cyan-400 font-bold">
                                Away {match.autoAnalysis.awayWinProb}%
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full overflow-hidden flex bg-zinc-800">
                              <div
                                className="bg-emerald-500 h-full"
                                style={{ width: `${match.autoAnalysis.homeWinProb}%` }}
                              />
                              <div
                                className="bg-zinc-500 h-full"
                                style={{ width: `${match.autoAnalysis.drawProb}%` }}
                              />
                              <div
                                className="bg-cyan-500 h-full"
                                style={{ width: `${match.autoAnalysis.awayWinProb}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {match.odds && Array.isArray(match.odds.selections) && match.odds.selections.length > 0 && (
                        <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-xl p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-2">
                              <Receipt className="w-3.5 h-3.5 text-cyan-400" />
                              <span className="font-bold text-cyan-400 uppercase tracking-wider">
                                {match.odds.isLive ? 'Live In-Play Odds' : 'Pre-Match Bookmaker Odds'} ({match.odds.provider})
                              </span>
                            </div>
                            <button
                              onClick={() => setActiveTab('ticket-generator')}
                              className="text-[11px] text-emerald-400 hover:underline font-semibold"
                            >
                              Open Ticket Generator →
                            </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                            {match.odds.selections.map((sel: any, selIdx: number) => {
                              const inSlip = betSlip?.legs?.some((l: any) => l.selectionId === sel.id);
                              return (
                                <button
                                  key={`${sel.id || 'sel'}-${selIdx}`}
                                  onClick={() => handleAddSelectionToSlip(match, sel, false)}
                                  className={`text-left rounded-xl px-2.5 py-2 border transition flex items-center justify-between gap-2 ${
                                    inSlip
                                      ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                                      : 'bg-zinc-900/80 border-zinc-800 hover:border-cyan-500/40 text-zinc-200'
                                  }`}
                                  title="Click to add selection to Bet Slip"
                                >
                                  <div className="min-w-0">
                                    <div className="text-[10px] text-zinc-400 truncate">{sel.marketLabel}</div>
                                    <div className="text-[11px] font-semibold truncate">{sel.shortPick}</div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="font-mono text-xs font-extrabold text-emerald-400">{sel.decimalOdds.toFixed(2)}</div>
                                    <div className="font-mono text-[10px] text-zinc-400">{sel.estimatedProb}%</div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {Array.isArray(match.quickEvents) && match.quickEvents.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-zinc-800/60 text-[11px]">
                          {match.quickEvents.map((ev: any) => (
                            <span
                              key={ev.id}
                              className={`px-2 py-0.5 rounded-lg font-mono border ${
                                ev.type === 'GOAL'
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                  : ev.type === 'RED_CARD'
                                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                              }`}
                            >
                              {ev.minute} {ev.type === 'GOAL' ? '⚽' : ev.type === 'RED_CARD' ? '🟥' : '🟨'} {ev.player}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800 text-xs text-zinc-400">
                        <span>
                          Kickoff: <span className="text-zinc-200 font-mono">{match.date} {match.kickoff}</span> ({match.timezone})
                        </span>
                        <div className="flex items-center gap-2">
                          {match.externalUrl && (
                            <a
                              href={match.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-xl font-medium transition flex items-center gap-1"
                            >
                              <span>Match Center</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            onClick={() => loadLiveFocusMatch(match.id)}
                            className="bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/20 px-3 py-1.5 rounded-xl font-semibold transition flex items-center gap-1.5"
                          >
                            <Radio className="w-3.5 h-3.5" /> Live Stats
                          </button>
                          <button
                            onClick={() => loadFullMatchReport(match.id, true)}
                            className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 px-3.5 py-1.5 rounded-xl font-semibold transition flex items-center gap-1.5"
                          >
                            <Zap className="w-3.5 h-3.5" /> Full Match Report
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ODDS & GAME TICKET GENERATOR TAB (Preserved State Across Tabs) */}
          <div className={activeTab === 'ticket-generator' ? 'block' : 'hidden'}>
            <TicketGeneratorSection
              counts={oddsMarketsData.counts}
              allCompetitions={allCompetitions}
              currentUser={currentUser}
              onRequireAuth={() => {
                setAuthInitialTab('signin');
                setIsAuthModalOpen(true);
              }}
              onViewLiveCentre={() => setActiveTab('live-centre')}
              renderCrest={renderCrest}
              fetchJsonWithRetry={fetchJsonWithRetry}
            />
          </div>

          {/* MATCH CENTRE TAB */}
          {activeTab === 'sofascore-live' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                    <Activity className="w-6 h-6 text-emerald-400" />
                    <span>Match Centre &amp; League Standings</span>
                  </h2>
                  <p className="text-zinc-400 text-sm">
                    Live league standings, competition fixtures, and tap-to-inspect match intelligence across active competitions.
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-xs text-zinc-400 font-semibold">Competition:</span>
                  <select
                    value={selectedCompetition}
                    onChange={(e) => setSelectedCompetition(e.target.value)}
                    className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-medium"
                  >
                    {featuredLeagues.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.country})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Sofascore Official Widget Verification Card */}
              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                  <div className="flex items-center gap-2">
                    {sofascoreCheck?.embedAvailable && !iframeLoadError ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
                    )}
                    <div>
                      <h3 className="text-sm font-bold text-white">
                        {currentLeague.name} — Sofascore Official Widget Status
                      </h3>
                      <p className="text-xs text-zinc-400">
                        {checkingWidget
                          ? 'Checking widgets.sofascore.com availability...'
                          : sofascoreCheck?.embedAvailable && !iframeLoadError
                            ? 'Official Sofascore widget loaded cleanly.'
                            : 'External widget embedding blocked — displaying direct Sofascore link & verified standings below.'}
                      </p>
                    </div>
                  </div>

                  <a
                    href={currentLeague.sofascorePageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-emerald-400 px-3.5 py-2 rounded-xl text-xs font-semibold transition shrink-0"
                  >
                    <span>Open {currentLeague.name} on Sofascore</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {sofascoreCheck?.embedAvailable && !iframeLoadError ? (
                  <div className="w-full h-[640px] bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800">
                    <iframe
                      src={sofascoreCheck.officialWidgetUrl}
                      title={`Sofascore ${currentLeague.name} Standings Widget`}
                      className="w-full h-full border-0"
                      loading="lazy"
                      onError={() => setIframeLoadError(true)}
                    />
                  </div>
                ) : (
                  <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs text-amber-200/90 flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-amber-200">Embed Unavailable: </span>
                      {sofascoreCheck?.exactReason ||
                        'widgets.sofascore.com returned HTTP 403 Forbidden from edge protection.'}
                    </div>
                  </div>
                )}
              </div>

              {/* Standings & Competition Matches */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-zinc-900/80 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-emerald-400" />
                      <span>{currentLeague.name} — Verified 2026-27 Standings</span>
                    </h3>
                    <span className="text-[11px] text-zinc-400 font-mono">
                      {standingsData.source || 'ESPN Public Standings API'}
                    </span>
                  </div>

                  {standingsData.standings.length === 0 ? (
                    <div className="py-10 text-center text-xs text-zinc-400">
                      Standings currently unavailable for this competition.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-zinc-800 text-zinc-400 uppercase text-[11px]">
                            <th className="py-2.5 px-2 text-center">#</th>
                            <th className="py-2.5 px-2">Club</th>
                            <th className="py-2.5 px-2 text-center">PL</th>
                            <th className="py-2.5 px-2 text-center">W</th>
                            <th className="py-2.5 px-2 text-center">D</th>
                            <th className="py-2.5 px-2 text-center">L</th>
                            <th className="py-2.5 px-2 text-center">GF</th>
                            <th className="py-2.5 px-2 text-center">GA</th>
                            <th className="py-2.5 px-2 text-center">GD</th>
                            <th className="py-2.5 px-2 text-center">PTS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60">
                          {standingsData.standings.map((row: any) => (
                            <tr key={`${row.rank}-${row.team}`} className="hover:bg-zinc-800/40 transition">
                              <td className="py-2.5 px-2 text-center font-mono font-bold text-zinc-400">{row.rank}</td>
                              <td className="py-2.5 px-2 font-semibold text-white flex items-center gap-2">
                                {renderCrest(row.logo, row.team)}
                                <span>{row.team}</span>
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-zinc-300">{row.played}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-emerald-400">{row.won}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-zinc-400">{row.drawn}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-rose-400">{row.lost}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-zinc-300">{row.gf}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-zinc-300">{row.ga}</td>
                              <td className="py-2.5 px-2 text-center font-mono text-zinc-300">{row.gd}</td>
                              <td className="py-2.5 px-2 text-center font-mono font-bold text-emerald-400">{row.pts}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-emerald-400" />
                      <span>Competition Fixtures</span>
                    </h3>
                    <span className="text-[11px] text-zinc-400">{sofascoreMatches.length} records</span>
                  </div>

                  <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                    {sofascoreMatches.slice(0, 15).map((m) => (
                      <div
                        key={m.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openMatchDetailsModal(m)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openMatchDetailsModal(m);
                          }
                        }}
                        className="bg-zinc-950/80 hover:bg-zinc-900 border border-zinc-800 hover:border-emerald-500/40 rounded-xl p-3.5 space-y-2.5 cursor-pointer transition"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-400 font-mono">
                            {m.date} • {m.kickoff}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${statusBadgeClass(m.status)}`}>
                            {m.status === 'LIVE' ? `${m.minute || 'LIVE'}` : m.statusDetail}
                          </span>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 min-w-0">
                              {renderCrest(m.homeLogo, m.homeTeam, 'w-5 h-5')}
                              <span className="font-semibold text-white truncate">{m.homeTeam}</span>
                            </div>
                            <span className="font-mono font-bold text-white pl-2">
                              {m.homeScore !== null ? m.homeScore : '-'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 min-w-0">
                              {renderCrest(m.awayLogo, m.awayTeam, 'w-5 h-5')}
                              <span className="font-semibold text-white truncate">{m.awayTeam}</span>
                            </div>
                            <span className="font-mono font-bold text-white pl-2">
                              {m.awayScore !== null ? m.awayScore : '-'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* AUTONOMOUS MATCH REPORTS TAB */}
          {activeTab === 'predictions' && (
            <div className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                    <Zap className="w-6 h-6 text-emerald-400" />
                    <span>Autonomous AI Match Analysis Engine</span>
                  </h2>
                  <p className="text-zinc-400 text-sm">
                    Self-computing internal Poisson &amp; statistical match reports — automatically updated on every fixture refresh with zero manual prompts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-xl text-zinc-300 font-mono">
                    {analysisIndex.totalAnalyzed} Fixtures Analyzed
                  </span>
                  <span className="bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl text-emerald-400 font-mono">
                    {analysisIndex.enrichedFixtures} Deep-Enriched
                  </span>
                </div>
              </div>

              {/* Scope & Fixture Selector */}
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'priority', label: 'All Priority (Live & Upcoming)' },
                      { id: 'live', label: 'Live' },
                      { id: 'today', label: 'Today' },
                      { id: 'tomorrow', label: 'Tomorrow' },
                      { id: 'upcoming', label: 'Upcoming' },
                    ].map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setAnalysisScope(s.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                          analysisScope === s.id
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-zinc-950 text-zinc-300 border border-zinc-800 hover:bg-zinc-800'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {analysisIndex.items.length > 0 && (
                    <select
                      value={selectedMatchId || ''}
                      onChange={(e) => loadFullMatchReport(e.target.value, false)}
                      className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 max-w-md font-medium"
                      aria-label="Select analyzed fixture"
                    >
                      {analysisIndex.items.map((it: any) => (
                        <option key={it.matchId} value={it.matchId}>
                          [{it.fixture.status}] {it.fixture.homeTeam} vs {it.fixture.awayTeam} ({it.fixture.competition} • {it.fixture.date})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {analysisIndex.items.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {analysisIndex.items.slice(0, 14).map((it: any) => {
                      const active = it.matchId === selectedMatchId;
                      return (
                        <button
                          key={it.matchId}
                          onClick={() => loadFullMatchReport(it.matchId, false)}
                          className={`shrink-0 text-left px-3 py-2 rounded-xl border text-xs transition min-w-[210px] ${
                            active
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-white'
                              : 'bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400 mb-1">
                            <span className="truncate">{it.fixture.competition}</span>
                            <span className={it.fixture.status === 'LIVE' ? 'text-emerald-400 font-bold' : 'text-zinc-500'}>
                              {it.fixture.status === 'LIVE' ? it.fixture.minute || 'LIVE' : it.fixture.kickoff}
                            </span>
                          </div>
                          <div className="font-bold truncate">
                            {it.fixture.homeTeam} vs {it.fixture.awayTeam}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 mt-1 flex justify-between">
                            <span>{it.autoAnalysis.homeWinProb}% / {it.autoAnalysis.drawProb}% / {it.autoAnalysis.awayWinProb}%</span>
                            <span className="text-emerald-400">{it.autoAnalysis.mostLikelyScore}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {loadingReport && !fullReport ? (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-16 text-center space-y-4">
                  <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <h4 className="text-lg font-bold text-white">Computing Statistical &amp; Poisson Match Report...</h4>
                </div>
              ) : reportError ? (
                <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-6 text-sm text-rose-300">
                  {reportError}
                </div>
              ) : fullReport ? (
                <div className="space-y-6">
                  {/* Fixture Header Banner */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      {renderCrest(fullReport.fixture.homeLogo, fullReport.fixture.homeTeam, 'w-10 h-10')}
                      <div>
                        <div className="text-xs text-emerald-400 font-bold">
                          {fullReport.fixture.competition} ({fullReport.fixture.season})
                        </div>
                        <h3 className="text-xl font-bold text-white">
                          {fullReport.fixture.homeTeam} vs {fullReport.fixture.awayTeam}
                        </h3>
                        <p className="text-xs text-zinc-400">
                          {fullReport.fixture.date} {fullReport.fixture.kickoff} ({fullReport.fixture.timezone})
                          {fullReport.fixture.venue ? ` • ${fullReport.fixture.venue}` : ''}
                        </p>
                      </div>
                      {renderCrest(fullReport.fixture.awayLogo, fullReport.fixture.awayTeam, 'w-10 h-10')}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {loadingReport && (
                        <span className="text-xs text-zinc-400 flex items-center gap-1">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Updating...
                        </span>
                      )}
                      <span className={`px-3 py-1 rounded-full font-bold text-xs ${statusBadgeClass(fullReport.fixture.status)}`}>
                        {fullReport.fixture.status === 'LIVE' && fullReport.fixture.homeScore !== null
                          ? `LIVE ${fullReport.fixture.homeScore}-${fullReport.fixture.awayScore} (${fullReport.fixture.minute || fullReport.fixture.statusDetail})`
                          : fullReport.fixture.statusDetail}
                      </span>
                      <span className={`px-3 py-1 rounded-full font-bold text-xs ${confidenceBadgeClass(fullReport.dataQuality.level)}`}>
                        Confidence: {fullReport.dataQuality.level} ({fullReport.dataQuality.score}/100)
                      </span>
                    </div>
                  </div>

                  {/* 1. Match Overview & Poisson Probabilities */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <BarChart3 className="w-4 h-4" /> 1. Match Overview &amp; Poisson Probabilities
                      </h4>
                      <div className="text-base font-bold text-white">{fullReport.matchOverview.headline}</div>
                      <p className="text-sm text-zinc-300 leading-relaxed">{fullReport.matchOverview.narrative}</p>

                      <div className="grid grid-cols-3 gap-3 text-center pt-2">
                        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                          <div className="text-xs text-zinc-400 truncate">{fullReport.fixture.homeTeam}</div>
                          <div className="font-mono text-2xl font-bold text-emerald-400">{fullReport.probabilities.homeWin}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            95% CI: {fullReport.probabilities.confidenceIntervals.homeWin[0]}–{fullReport.probabilities.confidenceIntervals.homeWin[1]}%
                          </div>
                        </div>
                        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                          <div className="text-xs text-zinc-400">Draw</div>
                          <div className="font-mono text-2xl font-bold text-white">{fullReport.probabilities.draw}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            95% CI: {fullReport.probabilities.confidenceIntervals.draw[0]}–{fullReport.probabilities.confidenceIntervals.draw[1]}%
                          </div>
                        </div>
                        <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                          <div className="text-xs text-zinc-400 truncate">{fullReport.fixture.awayTeam}</div>
                          <div className="font-mono text-2xl font-bold text-cyan-400">{fullReport.probabilities.awayWin}%</div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            95% CI: {fullReport.probabilities.confidenceIntervals.awayWin[0]}–{fullReport.probabilities.confidenceIntervals.awayWin[1]}%
                          </div>
                        </div>
                      </div>

                      <ul className="space-y-1.5 text-xs text-zinc-300 pt-2 border-t border-zinc-800">
                        {fullReport.matchOverview.keyFactors.map((kf: string, idx: number) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-emerald-400">•</span>
                            <span>{kf}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Target className="w-4 h-4" /> Projected Scorelines
                      </h4>
                      <div className="bg-zinc-950 py-4 rounded-xl border border-zinc-800 text-center">
                        <div className="text-[11px] text-zinc-500 uppercase">Most Likely Score</div>
                        <div className="font-mono text-4xl font-extrabold text-white mt-1">
                          {fullReport.probabilities.mostLikelyScore}
                        </div>
                      </div>
                      <div className="space-y-2">
                        {fullReport.probabilities.topScorelines.map((sc: any) => (
                          <div key={sc.score} className="flex items-center justify-between text-xs bg-zinc-950/70 border border-zinc-800/80 px-3 py-2 rounded-xl">
                            <span className="font-mono font-bold text-white">{sc.score}</span>
                            <span className="font-mono text-emerald-400">{sc.probability}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 2. Goals Analysis & 3. Corners Analysis */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <TrendingUp className="w-4 h-4" /> 2. Goals Analysis (Poisson xG Model)
                      </h4>
                      <p className="text-xs text-zinc-300 leading-relaxed">{fullReport.goalsAnalysis.summary}</p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Home xG (λ)</div>
                          <div className="font-mono text-lg font-bold text-emerald-400">{fullReport.goalsAnalysis.expectedHomeGoals}</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Away xG (λ)</div>
                          <div className="font-mono text-lg font-bold text-cyan-400">{fullReport.goalsAnalysis.expectedAwayGoals}</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Over 2.5 Goals</div>
                          <div className="font-mono text-lg font-bold text-white">{fullReport.goalsAnalysis.over25Probability}%</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Over 1.5 Goals</div>
                          <div className="font-mono text-lg font-bold text-white">{fullReport.goalsAnalysis.over15Probability}%</div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                        <div className="bg-zinc-950/60 p-3 rounded-xl border border-zinc-800/80 space-y-1">
                          <div className="font-bold text-white truncate">{fullReport.fixture.homeTeam}</div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Avg Scored / Conceded:</span>
                            <span className="font-mono text-zinc-200">
                              {fullReport.goalsAnalysis.homeAvgScored ?? 'N/A'} / {fullReport.goalsAnalysis.homeAvgConceded ?? 'N/A'}
                            </span>
                          </div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Weighted Recent PPG:</span>
                            <span className="font-mono text-emerald-400">{fullReport.goalsAnalysis.weightedHomeFormPpg ?? 'N/A'}</span>
                          </div>
                        </div>
                        <div className="bg-zinc-950/60 p-3 rounded-xl border border-zinc-800/80 space-y-1">
                          <div className="font-bold text-white truncate">{fullReport.fixture.awayTeam}</div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Avg Scored / Conceded:</span>
                            <span className="font-mono text-zinc-200">
                              {fullReport.goalsAnalysis.awayAvgScored ?? 'N/A'} / {fullReport.goalsAnalysis.awayAvgConceded ?? 'N/A'}
                            </span>
                          </div>
                          <div className="text-zinc-400 flex justify-between">
                            <span>Weighted Recent PPG:</span>
                            <span className="font-mono text-cyan-400">{fullReport.goalsAnalysis.weightedAwayFormPpg ?? 'N/A'}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Flag className="w-4 h-4" /> 3. Corners Analysis
                      </h4>
                      {fullReport.cornersAnalysis.available ? (
                        <>
                          <p className="text-xs text-zinc-300 leading-relaxed">{fullReport.cornersAnalysis.summary}</p>
                          <div className="grid grid-cols-3 gap-3 text-center text-xs">
                            <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                              <div className="text-[10px] text-zinc-500">Home Avg Won</div>
                              <div className="font-mono text-lg font-bold text-emerald-400">
                                {fullReport.cornersAnalysis.homeAvgCornersFor ?? 'N/A'}
                              </div>
                              <div className="text-[10px] text-zinc-500">{fullReport.cornersAnalysis.homeCornerSamples} samples</div>
                            </div>
                            <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                              <div className="text-[10px] text-zinc-500">Projected Total</div>
                              <div className="font-mono text-lg font-bold text-white">
                                {fullReport.cornersAnalysis.expectedTotalCorners ?? 'N/A'}
                              </div>
                            </div>
                            <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                              <div className="text-[10px] text-zinc-500">Away Avg Won</div>
                              <div className="font-mono text-lg font-bold text-cyan-400">
                                {fullReport.cornersAnalysis.awayAvgCornersFor ?? 'N/A'}
                              </div>
                              <div className="text-[10px] text-zinc-500">{fullReport.cornersAnalysis.awayCornerSamples} samples</div>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs text-amber-200/90 space-y-1.5">
                          <div className="font-bold text-amber-300">Insufficient Corner Statistics in Retrieved Sources</div>
                          <p>{fullReport.cornersAnalysis.summary}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 4. Clean Sheets & 5. BTTS Historical Stats */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Shield className="w-4 h-4" /> 4. Clean-Sheet &amp; Defensive Analysis
                      </h4>
                      <p className="text-xs text-zinc-300 leading-relaxed">{fullReport.cleanSheetAnalysis.summary}</p>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1">
                          <div className="font-bold text-white truncate">{fullReport.fixture.homeTeam}</div>
                          <div className="flex justify-between text-zinc-400">
                            <span>Clean Sheets:</span>
                            <span className="font-mono text-emerald-400 font-bold">
                              {fullReport.cleanSheetAnalysis.homeCleanSheetRate !== null ? `${fullReport.cleanSheetAnalysis.homeCleanSheetRate}%` : 'N/A'}
                            </span>
                          </div>
                          <div className="flex justify-between text-zinc-400">
                            <span>Failed to Score:</span>
                            <span className="font-mono text-rose-400">
                              {fullReport.cleanSheetAnalysis.homeFailedToScoreRate !== null ? `${fullReport.cleanSheetAnalysis.homeFailedToScoreRate}%` : 'N/A'}
                            </span>
                          </div>
                        </div>
                        <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1">
                          <div className="font-bold text-white truncate">{fullReport.fixture.awayTeam}</div>
                          <div className="flex justify-between text-zinc-400">
                            <span>Clean Sheets:</span>
                            <span className="font-mono text-cyan-400 font-bold">
                              {fullReport.cleanSheetAnalysis.awayCleanSheetRate !== null ? `${fullReport.cleanSheetAnalysis.awayCleanSheetRate}%` : 'N/A'}
                            </span>
                          </div>
                          <div className="flex justify-between text-zinc-400">
                            <span>Failed to Score:</span>
                            <span className="font-mono text-rose-400">
                              {fullReport.cleanSheetAnalysis.awayFailedToScoreRate !== null ? `${fullReport.cleanSheetAnalysis.awayFailedToScoreRate}%` : 'N/A'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Activity className="w-4 h-4" /> 5. Both-Teams-Scoring (BTTS) Statistics
                      </h4>
                      <p className="text-xs text-zinc-300 leading-relaxed">{fullReport.bttsAnalysis.summary}</p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Poisson BTTS</div>
                          <div className="font-mono text-lg font-bold text-emerald-400">{fullReport.bttsAnalysis.modelProbability}%</div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Home Hist BTTS</div>
                          <div className="font-mono text-lg font-bold text-white">
                            {fullReport.bttsAnalysis.homeHistoricalBttsPct !== null ? `${fullReport.bttsAnalysis.homeHistoricalBttsPct}%` : 'N/A'}
                          </div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Away Hist BTTS</div>
                          <div className="font-mono text-lg font-bold text-white">
                            {fullReport.bttsAnalysis.awayHistoricalBttsPct !== null ? `${fullReport.bttsAnalysis.awayHistoricalBttsPct}%` : 'N/A'}
                          </div>
                        </div>
                        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">H2H BTTS</div>
                          <div className="font-mono text-lg font-bold text-cyan-400">
                            {fullReport.bttsAnalysis.h2hBttsPct !== null ? `${fullReport.bttsAnalysis.h2hBttsPct}%` : 'N/A'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 6. Team Strengths & Weaknesses + Recent Form / H2H */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Layers className="w-4 h-4" /> 6. Team Strengths &amp; Weaknesses
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-4 space-y-3">
                          <div className="font-bold text-white border-b border-zinc-800 pb-2">{fullReport.fixture.homeTeam}</div>
                          <div>
                            <div className="text-[10px] uppercase text-emerald-400 font-bold mb-1">Strengths</div>
                            <ul className="space-y-1 text-zinc-300">
                              {fullReport.strengthsAndWeaknesses.homeStrengths.map((s: string, i: number) => (
                                <li key={i}>+ {s}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-rose-400 font-bold mb-1">Weaknesses</div>
                            <ul className="space-y-1 text-zinc-400">
                              {fullReport.strengthsAndWeaknesses.homeWeaknesses.map((w: string, i: number) => (
                                <li key={i}>- {w}</li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-4 space-y-3">
                          <div className="font-bold text-white border-b border-zinc-800 pb-2">{fullReport.fixture.awayTeam}</div>
                          <div>
                            <div className="text-[10px] uppercase text-cyan-400 font-bold mb-1">Strengths</div>
                            <ul className="space-y-1 text-zinc-300">
                              {fullReport.strengthsAndWeaknesses.awayStrengths.map((s: string, i: number) => (
                                <li key={i}>+ {s}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-rose-400 font-bold mb-1">Weaknesses</div>
                            <ul className="space-y-1 text-zinc-400">
                              {fullReport.strengthsAndWeaknesses.awayWeaknesses.map((w: string, i: number) => (
                                <li key={i}>- {w}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Clock className="w-4 h-4" /> Recent Form, Venue Splits &amp; Head-to-Head
                      </h4>
                      <p className="text-xs text-zinc-300">{fullReport.h2hAnalysis.summary}</p>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="font-bold text-white truncate">{fullReport.fixture.homeTeam} (Last 5)</div>
                          {fullReport.formAndSplits.homeRecentMatches.length === 0 ? (
                            <div className="text-zinc-500">No recent results stored.</div>
                          ) : (
                            fullReport.formAndSplits.homeRecentMatches.map((rm: any, i: number) => (
                              <div key={i} className="flex items-center justify-between text-[11px] font-mono">
                                <span className={rm.result === 'W' ? 'text-emerald-400 font-bold' : rm.result === 'D' ? 'text-zinc-300' : 'text-rose-400'}>
                                  {rm.result} {rm.goalsFor}-{rm.goalsAgainst}
                                </span>
                                <span className="text-zinc-400 truncate max-w-[115px]">{rm.isHome ? 'vs' : '@'} {rm.opponent}</span>
                              </div>
                            ))
                          )}
                        </div>
                        <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="font-bold text-white truncate">{fullReport.fixture.awayTeam} (Last 5)</div>
                          {fullReport.formAndSplits.awayRecentMatches.length === 0 ? (
                            <div className="text-zinc-500">No recent results stored.</div>
                          ) : (
                            fullReport.formAndSplits.awayRecentMatches.map((rm: any, i: number) => (
                              <div key={i} className="flex items-center justify-between text-[11px] font-mono">
                                <span className={rm.result === 'W' ? 'text-cyan-400 font-bold' : rm.result === 'D' ? 'text-zinc-300' : 'text-rose-400'}>
                                  {rm.result} {rm.goalsFor}-{rm.goalsAgainst}
                                </span>
                                <span className="text-zinc-400 truncate max-w-[115px]">{rm.isHome ? 'vs' : '@'} {rm.opponent}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 7. Player Performance Comparisons & 8. Data Quality Assessment */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Users className="w-4 h-4" /> 7. Player Performance Comparisons
                      </h4>
                      {fullReport.playerComparisons.available && fullReport.playerComparisons.categories.length > 0 ? (
                        <div className="space-y-2.5 text-xs">
                          <div className="text-zinc-400">{fullReport.playerComparisons.note}</div>
                          {fullReport.playerComparisons.categories.map((cat: any) => (
                            <div key={cat.category} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                              <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold">{cat.category}</div>
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <div className="font-semibold text-white">
                                    {cat.homeLeader ? `${cat.homeLeader.name}${cat.homeLeader.position ? ` (${cat.homeLeader.position})` : ''}` : 'Unavailable'}
                                  </div>
                                  <div className="font-mono text-zinc-400">{cat.homeLeader?.value || '—'}</div>
                                </div>
                                <div className="text-right">
                                  <div className="font-semibold text-white">
                                    {cat.awayLeader ? `${cat.awayLeader.name}${cat.awayLeader.position ? ` (${cat.awayLeader.position})` : ''}` : 'Unavailable'}
                                  </div>
                                  <div className="font-mono text-zinc-400">{cat.awayLeader?.value || '—'}</div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs text-amber-200/90">
                          {fullReport.playerComparisons.note}
                        </div>
                      )}
                    </div>

                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl">
                      <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                        <Info className="w-4 h-4" /> 8. Data Quality &amp; Confidence Assessment
                      </h4>
                      <div className="grid grid-cols-4 gap-2 text-center text-xs">
                        <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Home N</div>
                          <div className="font-mono font-bold text-white">{fullReport.dataQuality.homeSampleSize}</div>
                        </div>
                        <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Away N</div>
                          <div className="font-mono font-bold text-white">{fullReport.dataQuality.awaySampleSize}</div>
                        </div>
                        <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">H2H N</div>
                          <div className="font-mono font-bold text-white">{fullReport.dataQuality.h2hSampleSize}</div>
                        </div>
                        <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                          <div className="text-[10px] text-zinc-500">Corners N</div>
                          <div className="font-mono font-bold text-white">{fullReport.dataQuality.cornerSampleSize}</div>
                        </div>
                      </div>

                      {Array.isArray(fullReport.dataQuality.missingDataNotes) && fullReport.dataQuality.missingDataNotes.length > 0 && (
                        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 space-y-1.5 text-xs text-amber-200/90">
                          <div className="font-bold text-amber-300">Sample-Size &amp; Missing-Data Notes</div>
                          <ul className="space-y-1">
                            {fullReport.dataQuality.missingDataNotes.map((n: string, i: number) => (
                              <li key={i}>• {n}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="space-y-1 text-[11px] text-zinc-400 border-t border-zinc-800 pt-3">
                        <div className="font-bold text-zinc-300 uppercase">Statistical Methodology</div>
                        {fullReport.dataQuality.methodology.map((m: string, i: number) => (
                          <div key={i}>• {m}</div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-12 text-center text-sm text-zinc-400">
                  No analyzed fixtures available for the current filter.
                </div>
              )}
            </div>
          )}

          {/* SOURCE DIAGNOSTIC TAB */}
          {activeTab === 'diagnostic' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                  <Terminal className="w-6 h-6 text-emerald-400" />
                  <span>Source Diagnostic Tool</span>
                </h2>
                <p className="text-zinc-400 text-sm">
                  Live backend telemetry for ESPN Global Scorepanel API, OpenFootball 2026-27, Autonomous Analysis Engine, and Sofascore Widget checks.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-1 shadow-xl">
                  <div className="text-xs text-zinc-400 uppercase font-semibold">Total Matches Stored</div>
                  <div className="text-3xl font-extrabold text-emerald-400 font-mono">{diagnostic.totalMatches ?? matchesData.counts.all}</div>
                </div>
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-1 shadow-xl">
                  <div className="text-xs text-zinc-400 uppercase font-semibold">Live Matches</div>
                  <div className="text-3xl font-extrabold text-cyan-400 font-mono">{diagnostic.liveCount ?? matchesData.counts.live}</div>
                </div>
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-1 shadow-xl">
                  <div className="text-xs text-zinc-400 uppercase font-semibold">Today ({diagnostic.lagosToday})</div>
                  <div className="text-3xl font-extrabold text-white font-mono">{diagnostic.todayCount ?? matchesData.counts.today}</div>
                </div>
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-1 shadow-xl">
                  <div className="text-xs text-zinc-400 uppercase font-semibold">Tomorrow ({diagnostic.lagosTomorrow})</div>
                  <div className="text-3xl font-extrabold text-amber-400 font-mono">{diagnostic.tomorrowCount ?? matchesData.counts.tomorrow}</div>
                </div>
                <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-1 shadow-xl">
                  <div className="text-xs text-zinc-400 uppercase font-semibold">Auto-Analyzed</div>
                  <div className="text-3xl font-extrabold text-emerald-300 font-mono">{diagnostic.analytics?.totalAnalyzed ?? analysisIndex.totalAnalyzed}</div>
                </div>
              </div>

              <div className="space-y-4">
                {diagnosticEntries.map(([key, src]: [string, any]) => (
                  <div key={key} className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-3 shadow-xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                      <div className="flex items-center gap-2.5">
                        {src.statusClassification === 'SUCCESS' ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-5 h-5 text-amber-400 shrink-0" />
                        )}
                        <div>
                          <h4 className="font-bold text-white text-sm">{src.sourceName}</h4>
                          <span className="text-[11px] text-zinc-500 font-mono break-all">{src.sourceUrl}</span>
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full font-bold text-[11px] shrink-0 ${
                          src.statusClassification === 'SUCCESS'
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        }`}
                      >
                        {src.statusClassification}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                        <div className="text-[10px] text-zinc-500 uppercase">HTTP Status</div>
                        <div className="font-mono font-bold text-zinc-200">{src.httpStatus ?? 'N/A'}</div>
                      </div>
                      <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                        <div className="text-[10px] text-zinc-500 uppercase">Format</div>
                        <div className="font-mono font-bold text-cyan-400">{src.responseFormat}</div>
                      </div>
                      <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                        <div className="text-[10px] text-zinc-500 uppercase">Records Parsed</div>
                        <div className="font-mono font-bold text-emerald-400">{src.recordsSuccessfullyParsed}</div>
                      </div>
                      <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                        <div className="text-[10px] text-zinc-500 uppercase">Endpoint Accessible</div>
                        <div className="font-mono font-bold text-zinc-200">{src.endpointAccessible ? 'YES' : 'NO'}</div>
                      </div>
                    </div>

                    {src.exactErrorMessage && (
                      <div className="bg-amber-500/10 border border-amber-500/20 p-3 rounded-xl text-xs text-amber-300">
                        <span className="font-bold">Diagnostic Detail: </span>
                        {src.exactErrorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ADMIN DASHBOARD TAB (Strictly limited to somtochidi75@gmail.com) */}
          {activeTab === 'admin' && isAdmin && (
            <AdminDashboard
              settings={siteSettings}
              onSettingsSaved={(newSettings) => setSiteSettings(newSettings)}
              userEmail={currentUser?.email || ADMIN_EMAIL}
            />
          )}
        </main>
      </div>

      {/* Dynamic Live Site Footer (Customizable in Admin Dashboard) */}
      <footer
        style={{ backgroundColor: siteSettings.theme.footerBg || '#09090b' }}
        className="border-t border-zinc-800/80 py-10 px-6 sm:px-10 text-xs text-zinc-400 space-y-6"
      >
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-md">
            <div className="font-extrabold text-sm text-white flex items-center gap-2">
              <span style={{ color: siteSettings.theme.primaryColor }}>{siteSettings.header.brandName}</span>
            </div>
            <p className="text-zinc-400 leading-relaxed text-xs">
              {siteSettings.footer.brandDescription}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 text-xs">
            {siteSettings.footer.contactEmail && (
              <a
                href={`mailto:${siteSettings.footer.contactEmail}`}
                className="text-zinc-300 hover:text-white transition flex items-center gap-1.5"
              >
                <span>Email:</span>
                <span className="font-mono text-emerald-400">{siteSettings.footer.contactEmail}</span>
              </a>
            )}
            {siteSettings.footer.twitterUrl && (
              <a
                href={siteSettings.footer.twitterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-cyan-400 transition flex items-center gap-1"
              >
                <span>Twitter / X</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {siteSettings.footer.telegramUrl && (
              <a
                href={siteSettings.footer.telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-cyan-400 transition flex items-center gap-1"
              >
                <span>Telegram</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        <div className="max-w-7xl mx-auto pt-4 border-t border-zinc-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-zinc-500">
          <p>{siteSettings.footer.disclaimerText}</p>
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setIsTermsModalOpen(true)}
              className="text-emerald-400 hover:underline flex items-center gap-1 font-semibold"
            >
              <FileText className="w-3 h-3" />
              <span>Terms &amp; Conditions</span>
            </button>
            <p>{siteSettings.footer.copyrightText}</p>
          </div>
        </div>
      </footer>

      {/* Authentication Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        initialTab={authInitialTab}
        initialStep={authModalStep}
        pendingProfile={pendingAuthProfile}
        externalError={authExternalError}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthModalStep('auth');
          setPendingAuthProfile(null);
          setAuthExternalError(null);
        }}
        onSuccess={(verifiedProfile) => {
          if (auth.currentUser) {
            setCurrentUser(auth.currentUser);
          }
          if (verifiedProfile) {
            setUserProfile(verifiedProfile);
          }
          setAdminRestrictedNotice(null);
          setIsAuthModalOpen(false);
          setAuthModalStep('auth');
          setPendingAuthProfile(null);
          setAuthExternalError(null);
        }}
      />

      {/* Saved Slips Modal */}
      <SavedSlipsModal
        isOpen={isSavedSlipsModalOpen}
        onClose={() => setIsSavedSlipsModalOpen(false)}
        userId={currentUser?.uid || ''}
      />

      {/* Terms & Conditions Modal */}
      <TermsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
      />

      {/* Match Details Modal (In-Match Stats, Lineups, Player Ratings & H2H) */}
      {detailsModalMatch && (
        <MatchDetailsModal
          match={detailsModalMatch}
          report={detailsModalReport}
          loading={loadingDetailsModal}
          onClose={() => {
            setDetailsModalMatch(null);
            setDetailsModalReport(null);
          }}
          renderCrest={renderCrest}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
