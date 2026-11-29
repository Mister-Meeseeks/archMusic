// Oral transmission as a chain of imperfect copies (v6-03). Framework-free.
//
// A tune is "sung" by one generation after another. Each singer learns it
// from the previous singer (oral mode) or from a fixed written copy (written
// mode) and makes a few memory errors. The errors are not uniform: they lean
// the way serial-reproduction experiments find (Jacoby & McDermott 2017 for
// rhythm; Anglada-Tort, Harrison, Lee & Jacoby 2023 for sung melodies):
//
//   - a misremembered pitch is replaced by a note that is close to the old one
//     AND likely in the singer's style. "Likely" comes from the expectation
//     chapter's schematic predictor (src/lib/expectation.ts), trained on the
//     other tunes in the little corpus: it favours scale tones, small
//     intervals, and the middle of the range so far;
//   - uneven pairs of notes tend to even out (dotted -> equal);
//   - a leap may be filled with a passing note, or a short repeated note
//     merged into its neighbour (common folk variants; the total length is
//     always kept, so the tune stays in its metre);
//   - the opening and the ending are remembered better than the middle
//     (primacy and recency).
//
// It is a toy. Real singers also vary on purpose, ornament, forget whole
// lines, and borrow from other songs they know.

import { TUNES, type Note, type Tune } from './melodies';
import { HI, LO, EXPECT_CORPUS, predict, rng, trainSchema, type Schema } from './expectation';

/** An awkward tune invented for this lab: chromatic notes, wide leaps, dotted rhythms. */
export const AWKWARD: Tune = {
  id: 'awkward',
  name: 'An awkward tune',
  notes: [
    [60, 3], [64, 1], [67, 2], [73, 2],
    [72, 1], [66, 1], [69, 2], [62, 4],
    [65, 3], [71, 1], [68, 2], [64, 2],
    [67, 8],
    [60, 3], [64, 1], [67, 2], [73, 2],
    [72, 1], [70, 1], [65, 2], [57, 4],
    [62, 3], [68, 1], [67, 2], [59, 2],
    [60, 8],
  ],
};

export const SEED_TUNES: Tune[] = [AWKWARD, ...['yankee', 'ode', 'twinkle'].map((id) => TUNES.find((t) => t.id === id)!)];

export type Mode = 'oral' | 'written';

export type ChainOpts = {
  /** Chance that any one note is misremembered, per generation (0..1). */
  error: number;
  generations: number;
  mode: Mode;
  seed: number;
};

const schemaCache = new Map<string, Schema>();
function schemaFor(tune: Tune): Schema {
  let s = schemaCache.get(tune.id);
  if (!s) {
    s = trainSchema(EXPECT_CORPUS.filter((t) => t.id !== tune.id));
    schemaCache.set(tune.id, s);
  }
  return s;
}

/** Memory weight by position: the first and last notes are safer than the middle. */
function positionWeight(i: number, n: number): number {
  const edge = Math.min(i, n - 1 - i);
  return edge === 0 ? 0.25 : edge === 1 ? 0.55 : 1;
}

function pick(r: () => number, w: number[]): number {
  const s = w.reduce((a, b) => a + b, 0);
  let x = r() * s;
  for (let i = 0; i < w.length; i++) {
    x -= w[i];
    if (x <= 0) return i;
  }
  return w.length - 1;
}

/** One singer's rendition of `model`. */
export function sing(model: Note[], schema: Schema, error: number, r: () => number): Note[] {
  const out: Note[] = [];
  const n = model.length;
  for (let i = 0; i < n; i++) {
    let [m, d] = model[i];
    const w = positionWeight(i, n);

    // pitch slip: close to the remembered note, weighted by what the style predicts next.
    // Unexpected notes (high surprisal) slip more often than expected ones.
    const hist = out.map(([p]) => p).filter((p) => p > 0);
    const probs = m > 0 ? predict(schema, hist, 'schematic') : [];
    const bits = m >= LO && m <= HI ? -Math.log2(Math.max(probs[m - LO], 1e-6)) : 8;
    const fragility = Math.min(2.5, Math.pow(bits / 3, 1.5));
    if (m > 0 && r() < error * w * fragility) {
      const weights = probs.map((p, k) => {
        const c = LO + k;
        if (c === m) return 0; // a slip changes the note
        // the predictor already prefers scale tones; memory leans on them harder
        return p * schema.pc[c % 12] * Math.exp(-0.5 * ((c - m) / 2.5) ** 2);
      });
      m = LO + pick(r, weights);
    }

    // rhythm slip: an uneven pair (3+1, 1.5+0.5, 1+3) evens out
    if (i + 1 < n && r() < error * w * 0.6) {
      const d2 = model[i + 1][1];
      const sum = d + d2;
      if (d !== d2 && [2, 4, 8].includes(sum)) {
        out.push([m, sum / 2]);
        out.push([model[i + 1][0], sum / 2]);
        i++;
        continue;
      }
    }

    // fill a leap with a passing note (splits a long note) ...
    if (i + 1 < n && (d === 2 || d === 4 || d === 8) && m > 0 && model[i + 1][0] > 0 && r() < error * w * 0.3) {
      const next = model[i + 1][0];
      const gap = next - m;
      if (Math.abs(gap) >= 3 && Math.abs(gap) <= 7) {
        // the nearest note between them that the style likes
        const hist = [...out.map(([p]) => p).filter((p) => p > 0), m];
        const probs = predict(schema, hist, 'schematic');
        const lo = Math.min(m, next) + 1;
        const hi = Math.max(m, next) - 1;
        const cands: number[] = [];
        for (let c = lo; c <= hi; c++) if (c >= LO && c <= HI) cands.push(c);
        if (cands.length) {
          const pass = cands[pick(r, cands.map((c) => probs[c - LO]))];
          out.push([m, d / 2]);
          out.push([pass, d / 2]);
          continue;
        }
      }
    }

    // ... or merge a short note into its same-pitch neighbour (a dropped syllable)
    const prev = out[out.length - 1];
    if (prev && prev[0] === m && m > 0 && d <= 2 && r() < error * w * 0.3) {
      prev[1] += d;
      continue;
    }

    out.push([m, d]);
  }
  return out;
}

/** Generation 0 is the original; generation g is what the g-th singer sang. */
export function chain(tune: Tune, o: ChainOpts): Note[][] {
  const schema = schemaFor(tune);
  const r = rng(o.seed);
  const gens: Note[][] = [tune.notes.map(([m, d]): Note => [m, d])];
  for (let g = 1; g <= o.generations; g++) {
    const model = o.mode === 'oral' ? gens[g - 1] : tune.notes;
    gens.push(sing(model, schema, o.error, r));
  }
  return gens;
}

// ---------------------------------------------------------------- measures

function editDistance<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (eq(a[i - 1], b[j - 1]) ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** 0..1: how much of one version survives in another (note-by-note edit distance on pitch and length). */
export function similarity(a: Note[], b: Note[]): number {
  const n = Math.max(a.length, b.length) || 1;
  return 1 - editDistance(a, b, (x, y) => x[0] === y[0] && x[1] === y[1]) / n;
}

/** 0..1: the same, on the contour only (up / down / repeat). */
export function contourSimilarity(a: Note[], b: Note[]): number {
  const c = (n: Note[]) => {
    const p = n.map(([m]) => m).filter((m) => m > 0);
    return p.slice(1).map((m, i) => Math.sign(m - p[i]));
  };
  const ca = c(a);
  const cb = c(b);
  const n = Math.max(ca.length, cb.length) || 1;
  return 1 - editDistance(ca, cb, (x, y) => x === y) / n;
}

const C_MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);

export type Shape = { notes: number; outOfScale: number; leaps: number; meanInterval: number; uneven: number };

/** Features the serial-reproduction literature says drift: scale fit, leap size, rhythmic evenness. */
export function shape(n: Note[]): Shape {
  const p = n.map(([m]) => m).filter((m) => m > 0);
  const ivs = p.slice(1).map((m, i) => Math.abs(m - p[i]));
  // dotted figures (3+1, 1.5+0.5): the rhythms that iterated reproduction tends to even out
  const uneven = n.filter(([, d], i) => i + 1 < n.length && (d === 3 || d === 1.5) && n[i + 1][1] === d / 3).length;
  return {
    notes: p.length,
    outOfScale: p.filter((m) => !C_MAJOR.has(((m % 12) + 12) % 12)).length,
    leaps: ivs.filter((v) => v >= 5).length,
    meanInterval: ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : 0,
    uneven,
  };
}
