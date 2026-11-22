// Loops and process forms: the model behind LoopLab.
//
// Three things live here:
//
// 1. Arrangement styles. Each style is a two-bar loop in six layers (drum
//    kit, percussion, bass, chords, lead, pad). A track is a row of blocks;
//    each block is one pass of the loop with some layers switched on, plus a
//    filter setting for the melodic layers. Real dance tracks work in blocks
//    of 8 or 16 bars; the lab shortens them to 2 so a whole arrangement fits
//    in under a minute.
// 2. The additive process (after Philip Glass): a short figure played as
//    its first two notes, then its first three, and so on, each group
//    repeated, then shrinking back.
// 3. Tape loops of different lengths (after Brian Eno's Music for Airports):
//    each loop sounds one note once per cycle, and the combination only
//    repeats after the least common multiple of the lengths.

export type LayerId = 'kit' | 'perc' | 'bass' | 'chords' | 'lead' | 'pad';
export const LAYERS: { id: LayerId; label: string }[] = [
  { id: 'kit', label: 'Drums' },
  { id: 'perc', label: 'Percussion' },
  { id: 'bass', label: 'Bass' },
  { id: 'chords', label: 'Chords' },
  { id: 'lead', label: 'Lead' },
  { id: 'pad', label: 'Pad' },
];

/** Filter on the melodic layers for one block: open, closed (dark), opening across the block, closing across it. */
export type FilterState = 'open' | 'closed' | 'rise' | 'fall';
export const FILTER_CYCLE: FilterState[] = ['open', 'closed', 'rise', 'fall'];
export const FILTER_GLYPH: Record<FilterState, string> = { open: '', closed: '▁', rise: '◢', fall: '◣' };

export const STEPS_PER_BAR = 16;
export const BARS_PER_BLOCK = 2;
export const STEPS_PER_BLOCK = STEPS_PER_BAR * BARS_PER_BLOCK;

/** [step, midi, length in steps] */
export type N = [number, number, number];
/** [step, midis, length in steps] */
export type C = [number, number[], number];

export type Style = {
  id: StyleId;
  label: string;
  bpm: number;
  /** 0.5 = straight sixteenths; higher delays every second sixteenth (swing). */
  swing: number;
  /** Drum hits over 32 steps: velocity 0–1 (0 = silent). */
  kick: number[];
  snare: number[];
  hat: number[];
  perc: number[];
  bass: N[];
  chords: C[];
  lead: N[];
  pad: C[];
  chordNames: string;
};
export type StyleId = 'techno' | 'break' | 'pop';

const grid = (hits: Record<number, number>): number[] => Array.from({ length: STEPS_PER_BLOCK }, (_, i) => hits[i] ?? 0);
const every = (start: number, step: number, v: number, extra: Record<number, number> = {}) => {
  const h: Record<number, number> = {};
  for (let i = start; i < STEPS_PER_BLOCK; i += step) h[i] = v;
  return grid({ ...h, ...extra });
};

export const STYLES: Record<StyleId, Style> = {
  // Four-on-the-floor at 124 BPM in A minor: Am for a bar, then F and G.
  techno: {
    id: 'techno',
    label: 'Techno',
    bpm: 124,
    swing: 0.5,
    chordNames: 'Am | F G',
    kick: every(0, 4, 1),
    snare: grid({ 4: 0.7, 12: 0.7, 20: 0.7, 28: 0.7 }),
    hat: every(2, 4, 0.8),
    perc: every(0, 1, 0.25, { 3: 0.45, 7: 0.45, 11: 0.45, 15: 0.45, 19: 0.45, 23: 0.45, 27: 0.45, 31: 0.45 }),
    bass: [
      [2, 33, 2], [6, 33, 2], [10, 33, 2], [14, 45, 2],
      [18, 29, 2], [22, 29, 2], [26, 31, 2], [30, 43, 2],
    ],
    chords: [
      [3, [57, 60, 64], 2], [11, [57, 60, 64], 2],
      [19, [57, 60, 65], 2], [27, [59, 62, 67], 2],
    ],
    lead: [
      [0, 69, 2], [3, 72, 2], [6, 76, 2], [8, 74, 2], [11, 72, 2], [14, 69, 2],
      [16, 69, 2], [19, 72, 2], [22, 77, 2], [24, 79, 2], [27, 74, 2], [30, 71, 2],
    ],
    pad: [[0, [57, 64, 72], 16], [16, [53, 60, 69], 8], [24, [55, 62, 71], 8]],
  },
  // A swung, broken beat at 92 BPM over Dm7 | G7: a generic break, not a transcription.
  break: {
    id: 'break',
    label: 'Hip-hop break',
    bpm: 92,
    swing: 0.6,
    chordNames: 'Dm7 | G7',
    kick: grid({ 0: 1, 7: 0.6, 10: 0.9, 16: 1, 26: 0.9, 27: 0.6 }),
    snare: grid({ 4: 1, 12: 1, 15: 0.25, 20: 1, 28: 1, 31: 0.3 }),
    hat: every(0, 2, 0.6, { 14: 0.35, 30: 0.35 }),
    perc: grid({ 6: 0.5, 14: 0.5, 22: 0.5, 25: 0.35, 30: 0.5 }),
    bass: [[0, 38, 5], [7, 41, 2], [10, 38, 4], [16, 31, 5], [23, 35, 2], [26, 38, 3], [29, 31, 2]],
    chords: [[0, [53, 57, 60, 64], 6], [10, [53, 57, 60, 64], 4], [16, [53, 59, 62, 65], 6], [26, [53, 59, 62, 65], 4]],
    lead: [[2, 74, 2], [4, 77, 2], [6, 76, 4], [12, 72, 2], [18, 71, 2], [20, 74, 2], [22, 72, 6]],
    pad: [[0, [62, 65, 69], 16], [16, [62, 65, 71], 16]],
  },
  // I–V–vi–IV in C at 100 BPM, two chords a bar.
  pop: {
    id: 'pop',
    label: 'Pop four-chord',
    bpm: 100,
    swing: 0.5,
    chordNames: 'C G | Am F',
    kick: grid({ 0: 1, 6: 0.6, 8: 0.9, 16: 1, 22: 0.6, 24: 0.9 }),
    snare: grid({ 4: 1, 12: 1, 20: 1, 28: 1 }),
    hat: every(0, 2, 0.55),
    perc: every(1, 2, 0.3, { 4: 0.5, 12: 0.5, 20: 0.5, 28: 0.5 }),
    bass: [
      [0, 36, 2], [2, 36, 2], [4, 36, 2], [6, 36, 2], [8, 31, 2], [10, 31, 2], [12, 31, 2], [14, 31, 2],
      [16, 33, 2], [18, 33, 2], [20, 33, 2], [22, 33, 2], [24, 29, 2], [26, 29, 2], [28, 29, 2], [30, 29, 2],
    ],
    chords: [
      [0, [60, 64, 67], 3], [3, [60, 64, 67], 3], [6, [60, 64, 67], 2],
      [8, [59, 62, 67], 3], [11, [59, 62, 67], 3], [14, [59, 62, 67], 2],
      [16, [57, 60, 64], 3], [19, [57, 60, 64], 3], [22, [57, 60, 64], 2],
      [24, [57, 60, 65], 3], [27, [57, 60, 65], 3], [30, [57, 60, 65], 2],
    ],
    lead: [
      [0, 72, 2], [2, 72, 2], [4, 74, 2], [6, 76, 3], [10, 74, 2], [12, 71, 4],
      [16, 72, 2], [18, 72, 2], [20, 71, 2], [22, 69, 3], [26, 72, 2], [28, 69, 4],
    ],
    pad: [[0, [64, 67, 72], 8], [8, [62, 67, 71], 8], [16, [64, 69, 72], 8], [24, [65, 69, 72], 8]],
  },
};

export type Arrangement = {
  id: PresetId;
  label: string;
  style: StyleId;
  blurb: string;
  /** Section label above each block (optional). */
  sections?: string[];
  cells: Record<LayerId, boolean[]>;
  filter: FilterState[];
};
export type PresetId = 'techno' | 'break' | 'pop' | 'blank';

const row = (s: string) => s.replace(/\s+/g, '').split('').map((c) => c === 'x');
const filt = (s: string): FilterState[] =>
  s.replace(/\s+/g, '').split('').map((c) => ({ o: 'open', c: 'closed', r: 'rise', f: 'fall' })[c] as FilterState);

export const PRESETS: Record<PresetId, Arrangement> = {
  techno: {
    id: 'techno',
    label: 'Techno build',
    style: 'techno',
    blurb: 'Layers enter one at a time, the drums drop out for a breakdown, the filter opens across the build, and everything returns at the drop.',
    sections: ['Intro', '', 'Groove', '', 'Full', '', 'Break', 'Build', 'Drop', '', 'Outro', ''],
    cells: {
      kit: row('xxxxxx..xxxx'),
      perc: row('.xxxxx..xxx.'),
      bass: row('..xxxx..xxx.'),
      chords: row('...xxx.xxx..'),
      lead: row('....xx..xx..'),
      pad: row('.....xxx.x..'),
    },
    filter: filt('oooooocrooof'),
  },
  break: {
    id: 'break',
    label: 'Hip-hop break',
    style: 'break',
    blurb: 'It starts with the break alone, looped, the way DJs first extended a record’s drum break. Bass, chords and the rest arrive on top; the beat never stops.',
    sections: ['Break', '', 'Verse', '', '', '', 'Hook', ''],
    cells: {
      kit: row('xxxxxxxx'),
      perc: row('..xxxx.x'),
      bass: row('.xxxxxxx'),
      chords: row('..xx.xxx'),
      lead: row('....xx.x'),
      pad: row('......xx'),
    },
    filter: filt('oooooooo'),
  },
  pop: {
    id: 'pop',
    label: 'Pop four-chord',
    style: 'pop',
    blurb: 'The same four chords throughout. The verse, pre-chorus and chorus exist only because layers come and go (and the lead’s hook appears).',
    sections: ['Intro', 'Verse', '', 'Pre', 'Chorus', '', 'Verse', 'Pre', 'Chorus', ''],
    cells: {
      kit: row('.xxxxxxxxx'),
      perc: row('...xxx.xxx'),
      bass: row('.xxxxxxxxx'),
      chords: row('xxxxxxxxxx'),
      lead: row('....xx..xx'),
      pad: row('...xxx.xxx'),
    },
    filter: filt('cooroooroo'),
  },
  blank: {
    id: 'blank',
    label: 'Blank',
    style: 'techno',
    blurb: 'An empty arrangement. Click cells to switch layers on, and the filter row to automate the filter.',
    cells: { kit: row('........'), perc: row('........'), bass: row('........'), chords: row('........'), lead: row('........'), pad: row('........') },
    filter: filt('oooooooo'),
  },
};

/** Low-pass cutoff (Hz) for the melodic layers at a fraction 0–1 through a block. */
export function cutoffAt(state: FilterState, frac: number): number {
  const lo = 320;
  const hi = 16000;
  const exp = (a: number, b: number, x: number) => a * Math.pow(b / a, x);
  if (state === 'open') return hi;
  if (state === 'closed') return lo;
  if (state === 'rise') return exp(lo, hi, frac);
  return exp(hi, lo, frac);
}

/** How many layers are on in each block. */
export function density(a: Pick<Arrangement, 'cells'>, blocks: number): number[] {
  return Array.from({ length: blocks }, (_, b) => LAYERS.filter((l) => a.cells[l.id][b]).length);
}

// ---------- the additive process ----------

/** A five-note figure (MIDI), played in eighth notes. Original, in the spirit of Glass's early additive pieces. */
export const FIGURE = [64, 67, 69, 71, 72];

/** Group sizes for an additive then subtractive process over a figure of n notes: 2, 3, ..., n, ..., 3, 2. */
export function additiveStages(n: number, subtract = true): number[] {
  const up = Array.from({ length: n - 1 }, (_, i) => i + 2);
  return subtract ? [...up, ...up.slice(0, -1).reverse()] : up;
}

/** Flatten stages into a note list: each stage's group repeated `reps` times. */
export function additiveNotes(figure: number[], stages: number[], reps: number): { midi: number; stage: number; idx: number }[] {
  const out: { midi: number; stage: number; idx: number }[] = [];
  stages.forEach((size, s) => {
    for (let r = 0; r < reps; r++) for (let i = 0; i < size; i++) out.push({ midi: figure[i], stage: s, idx: i });
  });
  return out;
}

// ---------- tape loops ----------

export type TapeLoop = { midi: number; length: number; offset: number };

/**
 * Seven loops, one note each, with lengths in seconds that share no simple
 * ratio. These numbers are the lab's own, chosen in the spirit of Eno's
 * method (his actual loop lengths are a verify item in the chapter).
 */
export const TAPE_LOOPS: TapeLoop[] = [
  { midi: 53, length: 17.8, offset: 0.0 },
  { midi: 56, length: 20.1, offset: 3.2 },
  { midi: 60, length: 21.3, offset: 7.9 },
  { midi: 63, length: 23.5, offset: 1.6 },
  { midi: 65, length: 25.9, offset: 11.4 },
  { midi: 67, length: 29.9, offset: 5.0 },
  { midi: 70, length: 31.2, offset: 14.7 },
];
/** The comparison case: loops in simple ratios that line up every 16 s. */
export const SIMPLE_LOOPS: TapeLoop[] = TAPE_LOOPS.map((l, i) => ({ ...l, length: [4, 8, 8, 16, 4, 16, 8][i], offset: [0, 2, 6, 4, 1, 10, 3][i] }));

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;

/** Seconds until every loop is back where it started (lengths rounded to 0.1 s). Returns Infinity past ~1e15. */
export function realignSeconds(loops: TapeLoop[]): number {
  let l = 1;
  for (const t of loops) {
    l = lcm(l, Math.round(t.length * 10));
    if (l > 1e16) return Infinity;
  }
  return l / 10;
}

export function fmtDuration(s: number): string {
  if (!isFinite(s)) return 'longer than the age of the universe';
  if (s < 120) return `${Math.round(s)} seconds`;
  if (s < 7200) return `${Math.round(s / 60)} minutes`;
  if (s < 86400 * 3) return `${Math.round(s / 3600)} hours`;
  const days = s / 86400;
  if (days < 730) return `${Math.round(days)} days`;
  const years = days / 365.25;
  if (years < 1e6) return `about ${Math.round(years).toLocaleString('en-US')} years`;
  return `about ${(years / 1e6).toFixed(years < 1e7 ? 1 : 0)} million years`;
}
