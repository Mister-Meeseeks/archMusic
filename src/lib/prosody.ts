// Text setting: lines of words placed on a metrical grid, and a simple
// stress-against-meter check. Framework-free, so it can be tested in node.
//
// The check is a much-simplified version of the constraint in Halle &
// Lerdahl's (1993) text-setting model and the songwriter's rule of thumb
// (Pattison): a stressed syllable shouldn't sit on a weaker metrical position
// than an unstressed syllable next to it. A stressed syllable that lands on a
// weak position *with the strong position beside it left empty* is a
// syncopation (a pushed accent), which songs use all the time, not a clash.

/** Lexical stress: 2 stressed, 0 unstressed, 1 a monosyllable that can take emphasis or not. */
export type Stress = 0 | 1 | 2;

export type Syl = {
  text: string;
  stress: Stress;
  midi: number;
  /** Gloss shown when this syllable carries the main emphasis (flexible words only). */
  gloss?: string;
};

export type Setting = { id: string; label: string; onsets: number[]; blurb: string };

export type Line = {
  id: string;
  name: string;
  source: string;
  /** Metrical weight of each grid step within one bar (higher = stronger). */
  weights: number[];
  /** Grid steps per beat, for the click and the labels. */
  perBeat: number;
  bars: number;
  /** Beats per minute. */
  bpm: number;
  /** Length of the last syllable, in grid steps. */
  lastLen: number;
  syllables: Syl[];
  settings: Setting[];
};

const W44 = [3, 0, 1, 0, 2, 0, 1, 0]; // 4/4 in eighth notes
const W34 = [2, 0, 0]; // 3/4 in quarter notes

export const LINES: Line[] = [
  {
    id: 'twinkle',
    name: 'Twinkle, twinkle',
    source: 'Jane Taylor, "The Star" (1806), to the French tune "Ah! vous dirai-je, maman"',
    weights: W44,
    perBeat: 2,
    bars: 2,
    bpm: 96,
    lastLen: 4,
    syllables: [
      { text: 'Twin', stress: 2, midi: 60 },
      { text: 'kle', stress: 0, midi: 60 },
      { text: 'twin', stress: 2, midi: 67 },
      { text: 'kle', stress: 0, midi: 67 },
      { text: 'lit', stress: 2, midi: 69 },
      { text: 'tle', stress: 0, midi: 69 },
      { text: 'star', stress: 2, midi: 67 },
    ],
    settings: [
      { id: 'sung', label: 'As sung', onsets: [0, 2, 4, 6, 8, 10, 12], blurb: 'Every stressed syllable on beat 1 or 3, every unstressed one on beat 2 or 4. The words and the meter agree.' },
      { id: 'late', label: 'One beat late', onsets: [2, 4, 6, 8, 10, 12, 14], blurb: 'The same rhythm started a beat later. Now the strong beats carry "-kle" and "-tle": twin-KLE, lit-TLE. Try singing it.' },
      { id: 'pushed', label: 'Pushed', onsets: [0, 2, 3, 6, 7, 10, 11], blurb: 'Three stressed syllables arrive an eighth early and nothing sits on the beat they left. That is syncopation, not a clash: the stress still wins its neighborhood.' },
    ],
  },
  {
    id: 'grace',
    name: 'Amazing grace',
    source: 'John Newton (1779), to the American tune "New Britain"',
    weights: W34,
    perBeat: 1,
    bars: 5,
    bpm: 84,
    lastLen: 3,
    syllables: [
      { text: 'A', stress: 0, midi: 55 },
      { text: 'ma', stress: 2, midi: 60 },
      { text: 'zing', stress: 0, midi: 64 },
      { text: 'grace,', stress: 2, midi: 62 },
      { text: 'how', stress: 0, midi: 60 },
      { text: 'sweet', stress: 2, midi: 64 },
      { text: 'the', stress: 0, midi: 62 },
      { text: 'sound', stress: 2, midi: 60 },
    ],
    settings: [
      { id: 'sung', label: 'As sung', onsets: [2, 3, 5, 6, 8, 9, 11, 12], blurb: 'A pickup on "A," so the stressed "-ma-" falls on the first downbeat, and every stressed syllable after it lands on beat 1.' },
      { id: 'nopickup', label: 'No pickup', onsets: [3, 5, 6, 8, 9, 11, 12, 14], blurb: 'Start on the downbeat instead: "A" gets the strongest position and "-ma-" a weak one. a-MA-zing has become A-ma-ZING.' },
      { id: 'even', label: 'Even notes', onsets: [3, 4, 5, 6, 7, 8, 9, 10], blurb: 'One syllable per beat, starting on a downbeat. Some stresses land on beat 1 by luck; others don’t.' },
    ],
  },
  {
    id: 'never',
    name: 'I never said',
    source: 'A linguists’ example sentence: its meaning changes with the stressed word',
    weights: W44,
    perBeat: 2,
    bars: 2,
    bpm: 92,
    lastLen: 4,
    syllables: [
      { text: 'I', stress: 1, midi: 62, gloss: 'Someone else said it.' },
      { text: 'nev', stress: 2, midi: 64, gloss: 'I deny it outright.' },
      { text: 'er', stress: 0, midi: 62 },
      { text: 'said', stress: 1, midi: 65, gloss: 'I only implied it.' },
      { text: 'she', stress: 1, midi: 64, gloss: 'Someone else stole it.' },
      { text: 'stole', stress: 1, midi: 67, gloss: 'She borrowed it, maybe.' },
      { text: 'my', stress: 1, midi: 65, gloss: 'It was someone else’s money.' },
      { text: 'mon', stress: 2, midi: 64, gloss: 'She stole something else.' },
      { text: 'ey', stress: 0, midi: 60 },
    ],
    settings: [
      { id: 'she', label: 'SHE', onsets: [2, 4, 5, 6, 8, 10, 11, 12, 13], blurb: '"She" alone gets the downbeat of bar 2, held. The line now means somebody else did it.' },
      { id: 'i', label: 'I', onsets: [0, 2, 3, 4, 5, 6, 7, 8, 9], blurb: '"I" on the first downbeat and held, everything after it hurried: I never said it (but somebody did). "Money" gets a downbeat too, but a short one.' },
      { id: 'said', label: 'SAID', onsets: [5, 6, 7, 8, 9, 10, 11, 12, 13], blurb: 'A late start, so "said" lands on the downbeat of bar 2. The implication: I may have hinted at it.' },
      { id: 'money', label: 'MONEY', onsets: [1, 2, 3, 4, 5, 6, 7, 8, 11], blurb: 'Everything rushes toward the downbeat of bar 2 and "money" takes it, held: she stole something, but not money.' },
    ],
  },
];

/** Total grid steps in a line. */
export const gridLen = (l: Line) => l.weights.length * l.bars;

/** Metrical weight of a grid position. */
export const weightAt = (l: Line, pos: number) => l.weights[((pos % l.weights.length) + l.weights.length) % l.weights.length];

export type Status = 'ok' | 'clash' | 'pushed' | 'weak';

export type Analysis = {
  status: Status[];
  clashes: number;
  stressedOnStrong: number;
  stressedTotal: number;
  /** Index of the syllable that carries the main emphasis, if any. */
  focus: number | null;
};

/**
 * Effective metrical weight of each syllable. A syllable that starts just
 * before a stronger position, and is still sounding when that position
 * arrives with nothing new starting there, is heard as belonging to it (an
 * anticipation, or pushed note), so it takes that position's weight.
 */
export function effectiveWeights(l: Line, onsets: number[]): number[] {
  const durs = durations(l, onsets);
  return onsets.map((o, i) => {
    const w = weightAt(l, o);
    const next = o + 1;
    if (durs[i] > 1 && !onsets.includes(next) && weightAt(l, next) > w) return weightAt(l, next);
    return w;
  });
}

/**
 * The check. A syllable that can carry stress (a stressed syllable, or a
 * monosyllable that may be emphasized) next to an unstressed syllable should
 * not sit on a weaker position than it. If it does, it's a 'clash', and the
 * unstressed neighbor is marked 'weak' (it has taken the beat). A stressed
 * syllable that gets its weight by anticipation is marked 'pushed'.
 * Two stressable syllables never clash: which one is emphasized is a choice,
 * and that choice is what `focus` reports.
 */
export function analyze(l: Line, onsets: number[]): Analysis {
  const n = l.syllables.length;
  const raw = onsets.map((o) => weightAt(l, o));
  const w = effectiveWeights(l, onsets);
  const s = l.syllables.map((x) => x.stress);
  const status: Status[] = Array(n).fill('ok');
  let clashes = 0;
  for (let i = 0; i < n - 1; i++) {
    for (const [a, b] of [
      [i, i + 1],
      [i + 1, i],
    ] as const) {
      if (s[a] > 0 && s[b] === 0 && w[a] < w[b]) {
        status[a] = 'clash';
        status[b] = 'weak';
        clashes++;
      }
    }
  }
  let stressedOnStrong = 0;
  let stressedTotal = 0;
  for (let i = 0; i < n; i++) {
    if (s[i] !== 2) continue;
    stressedTotal++;
    if (w[i] >= 1) stressedOnStrong++;
    if (status[i] === 'ok' && w[i] > raw[i]) status[i] = 'pushed';
  }
  // Emphasis: the stressable syllable on the strongest position, length breaking ties.
  const strong = Math.max(...l.weights);
  const durs = durations(l, onsets);
  let focus: number | null = null;
  let best = -1;
  for (let i = 0; i < n; i++) {
    if (s[i] === 0 || w[i] < strong - 1) continue;
    const score = w[i] * 100 + Math.min(durs[i], 8) * 10 - i * 0.01;
    if (score > best) {
      best = score;
      focus = i;
    }
  }
  return { status, clashes, stressedOnStrong, stressedTotal, focus };
}

/** Durations (grid steps) implied by onsets: each syllable lasts until the next. */
export function durations(l: Line, onsets: number[]): number[] {
  return onsets.map((o, i) => (i < onsets.length - 1 ? onsets[i + 1] - o : l.lastLen));
}

/** Move syllable i by delta steps, keeping order and staying on the grid. */
export function nudge(l: Line, onsets: number[], i: number, delta: number): number[] {
  const lo = i > 0 ? onsets[i - 1] + 1 : 0;
  const hi = i < onsets.length - 1 ? onsets[i + 1] - 1 : gridLen(l) - 1;
  const v = Math.min(hi, Math.max(lo, onsets[i] + delta));
  return onsets.map((o, k) => (k === i ? v : o));
}

/** Shift the whole line, if it still fits. */
export function shiftAll(l: Line, onsets: number[], delta: number): number[] {
  const next = onsets.map((o) => o + delta);
  if (next[0] < 0 || next[next.length - 1] > gridLen(l) - 1) return onsets;
  return next;
}
