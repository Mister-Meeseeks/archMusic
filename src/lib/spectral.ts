// Timbre as compositional material (Vol IV ch. 9).
//
// 1. Instrumental synthesis, after Grisey's *Partiels*: take a model
//    spectrum (here a generic brass-like low E), give each partial to its own
//    "player", and decide when each one enters, how exactly it is tuned, and
//    how loosely it is played. Together, in time and in tune, the partials
//    fuse into one timbre; staggered, rounded to a tempered grid, and played
//    by independent players, they come apart into a chord.
// 2. Timbre sequences at a fixed pitch: harmonic tones whose spectral
//    envelope (and so spectral centroid, "brightness") can be moved in steps,
//    for contour tests after McDermott, Lehr & Oxenham (2008) and Wessel's
//    (1979) streaming-by-timbre demonstration.
//
// Pure functions only (no audio here), so the pictures are drawn from the
// same numbers that drive the sound.

// ---------- 1. a model spectrum, orchestrated ----------

/** E2, the trombone note Grisey analysed for the opening of *Partiels*. */
export const E2 = 82.41;
export const N_PARTIALS = 16;

/**
 * A generic brass-like spectral profile (relative amplitudes of partials
 * 1..16): weak fundamental, strongest around partials 3–4, then falling.
 * Illustrative only; NOT Grisey's analysis data.
 */
export const BRASS_PROFILE = [0.55, 0.85, 1, 0.9, 0.75, 0.6, 0.48, 0.38, 0.3, 0.24, 0.19, 0.15, 0.12, 0.09, 0.07, 0.05];

export type Grid = 'exact' | 'quarter' | 'semi';
export type Order = 'up' | 'down' | 'scatter';
export type Family = 'low' | 'mid' | 'high';

/**
 * Frequency of partial n (1-based). `stretch` (−1..1) bends the series:
 * f_n = f0 · n^(1 + 0.06·stretch). 0 is harmonic, positive is stretched
 * (bell- or piano-like), negative compressed.
 */
export function partialHz(n: number, f0: number, stretch: number): number {
  return f0 * Math.pow(n, 1 + 0.06 * stretch);
}

/** Round a frequency to the nearest step of a 12- or 24-step equal-tempered grid (A4 = 440). */
export function roundToGrid(f: number, grid: Grid): number {
  if (grid === 'exact') return f;
  const steps = grid === 'quarter' ? 24 : 12;
  const k = Math.round(steps * Math.log2(f / 440));
  return 440 * Math.pow(2, k / steps);
}

export const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

/** Name of the nearest quarter-tone: "G♯4", "A4↑" (a quarter tone sharp), etc. */
export function quarterName(f: number): string {
  const q = Math.round(24 * Math.log2(f / 440)) + 69 * 2; // in quarter tones from MIDI 0
  const semis = Math.floor(q / 2);
  const up = q % 2 === 1;
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
  return names[((semis % 12) + 12) % 12] + (Math.floor(semis / 12) - 1) + (up ? '↑' : '');
}

/** Which instrument family plays a partial, by register (for colour and voice). */
export function familyFor(f: number): Family {
  if (f < 260) return 'low';
  if (f < 700) return 'mid';
  return 'high';
}

export type OrchPartial = {
  n: number;
  /** model frequency (after stretch, before rounding) */
  model: number;
  /** frequency actually played (after rounding to the grid) */
  f: number;
  a: number;
  /** entry time, seconds after the start of the gesture */
  entry: number;
  family: Family;
  /** deviation of the played pitch from the true harmonic n·f0, in cents */
  devHarm: number;
};

/** Deterministic pseudo-random numbers (so the picture matches the sound). */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Order in which the partials enter (indices into the active list). */
function entryRank(ns: number[], order: Order): Map<number, number> {
  let seq = [...ns];
  if (order === 'down') seq.reverse();
  if (order === 'scatter') {
    const r = rng(7);
    seq = seq.map((n) => ({ n, k: r() })).sort((a, b) => a.k - b.k).map((x) => x.n);
  }
  return new Map(seq.map((n, i) => [n, i]));
}

export function orchestrate(opts: {
  f0: number;
  active: boolean[]; // length N_PARTIALS
  stretch: number;
  grid: Grid;
  spread: number; // seconds over which entries are spread
  order: Order;
}): OrchPartial[] {
  const ns = opts.active.map((on, i) => (on ? i + 1 : 0)).filter((n) => n > 0);
  const rank = entryRank(ns, opts.order);
  const last = Math.max(1, ns.length - 1);
  return ns.map((n) => {
    const model = partialHz(n, opts.f0, opts.stretch);
    const f = roundToGrid(model, opts.grid);
    return {
      n,
      model,
      f,
      a: BRASS_PROFILE[n - 1] ?? 0.05,
      entry: ns.length > 1 ? (rank.get(n)! / last) * opts.spread : 0,
      family: familyFor(f),
      devHarm: cents(f, n * opts.f0),
    };
  });
}

// ---------- 2. brightness steps at a fixed pitch ----------

export const TS_HARM = 32;

/**
 * Harmonic amplitudes for a tone at f0 whose spectral envelope is a bump on
 * log frequency centred at `centre` Hz (width ~0.9 octave, plus a floor so
 * the fundamental never vanishes). Normalized to unit RMS, so changing the
 * brightness doesn't change the overall energy.
 */
export function brightAmps(f0: number, centre: number): number[] {
  const out: number[] = [];
  for (let n = 1; n <= TS_HARM; n++) {
    const f = n * f0;
    if (f > 12000) {
      out.push(0);
      continue;
    }
    const d = Math.log2(f / centre) / 0.9;
    out.push(Math.exp(-0.5 * d * d) + 0.04 / n);
  }
  const rms = Math.sqrt(out.reduce((s, a) => s + a * a, 0) / 2) || 1;
  return out.map((a) => a / rms);
}

/** Spectral centroid (Hz) of a set of harmonic amplitudes at f0. */
export function centroidOf(f0: number, amps: number[]): number {
  let num = 0;
  let den = 0;
  amps.forEach((a, i) => {
    num += a * (i + 1) * f0;
    den += a;
  });
  return den ? num / den : f0;
}

export type Dimension = 'pitch' | 'bright' | 'loud';

/** Per-level step sizes at size = 1. */
export const STEP = { pitch: 1, bright: 1 / 3, loud: 3 } as const; // semitones, octaves of envelope centre, dB

export const TS_F0 = 262; // about middle C
export const TS_CENTRE = 1000;

/** Sound parameters for one note at a given contour level. */
export function levelToNote(dim: Dimension, level: number, size: number) {
  if (dim === 'pitch') return { f0: TS_F0 * Math.pow(2, (level * STEP.pitch * size) / 12), centre: TS_CENTRE, db: 0 };
  if (dim === 'bright') return { f0: TS_F0, centre: TS_CENTRE * Math.pow(2, level * STEP.bright * size), db: 0 };
  return { f0: TS_F0, centre: TS_CENTRE, db: level * STEP.loud * size };
}

/** A random 5-note contour as levels relative to its first note (steps of ±1). */
export function randomContour(r: () => number, len = 5): number[] {
  const out = [0];
  for (let i = 1; i < len; i++) out.push(out[i - 1] + (r() < 0.5 ? 1 : -1));
  return out;
}

/** The same contour with one step's direction flipped (so the contour differs). */
export function flipOneStep(c: number[], r: () => number): number[] {
  const k = 1 + Math.floor(r() * (c.length - 1));
  const steps = c.slice(1).map((v, i) => v - c[i]);
  steps[k - 1] = -steps[k - 1];
  const out = [0];
  steps.forEach((s, i) => out.push(out[i] + s));
  return out;
}

/**
 * Wessel's (1979) demonstration: three rising notes, repeated, with timbre
 * alternating on every note. Returns the pitch index (0, 1, 2) and timbre
 * (0 = A, 1 = B) of note i.
 */
export function wesselNote(i: number): { step: number; timbre: 0 | 1 } {
  return { step: i % 3, timbre: (i % 2) as 0 | 1 };
}
