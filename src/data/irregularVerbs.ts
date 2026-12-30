/**
 * Lista de verbos irregulares: base -> forma pasada.
 * Se usa para detectar errores como "Yesterday I go to work" -> "went".
 */
export const IRREGULAR_VERBS: Record<string, string> = {
  be: 'was',
  become: 'became',
  begin: 'began',
  break: 'broke',
  bring: 'brought',
  buy: 'bought',
  catch: 'caught',
  choose: 'chose',
  come: 'came',
  cost: 'cost',
  cut: 'cut',
  do: 'did',
  drink: 'drank',
  drive: 'drove',
  eat: 'ate',
  fall: 'fell',
  feel: 'felt',
  find: 'found',
  fly: 'flew',
  forget: 'forgot',
  get: 'got',
  give: 'gave',
  go: 'went',
  grow: 'grew',
  have: 'had',
  hear: 'heard',
  keep: 'kept',
  know: 'knew',
  leave: 'left',
  lose: 'lost',
  make: 'made',
  meet: 'met',
  pay: 'paid',
  put: 'put',
  read: 'read',
  ride: 'rode',
  rise: 'rose',
  run: 'ran',
  say: 'said',
  see: 'saw',
  sell: 'sold',
  send: 'sent',
  sing: 'sang',
  sit: 'sat',
  sleep: 'slept',
  speak: 'spoke',
  spend: 'spent',
  stand: 'stood',
  swim: 'swam',
  take: 'took',
  teach: 'taught',
  tell: 'told',
  think: 'thought',
  understand: 'understood',
  wear: 'wore',
  win: 'won',
  write: 'wrote',
};

export const PAST_TO_BASE: Record<string, string> = Object.fromEntries(
  Object.entries(IRREGULAR_VERBS)
    .filter(([base, past]) => base !== past)
    .map(([base, past]) => [past, base]),
);

/** Verbos regulares frecuentes para detectar pasado simple sin -ed. */
export const COMMON_REGULAR_VERBS: string[] = [
  'work',
  'play',
  'watch',
  'study',
  'live',
  'like',
  'want',
  'need',
  'call',
  'talk',
  'walk',
  'visit',
  'travel',
  'cook',
  'clean',
  'help',
  'ask',
  'open',
  'close',
  'start',
  'finish',
  'wait',
  'listen',
  'dance',
  'stay',
  'try',
  'stop',
];

export function pastForm(base: string): string | null {
  const lower = base.toLowerCase();
  if (IRREGULAR_VERBS[lower]) return IRREGULAR_VERBS[lower];
  if (COMMON_REGULAR_VERBS.includes(lower)) {
    if (lower.endsWith('y')) return lower.slice(0, -1) + 'ied';
    if (lower.endsWith('e')) return lower + 'd';
    return lower + 'ed';
  }
  return null;
}
