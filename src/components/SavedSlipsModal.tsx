import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  Receipt,
  Trash2,
  Calendar,
  Loader2,
  Download,
  Copy,
  Check,
  Image,
  FileText,
  RefreshCw,
  Smartphone,
  CloudOff,
  Cloud,
} from 'lucide-react';
import { getUserTickets, deleteUserTicket, deleteAllUserTickets } from '../firebase';
import { exportTicketAsPdf, exportTicketAsPng } from '../utils/ticketExport';
import {
  evaluateTicketOutcome,
  type MatchSettlementSnapshot,
} from '../utils/ticketSettlement';
import {
  loadLocalTickets,
  deleteLocalTicket,
  clearAllLocalTickets,
} from '../utils/ticketStorage';

interface SavedSlipsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
}

type StorageTag = 'phone_and_web' | 'phone_only' | 'web_only';

export default function SavedSlipsModal({ isOpen, onClose, userId }: SavedSlipsModalProps) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [clearAllBusy, setClearAllBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [matchSnapshots, setMatchSnapshots] = useState<Record<string, MatchSettlementSnapshot>>({});
  const [checkingOutcomes, setCheckingOutcomes] = useState(false);

  const loadMergedTickets = useCallback(async () => {
    setLoading(true);
    try {
      const localList = loadLocalTickets(userId || null);
      let cloudList: any[] = [];
      if (userId) {
        try {
          cloudList = await getUserTickets(userId);
        } catch (err) {
          console.warn('Failed to load cloud saved slips:', err);
        }
      }

      const localIds = new Set(localList.map((t) => t.ticketId || t.id));
      const cloudIds = new Set(cloudList.map((t) => t.ticketId || t.id));
      const map = new Map<string, any>();

      for (const c of cloudList) {
        const id = c.ticketId || c.id;
        if (!id) continue;
        const tag: StorageTag = localIds.has(id) ? 'phone_and_web' : 'web_only';
        map.set(id, { ...c, _storageLocation: tag });
      }

      for (const l of localList) {
        const id = l.ticketId || l.id;
        if (!id) continue;
        if (!map.has(id)) {
          const tag: StorageTag = cloudIds.has(id) ? 'phone_and_web' : 'phone_only';
          map.set(id, { ...l, _storageLocation: tag });
        }
      }

      const merged = Array.from(map.values()).sort((a, b) =>
        String(b.createdAt || b.generatedAt || '').localeCompare(String(a.createdAt || a.generatedAt || ''))
      );
      setTickets(merged);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmDeleteId(null);
    setConfirmClearAllOpen(false);
    loadMergedTickets();
  }, [isOpen, loadMergedTickets]);

  const allMatchIdsKey = useMemo(() => {
    const ids = new Set<string>();
    tickets.forEach((t) => {
      if (Array.isArray(t.legs)) {
        t.legs.forEach((l: any) => {
          if (l?.matchId) ids.add(String(l.matchId));
        });
      }
    });
    return Array.from(ids).sort().join(',');
  }, [tickets]);

  const refreshOutcomes = useCallback(async () => {
    if (!allMatchIdsKey) return;
    const matchIds = allMatchIdsKey.split(',').filter(Boolean);
    if (matchIds.length === 0) return;
    setCheckingOutcomes(true);
    try {
      const res = await fetch('/api/tickets/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchIds }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.matches) {
          setMatchSnapshots((prev) => ({ ...prev, ...data.matches }));
        }
      }
    } catch {
      // ignore transient network error
    } finally {
      setCheckingOutcomes(false);
    }
  }, [allMatchIdsKey]);

  useEffect(() => {
    if (!isOpen || !allMatchIdsKey) return;
    refreshOutcomes();
    const timer = setInterval(refreshOutcomes, 45000);
    return () => clearInterval(timer);
  }, [isOpen, allMatchIdsKey, refreshOutcomes]);

  if (!isOpen) return null;

  const handleDelete = async (ticket: any, deleteCloud: boolean) => {
    const ticketId = ticket.ticketId || ticket.id;
    if (!ticketId) return;
    setDeletingId(ticketId);
    try {
      deleteLocalTicket(ticketId, userId || null);
      if (deleteCloud && userId && ticket._storageLocation !== 'phone_only') {
        await deleteUserTicket(ticketId);
      }

      if (deleteCloud || ticket._storageLocation === 'phone_only' || !userId) {
        setTickets((prev) => prev.filter((t) => t.ticketId !== ticketId && t.id !== ticketId));
      } else {
        // Deleted from phone only, but still exists in cloud
        setTickets((prev) =>
          prev
            .map((t) =>
              t.ticketId === ticketId || t.id === ticketId
                ? t._storageLocation === 'phone_and_web'
                  ? { ...t, _storageLocation: 'web_only' }
                  : null
                : t
            )
            .filter(Boolean)
        );
      }
      setConfirmDeleteId(null);
    } catch (err) {
      console.error('Delete slip error:', err);
      setStatusMessage('Failed to delete ticket from cloud storage.');
      setTimeout(() => setStatusMessage(null), 4000);
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAll = async (deleteCloud: boolean) => {
    setClearAllBusy(true);
    try {
      clearAllLocalTickets(userId || null);
      if (deleteCloud && userId) {
        const count = await deleteAllUserTickets(userId);
        setTickets([]);
        setStatusMessage(
          `Deleted all tickets from this phone and ${count} saved ticket${count === 1 ? '' : 's'} from your web account.`
        );
      } else {
        setTickets((prev) =>
          prev
            .filter((t) => t._storageLocation === 'web_only' || t._storageLocation === 'phone_and_web')
            .filter((t) => Boolean(userId) && t._storageLocation !== 'phone_only')
            .map((t) => ({ ...t, _storageLocation: 'web_only' as StorageTag }))
        );
        setStatusMessage('Deleted all tickets stored on this phone/browser.');
      }
      setConfirmClearAllOpen(false);
    } catch (err) {
      console.error('Clear all tickets error:', err);
      setStatusMessage('Cleared local phone tickets; cloud clear encountered an error.');
    } finally {
      setClearAllBusy(false);
      setTimeout(() => setStatusMessage(null), 5000);
    }
  };

  const handleCopySlip = (t: any) => {
    const isRemix = t.ticketMode === 'remix' || t.modeLabel === 'Remix (Max Success Rate)';
    const isAutoSurest =
      isRemix || t.ticketMode === 'auto-surest' || t.modeLabel === 'Target Odds Only (Auto-Surest)';
    const isPerLeg =
      !isAutoSurest &&
      (t.ticketMode === 'per-leg' ||
        t.ticketMode === 'target-odds' ||
        t.modeLabel === 'Each-Leg Success' ||
        t.modeLabel === 'Target Odds + Per-Leg Success');
    const modeLabel =
      t.modeLabel ||
      (isRemix
        ? 'Remix (Max Success Rate)'
        : isAutoSurest
          ? 'Target Odds Only (Auto-Surest)'
          : isPerLeg
            ? 'Each-Leg Success'
            : 'Estimated Ticket Success');
    const targetRate = isAutoSurest ? undefined : (t.targetSuccessRate ?? t.minSuccessRate);
    const settlement = evaluateTicketOutcome(t.legs || [], matchSnapshots);
    const lines = [
      `Ticket: ${t.ticketId} [${modeLabel}] • ${settlement.overallIcon} ${settlement.overallLabel}`,
      `Combined Odds: ${Number(t.actualCombinedOdds).toFixed(2)}x`,
      ...(targetRate !== undefined
        ? [isPerLeg ? `Per-Leg Minimum Success Rate: ${targetRate}%+` : `Target Ticket Success Rate: ${targetRate}%`]
        : isAutoSurest
          ? ['Selection Mode: Auto-Surest (highest probability outcomes)']
          : []),
      ...(isPerLeg && t.minLegSuccessPct !== undefined ? [`Lowest Leg Success Rate: ${t.minLegSuccessPct}%`] : []),
      `Estimated Combined Success Rate: ${t.estimatedTicketSuccessPct || 0}%`,
      ...(t.legs || []).map((l: any, i: number) => {
        const key = l.selectionId || `${l.matchId || 'leg'}-${i}`;
        const legOutcome = settlement.legResults[key];
        const statusPart = legOutcome ? ` [${legOutcome.icon} ${legOutcome.label}${legOutcome.scoreText ? ` ${legOutcome.scoreText}` : ''}]` : '';
        return `${i + 1}. ${l.homeTeam} vs ${l.awayTeam} — ${l.predictionLabel || l.shortPick} @ ${Number(l.decimalOdds).toFixed(2)} (Leg Success: ${l.probabilityPct || l.estimatedProb || 0}%)${statusPart}`;
      }),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    const id = t.ticketId || t.id;
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExportJson = (t: any) => {
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t.ticketId || 'ticket'}.json`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleExportPng = async (t: any) => {
    const id = t.ticketId || t.id;
    setExportingId(`${id}:png`);
    try {
      const result = await exportTicketAsPng(t);
      if (result === 'shared') {
        setStatusMessage(`Shared ${t.ticketId || 'ticket'} PNG image.`);
        setTimeout(() => setStatusMessage(null), 3000);
      } else if (result === 'downloaded') {
        setStatusMessage(`Exported ${t.ticketId || 'ticket'} PNG image.`);
        setTimeout(() => setStatusMessage(null), 3000);
      }
    } catch (err: any) {
      setStatusMessage(err?.message || 'Failed to export PNG image.');
      setTimeout(() => setStatusMessage(null), 4000);
    } finally {
      setExportingId(null);
    }
  };

  const handleExportPdf = (t: any) => {
    exportTicketAsPdf(t);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
      <div className="relative w-full max-w-2xl max-h-[85vh] flex flex-col bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Your Saved Game Slips</h2>
              <p className="text-xs text-zinc-400">
                {userId
                  ? 'Synced across this phone/browser and your web account'
                  : 'Saved on this phone/browser local storage'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {tickets.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={refreshOutcomes}
                  disabled={checkingOutcomes}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-cyan-300 text-xs font-bold transition disabled:opacity-50"
                  title="Refresh live & finished leg outcomes"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingOutcomes ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh Outcomes</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAllOpen((prev) => !prev)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-xs font-bold transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All</span>
                </button>
              </>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 transition"
              aria-label="Close saved slips modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Clear All Confirmation Banner */}
        {confirmClearAllOpen && (
          <div className="mx-6 mt-4 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 space-y-2.5">
            <div className="text-xs text-rose-100">
              <div className="font-extrabold text-sm text-white">Clear All Tickets</div>
              <p className="text-rose-200/85 mt-0.5">
                Delete tickets only on this phone/browser, or remove them completely from both this phone and your web account so they do not return on reload.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={clearAllBusy}
                onClick={() => handleClearAll(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-bold transition disabled:opacity-50"
              >
                <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                <span>Delete on This Phone/Browser Only</span>
              </button>
              {userId && (
                <button
                  type="button"
                  disabled={clearAllBusy}
                  onClick={() => handleClearAll(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition disabled:opacity-50"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  <span>Delete Completely (Phone + Web Account)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmClearAllOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white transition"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {statusMessage && (
          <div className="mx-6 mt-4 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 text-xs font-semibold">
            {statusMessage}
          </div>
        )}

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {loading ? (
            <div className="py-12 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400 mx-auto" />
              <p className="text-xs text-zinc-400">Loading your saved slips...</p>
            </div>
          ) : tickets.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Receipt className="w-10 h-10 text-zinc-600 mx-auto" />
              <div className="text-sm font-bold text-white">No Saved Slips Yet</div>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                Generate game tickets and save them to your account or this phone to track live outcomes (`✅` / `❌`) here.
              </p>
            </div>
          ) : (
            tickets.map((t) => {
              const id = t.ticketId || t.id;
              const isRemix = t.ticketMode === 'remix' || t.modeLabel === 'Remix (Max Success Rate)';
              const isAutoSurest =
                isRemix ||
                t.ticketMode === 'auto-surest' ||
                t.modeLabel === 'Target Odds Only (Auto-Surest)';
              const isPerLeg =
                !isAutoSurest &&
                (t.ticketMode === 'per-leg' ||
                  t.ticketMode === 'target-odds' ||
                  t.modeLabel === 'Each-Leg Success' ||
                  t.modeLabel === 'Target Odds + Per-Leg Success');
              const modeLabel =
                t.modeLabel ||
                (isRemix
                  ? 'Remix (Max Success Rate)'
                  : isAutoSurest
                    ? 'Target Odds Only (Auto-Surest)'
                    : isPerLeg
                      ? 'Each-Leg Success'
                      : 'Estimated Ticket Success');
              const targetRate = isAutoSurest ? undefined : (t.targetSuccessRate ?? t.minSuccessRate);
              const settlement = evaluateTicketOutcome(t.legs || [], matchSnapshots);
              const storageTag: StorageTag = t._storageLocation || (userId ? 'web_only' : 'phone_only');

              return (
                <div
                  key={id}
                  className={`bg-zinc-900/80 border rounded-2xl p-5 space-y-3 ${
                    settlement.overallStatus === 'WON'
                      ? 'border-emerald-500/45'
                      : settlement.overallStatus === 'LOST'
                      ? 'border-rose-500/40'
                      : isRemix
                      ? 'border-fuchsia-500/35'
                      : isAutoSurest
                      ? 'border-cyan-500/35'
                      : isPerLeg
                      ? 'border-indigo-500/35'
                      : 'border-zinc-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                    <div>
                      <div className="text-xs font-mono font-bold text-emerald-400 flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md font-sans text-[10px] font-extrabold uppercase tracking-wider border ${
                            isRemix
                              ? 'bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-300'
                              : isAutoSurest
                              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                              : isPerLeg
                              ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          }`}
                        >
                          {modeLabel}
                        </span>
                        <span>{t.ticketId}</span>
                        <span className="text-zinc-600">•</span>
                        <span className="text-white font-extrabold">{Number(t.actualCombinedOdds).toFixed(2)}x Combined Odds</span>
                        {targetRate !== undefined && (
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                              isPerLeg
                                ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            {isPerLeg ? `Per-Leg Min: ${targetRate}%+` : `Target Ticket: ${targetRate}%`}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[11px] font-bold">
                          Est. Combined: {t.estimatedTicketSuccessPct ?? 0}%
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-1.5 mt-1.5">
                        <Calendar className="w-3 h-3 text-zinc-500" />
                        <span>{t.createdAt ? new Date(t.createdAt).toLocaleString('en-GB') : 'Saved'}</span>
                        <span>•</span>
                        <span>{t.legCount || t.legs?.length || 0} selections</span>
                        {isPerLeg && t.minLegSuccessPct !== undefined && t.minLegSuccessPct !== null && (
                          <>
                            <span>•</span>
                            <span className="text-indigo-300 font-semibold">Lowest leg: {t.minLegSuccessPct}%</span>
                          </>
                        )}
                        <span>•</span>
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300">
                          {storageTag === 'phone_and_web' ? (
                            <>
                              <Cloud className="w-2.5 h-2.5 text-emerald-400" />
                              <span>Phone + Web</span>
                            </>
                          ) : storageTag === 'phone_only' ? (
                            <>
                              <Smartphone className="w-2.5 h-2.5 text-cyan-400" />
                              <span>Phone Only</span>
                            </>
                          ) : (
                            <>
                              <Cloud className="w-2.5 h-2.5 text-indigo-400" />
                              <span>Web Account</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopySlip(t)}
                        className="flex items-center gap-1 text-xs text-zinc-300 hover:text-emerald-300 px-2.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 transition"
                        title="Copy slip summary"
                      >
                        {copiedId === id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportPng(t)}
                        disabled={exportingId === `${id}:png`}
                        className="flex items-center gap-1 text-xs text-zinc-300 hover:text-emerald-300 px-2.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 transition disabled:opacity-50"
                        title="Export slip as PNG image"
                      >
                        <Image className="w-3.5 h-3.5" />
                        <span>PNG</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportPdf(t)}
                        className="flex items-center gap-1 text-xs text-zinc-300 hover:text-amber-300 px-2.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 transition"
                        title="Export slip as PDF document"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportJson(t)}
                        className="flex items-center gap-1 text-xs text-zinc-300 hover:text-cyan-300 px-2.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 transition"
                        title="Export slip JSON"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId((prev) => (prev === id ? null : id))}
                        disabled={deletingId === id}
                        className="flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Per-Ticket Quick Confirmation */}
                  {confirmDeleteId === id && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-rose-100 font-semibold">
                        Confirm delete {t.ticketId}:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {storageTag !== 'web_only' && (
                          <button
                            type="button"
                            disabled={deletingId === id}
                            onClick={() => handleDelete(t, false)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold transition"
                          >
                            <Smartphone className="w-3 h-3" />
                            <span>This Phone Only</span>
                          </button>
                        )}
                        {userId && storageTag !== 'phone_only' && (
                          <button
                            type="button"
                            disabled={deletingId === id}
                            onClick={() => handleDelete(t, true)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold transition"
                          >
                            <CloudOff className="w-3 h-3" />
                            <span>Phone + Web Account (Permanent)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-zinc-400 hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Overall Ticket Outcome Bar */}
                  <div
                    className={`rounded-xl px-3.5 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      settlement.overallStatus === 'WON'
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                        : settlement.overallStatus === 'LOST'
                        ? 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                        : settlement.overallStatus === 'LIVE'
                        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                    }`}
                  >
                    <span className="font-bold flex items-center gap-1.5">
                      <span>{settlement.overallIcon === 'LIVE' ? '🔴 LIVE' : settlement.overallIcon}</span>
                      <span>{settlement.overallLabel}</span>
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-emerald-300">✅ {settlement.wonCount}</span>
                      <span className="text-rose-300">❌ {settlement.lostCount}</span>
                      <span className="text-zinc-400">⏳ {settlement.pendingCount}</span>
                    </div>
                  </div>

                  {/* Legs preview with per-game ✅ / ❌ outcomes */}
                  <div className="space-y-2">
                    {(t.legs || []).map((leg: any, idx: number) => {
                      const legKey = leg.selectionId || `${leg.matchId || 'leg'}-${idx}`;
                      const legOutcome = settlement.legResults[legKey];
                      return (
                        <div
                          key={`${legKey}-${idx}`}
                          className={`flex items-center justify-between gap-2 text-xs bg-zinc-950/70 px-3.5 py-2.5 rounded-xl border ${
                            legOutcome?.status === 'WON'
                              ? 'border-emerald-500/35'
                              : legOutcome?.status === 'LOST'
                              ? 'border-rose-500/35'
                              : legOutcome?.status === 'LIVE'
                              ? 'border-cyan-500/35'
                              : 'border-zinc-800/80'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-zinc-300 font-semibold truncate">
                                {leg.homeTeam} vs {leg.awayTeam}
                              </span>
                              {legOutcome && (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    legOutcome.status === 'WON'
                                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                      : legOutcome.status === 'LOST'
                                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                                      : legOutcome.status === 'LIVE'
                                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                                      : legOutcome.status === 'VOID'
                                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                                  }`}
                                >
                                  <span>{legOutcome.icon}</span>
                                  <span>{legOutcome.label}</span>
                                  {legOutcome.scoreText && (
                                    <span className="font-mono text-white">({legOutcome.scoreText})</span>
                                  )}
                                </span>
                              )}
                            </div>
                            <span className={`text-[11px] font-bold block ${isPerLeg ? 'text-indigo-300' : 'text-emerald-300'}`}>
                              {leg.predictionLabel || leg.shortPick}
                            </span>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <div className="font-mono font-bold text-white">{Number(leg.decimalOdds).toFixed(2)}</div>
                            <div
                              className={`text-[10px] font-mono font-semibold ${
                                isPerLeg ? 'text-indigo-300' : 'text-zinc-400'
                              }`}
                            >
                              Leg Success: {leg.probabilityPct || leg.estimatedProb}%
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
