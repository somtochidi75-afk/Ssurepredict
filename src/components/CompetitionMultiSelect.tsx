import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Filter, Search, X } from 'lucide-react';
import {
  BASKETBALL_REGION_ORDER,
  FOOTBALL_REGION_ORDER,
  getCompetitionRegion,
} from '../utils/competitionRegions';

export interface CompetitionOption {
  id: string;
  name: string;
  count: number;
  region?: string;
}

interface CompetitionMultiSelectProps {
  competitions: CompetitionOption[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  accent?: 'emerald' | 'indigo' | 'cyan' | 'amber';
  sport?: 'football' | 'basketball';
}

export default function CompetitionMultiSelect({
  competitions,
  selectedIds,
  onChange,
  accent = 'emerald',
  sport = 'football',
}: CompetitionMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const isAll = selectedIds.length === 0;

  const enrichedCompetitions = useMemo(
    () =>
      competitions.map((c) => ({
        ...c,
        region: c.region || getCompetitionRegion(c.id, c.name, sport),
      })),
    [competitions, sport]
  );

  const competitionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of enrichedCompetitions) map.set(c.id, c.name);
    return map;
  }, [enrichedCompetitions]);

  const filteredCompetitions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return enrichedCompetitions;
    return enrichedCompetitions.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.region.toLowerCase().includes(q)
    );
  }, [enrichedCompetitions, search]);

  const groupedCompetitions = useMemo(() => {
    const order = sport === 'basketball' ? BASKETBALL_REGION_ORDER : FOOTBALL_REGION_ORDER;
    const buckets = new Map<string, typeof filteredCompetitions>();
    for (const c of filteredCompetitions) {
      const key = c.region || 'Other';
      const arr = buckets.get(key) || [];
      arr.push(c);
      buckets.set(key, arr);
    }
    const orderedKeys = [
      ...order.filter((k) => buckets.has(k)),
      ...Array.from(buckets.keys()).filter((k) => !order.includes(k as any)),
    ];
    return orderedKeys.map((region) => ({
      region,
      items: (buckets.get(region) || []).sort((a, b) => b.count - a.count),
    }));
  }, [filteredCompetitions, sport]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const toggleCompetition = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const resetAll = () => {
    onChange([]);
    setSearch('');
  };

  const accentBorder =
    accent === 'indigo'
      ? 'border-indigo-500/50 text-indigo-300'
      : accent === 'cyan'
        ? 'border-cyan-500/50 text-cyan-300'
        : 'border-emerald-500/50 text-emerald-300';
  const accentBadge =
    accent === 'indigo'
      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/35'
      : accent === 'cyan'
        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';
  const accentCheck =
    accent === 'indigo'
      ? 'bg-indigo-500 border-indigo-400 text-white'
      : accent === 'cyan'
        ? 'bg-cyan-500 border-cyan-400 text-zinc-950'
        : 'bg-emerald-500 border-emerald-400 text-zinc-950';
  const accentChip =
    accent === 'indigo'
      ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-200 hover:bg-indigo-500/20'
      : accent === 'cyan'
        ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/20'
        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/20';

  const triggerSummary = isAll
    ? 'All Competitions'
    : selectedIds.length === 1
    ? competitionNameMap.get(selectedIds[0]) || selectedIds[0]
    : `${selectedIds.length} competitions selected`;

  return (
    <div ref={containerRef} className="relative space-y-2">
      <div
        className={`flex items-center gap-2 bg-zinc-950 border rounded-xl px-3 py-2 transition ${
          open
            ? accent === 'indigo'
              ? 'border-indigo-500/60'
              : accent === 'cyan'
                ? 'border-cyan-500/60'
                : 'border-emerald-500/60'
            : 'border-zinc-800 hover:border-zinc-700'
        }`}
      >
        <Filter className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="Competitions Filter"
          className="flex-1 flex items-center justify-between gap-2 text-left text-xs text-zinc-200 focus:outline-none min-w-0"
        >
          <span className="truncate font-medium">
            {triggerSummary}
            {isAll && competitions.length > 0 && (
              <span className="text-zinc-500 font-normal ml-1">({competitions.length})</span>
            )}
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            {!isAll && (
              <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${accentBadge}`}>
                {selectedIds.length}
              </span>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
        {!isAll && (
          <button
            type="button"
            onClick={resetAll}
            title="Clear / Reset to All Competitions"
            aria-label="Reset to All Competitions"
            className="p-0.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact active selection chips when filtered */}
      {!isAll && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selectedIds.slice(0, 4).map((id) => {
            const name = competitionNameMap.get(id) || id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleCompetition(id)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-medium transition max-w-[180px] ${accentChip}`}
                title={`Remove ${name}`}
              >
                <span className="truncate">{name}</span>
                <X className="w-2.5 h-2.5 shrink-0 opacity-75" />
              </button>
            );
          })}
          {selectedIds.length > 4 && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="px-2 py-0.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-400 hover:text-zinc-200 transition"
            >
              +{selectedIds.length - 4} more
            </button>
          )}
          <button
            type="button"
            onClick={resetAll}
            className="text-[10px] font-semibold text-zinc-400 hover:text-white underline underline-offset-2 ml-auto transition"
          >
            Reset to All
          </button>
        </div>
      )}

      {/* Multi-Select Dropdown Panel */}
      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 right-0 z-30 mt-1 rounded-xl bg-zinc-950 border border-zinc-700/90 shadow-2xl overflow-hidden"
        >
          {/* Search input */}
          <div className="p-2 border-b border-zinc-800/90">
            <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search leagues, cups, countries..."
                className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="text-zinc-500 hover:text-zinc-200"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* All Competitions toggle + Clear/Reset */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800/80 bg-zinc-900/50">
            <button
              type="button"
              onClick={resetAll}
              className={`flex items-center gap-2 text-xs font-semibold transition ${
                isAll ? 'text-white' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                  isAll ? accentCheck : 'border-zinc-600 bg-zinc-950'
                }`}
              >
                {isAll && <Check className="w-3 h-3 stroke-[3]" />}
              </span>
              <span>All Competitions</span>
              <span className="text-[10px] text-zinc-500 font-normal">({competitions.length})</span>
            </button>
            {!isAll && (
              <button
                type="button"
                onClick={resetAll}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border transition ${accentBorder} hover:bg-zinc-900`}
              >
                Clear ({selectedIds.length})
              </button>
            )}
          </div>

          {/* Scrollable Region-Grouped Checkbox List */}
          <div className="max-h-64 overflow-y-auto">
            {groupedCompetitions.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                No competitions match &ldquo;{search}&rdquo;
              </div>
            ) : (
              groupedCompetitions.map(({ region, items }) => (
                <div key={region}>
                  <div className="sticky top-0 z-10 flex items-center justify-between px-3 py-1.5 bg-zinc-900/95 border-y border-zinc-800/80 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    <span>{region}</span>
                    <span className="font-mono text-zinc-500">{items.length}</span>
                  </div>
                  <div className="divide-y divide-zinc-900/80">
                    {items.map((c) => {
                      const checked = selectedSet.has(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition ${
                            checked ? 'bg-zinc-900/90 text-white' : 'text-zinc-300 hover:bg-zinc-900/60'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCompetition(c.id)}
                              className="sr-only"
                            />
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                                checked ? accentCheck : 'border-zinc-600 bg-zinc-950'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500 shrink-0">{c.count}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer bar */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-zinc-800/90 bg-zinc-900/60">
            <span className="text-[10px] text-zinc-400">
              {isAll ? 'Searching all leagues' : `${selectedIds.length} selected`}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-white transition"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
