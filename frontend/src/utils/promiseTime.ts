export type PromiseBucket = 'overdue' | 'urgent' | 'waiter' | '1h' | '4h' | '12h' | '24h';

export interface BucketMeta {
  key: PromiseBucket;
  label: string;
  shortLabel: string;
  accent: string;
}

export const PROMISE_BUCKETS: BucketMeta[] = [
  { key: 'overdue', label: 'Overdue', shortLabel: 'Overdue', accent: 'text-rose-800 bg-rose-100/80 border-rose-300' },
  { key: 'urgent', label: 'Urgent (<=5m)', shortLabel: 'U (5m)', accent: 'text-rose-700 bg-rose-50 border-rose-200' },
  { key: 'waiter', label: 'Waiter (<=15m)', shortLabel: 'W (15m)', accent: 'text-amber-900 bg-amber-100/80 border-amber-300' },
  { key: '1h', label: 'Within 1 hr', shortLabel: '1 hr', accent: 'text-amber-800 bg-amber-50 border-amber-200' },
  { key: '4h', label: 'Within 4 hrs', shortLabel: '4 hrs', accent: 'text-slate-700 bg-slate-100 border-slate-300' },
  { key: '12h', label: 'Within 12 hrs', shortLabel: '12 hrs', accent: 'text-emerald-900 bg-emerald-50/70 border-emerald-200' },
  { key: '24h', label: 'Within 24 hrs+', shortLabel: '24 hrs', accent: 'text-emerald-800 bg-emerald-50 border-emerald-200' },
];

export interface ParsedPromiseTime {
  code: string;
  minutesFromNow: number;
  dueAtIso: string;
  isWaiter: boolean;
  label: string;
}

export function parsePromiseTime(rawInput: string, nowMs: number = Date.now()): ParsedPromiseTime {
  const trimmed = (rawInput || '').trim();
  const clean = trimmed.toUpperCase().replace(/\s+/g, '');

  // Manual datetime-local (e.g. 2026-12-20T14:30)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) {
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime())) {
      const minutes = Math.round((dt.getTime() - nowMs) / 60_000);
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      const code = `${dt.getMonth() + 1}/${dt.getDate()} ${hh}:${mm}`;
      return {
        code,
        minutesFromNow: minutes,
        dueAtIso: dt.toISOString(),
        isWaiter: minutes <= 15 && minutes >= 0,
        label: `Due ${code}`,
      };
    }
  }

  let minutes = 60;
  let isWaiter = false;
  let code = clean || '1H';

  if (clean === 'U' || clean === 'URGENT') {
    minutes = 5;
    isWaiter = true;
    code = 'U5';
  } else if (/^U\d+$/.test(clean)) {
    minutes = Math.max(1, parseInt(clean.slice(1), 10));
    isWaiter = true;
    code = `U${minutes}`;
  } else if (clean === 'W' || clean === 'WAIT') {
    minutes = 15;
    isWaiter = true;
    code = 'W15';
  } else if (/^W\d+$/.test(clean)) {
    minutes = Math.max(1, parseInt(clean.slice(1), 10));
    isWaiter = true;
    code = `W${minutes}`;
  } else if (/^\d+M$/.test(clean)) {
    minutes = Math.max(1, parseInt(clean.slice(0, -1), 10));
    isWaiter = minutes <= 15;
    code = `${minutes}m`;
  } else if (/^\d+H$/.test(clean)) {
    const hrs = Math.max(1, parseInt(clean.slice(0, -1), 10));
    minutes = hrs * 60;
    code = `${hrs}h`;
  } else if (/^\d+D$/.test(clean)) {
    const days = Math.max(1, parseInt(clean.slice(0, -1), 10));
    minutes = days * 1440;
    code = `${days}d`;
  } else if (/^\d+$/.test(clean)) {
    minutes = Math.max(1, parseInt(clean, 10));
    isWaiter = minutes <= 15;
    code = `${minutes}m`;
  }

  const dueAtIso = new Date(nowMs + minutes * 60_000).toISOString();
  const label = isWaiter
    ? code.startsWith('U')
      ? `Urgent (${minutes}m)`
      : `Waiter (${minutes}m)`
    : minutes < 60
      ? `${minutes}m`
      : minutes < 1440
        ? `${Math.round(minutes / 60)}h`
        : `${Math.round(minutes / 1440)}d`;

  return { code, minutesFromNow: minutes, dueAtIso, isWaiter, label };
}

export function getPromiseBucket(
  dueAtIso: string | undefined,
  nowMs: number = Date.now(),
  promiseTimeCode?: string
): PromiseBucket {
  const code = (promiseTimeCode || '').trim().toUpperCase();
  const isExplicitUrgent = code === 'U' || /^U[1-5]$/.test(code) || code === '5M';
  const isExplicitWaiter = code === 'W' || code === 'W15' || code === '15M';

  if (!dueAtIso) {
    if (isExplicitUrgent) return 'urgent';
    if (isExplicitWaiter) return 'waiter';
    return '24h';
  }

  const dueMs = new Date(dueAtIso).getTime();
  if (Number.isNaN(dueMs)) {
    if (isExplicitUrgent) return 'urgent';
    if (isExplicitWaiter) return 'waiter';
    return '24h';
  }

  const diffSec = (dueMs - nowMs) / 1000;
  if (diffSec < 0) return 'overdue';

  // Explicit U / U5 items stay in U (5m) up to 6 minutes to absorb UI/clock/deploy skew
  const urgentCutoffSec = isExplicitUrgent ? 360 : 305;
  if (diffSec <= urgentCutoffSec) return 'urgent';
  if (diffSec <= 915) return 'waiter';
  if (diffSec <= 3600) return '1h';
  if (diffSec <= 14400) return '4h';
  if (diffSec <= 43200) return '12h';
  return '24h';
}

export function formatTimeRemaining(dueAtIso: string | undefined, nowMs: number = Date.now()): string {
  if (!dueAtIso) return '—';
  const diffMin = Math.round((new Date(dueAtIso).getTime() - nowMs) / 60_000);
  if (diffMin < 0) return `${Math.abs(diffMin)}m overdue`;
  if (diffMin === 0) return 'Due now';
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  if (hrs < 24) return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}
