export type PromiseBucket = 'overdue' | 'urgent' | 'waiter' | '1h' | '4h' | '12h' | '24h';

export interface BucketMeta {
  key: PromiseBucket;
  label: string;
  shortLabel: string;
  accent: string;
}

export const PROMISE_BUCKETS: BucketMeta[] = [
  { key: 'overdue', label: 'Overdue', shortLabel: 'Overdue', accent: 'text-red-700 bg-red-50 border-red-200' },
  { key: 'urgent', label: 'Urgent (<=5m)', shortLabel: 'U (5m)', accent: 'text-rose-700 bg-rose-50 border-rose-200' },
  { key: 'waiter', label: 'Waiter (<=15m)', shortLabel: 'W (15m)', accent: 'text-amber-800 bg-amber-50 border-amber-200' },
  { key: '1h', label: 'Within 1 hr', shortLabel: '1 hr', accent: 'text-orange-700 bg-orange-50 border-orange-200' },
  { key: '4h', label: 'Within 4 hrs', shortLabel: '4 hrs', accent: 'text-sky-700 bg-sky-50 border-sky-200' },
  { key: '12h', label: 'Within 12 hrs', shortLabel: '12 hrs', accent: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  { key: '24h', label: 'Within 24 hrs+', shortLabel: '24 hrs', accent: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
];

export interface ParsedPromiseTime {
  code: string;
  minutesFromNow: number;
  dueAtIso: string;
  isWaiter: boolean;
  label: string;
}

/**
 * Parses Ontario pharmacy promise-time shorthand:
 *  - "W" or "w" => Waiter 15 mins
 *  - "W30" or "w20" => Waiter 30 / 20 mins (number after W/w is always minutes)
 *  - "5m" / "5M" => 5 mins
 *  - "1h" / "1H" => 1 hour (60 mins)
 *  - "1d" / "1D" => 1 day (1440 mins)
 */
export function parsePromiseTime(rawInput: string, nowMs: number = Date.now()): ParsedPromiseTime {
  const clean = (rawInput || '').trim().toUpperCase().replace(/\s+/g, '');

  let minutes = 60;
  let isWaiter = false;
  let code = clean || '1H';

  if (clean === 'W') {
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
    ? `Waiter (${minutes}m)`
    : minutes < 60
      ? `${minutes}m`
      : minutes < 1440
        ? `${Math.round(minutes / 60)}h`
        : `${Math.round(minutes / 1440)}d`;

  return { code, minutesFromNow: minutes, dueAtIso, isWaiter, label };
}

export function getPromiseBucket(dueAtIso: string | undefined, nowMs: number = Date.now()): PromiseBucket {
  if (!dueAtIso) return '24h';
  const diffMin = (new Date(dueAtIso).getTime() - nowMs) / 60_000;
  if (diffMin < 0) return 'overdue';
  if (diffMin <= 5) return 'urgent';
  if (diffMin <= 15) return 'waiter';
  if (diffMin <= 60) return '1h';
  if (diffMin <= 240) return '4h';
  if (diffMin <= 720) return '12h';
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
