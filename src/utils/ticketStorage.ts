const ACTIVE_GENERATOR_KEY = 'gfi_active_generator_tickets_v1';
const SAVED_LOCAL_TICKETS_PREFIX = 'gfi_saved_local_tickets_v1:';

function safeGetStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access issues
  }
  return null;
}

function getBucketKey(userId?: string | null): string {
  const clean = userId ? String(userId).trim() : '';
  return `${SAVED_LOCAL_TICKETS_PREFIX}${clean || 'device'}`;
}

export function loadLocalTickets(userId?: string | null): any[] {
  const storage = safeGetStorage();
  if (!storage) return [];

  const keys = userId ? [getBucketKey(userId), getBucketKey(null)] : [getBucketKey(null)];
  const merged: any[] = [];
  const seen = new Set<string>();

  for (const key of keys) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const t of parsed) {
          const id = t?.ticketId || t?.id;
          if (!id || seen.has(id)) continue;
          seen.add(id);
          merged.push(t);
        }
      }
    } catch {
      // ignore malformed json
    }
  }

  return merged.sort((a, b) =>
    String(b.createdAt || b.generatedAt || '').localeCompare(String(a.createdAt || a.generatedAt || ''))
  );
}

export function saveLocalTicket(ticket: any, userId?: string | null): void {
  const storage = safeGetStorage();
  if (!storage || !ticket) return;
  const id = ticket.ticketId || ticket.id;
  if (!id) return;

  const key = getBucketKey(userId);
  const existing = loadRawBucket(storage, key);
  const filtered = existing.filter((t) => (t.ticketId || t.id) !== id);
  const record = {
    ...ticket,
    ticketId: id,
    savedLocallyAt: new Date().toISOString(),
    createdAt: ticket.createdAt || ticket.generatedAt || new Date().toISOString(),
  };
  try {
    storage.setItem(key, JSON.stringify([record, ...filtered].slice(0, 50)));
  } catch {
    // ignore quota errors
  }
}

export function deleteLocalTicket(ticketId: string, userId?: string | null): void {
  const storage = safeGetStorage();
  if (!storage || !ticketId) return;

  const keys = userId ? [getBucketKey(userId), getBucketKey(null)] : [getBucketKey(null)];
  for (const key of keys) {
    const existing = loadRawBucket(storage, key);
    const next = existing.filter((t) => t.ticketId !== ticketId && t.id !== ticketId);
    try {
      if (next.length === 0) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  }

  // Also clear from active generator cache if matching ticketId
  const active = loadActiveGeneratorTickets();
  let changed = false;
  for (const mode of Object.keys(active)) {
    if (active[mode]?.ticketId === ticketId || active[mode]?.id === ticketId) {
      delete active[mode];
      changed = true;
    }
  }
  if (changed) {
    try {
      storage.setItem(ACTIVE_GENERATOR_KEY, JSON.stringify(active));
    } catch {
      // ignore
    }
  }
}

export function clearAllLocalTickets(userId?: string | null): void {
  const storage = safeGetStorage();
  if (!storage) return;

  const keys = userId ? [getBucketKey(userId), getBucketKey(null)] : [getBucketKey(null)];
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
  }
  clearActiveGeneratorTickets();
}

export function loadActiveGeneratorTickets(): Record<string, any> {
  const storage = safeGetStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(ACTIVE_GENERATOR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveActiveGeneratorTicket(mode: string, ticket: any | null): void {
  const storage = safeGetStorage();
  if (!storage) return;
  const current = loadActiveGeneratorTickets();
  if (!ticket) {
    delete current[mode];
  } else {
    current[mode] = ticket;
  }
  try {
    storage.setItem(ACTIVE_GENERATOR_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

export function clearActiveGeneratorTickets(): void {
  const storage = safeGetStorage();
  if (!storage) return;
  try {
    storage.removeItem(ACTIVE_GENERATOR_KEY);
  } catch {
    // ignore
  }
}

function loadRawBucket(storage: Storage, key: string): any[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
