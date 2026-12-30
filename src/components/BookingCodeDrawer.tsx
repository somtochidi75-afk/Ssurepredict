import React, { useState } from 'react';
import { X, Search, Loader2, ArrowRight, AlertTriangle, CheckCircle2, Info, Ticket } from 'lucide-react';
import { lookupShareCode } from '../firebase';
import {
  REMIX_MIN_CONFIDENCE_PCT,
  buildSlipBlueprint,
  classifySelectionMarketStyle,
  deduplicateDecodedLegs,
  formatRemixMarketStyleLabel,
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

interface BookingCodeDrawerProps {
  open: boolean;
  sport: 'football' | 'basketball';
  onClose: () => void;
  onSendToRemix: (
    pattern: RemixPattern,
    totalOdds: number | null,
    legCount: number,
    note?: string,
    decodedLegs?: DecodedBookingSelection[]
  ) => void;
}

const SPORTSBOOK_OPTIONS: { value: SupportedBookingSportsbook; label: string }[] = [
  { value: 'auto', label: 'Auto Detect / SurePredict' },
  { value: 'surepredict', label: 'SurePredict Share Code (SP-XXXX)' },
  { value: 'sportybet_ng', label: 'SportyBet Nigeria' },
  { value: 'bet9ja', label: 'Bet9ja' },
  { value: 'msport', label: 'MSport' },
  { value: '1xbet', label: '1xBet' },
];

export const BookingCodeDrawer: React.FC<BookingCodeDrawerProps> = ({
  open,
  sport,
  onClose,
  onSendToRemix,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [sportsbook, setSportsbook] = useState<SupportedBookingSportsbook>('auto');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BookingCodeLookupResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const code = normalizeBookingCode(codeInput);
    setCodeInput(code);
    setErrorMsg(null);
    setResult(null);

    if (!code || code.length < 3) {
      setErrorMsg('Enter a valid booking code or SurePredict share code (e.g., SP-AB12CD).');
      return;
    }

    setLoading(true);
    try {
      // 1. Always resolve internal SurePredict share codes (SP-XXXX) via Firestore first
      if (isSurePredictShareCode(code) || sportsbook === 'surepredict') {
        const shareDoc = await lookupShareCode(code);
        if (!shareDoc) {
          setErrorMsg(`No SurePredict slip was found for code "${code}". Double-check the code or try an external sportsbook option.`);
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

        const pattern = sanitizeRemixPattern({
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

        setResult({
          ok: true,
          code: shareDoc.code,
          sportsbook: 'surepredict',
          sourceLabel: `SurePredict Slip (${shareDoc.code})`,
          totalOdds: blueprint.totalOdds ?? shareDoc.actualCombinedOdds,
          legCount: deduped.length,
          oddsNote: 'Live odds may have moved since this share code was saved.',
          detectedMarkets: pattern?.allowedMarketStyles || [],
          legs: deduped,
          blueprint,
          remixPattern: pattern || undefined,
          createdAt: shareDoc.createdAt,
          sport: shareDoc.sport,
        });
        return;
      }

      // 2. External sportsbook lookup via server-side /api/codes/lookup with timeout guard
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      let resp: Response;
      try {
        resp = await fetch('/api/codes/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, sportsbook, sport }),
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
        setErrorMsg('The server returned an unexpected response while checking that code. Please try again.');
        return;
      }

      if (!data.ok) {
        setErrorMsg(
          data.errorMessage ||
            'Could not load that booking code. It may be expired, invalid, or use unsupported markets.'
        );
        return;
      }

      setResult(data);
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      setErrorMsg(
        isAbort
          ? 'Code lookup timed out. Please retry in a moment.'
          : err?.message || 'Unable to look up that booking code right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendToRemix = () => {
    if (!result?.remixPattern) return;
    onSendToRemix(
      result.remixPattern,
      result.totalOdds ?? result.remixPattern.totalOdds ?? null,
      result.remixPattern.legCount,
      result.sourceLabel
        ? `Loaded from ${result.sourceLabel}. Lock markets verified — corners, cards, and handicaps excluded.`
        : undefined,
      result.legs || []
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-700/80 bg-[#0d1320] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              <Ticket className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Load / Convert Booking Code</h3>
              <p className="text-xs text-slate-400">
                Decode a SurePredict share code (SP-XXXX) or sportsbook code and send straight to Remix.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            aria-label="Close booking code drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleLookup} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Booking / Share Code
              </label>
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(normalizeBookingCode(e.target.value))}
                placeholder="e.g. SP-AB12CD or B9J4X1"
                maxLength={32}
                className="w-full rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider text-white placeholder:text-slate-500 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Source Sportsbook (Optional)
              </label>
              <select
                value={sportsbook}
                onChange={(e) => setSportsbook(e.target.value as SupportedBookingSportsbook)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
              >
                {SPORTSBOOK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !codeInput.trim()}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking Code…
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                Look Up Selections
              </>
            )}
          </button>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200 leading-relaxed">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && result.ok && (
            <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span className="text-sm font-bold text-white">
                    {result.sourceLabel || result.code}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-slate-200">
                    {result.legs?.length || result.legCount || 0} Legs
                  </span>
                  {result.totalOdds ? (
                    <span className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-emerald-300 font-mono">
                      {result.totalOdds.toFixed(2)}x
                    </span>
                  ) : null}
                </div>
              </div>

              {result.oddsNote && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-[11px] text-slate-300">
                  <Info className="h-3.5 w-3.5 shrink-0 text-sky-400 mt-0.5" />
                  <span>{result.oddsNote}</span>
                </div>
              )}

              {result.detectedMarkets && result.detectedMarkets.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Locked Market Styles for Remix
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {result.detectedMarkets.map((st) => (
                      <span
                        key={st}
                        className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200"
                      >
                        {formatRemixMarketStyleLabel(st)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {result.legs && result.legs.length > 0 && (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60">
                  {result.legs.map((leg, idx) => (
                    <div key={`${leg.match}-${idx}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100 truncate">{leg.match}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {leg.market}: <span className="text-slate-200">{leg.selection}</span>
                          {!leg.supported && (
                            <span className="ml-1.5 text-amber-400">(excluded from Remix)</span>
                          )}
                        </div>
                      </div>
                      {leg.odds ? (
                        <span className="shrink-0 font-mono font-semibold text-emerald-300">
                          {leg.odds.toFixed(2)}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] text-slate-500">—</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={!result.remixPattern}
                onClick={handleSendToRemix}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-50 px-4 py-2.5 text-sm font-bold text-slate-950 transition-all shadow-lg shadow-emerald-950/50"
              >
                <span>Send to Remix</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-relaxed">
            External sportsbook codes require a configured lookup provider on the server; SurePredict share codes (<span className="font-mono text-slate-400">SP-XXXX</span>) work anytime across devices.
          </p>
        </form>
      </div>
    </div>
  );
};
