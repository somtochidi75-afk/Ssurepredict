// Shared browser- and server-safe helpers for single- and multi-date
// match-window selection (WAT / Africa/Lagos calendar dates).

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export const WEEKDAY_ALIAS_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getTodayIsoInTimezone(timeZone = 'Africa/Lagos'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function resolveSingleDateToken(token: string, lagosToday: string): string | null {
  const val = token.trim().toLowerCase();
  if (!val || val === 'all' || val === 'upcoming') return null;
  if (val === 'today') return lagosToday;
  if (val === 'tomorrow') return addDaysToIsoDate(lagosToday, 1);
  if (ISO_DATE_RE.test(val)) return val;
  const weekdayIdx = WEEKDAY_ALIAS_MAP[val];
  if (weekdayIdx !== undefined) {
    const baseDate = new Date(`${lagosToday}T00:00:00Z`);
    if (!Number.isNaN(baseDate.getTime())) {
      const diff = (weekdayIdx - baseDate.getUTCDay() + 7) % 7;
      return addDaysToIsoDate(lagosToday, diff);
    }
  }
  return null;
}

/**
 * Parses an array, comma-separated string, or single scope token into a sorted,
 * deduplicated list of YYYY-MM-DD dates (capped at 14 dates for safety).
 * Returns [] when representing "All Upcoming" / unfiltered window.
 */
export function parseScheduleDates(
  rawDates?: unknown,
  rawScope?: unknown,
  lagosToday?: string
): string[] {
  const today =
    lagosToday && ISO_DATE_RE.test(lagosToday)
      ? lagosToday
      : getTodayIsoInTimezone('Africa/Lagos');

  const collected = new Set<string>();
  const ingest = (input: unknown) => {
    if (input === null || input === undefined) return;
    if (Array.isArray(input)) {
      for (const item of input) ingest(item);
      return;
    }
    const str = String(input).trim();
    if (!str) return;
    const parts = str.split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const low = part.toLowerCase();
      if (low === 'all' || low === 'upcoming') {
        // Explicit "all" alone is empty; ignore inside mixed tokens
        continue;
      }
      const resolved = resolveSingleDateToken(low, today);
      if (resolved) collected.add(resolved);
    }
  };

  if (rawDates !== undefined && rawDates !== null) {
    ingest(rawDates);
  }
  if (collected.size === 0 && rawScope !== undefined && rawScope !== null) {
    ingest(rawScope);
  }

  return Array.from(collected).sort().slice(0, 14);
}

/**
 * Encodes a list of YYYY-MM-DD dates back into a canonical scope string for
 * backward-compatible storage and API query parameters.
 */
export function encodeScheduleScopeFromDates(dates: string[], lagosToday: string): string {
  const clean = Array.from(new Set(dates.filter((d) => ISO_DATE_RE.test(d)))).sort();
  if (clean.length === 0) return 'all';
  if (clean.length === 1) {
    if (clean[0] === lagosToday) return 'today';
    if (clean[0] === addDaysToIsoDate(lagosToday, 1)) return 'tomorrow';
    return clean[0];
  }
  return clean.join(',');
}

/**
 * Toggles a specific ISO date inside the current selected-date list.
 * - If toggling on: adds it (clearing "All Upcoming" semantics).
 * - If toggling off: removes it; returns [] ("All Upcoming") if none left.
 */
export function toggleSelectedDate(currentDates: string[], dateToToggle: string): string[] {
  if (!ISO_DATE_RE.test(dateToToggle)) return currentDates;
  const set = new Set(currentDates.filter((d) => ISO_DATE_RE.test(d)));
  if (set.has(dateToToggle)) {
    set.delete(dateToToggle);
  } else {
    set.add(dateToToggle);
  }
  return Array.from(set).sort();
}

export function formatShortIsoDate(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()}`;
}

export function formatLongIsoDate(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${WEEKDAY_SHORT[d.getUTCDay()]}, ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatMultiScheduleScopeLabel(scope: string, lagosToday?: string): string {
  const s = String(scope || '').trim();
  if (!s || s === 'all' || s === 'upcoming') return 'Upcoming Games';
  if (s === 'today') return "Today's Games";
  if (s === 'tomorrow') return "Tomorrow's Games";
  if (ISO_DATE_RE.test(s)) return formatLongIsoDate(s);
  if (s.includes(',')) {
    const today = lagosToday && ISO_DATE_RE.test(lagosToday) ? lagosToday : getTodayIsoInTimezone('Africa/Lagos');
    const tomorrow = addDaysToIsoDate(today, 1);
    const parts = Array.from(new Set(s.split(',').map((p) => p.trim()).filter((p) => ISO_DATE_RE.test(p)))).sort();
    if (parts.length === 0) return 'Upcoming Games';
    if (parts.length === 1) return formatMultiScheduleScopeLabel(parts[0], today);
    if (parts.length === 2 && parts[0] === today && parts[1] === tomorrow) {
      return 'Today + Tomorrow';
    }
    const shortList = parts.slice(0, 3).map(formatShortIsoDate).join(', ');
    return parts.length > 3
      ? `${parts.length} days (${shortList} +${parts.length - 3})`
      : `${parts.length} days (${shortList})`;
  }
  return 'Upcoming Games';
}

export function isValidScheduleScopeString(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed === 'today' || trimmed === 'tomorrow' || trimmed === 'all' || trimmed === 'upcoming') return true;
  if (ISO_DATE_RE.test(trimmed)) return true;
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => ISO_DATE_RE.test(p));
}

export function isDateInSelection(matchDate: string | null | undefined, selectedDates: string[] | null): boolean {
  if (!selectedDates || selectedDates.length === 0) return true;
  if (!matchDate) return false;
  return selectedDates.includes(matchDate);
}
