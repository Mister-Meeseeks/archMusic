// Data and helpers for chapter 3.10's pitch-grammar lab and figure: three
// traditions whose "scales" are only the start of the story.
//
//   raga    — Hindustani rāgs as sets of phrases over a drone. Each phrase note
//             names a svara (scale degree) and octave; `glide` means the note is
//             approached by a slide (mīnd) from the previous one. Svaras are
//             tuned to simple just ratios above Sa, a common idealization (real
//             intonation varies by rāg and musician; see the chapter).
//   maqam   — maqāmāt built from ajnās (3- or 4-note building blocks): a lower
//             jins on the tonic and an upper jins on the "ghammāz" note, with
//             step sizes in the 24-per-octave theoretical framework (50¢ grid).
//   gamelan — a 16-beat gong cycle (gongan) with colotomic instruments, an
//             invented balungan in cipher notation (1 2 3 5 6), and example
//             slendro/pelog tunings in cents. Every real gamelan is tuned
//             differently; these numbers are illustrative.

// ---------------------------------------------------------------- rāg

export type Svara = 'S' | 'r' | 'R' | 'g' | 'G' | 'm' | 'M' | 'P' | 'd' | 'D' | 'n' | 'N';

/** Cents above Sa (just ratios: 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 9/5, 15/8). */
export const SVARA_CENTS: Record<Svara, number> = {
  S: 0, r: 112, R: 204, g: 316, G: 386, m: 498, M: 590, P: 702, d: 814, D: 884, n: 1018, N: 1088,
};

/** Display names: capital = natural (shuddh); M = raised Ma (tīvra); lower case = flat (komal). */
export const SVARA_LABEL: Record<Svara, string> = {
  S: 'Sa', r: 're', R: 'Re', g: 'ga', G: 'Ga', m: 'Ma', M: 'Ma′', P: 'Pa', d: 'dha', D: 'Dha', n: 'ni', N: 'Ni',
};

/** One note of a phrase: svara, octave (-1 lower, 0 middle, 1 upper), length in beats, approached by a slide? */
export type RagNote = { s: Svara; o?: -1 | 0 | 1; d: number; glide?: boolean };

export type Raga = {
  id: string;
  name: string;
  svaras: Svara[]; // the pitch set, ascending from Sa
  aroha: string; // ascent, in sargam
  avaroha: string; // descent
  vadi: Svara; // most important note
  samvadi: Svara; // second most important
  time: string;
  blurb: string;
  phrases: RagNote[][];
};

const n = (s: Svara, d: number, o: -1 | 0 | 1 = 0, glide = false): RagNote => ({ s, d, o, glide });
const gl = (s: Svara, d: number, o: -1 | 0 | 1 = 0): RagNote => n(s, d, o, true);

export const RAGAS: Raga[] = [
  {
    id: 'bhupali',
    name: 'Bhupali',
    svaras: ['S', 'R', 'G', 'P', 'D'],
    aroha: 'S R G P D Ṡ',
    avaroha: 'Ṡ D P G R S',
    vadi: 'G',
    samvadi: 'D',
    time: 'evening, first part of the night',
    blurb: 'Weight in the lower half: phrases circle Ga and come home through Re and the low Dha.',
    phrases: [
      [n('S', 1), n('R', 1), n('G', 2), n('R', 1), n('G', 2), gl('P', 1), gl('G', 2), n('R', 1), gl('S', 3)],
      [n('G', 1), n('R', 1), n('S', 1), n('D', 2, -1), n('S', 1), n('R', 1), n('G', 4)],
      [n('G', 1), n('P', 1), n('D', 2), gl('P', 1), n('G', 2), n('R', 1), n('G', 1), n('R', 1), gl('S', 3)],
      [n('G', 1), n('P', 1), n('D', 1), n('S', 3, 1), gl('D', 1), n('P', 1), gl('G', 3), n('R', 1), gl('S', 3)],
    ],
  },
  {
    id: 'deshkar',
    name: 'Deshkar',
    svaras: ['S', 'R', 'G', 'P', 'D'],
    aroha: 'S G P D Ṡ',
    avaroha: 'Ṡ D P G P, G R S',
    vadi: 'D',
    samvadi: 'G',
    time: 'morning',
    blurb: 'The same five notes, weighted toward the top: phrases lean on Dha, Re is passed over lightly.',
    phrases: [
      [n('G', 1), n('P', 1), n('D', 3), gl('P', 1), n('D', 1), n('P', 1), n('G', 1), n('P', 3)],
      [n('G', 1), n('P', 1), n('D', 1), n('S', 3, 1), n('D', 2), gl('P', 1), n('D', 3)],
      [n('P', 1), n('D', 1), n('S', 1, 1), n('R', 1, 1), n('S', 2, 1), gl('D', 3), n('P', 1), n('D', 3)],
      [n('D', 1), n('P', 1), n('G', 1), n('P', 2), n('G', 1), n('R', 0.5), gl('S', 3.5)],
    ],
  },
  {
    id: 'yaman',
    name: 'Yaman',
    svaras: ['S', 'R', 'G', 'M', 'P', 'D', 'N'],
    aroha: 'Ṇ R G M′ D N Ṡ',
    avaroha: 'Ṡ N D P M′ G R S',
    vadi: 'G',
    samvadi: 'N',
    time: 'evening, first part of the night',
    blurb: 'Seven notes with a raised Ma; the ascent tends to skip Sa and Pa, starting from the low Ni.',
    phrases: [
      [n('N', 1, -1), n('R', 1), n('G', 2), n('R', 1), n('G', 2), n('N', 1, -1), n('R', 1), gl('S', 3)],
      [n('N', 1, -1), n('R', 1), n('G', 1), n('M', 1), n('D', 2), gl('M', 1), n('G', 2), n('R', 1), n('G', 1), gl('S', 3)],
      [n('G', 1), n('M', 1), n('D', 1), n('N', 1), n('S', 3, 1), gl('N', 1), n('D', 1), n('P', 2), gl('M', 1), n('G', 1), n('R', 1), gl('S', 3)],
      [n('M', 1), n('D', 1), n('N', 1), n('R', 1, 1), n('S', 2, 1), gl('N', 1), n('D', 2), gl('M', 1), n('G', 2), n('R', 1), gl('S', 3)],
    ],
  },
];

export const ragaById = (id: string) => RAGAS.find((r) => r.id === id) ?? RAGAS[0];

/** Cents of a phrase note above middle Sa. */
export const ragNoteCents = (x: RagNote) => SVARA_CENTS[x.s] + 1200 * (x.o ?? 0);

/** Share of phrase time spent on each svara (all octaves pooled). */
export function svaraWeights(r: Raga): Record<string, number> {
  const w: Record<string, number> = {};
  let total = 0;
  for (const p of r.phrases)
    for (const x of p) {
      w[x.s] = (w[x.s] ?? 0) + x.d;
      total += x.d;
    }
  for (const k in w) w[k] /= total;
  return w;
}

/** The svara written with an octave dot: below for the lower octave, above for the upper. */
export function svaraMark(s: Svara, o = 0): string {
  const base = s === 'M' ? 'M′' : s.toUpperCase() === s ? s : s; // lower case already marks komal
  return o < 0 ? base[0] + '̣' + base.slice(1) : o > 0 ? base[0] + '̇' + base.slice(1) : base;
}

// ---------------------------------------------------------------- maqām

export type JinsId = 'rast' | 'bayati' | 'hijaz' | 'nahawand' | 'ajam' | 'kurd';

/** Step sizes in cents (24-per-octave framework). Every jins here spans a fourth (500¢). */
export const AJNAS: Record<JinsId, { name: string; steps: number[] }> = {
  rast: { name: 'Rast', steps: [200, 150, 150] },
  bayati: { name: 'Bayati', steps: [150, 150, 200] },
  hijaz: { name: 'Hijaz', steps: [100, 300, 100] },
  nahawand: { name: 'Nahawand', steps: [200, 100, 200] },
  ajam: { name: 'Ajam', steps: [200, 200, 100] },
  kurd: { name: 'Kurd', steps: [100, 200, 200] },
};

export type Maqam = {
  id: string;
  name: string;
  tonic: number; // pitch class of the tonic (0 = C)
  lower: JinsId;
  upper: JinsId;
  ghammaz: number; // cents above the tonic where the upper jins starts
  descendUpper?: JinsId; // upper jins often used on the way down
  blurb: string;
};

export const MAQAMAT: Maqam[] = [
  { id: 'rast', name: 'Rast', tonic: 0, lower: 'rast', upper: 'rast', ghammaz: 700, descendUpper: 'nahawand', blurb: 'Neutral third and seventh; on the way down the seventh usually drops to a B♭.' },
  { id: 'bayati', name: 'Bayati', tonic: 2, lower: 'bayati', upper: 'nahawand', ghammaz: 500, blurb: 'A neutral second right above the tonic gives it its soft, unsettled opening.' },
  { id: 'hijaz', name: 'Hijaz', tonic: 2, lower: 'hijaz', upper: 'rast', ghammaz: 500, blurb: 'The wide 300¢ step in the lower jins is the sound many Western ears call "Middle Eastern".' },
  { id: 'nahawand', name: 'Nahawand', tonic: 0, lower: 'nahawand', upper: 'hijaz', ghammaz: 700, blurb: 'Close to the Western harmonic minor scale, with no quarter tones at all.' },
  { id: 'ajam', name: 'Ajam', tonic: 0, lower: 'ajam', upper: 'ajam', ghammaz: 700, blurb: 'The same pitches as the Western major scale.' },
];

export const maqamById = (id: string) => MAQAMAT.find((m) => m.id === id) ?? MAQAMAT[0];

function jinsCents(j: JinsId, from: number): number[] {
  const out = [from];
  for (const s of AJNAS[j].steps) out.push(out[out.length - 1] + s);
  return out;
}

/**
 * The maqam's notes in cents above the tonic, ascending to the octave.
 * `neutral` (optional) replaces Rast's neutral third (and, a fifth higher,
 * its seventh) with a chosen size, for listening comparisons.
 */
export function maqamCents(m: Maqam, opts: { descending?: boolean; neutral?: number } = {}): number[] {
  const upperJ = opts.descending && m.descendUpper ? m.descendUpper : m.upper;
  const lo = jinsCents(m.lower, 0);
  const hi = jinsCents(upperJ, m.ghammaz);
  const set = new Set<number>([...lo, ...hi, 1200]);
  let notes = [...set].sort((a, b) => a - b);
  if (opts.neutral != null && m.id === 'rast') {
    notes = notes.map((c) => (c === 350 ? opts.neutral! : c === 1050 && upperJ === 'rast' ? 700 + opts.neutral! : c));
  }
  return notes;
}

/** Brackets for drawing: which jins covers which cents. */
export function maqamAjnas(m: Maqam, descending = false) {
  const upperJ = descending && m.descendUpper ? m.descendUpper : m.upper;
  return [
    { id: m.lower, name: AJNAS[m.lower].name, from: 0, to: 500, part: 'lower' as const },
    { id: upperJ, name: AJNAS[upperJ].name, from: m.ghammaz, to: m.ghammaz + 500, part: 'upper' as const },
  ];
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/** Spell a note given the tonic letter index and the degree index, with ½♭ for quarter-tone flats. */
export function spellMaqamNote(tonicPc: number, degree: number, cents: number): string {
  const tonicLetter = LETTER_PC.indexOf(tonicPc);
  const li = (tonicLetter + degree) % 7;
  const nat = (LETTER_PC[li] - tonicPc + 12) % 12 * 100 + (degree >= 7 ? 1200 : 0);
  const diff = Math.round((cents - nat) / 50) * 50;
  const acc: Record<number, string> = { [-100]: '♭', [-50]: '½♭', 0: '', 50: '½♯', 100: '♯', [-200]: '𝄫' };
  return LETTERS[li] + (acc[diff] ?? (diff > 0 ? `+${diff}¢` : `${diff}¢`));
}

/** A sayr-like path through the maqam: degrees and lengths in eighths. -1 = rest. */
export const MAQAM_PATH: [number, number][] = [
  [0, 2], [1, 1], [2, 3], [1, 1], [2, 1], [3, 1], [2, 2], [1, 2], [0, 4], [-1, 2],
  [2, 1], [3, 1], [4, 3], [3, 1], [4, 1], [5, 1], [4, 2], [3, 1], [2, 1], [1, 2], [2, 2], [-1, 2],
  [4, 1], [5, 1], [6, 1], [7, 4], [6, 1], [5, 1], [4, 2], [3, 1], [2, 1], [1, 2], [0, 6], [-1, 4],
];

// ---------------------------------------------------------------- gamelan

export type Laras = 'slendro' | 'pelog';

/**
 * Example tunings, cents above note 1, for the five notes the balungan uses
 * (1 2 3 5 6). Slendro: five steps near 240¢ but deliberately uneven.
 * Pelog: notes 1 2 3 5 6 of a seven-note pelog (the "bem" subset), with the
 * characteristic mix of small and large steps. Illustrative only.
 */
export const LARAS_CENTS: Record<Laras, Record<number, number>> = {
  slendro: { 1: 0, 2: 231, 3: 474, 5: 717, 6: 955 },
  pelog: { 1: 0, 2: 120, 3: 258, 5: 675, 6: 785 },
};
/** The full seven pelog tones, for the figure. */
export const PELOG7 = [0, 120, 258, 539, 675, 785, 943];

export type BalNote = { n: 1 | 2 | 3 | 5 | 6; o?: -1 | 0 | 1 };

/** An invented 16-beat balungan in the style of a short Javanese piece (not a real composition). */
export const BALUNGAN: BalNote[] = [
  { n: 3 }, { n: 5 }, { n: 3 }, { n: 2 },
  { n: 6, o: -1 }, { n: 1 }, { n: 3 }, { n: 2 },
  { n: 5 }, { n: 6 }, { n: 5 }, { n: 3 },
  { n: 2 }, { n: 1 }, { n: 2 }, { n: 6, o: -1 },
];

export type ColoForm = 'lancaran' | 'ketawang';
export type ColoInst = 'kethuk' | 'kenong' | 'kempul' | 'gong';

/** Which colotomic instruments sound on each beat (1..16) of the gong cycle. */
export const COLOTOMY: Record<ColoForm, Record<ColoInst, number[]>> = {
  lancaran: {
    kethuk: [1, 3, 5, 7, 9, 11, 13, 15],
    kenong: [4, 8, 12, 16],
    kempul: [6, 10, 14],
    gong: [16],
  },
  ketawang: {
    kethuk: [2, 6, 10, 14],
    kenong: [8, 16],
    kempul: [12],
    gong: [16],
  },
};

export const COLO_LABEL: Record<ColoInst, { name: string; sym: string }> = {
  kethuk: { name: 'kethuk', sym: 't' },
  kenong: { name: 'kenong', sym: 'N' },
  kempul: { name: 'kempul', sym: 'P' },
  gong: { name: 'gong', sym: 'G' },
};

export const balCents = (b: BalNote, laras: Laras) => LARAS_CENTS[laras][b.n] + 1200 * (b.o ?? 0);

/** Equal-tempered 12-note grid, cents. */
export const PIANO_GRID = Array.from({ length: 13 }, (_, i) => i * 100);

/** Distance (cents) from a pitch to the nearest piano key. */
export const offPiano = (c: number) => {
  const d = (((c % 100) + 100) % 100);
  return d > 50 ? d - 100 : d;
};
