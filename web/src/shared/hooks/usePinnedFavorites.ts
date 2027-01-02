import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'apexgrid:pinned-favorites';
const MAX_PINNED_DRIVERS = 2;

export interface PinnedFavorites {
  drivers: string[];
  team: string | null;
}

const listeners = new Set<() => void>();

function normalizeDrivers(rawDrivers: unknown, legacyDriver: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(rawDrivers)) {
    for (const item of rawDrivers) {
      if (typeof item === 'string' && item.trim()) {
        const up = item.trim().toUpperCase();
        if (!list.includes(up)) list.push(up);
      }
    }
  } else if (typeof legacyDriver === 'string' && legacyDriver.trim()) {
    list.push(legacyDriver.trim().toUpperCase());
  }
  return list.slice(0, MAX_PINNED_DRIVERS);
}

function readPinned(): PinnedFavorites {
  if (typeof window === 'undefined') {
    return { drivers: [], team: null };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { drivers: [], team: null };
    const parsed = JSON.parse(raw) as { drivers?: unknown; driver?: unknown; team?: unknown };
    return {
      drivers: normalizeDrivers(parsed.drivers, parsed.driver),
      team: typeof parsed.team === 'string' && parsed.team.trim() ? parsed.team.trim() : null,
    };
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[ApexGrid] Unable to read pinned favorites from localStorage:', err);
    return { drivers: [], team: null };
  }
}

function writePinned(next: PinnedFavorites): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        drivers: next.drivers.slice(0, MAX_PINNED_DRIVERS),
        // Legacy field kept for compatibility across older tabs
        driver: next.drivers[0] ?? null,
        team: next.team,
      }),
    );
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[ApexGrid] Unable to persist pinned favorites to localStorage:', err);
  }
  for (const fn of listeners) {
    fn();
  }
}

export function usePinnedFavorites() {
  const [pinned, setPinned] = useState<PinnedFavorites>(readPinned);
  const [evictionNotice, setEvictionNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!evictionNotice) return;
    const t = window.setTimeout(() => setEvictionNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [evictionNotice]);

  useEffect(() => {
    const sync = () => setPinned(readPinned());
    listeners.add(sync);
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) sync();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const togglePinDriver = useCallback((abbr: string) => {
    const clean = abbr.trim().toUpperCase();
    if (!clean) return;
    const cur = readPinned();
    const exists = cur.drivers.includes(clean);
    const evicted =
      !exists && cur.drivers.length >= MAX_PINNED_DRIVERS ? cur.drivers[0] : null;
    const nextDrivers = exists
      ? cur.drivers.filter((d) => d !== clean)
      : cur.drivers.length < MAX_PINNED_DRIVERS
        ? [...cur.drivers, clean]
        : [cur.drivers[1], clean];
    writePinned({
      ...cur,
      drivers: nextDrivers,
    });
    if (evicted) {
      setEvictionNotice(`Max ${MAX_PINNED_DRIVERS} pinned drivers: replaced ${evicted} with ${clean}.`);
    } else {
      setEvictionNotice(null);
    }
  }, []);

  const togglePinTeam = useCallback((team: string) => {
    const clean = team.trim();
    if (!clean) return;
    const cur = readPinned();
    writePinned({
      ...cur,
      team: cur.team === clean ? null : clean,
    });
  }, []);

  const isDriverPinned = useCallback(
    (abbr: string | null | undefined) => !!abbr && pinned.drivers.includes(abbr.trim().toUpperCase()),
    [pinned.drivers],
  );

  const isTeamPinned = useCallback(
    (team: string | null | undefined) => !!team && pinned.team === team.trim(),
    [pinned.team],
  );

  const isPinnedRow = useCallback(
    (abbr: string | null | undefined, team: string | null | undefined) =>
      isDriverPinned(abbr) || isTeamPinned(team),
    [isDriverPinned, isTeamPinned],
  );

  return {
    pinnedDriver: pinned.drivers[0] ?? null,
    pinnedDrivers: pinned.drivers,
    pinnedTeam: pinned.team,
    togglePinDriver,
    togglePinTeam,
    isDriverPinned,
    isTeamPinned,
    isPinnedRow,
    evictionNotice,
    clearEvictionNotice: () => setEvictionNotice(null),
  };
}
