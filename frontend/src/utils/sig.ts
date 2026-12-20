const TOKEN_MAP: Record<string, string> = {
  po: 'by mouth',
  prn: 'as needed',
  qd: 'once daily',
  od: 'once daily',
  bid: 'twice daily',
  tid: 'three times daily',
  qid: 'four times daily',
  hs: 'at bedtime',
  ac: 'before meals',
  pc: 'after meals',
  ud: 'as directed',
  stat: 'immediately',
  tab: 'tablet',
  tabs: 'tablets',
  cap: 'capsule',
  caps: 'capsules',
  tsp: 'teaspoon',
  tbsp: 'tablespoon',
  ml: 'mL',
};

export function translateSigShorthand(shorthand: string): string {
  const raw = shorthand.trim().toLowerCase();
  if (!raw) return '';

  const normalized = raw
    .replace(/^t\s+/i, '')
    .replace(/\bx\s*(\d+)\s*d\b/gi, 'for $1 days')
    .replace(/\bq(\d+)h\b/gi, 'every $1 hours');

  const parts = normalized
    .split(/\s+/)
    .map((tok) => TOKEN_MAP[tok] ?? tok)
    .filter(Boolean);

  if (parts.length === 0) return '';
  const sentence = parts.join(' ').replace(/\s+/g, ' ').trim();
  const formatted = sentence.charAt(0).toUpperCase() + sentence.slice(1);
  return formatted.startsWith('Take ') ? formatted : `Take ${formatted}`;
}
