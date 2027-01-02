export function isValidIanaTimeZone(tz?: string | null): tz is string {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch (err) {
    if (!(err instanceof RangeError)) {
      if (import.meta.env.DEV) console.warn('[ApexGrid] Unexpected timezone validation error:', err);
    }
    return false;
  }
}

function getDateParts(date: Date, timeZone?: string): { day: string; month: string; year: string; weekday: string; hm: string; tzName: string } {
  const opts: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  };
  const parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  let tzName = '';
  if (timeZone) {
    try {
      const tzParts = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts(date);
      tzName = tzParts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch (err) {
      if (!(err instanceof RangeError)) {
        if (import.meta.env.DEV) console.warn('[ApexGrid] Unexpected timezone short-name format error:', err);
      }
      tzName = '';
    }
  }
  return {
    day: get('day'),
    month: get('month').toUpperCase(),
    year: get('year'),
    weekday: get('weekday').toUpperCase(),
    hm: `${get('hour')}:${get('minute')}`,
    tzName,
  };
}

export function formatWeekendRange(
  startUtc?: string | null,
  endUtc?: string | null,
  fallbackDate?: string | null,
  timeZone?: string | null,
): string | null {
  const validTz = isValidIanaTimeZone(timeZone) ? timeZone : undefined;
  const start = startUtc ? new Date(startUtc) : null;
  const end = endUtc ? new Date(endUtc) : null;

  if (start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
    const s = getDateParts(start, validTz);
    const e = getDateParts(end, validTz);
    if (s.year === e.year && s.month === e.month) {
      return s.day === e.day
        ? `${s.day} ${s.month} ${s.year}`
        : `${s.day}–${e.day} ${s.month} ${s.year}`;
    }
    if (s.year === e.year) {
      return `${s.day} ${s.month}–${e.day} ${e.month} ${e.year}`;
    }
    return `${s.day} ${s.month} ${s.year}–${e.day} ${e.month} ${e.year}`;
  }

  if (fallbackDate) {
    const d = new Date(`${fallbackDate}T12:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      const p = getDateParts(d, 'UTC');
      return `${p.day} ${p.month} ${p.year}`;
    }
  }
  return null;
}

export function getSessionLiveWindowMs(slug?: string | null): number {
  const s = String(slug ?? '').toLowerCase();
  if (s === 'fp1' || s === 'fp2' || s === 'fp3' || s === 'practice_1' || s === 'practice_2' || s === 'practice_3' || s === 'sprint_qualifying' || s === 'sprint_shootout') {
    return 60 * 60 * 1000;
  }
  if (s === 'qualifying' || s === 'sprint' || s === 'sprint_race') {
    return 90 * 60 * 1000;
  }
  return 120 * 60 * 1000;
}

export function formatSessionTimes(
  utcIso: string,
  trackTimeZone?: string | null,
  nowMs?: number,
  slug?: string | null,
): {
  trackDay: string;
  trackHm: string;
  trackTz: string;
  localDay: string;
  localHm: string;
  isDayShifted: boolean;
  isCompleted: boolean;
} | null {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return null;

  const validTz = isValidIanaTimeZone(trackTimeZone) ? trackTimeZone : undefined;
  const track = getDateParts(date, validTz ?? 'UTC');
  const local = getDateParts(date);
  const refNow = nowMs ?? Date.now();
  const liveWindow = getSessionLiveWindowMs(slug);

  return {
    trackDay: `${track.weekday} ${track.day} ${track.month}`,
    trackHm: track.hm,
    trackTz: validTz ? track.tzName : 'UTC',
    localDay: `${local.weekday} ${local.day} ${local.month}`,
    localHm: local.hm,
    isDayShifted: `${local.day} ${local.month}` !== `${track.day} ${track.month}`,
    isCompleted: refNow >= date.getTime() + liveWindow,
  };
}

export type WeekendSessionStatus = 'completed' | 'live' | 'next' | 'upcoming';

export interface WeekendSessionInput {
  slug: string;
  name: string;
  utc: string;
}

export interface WeekendCountdownState {
  statusByKey: Record<string, WeekendSessionStatus>;
  activeKind: 'live' | 'next' | 'completed';
  activeSession: (WeekendSessionInput & { startMs: number }) | null;
}

export function resolveWeekendSessionState(
  sessions: WeekendSessionInput[],
  nowMs: number,
): WeekendCountdownState {
  const parsed = sessions
    .map((s) => ({ ...s, startMs: new Date(s.utc).getTime() }))
    .filter((s) => !Number.isNaN(s.startMs));

  const statusByKey: Record<string, WeekendSessionStatus> = {};
  let liveSession: (WeekendSessionInput & { startMs: number }) | null = null;
  let nextSession: (WeekendSessionInput & { startMs: number }) | null = null;

  for (const s of parsed) {
    const key = `${s.slug}-${s.utc}`;
    const windowMs = getSessionLiveWindowMs(s.slug);
    if (nowMs >= s.startMs && nowMs < s.startMs + windowMs) {
      statusByKey[key] = 'live';
      if (!liveSession || s.startMs > liveSession.startMs) {
        liveSession = s;
      }
    } else if (nowMs >= s.startMs + windowMs) {
      statusByKey[key] = 'completed';
    } else {
      statusByKey[key] = 'upcoming';
      if (!nextSession || s.startMs < nextSession.startMs) {
        nextSession = s;
      }
    }
  }

  if (liveSession) {
    return { statusByKey, activeKind: 'live', activeSession: liveSession };
  }
  if (nextSession) {
    statusByKey[`${nextSession.slug}-${nextSession.utc}`] = 'next';
    return { statusByKey, activeKind: 'next', activeSession: nextSession };
  }
  return { statusByKey, activeKind: 'completed', activeSession: null };
}

export function formatCountdown(diffMs: number): string {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days >= 1) {
    return `${pad(days)}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  }
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}
