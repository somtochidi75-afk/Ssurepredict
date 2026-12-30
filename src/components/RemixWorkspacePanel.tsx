import React, { useCallback, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Share2,
  Shuffle,
  Smartphone,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
  Search,
} from 'lucide-react';
import { createShareCodeForTicket, lookupShareCode, saveUserTicket } from '../firebase';
import { exportTicketAsPdf, exportTicketAsPng } from '../utils/ticketExport';
import { saveLocalTicket } from '../utils/ticketStorage';
import { formatWhyProbabilityLines } from '../utils/formatWhyProbability';
import {
  ALLOWED_REMIX_STYLE_VALUES,
  REMIX_MIN_CONFIDENCE_PCT,
  buildSlipBlueprint,
  classifySelectionMarketStyle,
  computeRemixToleranceBand,
  deduplicateDecodedLegs,
  formatRemixComparisonSummary,
  formatRemixMarketStyleLabel,
  formatRemixOddsCompact,
  isHardBlockedRemixStyle,
  isSurePredictShareCode,
  normalizeBookingCode,
  normalizeRemixMarketStyle,
  sanitizeRemixPattern,
  type BookingCodeLookupResult,
  type DecodedBookingSelection,
  type RemixMarketStyle,
  type RemixPattern,
  type SupportedBookingSportsbook,
} from '../utils/remixPattern';
import {
  encodeScheduleScopeFromDates,
  formatMultiScheduleScopeLabel,
  getTodayIsoInTimezone,
  parseScheduleDates,
  toggleSelectedDate,
} from '../utils/scheduleDates';
import CompetitionMultiSelect from './CompetitionMultiSelect';

interface WeekDayOption {
  date: string;
  weekdayShort: string;
  dayNum: number;
  label: string;
  count: number;
}

interface RemixWorkspacePanelProps {
  sport: 'football' | 'basketball';
  currentUser: User | null;
  onRequireAuth: () => void;
  displayCounts: { today: number; tomorrow?: number; all: number };
  displayWeekDays: WeekDayOption[];
  competitions: { id: string; name: string; count: number }[];
  renderCrest: (logoUrl: string | null, teamName: string, sizeClass?: string) => React.ReactNode;
  fetchJsonWithRetry: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  onOpenBookingDrawer: () => void;
  externalPattern: RemixPattern | null;
  externalNote: string | null;
  externalLegs?: DecodedBookingSelection[];
  onExternalPatternConsumed: () => void;
  onTicketUpdated?: (ticket: any | null) => void;
  initialTicket?: any | null;
}

const BOOKING_SOURCES: { value: SupportedBookingSportsbook; label: string }[] = [
  { value: 'auto', label: 'Auto Detect / SurePredict' },
  { value: 'surepredict', label: 'SurePredict (SP-XXXX)' },
  { value: 'sportybet_ng', label: 'SportyBet Nigeria' },
  { value: 'bet9ja', label: 'Bet9ja' },
  { value: 'msport', label: 'MSport' },
  { value: '1xbet', label: '1xBet' },
];

const FOOTBALL_SELECTABLE_STYLES: RemixMarketStyle[] = [
  'over_1_5',
  'over_2_5',
  'over_0_5',
  'over_3_5',
  'under_3_5',
  'under_2_5',
  'under_4_5',
  'double_chance_1x',
  'double_chance_x2',
  'double_chance_12',
  '1x2_1up',
  'home_win',
  'away_win',
  'draw',
  'btts_yes',
  'btts_no',
  'draw_no_bet',
];

const BASKETBALL_SELECTABLE_STYLES: RemixMarketStyle[] = [
  'basketball_moneyline',
  'basketball_total_over',
  'basketball_total_under',
];

async function downscaleSlipImage(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });
    const srcW = img.width || 1;
    const srcH = img.height || 1;
    const maxW = 1080;
    const maxH = 2200;
    const scale = Math.min(1, maxW / srcW, maxH / srcH);
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not supported on this device.');
    }
    ctx.drawImage(img, 0, 0, width, height);
    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, 0.8);
    return { dataUrl, mimeType };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const RemixWorkspacePanel: React.FC<RemixWorkspacePanelProps> = ({
  sport,
  currentUser,
  onRequireAuth,
  displayCounts,
  displayWeekDays,
  competitions,
  renderCrest,
  fetchJsonWithRetry,
  onOpenBookingDrawer: _onOpenBookingDrawer,
  externalPattern,
  externalNote,
  externalLegs = [],
  onExternalPatternConsumed,
  onTicketUpdated,
  initialTicket = null,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pattern, setPattern] = useState<RemixPattern | null>(null);
  const [scannedLegs, setScannedLegs] = useState<DecodedBookingSelection[]>([]);
  const [showAllScannedLegs, setShowAllScannedLegs] = useState(false);
  const [lockedStyles, setLockedStyles] = useState<RemixMarketStyle[]>([]);
  const [styleToAdd, setStyleToAdd] = useState<RemixMarketStyle>(
    sport === 'basketball' ? 'basketball_moneyline' : 'over_1_5'
  );
  const [targetOdds, setTargetOdds] = useState('3.5');
  const [requestedLegs, setRequestedLegs] = useState(5);
  const [scope, setScope] = useState<string>('all');
  const [selectedComps, setSelectedComps] = useState<string[]>([]);
  const [variationSeed, setVariationSeed] = useState(0);

  // Collapsed-by-default inline "Load / Convert Booking Code" drawer state
  const [codeDrawerExpanded, setCodeDrawerExpanded] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeSportsbook, setCodeSportsbook] = useState<SupportedBookingSportsbook>('auto');
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeResult, setCodeResult] = useState<BookingCodeLookupResult | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<any | null>(initialTicket);
  const [swappingMatchId, setSwappingMatchId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [creatingShare, setCreatingShare] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);

  const selectableStyles =
    sport === 'basketball' ? BASKETBALL_SELECTABLE_STYLES : FOOTBALL_SELECTABLE_STYLES;

  // Apply external pattern pushed from BookingCodeDrawer ("Send to Remix")
  React.useEffect(() => {
    if (!externalPattern) return;
    const clean = sanitizeRemixPattern(externalPattern);
    if (clean) {
      setPattern(clean);
      setLockedStyles(clean.allowedMarketStyles);
      setRequestedLegs(Math.max(1, Math.min(30, clean.legCount || 5)));
      if (clean.totalOdds && clean.totalOdds >= 1.1) {
        setTargetOdds(String(clean.totalOdds));
      }
      setScannedLegs(Array.isArray(externalLegs) ? externalLegs : []);
      setShowAllScannedLegs(false);
      setScanError(null);
      setScanWarning(externalNote || null);
      setGenError(null);
      setCodeDrawerExpanded(false);
    }
    onExternalPatternConsumed();
  }, [externalPattern, externalNote, externalLegs, onExternalPatternConsumed]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleInlineCodeLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const code = normalizeBookingCode(codeInput);
    setCodeInput(code);
    setCodeError(null);
    setCodeResult(null);

    if (!code || code.length < 3) {
      setCodeError('Enter a valid booking code or SurePredict share code (e.g., SP-AB12CD).');
      return;
    }

    setCodeLoading(true);
    try {
      if (isSurePredictShareCode(code) || codeSportsbook === 'surepredict') {
        const shareDoc = await lookupShareCode(code);
        if (!shareDoc) {
          setCodeError(`No SurePredict slip was found for "${code}". Check the code or select another sportsbook.`);
          return;
        }
        const mappedLegs: DecodedBookingSelection[] = shareDoc.legs.map((l: any) => {
          const matchText = String(
            l.match || (l.homeTeam && l.awayTeam ? `${l.homeTeam} vs ${l.awayTeam}` : '')
          ).trim();
          const marketText = String(l.market || '').trim();
          const selText = String(l.selection || '').trim();
          let style = normalizeRemixMarketStyle(String(l.mirroredMarketStyle || ''));
          if (style === 'unknown') {
            style = classifySelectionMarketStyle(marketText, selText, shareDoc.sport);
          }
          const oddsNum = Number(l.odds);
          return {
            match: matchText || 'Saved selection',
            competition: l.competition ? String(l.competition) : undefined,
            market: marketText || formatRemixMarketStyleLabel(style),
            selection: selText || formatRemixMarketStyleLabel(style),
            marketStyle: style,
            odds: Number.isFinite(oddsNum) && oddsNum >= 1.01 ? Number(oddsNum.toFixed(2)) : null,
            supported: !isHardBlockedRemixStyle(style),
          };
        });
        const deduped = deduplicateDecodedLegs(mappedLegs);
        const supported = deduped.filter((l) => l.supported && !isHardBlockedRemixStyle(l.marketStyle));
        const blueprint = buildSlipBlueprint(supported, shareDoc.actualCombinedOdds);
        const explicitAllowed = (shareDoc.allowedMarketStyles || [])
          .map((s) => normalizeRemixMarketStyle(String(s)))
          .filter((s) => !isHardBlockedRemixStyle(s));
        const allowedStyles = Array.from(
          new Set<RemixMarketStyle>([...(Object.keys(blueprint.marketMix) as RemixMarketStyle[]), ...explicitAllowed])
        );
        const builtPattern = sanitizeRemixPattern({
          source: 'booking_code',
          sourceLabel: `SurePredict ${shareDoc.code}`,
          totalOdds: blueprint.totalOdds ?? shareDoc.actualCombinedOdds,
          legCount: supported.length || shareDoc.legCount || 1,
          allowedMarketStyles: allowedStyles,
          marketMix: blueprint.marketMix,
          minConfidencePct: REMIX_MIN_CONFIDENCE_PCT,
          oddsBandMin: blueprint.oddsBandMin,
          oddsBandMax: blueprint.oddsBandMax,
          originalMatches: deduped.map((l) => l.match).filter(Boolean),
        });
        setCodeResult({
          ok: true,
          code: shareDoc.code,
          sportsbook: 'surepredict',
          sourceLabel: `SurePredict (${shareDoc.code})`,
          totalOdds: blueprint.totalOdds ?? shareDoc.actualCombinedOdds,
          legCount: deduped.length,
          oddsNote: 'Live odds may have moved since this share code was saved.',
          detectedMarkets: builtPattern?.allowedMarketStyles || [],
          legs: deduped,
          blueprint,
          remixPattern: builtPattern || undefined,
          sport: shareDoc.sport,
        });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      let resp: Response;
      try {
        resp = await fetch('/api/codes/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, sportsbook: codeSportsbook, sport }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const rawText = await resp.text();
      let data: BookingCodeLookupResult | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
      if (!data) {
        setCodeError('Unexpected response from the booking-code service. Please retry.');
        return;
      }
      if (!data.ok) {
        setCodeError(data.errorMessage || 'Code was expired, invalid, or uses unsupported markets.');
        return;
      }
      setCodeResult(data);
    } catch (err: any) {
      setCodeError(
        err?.name === 'AbortError'
          ? 'Code lookup timed out. Please retry in a moment.'
          : err?.message || 'Unable to look up that booking code right now.'
      );
    } finally {
      setCodeLoading(false);
    }
  };

  const applyInlineCodeToRemix = () => {
    if (!codeResult?.remixPattern) return;
    const clean = sanitizeRemixPattern(codeResult.remixPattern);
    if (!clean) return;
    setPattern(clean);
    setLockedStyles(clean.allowedMarketStyles);
    setRequestedLegs(Math.max(1, Math.min(30, clean.legCount || 5)));
    if (clean.totalOdds && clean.totalOdds >= 1.1) {
      setTargetOdds(String(clean.totalOdds));
    }
    setScannedLegs(Array.isArray(codeResult.legs) ? codeResult.legs : []);
    setShowAllScannedLegs(false);
    setScanError(null);
    setScanWarning(
      codeResult.sourceLabel
        ? `Loaded from ${codeResult.sourceLabel} — corners, cards, and handicaps excluded.`
        : null
    );
    setCodeDrawerExpanded(false);
    showTempFeedback(`Loaded ${clean.legCount} legs into Remix!`);
  };

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file || scanning) return;
    setScanError(null);
    setScanWarning(null);
    setGenError(null);

    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setScanError('Upload a JPEG, PNG, or WebP screenshot of your winning slip.');
      return;
    }

    setScanning(true);
    try {
      const { dataUrl, mimeType } = await downscaleSlipImage(file);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      let resp: Response;
      try {
        resp = await fetch('/api/ticket/remix-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: dataUrl, mimeType, sport }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const rawText = await resp.text();
      let data: any = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!data) {
        setScanWarning('Could not read the server response. You can still lock exact markets manually below.');
        return;
      }

      if (!data.ok) {
        setScanWarning(
          data.errorMessage ||
            'Could not extract that screenshot automatically. Lock your exact markets manually below or load a booking code.'
        );
        return;
      }

      const cleanPattern = sanitizeRemixPattern(data.remixPattern);
      if (cleanPattern) {
        setPattern(cleanPattern);
        setLockedStyles(cleanPattern.allowedMarketStyles);
        setRequestedLegs(Math.max(1, Math.min(30, cleanPattern.legCount || 5)));
        if (cleanPattern.totalOdds && cleanPattern.totalOdds >= 1.1) {
          setTargetOdds(String(cleanPattern.totalOdds));
        }
      }
      setScannedLegs(Array.isArray(data.legs) ? data.legs : []);
      if (data.oddsWarning) {
        setScanWarning(data.oddsWarning);
      } else if (Array.isArray(data.blockedRemoved) && data.blockedRemoved.length > 0) {
        setScanWarning(
          `Excluded unsupported markets (${data.blockedRemoved.map(formatRemixMarketStyleLabel).join(', ')}). Only mirrored eligible markets were locked.`
        );
      } else {
        showTempFeedback(
          `Scanned ${cleanPattern?.legCount || 0} unique legs and locked ${cleanPattern?.allowedMarketStyles.length || 0} exact market styles.`
        );
      }
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      setScanWarning(
        isAbort
          ? 'Slip scan timed out before finishing. Select your locked markets manually below or try a smaller screenshot.'
          : 'Slip scanning is temporarily busy. Lock your exact markets manually below or load a booking code.'
      );
    } finally {
      setScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const addLockedStyle = (st: RemixMarketStyle) => {
    if (isHardBlockedRemixStyle(st) || !ALLOWED_REMIX_STYLE_VALUES.includes(st)) return;
    setLockedStyles((prev) => (prev.includes(st) ? prev : [...prev, st]));
  };

  const removeLockedStyle = (st: RemixMarketStyle) => {
    setLockedStyles((prev) => prev.filter((item) => item !== st));
  };

  const buildActiveRemixPattern = useCallback((): RemixPattern | null => {
    const cleanStyles = lockedStyles.filter((st) => !isHardBlockedRemixStyle(st));
    if (cleanStyles.length === 0) return null;
    const oddsNum = Number(targetOdds);
    const filteredMix: Record<string, number> = {};
    if (pattern?.marketMix) {
      for (const [k, v] of Object.entries(pattern.marketMix)) {
        if (cleanStyles.includes(k as RemixMarketStyle) && v > 0) {
          filteredMix[k] = v;
        }
      }
    }
    return sanitizeRemixPattern({
      source: pattern?.source || 'manual',
      sourceLabel: pattern?.sourceLabel || 'Custom Locked Pattern',
      totalOdds: Number.isFinite(oddsNum) && oddsNum >= 1.1 ? oddsNum : null,
      legCount: Math.max(1, Math.min(30, Number(requestedLegs) || cleanStyles.length)),
      allowedMarketStyles: cleanStyles,
      marketMix: filteredMix,
      minConfidencePct: REMIX_MIN_CONFIDENCE_PCT,
      oddsBandMin: pattern?.oddsBandMin ?? null,
      oddsBandMax: pattern?.oddsBandMax ?? null,
      originalMatches: pattern?.originalMatches || [],
    });
  }, [lockedStyles, targetOdds, requestedLegs, pattern]);

  const handleGenerate = async (seedOverride?: number) => {
    setGenError(null);
    setShareCode(null);
    const activePattern = buildActiveRemixPattern();
    if (!activePattern) {
      setGenError('Upload a winning slip, load a booking code, or add at least one locked market style first.');
      return;
    }

    const nextSeed = seedOverride !== undefined ? seedOverride : variationSeed;
    setGenerating(true);
    try {
      const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
      const dates = parseScheduleDates(undefined, scope, lagosToday);
      const endpoint =
        sport === 'basketball' ? '/api/basketball/ticket/generate' : '/api/ticket/generate';
      const compParam = selectedComps.length > 0 ? selectedComps.join(',') : 'ALL';
      const targetNum = Math.max(1.1, Number(targetOdds) || activePattern.totalOdds || 3.5);

      const result = await fetchJsonWithRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sport,
          ticketMode: 'remix',
          targetOdds: targetNum,
          minSuccessRate: REMIX_MIN_CONFIDENCE_PCT,
          targetSuccessRate: REMIX_MIN_CONFIDENCE_PCT,
          scheduleScope: scope,
          ...(dates.length > 0 ? { dates } : {}),
          competition: compParam,
          competitions: selectedComps,
          variationSeed: nextSeed,
          remixPattern: activePattern,
        }),
      });

      const finalTicket = { ...result, sport, ticketMode: 'remix' };
      setVariationSeed(nextSeed);
      setTicket(finalTicket);
      onTicketUpdated?.(finalTicket);
    } catch (err: any) {
      setGenError(err?.message || 'Unable to generate remixed slip right now.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSwapLeg = async (leg: any) => {
    const activePattern = buildActiveRemixPattern();
    if (!activePattern || !ticket) return;
    setSwappingMatchId(leg.matchId);
    setGenError(null);
    try {
      const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
      const dates = parseScheduleDates(undefined, scope, lagosToday);
      const endpoint =
        sport === 'basketball' ? '/api/basketball/ticket/swap-leg' : '/api/ticket/swap-leg';
      const compParam = selectedComps.length > 0 ? selectedComps.join(',') : 'ALL';
      const currentLegs = Array.isArray(ticket.legs) ? ticket.legs : [];

      const res = await fetchJsonWithRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketMode: 'remix',
          matchId: leg.matchId,
          currentSelectionId: leg.selectionId,
          currentOdds: leg.decimalOdds,
          targetSuccessRate: REMIX_MIN_CONFIDENCE_PCT,
          scheduleScope: scope,
          ...(dates.length > 0 ? { dates } : {}),
          competition: compParam,
          competitions: selectedComps,
          excludedMatchIds: currentLegs.map((l: any) => l.matchId).filter(Boolean),
          excludedSelectionIds: currentLegs.map((l: any) => l.selectionId).filter(Boolean),
          remixPattern: activePattern,
        }),
      });

      if (res?.leg) {
        const nextLegs = currentLegs.map((l: any) =>
          l.selectionId === leg.selectionId ? res.leg : l
        );
        const rawOdds = nextLegs.reduce((acc: number, l: any) => acc * (Number(l.decimalOdds) || 1), 1);
        const probProduct = nextLegs.reduce(
          (acc: number, l: any) => acc * ((Number(l.probabilityPct) || 72) / 100),
          1
        );
        const avgProb =
          Math.round((nextLegs.reduce((a: number, l: any) => a + (Number(l.probabilityPct) || 0), 0) / nextLegs.length) * 10) / 10;
        const minProb = Math.round(Math.min(...nextLegs.map((l: any) => Number(l.probabilityPct) || 0)) * 10) / 10;
        const updated = {
          ...ticket,
          actualCombinedOdds: Math.round(rawOdds * 100) / 100,
          estimatedTicketSuccessPct: Math.round(probProduct * 1000) / 10,
          averageLegSuccessPct: avgProb,
          minLegSuccessPct: minProb,
          legCount: nextLegs.length,
          legs: nextLegs,
        };
        setTicket(updated);
        onTicketUpdated?.(updated);
      }
    } catch (err: any) {
      setGenError(err?.message || 'No alternative qualifying match found in your locked Remix markets.');
    } finally {
      setSwappingMatchId(null);
    }
  };

  const handleRemoveLeg = (selectionId: string) => {
    if (!ticket) return;
    const nextLegs = (ticket.legs || []).filter((l: any) => l.selectionId !== selectionId);
    if (nextLegs.length === 0) {
      setTicket(null);
      onTicketUpdated?.(null);
      return;
    }
    const rawOdds = nextLegs.reduce((acc: number, l: any) => acc * (Number(l.decimalOdds) || 1), 1);
    const probProduct = nextLegs.reduce(
      (acc: number, l: any) => acc * ((Number(l.probabilityPct) || 72) / 100),
      1
    );
    const updated = {
      ...ticket,
      actualCombinedOdds: Math.round(rawOdds * 100) / 100,
      estimatedTicketSuccessPct: Math.round(probProduct * 1000) / 10,
      legCount: nextLegs.length,
      legs: nextLegs,
    };
    setTicket(updated);
    onTicketUpdated?.(updated);
  };

  const handleSave = async (localOnly = false) => {
    if (!ticket || !ticket.legs?.length) return;
    const payload = {
      ...ticket,
      ticketMode: 'remix',
      modeLabel: 'Remix Winning Slip',
      targetSuccessRate: REMIX_MIN_CONFIDENCE_PCT,
    };
    if (localOnly) {
      saveLocalTicket(payload, currentUser?.uid);
      showTempFeedback('Saved remixed slip to this phone!');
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
      showTempFeedback('Saved remixed slip to Phone & Web!');
    } catch {
      showTempFeedback('Saved locally (cloud sync failed).');
    }
  };

  const handleCreateShareCode = async () => {
    if (!ticket || !ticket.legs?.length) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setCreatingShare(true);
    try {
      const code = await createShareCodeForTicket(ticket, currentUser.uid, sport);
      setShareCode(code);
      try {
        await navigator.clipboard.writeText(code);
        showTempFeedback(`Share code ${code} created & copied!`);
      } catch {
        showTempFeedback(`Share code ${code} created!`);
      }
    } catch (err: any) {
      setGenError(err?.message || 'Could not create a share code right now.');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleCopy = () => {
    if (!ticket?.legs?.length) return;
    const lines = [
      `SurePredict Remix Slip (${ticket.ticketId}) • Combined Odds: ${Number(ticket.actualCombinedOdds).toFixed(2)}x`,
      `Locked Markets: ${(ticket.mirroredMarketStyles || lockedStyles).map(formatRemixMarketStyleLabel).join(', ')}`,
      ...(ticket.legs || []).map(
        (l: any, idx: number) =>
          `${idx + 1}. ${l.homeTeam} vs ${l.awayTeam} — ${l.predictionLabel} @ ${Number(l.decimalOdds).toFixed(2)} (${l.probabilityPct}%)`
      ),
    ];
    navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopiedTicket(true);
    setTimeout(() => setCopiedTicket(false), 2000);
  };

  const handleExportJson = () => {
    if (!ticket) return;
    const blob = new Blob([JSON.stringify(ticket, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ticket.ticketId || 'remix-slip'}.json`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const lagosToday = getTodayIsoInTimezone('Africa/Lagos');
  const activeDates = parseScheduleDates(undefined, scope, lagosToday);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Configuration Card */}
      <div className="lg:col-span-5 bg-zinc-900/75 border border-fuchsia-500/30 rounded-2xl p-5 space-y-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-fuchsia-400" />
              <span>Remix Winning Slip</span>
            </h3>
            <p className="text-[11px] text-zinc-400 mt-1">
              Mirror exact market types across different {REMIX_MIN_CONFIDENCE_PCT}%+ upcoming fixtures — never adds corners, cards, handicaps, or weak filler picks.
            </p>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg bg-fuchsia-500/15 border border-fuchsia-500/40 text-[10px] font-extrabold uppercase tracking-wider text-fuchsia-300">
            Exact Lock
          </span>
        </div>

        {/* Upload Dropzone + Load Booking Code */}
        <div className="space-y-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={scanning}
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-2xl border border-dashed border-fuchsia-500/50 bg-fuchsia-500/5 hover:bg-fuchsia-500/10 px-4 py-5 text-center transition disabled:opacity-60"
          >
            {scanning ? (
              <div className="flex flex-col items-center gap-2 text-fuchsia-200">
                <Loader2 className="w-6 h-6 animate-spin text-fuchsia-400" />
                <span className="text-xs font-bold">Scanning winning slip markets &amp; odds…</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5">
                <Upload className="w-6 h-6 text-fuchsia-400" />
                <span className="text-xs font-extrabold text-white">Upload Winning Slip Screenshot</span>
                <span className="text-[11px] text-zinc-400">JPEG, PNG, or WebP (max 4 MB) • auto-deduplicates 1 leg per match</span>
              </div>
            )}
          </button>

          {/* Collapsed-by-default Inline "Load / Convert Booking Code" Drawer */}
          <div className="rounded-xl border border-emerald-500/35 bg-zinc-950/75 overflow-hidden">
            <button
              type="button"
              onClick={() => setCodeDrawerExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/10 transition"
              aria-expanded={codeDrawerExpanded}
            >
              <span className="flex items-center gap-2">
                <Ticket className="w-3.5 h-3.5" />
                <span>Load / Convert Booking Code</span>
              </span>
              <span className="flex items-center gap-1 text-[10px] font-mono text-zinc-400">
                <span>SP-XXXX • Books</span>
                {codeDrawerExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </button>

            {codeDrawerExpanded && (
              <form onSubmit={handleInlineCodeLookup} className="border-t border-zinc-800/80 p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(normalizeBookingCode(e.target.value))}
                    placeholder="SP-AB12CD or B9J4X1"
                    maxLength={32}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-mono uppercase tracking-wider text-white placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                  />
                  <select
                    value={codeSportsbook}
                    onChange={(e) => setCodeSportsbook(e.target.value as SupportedBookingSportsbook)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                  >
                    {BOOKING_SOURCES.map((src) => (
                      <option key={src.value} value={src.value}>
                        {src.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={codeLoading || !codeInput.trim()}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-3 py-2 text-xs font-bold text-zinc-950 transition"
                >
                  {codeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  <span>{codeLoading ? 'Looking up code…' : 'Decode Booking Code'}</span>
                </button>
                {codeError && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 leading-relaxed">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" />
                    <span>{codeError}</span>
                  </div>
                )}
                {codeResult && codeResult.ok && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-white truncate">{codeResult.sourceLabel || codeResult.code}</span>
                      <span className="font-mono text-emerald-300 shrink-0">
                        {codeResult.legs?.length || codeResult.legCount || 0} legs
                        {codeResult.totalOdds ? ` • ${codeResult.totalOdds.toFixed(2)}x` : ''}
                      </span>
                    </div>
                    {codeResult.oddsNote && (
                      <div className="flex items-start gap-1.5 text-[10px] text-zinc-400">
                        <Info className="w-3 h-3 shrink-0 text-sky-400 mt-0.5" />
                        <span>{codeResult.oddsNote}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={applyInlineCodeToRemix}
                      className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-3 py-1.5 text-xs font-bold text-emerald-200 transition"
                    >
                      <span>Send to Remix</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>

        {scanError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{scanError}</span>
          </div>
        )}

        {scanWarning && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
            <span>{scanWarning}</span>
          </div>
        )}

        {/* Scanned Slip Summary Card matching screenshot layout */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/85 overflow-hidden divide-y divide-zinc-800/80">
          {/* Top Slip Title Bar */}
          <div className="px-3.5 py-3 flex items-center justify-between gap-2 bg-zinc-900/60">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white truncate">
                {pattern?.sourceLabel
                  ? `${pattern.sourceLabel} winning multiple slip with ${scannedLegs.length > 0 ? scannedLegs.length : requestedLegs} legs`
                  : `Winning multiple slip with ${requestedLegs} legs`}
              </div>
              {pattern && pattern.originalMatches.length > 0 && (
                <div className="text-[10px] text-zinc-400 mt-0.5">
                  {pattern.originalMatches.length} original match{pattern.originalMatches.length === 1 ? '' : 'es'} excluded from remix
                </div>
              )}
            </div>
            {Number(targetOdds) >= 1.1 && (
              <span className="shrink-0 rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 font-mono text-[11px] font-extrabold text-emerald-300">
                {Number(targetOdds).toFixed(2)}x
              </span>
            )}
          </div>

          {/* LOCKED SLIP MARKETS / No extras added */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-fuchsia-400" />
                <span>LOCKED SLIP MARKETS</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-fuchsia-500/15 border border-fuchsia-500/35 px-2 py-0.5 text-[10px] font-bold text-fuchsia-200">
                  No extras added
                </span>
                {lockedStyles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLockedStyles([])}
                    className="text-[10px] text-zinc-500 hover:text-rose-300 transition font-semibold"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {lockedStyles.length === 0 ? (
              <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2 text-[11px] text-zinc-500">
                Upload a winning slip, decode a booking code, or add exact market types below.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {lockedStyles.map((st) => (
                  <span
                    key={st}
                    className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-bold text-fuchsia-200"
                  >
                    <span>{formatRemixMarketStyleLabel(st)}</span>
                    <button
                      type="button"
                      onClick={() => removeLockedStyle(st)}
                      className="hover:text-white"
                      aria-label={`Remove ${formatRemixMarketStyleLabel(st)}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-0.5">
              <select
                value={styleToAdd}
                onChange={(e) => setStyleToAdd(e.target.value as RemixMarketStyle)}
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-white focus:border-fuchsia-500/60 focus:outline-none"
              >
                {selectableStyles.map((st) => (
                  <option key={st} value={st}>
                    {formatRemixMarketStyleLabel(st)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => addLockedStyle(styleToAdd)}
                className="flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 text-xs font-bold text-white transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* Numbered Leg Rows with Odds */}
          {scannedLegs.length > 0 && (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-0.5">
                <span>Detected Slip Legs ({scannedLegs.length})</span>
                {scannedLegs.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllScannedLegs((prev) => !prev)}
                    className="text-fuchsia-300 hover:underline font-semibold normal-case"
                  >
                    {showAllScannedLegs ? 'Show fewer' : `Show all ${scannedLegs.length}`}
                  </button>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-zinc-900/40">
                {(showAllScannedLegs ? scannedLegs : scannedLegs.slice(0, 8)).map((leg, idx) => (
                  <div
                    key={`${leg.match}-${idx}`}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="shrink-0 w-5 h-5 rounded-md bg-zinc-800 text-[10px] font-mono font-bold text-zinc-300 flex items-center justify-center mt-0.5">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-100 truncate">{leg.match}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400 mt-0.5">
                          <span className="truncate">{leg.market}: {leg.selection}</span>
                          {!leg.supported && (
                            <span className="text-amber-400 font-semibold">(excluded)</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-xs text-emerald-300">
                      {leg.odds ? leg.odds.toFixed(2) : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Editable Target Total Odds + Leg Count pinned at bottom of slip card */}
          <div className="p-3.5 bg-zinc-900/50 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                Target Total Odds
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={1.1}
                  max={5000}
                  step={0.01}
                  value={targetOdds}
                  onChange={(e) => setTargetOdds(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-mono font-extrabold text-emerald-300 focus:border-fuchsia-500 focus:outline-none"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500 font-mono">x</span>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                Leg Count
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={requestedLegs}
                onChange={(e) => setRequestedLegs(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-mono font-extrabold text-white focus:border-fuchsia-500 focus:outline-none"
              />
            </div>
          </div>
          {(() => {
            const liveBand = computeRemixToleranceBand(
              requestedLegs,
              Number(targetOdds) || 3.5,
              sport === 'basketball' ? 20 : 30,
            );
            return (
              <p className="text-[10px] text-zinc-400 font-medium pt-0.5">
                Flexible target band: <span className="text-zinc-200 font-mono">~{liveBand.minLegs}–{liveBand.maxLegs} legs</span> (±15%) •{' '}
                <span className="text-emerald-300 font-mono">~{formatRemixOddsCompact(liveBand.minOdds)}x–{formatRemixOddsCompact(liveBand.maxOdds)}x</span> (±18%)
              </p>
            );
          })()}
        </div>

        {/* Multi-select Dates */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-zinc-400">Dates ({formatMultiScheduleScopeLabel(scope)})</span>
            <button
              type="button"
              onClick={() => setScope('all')}
              className="text-fuchsia-300 hover:underline font-semibold"
            >
              All Upcoming ({displayCounts.all})
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['today', 'tomorrow', 'all'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setScope(preset)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                  scope === preset
                    ? 'bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-200'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                {preset === 'today' ? 'Today' : preset === 'tomorrow' ? 'Tomorrow' : 'All Upcoming'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {displayWeekDays.map((day) => {
              const selected = activeDates.includes(day.date);
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => {
                    const nextDates = toggleSelectedDate(activeDates, day.date);
                    setScope(encodeScheduleScopeFromDates(nextDates, lagosToday));
                  }}
                  className={`px-2 py-1 rounded-md border text-[10px] font-semibold transition ${
                    selected
                      ? 'bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {day.label} ({day.count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Multi-select Competitions */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-zinc-400">Competitions Filter</div>
          <CompetitionMultiSelect
            competitions={competitions}
            selectedIds={selectedComps}
            onChange={setSelectedComps}
            sport={sport}
          />
        </div>

        <button
          type="button"
          disabled={generating || lockedStyles.length === 0}
          onClick={() => handleGenerate(variationSeed)}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-emerald-500 hover:from-fuchsia-500 hover:to-emerald-400 disabled:opacity-50 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-fuchsia-950/40 transition"
        >
          {generating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Building Remixed Slip…</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Generate Remixed Slip ({REMIX_MIN_CONFIDENCE_PCT}%+ Only)</span>
            </>
          )}
        </button>

        {genError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{genError}</span>
          </div>
        )}
      </div>

      {/* Right Remixed Output Panel */}
      <div className="lg:col-span-7 bg-zinc-900/75 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span>Mirrored Slip Preview</span>
            </h3>
            <p className="text-xs text-zinc-400">
              Different fixtures strictly locked to your winning slip&apos;s market formula ({REMIX_MIN_CONFIDENCE_PCT}%+ floor).
            </p>
          </div>
          {ticket && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={generating}
                onClick={() => handleGenerate(variationSeed + 1)}
                className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 text-xs font-bold text-white transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                <span>Regenerate</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTicket(null);
                  setShareCode(null);
                  onTicketUpdated?.(null);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-300 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Ticket</span>
              </button>
            </div>
          )}
        </div>

        {feedback && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{feedback}</span>
          </div>
        )}

        {shareCode && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs text-cyan-200">
            <span>
              Share Code: <strong className="font-mono text-white tracking-wider">{shareCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(shareCode).catch(() => {})}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 font-bold text-cyan-100"
            >
              Copy Code
            </button>
          </div>
        )}

        {!ticket ? (
          <div className="py-16 text-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/40 space-y-2 px-6">
            <Sparkles className="w-8 h-8 text-fuchsia-400/70 mx-auto" />
            <div className="text-sm font-bold text-white">Ready to Remix a Winning Pattern</div>
            <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
              Upload a winning slip screenshot, load a booking code (<span className="font-mono text-zinc-300">SP-XXXX</span> or sportsbook), or select your locked markets on the left to mirror high-confidence upcoming games.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Summary Metrics */}
            {(() => {
              const refLegs = Number(ticket.remixRequestedLegs || requestedLegs || ticket.legCount || 1);
              const refOdds = Number(ticket.remixReferenceOdds || ticket.targetOdds || Number(targetOdds) || ticket.actualCombinedOdds || 1);
              const actualOdds = Number(ticket.actualCombinedOdds || 1);
              const actualLegs = Number(ticket.legCount || 0);
              const band = computeRemixToleranceBand(refLegs, refOdds, sport === 'basketball' ? 20 : 30);
              const legMin = Number(ticket.remixLegMin || band.minLegs);
              const legMax = Number(ticket.remixLegMax || band.maxLegs);
              const oddsMin = Number(ticket.remixOddsMin || band.minOdds);
              const oddsMax = Number(ticket.remixOddsMax || band.maxOdds);
              const withinLegs = actualLegs >= legMin && actualLegs <= legMax;
              const withinOdds = actualOdds >= oddsMin && actualOdds <= oddsMax;
              const withinBoth = actualLegs > 0 && withinLegs && withinOdds;
              const comparisonText = formatRemixComparisonSummary(actualOdds, actualLegs, refOdds, refLegs);

              return (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">Combined Odds</div>
                      <div className="text-lg font-mono font-extrabold text-emerald-400">
                        {actualOdds.toFixed(2)}x
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono">
                        ref ~{formatRemixOddsCompact(refOdds)}x
                      </div>
                    </div>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">Matched Legs</div>
                      <div className="text-lg font-mono font-extrabold text-white">
                        {actualLegs}
                        <span className="text-xs text-zinc-500"> / {refLegs} ref</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono">
                        band ~{legMin}–{legMax}
                      </div>
                    </div>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">Avg Leg Prob</div>
                      <div className="text-lg font-mono font-extrabold text-cyan-300">
                        {ticket.averageLegSuccessPct || 0}%
                      </div>
                    </div>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                      <div className="text-[10px] font-bold uppercase text-zinc-500">Lowest Leg</div>
                      <div className="text-lg font-mono font-extrabold text-fuchsia-300">
                        {ticket.minLegSuccessPct || 0}%
                      </div>
                    </div>
                  </div>

                  {actualLegs > 0 && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        withinBoth
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                          : 'border-zinc-700 bg-zinc-950/90 text-zinc-200'
                      }`}
                    >
                      <span className="font-semibold">{comparisonText}</span>
                      <span className="text-[10px] font-mono opacity-80">
                        Accepted: ~{legMin}–{legMax} legs • ~{formatRemixOddsCompact(oddsMin)}x–{formatRemixOddsCompact(oddsMax)}x
                      </span>
                    </div>
                  )}
                </>
              );
            })()}

            {ticket.note && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200 leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <span>{ticket.note}</span>
              </div>
            )}

            {/* Remixed Legs List — "Why This Probability?" ALWAYS retained and visible */}
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {(ticket.legs || []).map((leg: any, idx: number) => (
                <div
                  key={leg.selectionId || `${leg.matchId}-${idx}`}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-zinc-400">
                        <span className="text-fuchsia-300 font-mono">#{idx + 1}</span>
                        <span>{leg.competition}</span>
                        <span>• {leg.date} {leg.kickoff}</span>
                        {leg.mirroredMarketLabel && (
                          <span className="px-2 py-0.5 rounded-md bg-fuchsia-500/15 border border-fuchsia-500/40 text-fuchsia-200">
                            Mirrored: {leg.mirroredMarketLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {renderCrest(leg.homeLogo, leg.homeTeam, 'w-4 h-4')}
                        <span className="text-sm font-bold text-white truncate">
                          {leg.homeTeam} vs {leg.awayTeam}
                        </span>
                        {renderCrest(leg.awayLogo, leg.awayTeam, 'w-4 h-4')}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] font-bold text-emerald-400 uppercase">
                          {leg.marketLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-300">
                          {leg.predictionLabel}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div className="text-base font-mono font-extrabold text-emerald-400">
                        {Number(leg.decimalOdds).toFixed(2)}
                      </div>
                      <div className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono font-bold text-cyan-300">
                        {leg.probabilityPct}%
                      </div>
                    </div>
                  </div>

                  {/* Plain-English Why This Probability? */}
                  <div className="rounded-lg border border-cyan-500/20 bg-zinc-900/75 p-2.5 text-[11px] text-zinc-300 leading-relaxed space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                      Why This Probability?
                    </div>
                    {formatWhyProbabilityLines(leg).slice(0, 4).map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={swappingMatchId === leg.matchId}
                      onClick={() => handleSwapLeg(leg)}
                      className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 font-semibold transition"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>{swappingMatchId === leg.matchId ? 'Swapping…' : 'Swap'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveLeg(leg.selectionId)}
                      className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 transition"
                      aria-label="Remove leg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Save / Share Code / Export Actions */}
            {ticket.legs?.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition"
                >
                  <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Phone Only</span>
                </button>
                <button
                  type="button"
                  disabled={creatingShare}
                  onClick={handleCreateShareCode}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-bold transition disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{creatingShare ? 'Creating…' : 'Share Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                >
                  {copiedTicket ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedTicket ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportTicketAsPng(ticket)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-fuchsia-300" />
                  <span>PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportTicketAsPdf(ticket)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-300" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-bold transition"
                >
                  <Download className="w-3.5 h-3.5 text-sky-300" />
                  <span>JSON</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default RemixWorkspacePanel;
