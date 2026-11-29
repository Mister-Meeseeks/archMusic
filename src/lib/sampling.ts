// Sampling, looping, stretching and distortion, as plain array maths
// (Vol IV ch. 6). Everything here works on Float32Arrays of samples, so the
// lab can draw exactly what it plays: the same arrays are shown on screen and
// handed to Web Audio.
//
// - Sources: no copyrighted audio can be bundled, so the "recordings" are
//   synthesized here, deterministically (a seeded random generator), at a
//   fixed rate SR: a one-bar drum break with a chord stab, a sung vowel
//   phrase (additive synthesis through vowel formants), and a single held
//   sung note for looping.
// - Varispeed (tape-style: pitch and speed together) and a simple granular
//   time-stretch / pitch-shift (overlap-add of Hann-windowed grains), both
//   circular so the result loops seamlessly.
// - Sampler loops: loop points with a baked-in crossfade, zero-crossing snap.
// - Waveshaping (soft, hard, asymmetric) and bitcrushing (bit depth plus
//   sample-rate reduction), and an exact spectrum of the result.

import { roughness, type Partial } from './dissonance';

export const SR = 44100;

/** Small deterministic PRNG (mulberry32) so the server and browser render identical sounds. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize(x: Float32Array, peak = 0.9): Float32Array {
  let m = 1e-9;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const g = peak / m;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

// ---------- sources ----------

export type SourceId = 'break' | 'voice' | 'note';

export const BREAK_BPM = 96;
export const BREAK_STEPS = 16;
export const BREAK_SECONDS = (60 / BREAK_BPM) * 4;

export const SOURCES: Record<SourceId, { label: string; blurb: string }> = {
  break: {
    label: 'Drum break',
    blurb: 'A one-bar break at 96 BPM (kick, snare, hi-hats) with an E minor 7 chord stab: a stand-in for a sampled record.',
  },
  voice: {
    label: 'Sung phrase',
    blurb: 'Four sung notes on the vowel “ah”, made by additive synthesis through fixed vowel formants, with vibrato.',
  },
  note: {
    label: 'Held note',
    blurb: 'One sung “ah” on G3, held for three seconds with vibrato: the kind of sound a sampler has to loop.',
  },
};

/** Vowel "ah": formant centre (Hz), bandwidth (Hz), relative gain. */
export const FORMANTS: [number, number, number][] = [
  [730, 90, 1],
  [1090, 110, 0.5],
  [2440, 160, 0.22],
  [3400, 250, 0.08],
];

function formantGain(f: number) {
  let g = 0.004;
  for (const [F, B, a] of FORMANTS) g += a / (1 + ((f - F) / B) ** 2);
  return g;
}

type SungNote = { hz: number; dur: number };

/** Additive "singer": harmonics of a glottal-like source (1/k), shaped by the vowel formants. */
function sing(notes: SungNote[], sr: number, seed: number, tail = 0.15): Float32Array {
  const total = notes.reduce((s, n) => s + n.dur, 0) + tail;
  const N = Math.floor(total * sr);
  const out = new Float32Array(N);
  const rand = rng(seed);
  const K = 40;
  const phase = new Float64Array(K);
  const gains = new Float64Array(K); // formant-shaped harmonic levels, refreshed every 64 samples
  // pitch track with short glides
  const starts: number[] = [];
  let acc = 0;
  for (const n of notes) {
    starts.push(acc);
    acc += n.dur;
  }
  const vibPhase0 = rand() * 6.28;
  let breath = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    let k = 0;
    while (k + 1 < notes.length && t >= starts[k + 1]) k++;
    const into = t - starts[k];
    let hz = notes[k].hz;
    if (k > 0 && into < 0.05) hz = notes[k - 1].hz + (hz - notes[k - 1].hz) * (into / 0.05);
    const vibDepth = Math.min(1, Math.max(0, (into - 0.25) / 0.4)) * 0.35; // semitones
    hz *= Math.pow(2, (vibDepth * Math.sin(2 * Math.PI * 5.4 * t + vibPhase0)) / 12);
    // amplitude: phrase-level envelope plus a small dip between notes
    const endT = acc;
    let amp = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (endT - t) / 0.12));
    if (k > 0 && into < 0.05) amp *= 0.85 + 0.15 * (into / 0.05);
    amp *= 1 + 0.04 * Math.sin(2 * Math.PI * 5.4 * t + vibPhase0 + 1);
    if (i % 64 === 0) for (let h = 0; h < K; h++) gains[h] = hz * (h + 1) > 7000 ? 0 : formantGain(hz * (h + 1)) / (h + 1);
    let v = 0;
    for (let h = 0; h < K; h++) {
      if (!gains[h]) break;
      phase[h] += (2 * Math.PI * hz * (h + 1)) / sr;
      v += gains[h] * Math.sin(phase[h]);
    }
    // a little breath noise, also through the formants (crudely: low-passed)
    breath = breath * 0.7 + (rand() * 2 - 1) * 0.3;
    out[i] = amp * (v + breath * 0.01);
  }
  return normalize(out, 0.8);
}

function renderBreak(sr: number): Float32Array {
  const N = Math.floor(BREAK_SECONDS * sr);
  const out = new Float32Array(N);
  const step = BREAK_SECONDS / BREAK_STEPS;
  const rand = rng(1969);
  const kick: Record<number, number> = { 0: 1, 3: 0.55, 8: 0.85, 10: 0.8 };
  const snare: Record<number, number> = { 4: 1, 12: 1, 7: 0.22, 9: 0.25, 15: 0.3 };
  const add = (t0: number, len: number, fn: (t: number) => number) => {
    const a = Math.floor(t0 * sr);
    const b = Math.min(N, a + Math.floor(len * sr));
    for (let i = a; i < b; i++) out[i] += fn((i - a) / sr);
  };
  for (let s = 0; s < BREAK_STEPS; s++) {
    const t0 = s * step + (s % 2 ? 0.012 : 0); // a touch of swing, like a live drummer
    if (kick[s]) {
      const v = kick[s];
      let ph = 0;
      add(t0, 0.45, (t) => {
        const f = 46 + 110 * Math.exp(-t / 0.03);
        ph += (2 * Math.PI * f) / sr;
        return v * 0.9 * Math.exp(-t / 0.22) * Math.sin(ph) + (t < 0.003 ? v * 0.3 * (rand() * 2 - 1) : 0);
      });
    }
    if (snare[s]) {
      const v = snare[s];
      let prev = 0;
      let ph = 0;
      add(t0, 0.3, (t) => {
        const n = rand() * 2 - 1;
        const hp = n - prev;
        prev = n;
        ph += (2 * Math.PI * (190 - 30 * Math.min(1, t / 0.08))) / sr;
        return v * (0.32 * hp * Math.exp(-t / 0.09) + 0.35 * Math.sin(ph) * Math.exp(-t / 0.05));
      });
    }
    // hi-hats on every sixteenth, accented on eighths; open on step 14
    {
      const v = s % 2 ? 0.35 : 0.7;
      const open = s === 14;
      let p1 = 0;
      let p2 = 0;
      add(t0, open ? 0.3 : 0.08, (t) => {
        const n = rand() * 2 - 1;
        const d1 = n - p1;
        const d2 = d1 - p2;
        p1 = n;
        p2 = d1;
        return v * 0.09 * d2 * Math.exp(-t / (open ? 0.12 : 0.022));
      });
    }
  }
  // chord stab: E minor 7 (E3 G3 B3 D4), electric-piano-ish partials, on step 0 (long) and step 11 (short)
  const chord = [164.81, 196.0, 246.94, 293.66];
  for (const [s, len] of [
    [0, 0.9],
    [11, 0.35],
  ] as [number, number][]) {
    const ph = new Float64Array(chord.length * 6);
    add(s * step, len + 0.15, (t) => {
      let v = 0;
      const rel = t > len ? Math.exp(-(t - len) / 0.03) : 1;
      chord.forEach((f, j) => {
        for (let h = 1; h <= 6; h++) {
          const idx = j * 6 + h - 1;
          ph[idx] += (2 * Math.PI * f * h) / sr;
          v += (Math.exp(-t * (1.5 + h * 2.2)) / h ** 1.4) * Math.sin(ph[idx]);
        }
      });
      return 0.1 * v * rel * Math.min(1, t / 0.004);
    });
  }
  return normalize(out, 0.85);
}

const cache = new Map<string, Float32Array>();

/** A source sound at rate SR (cached; deterministic). */
export function source(id: SourceId): Float32Array {
  let s = cache.get(id);
  if (s) return s;
  if (id === 'break') s = renderBreak(SR);
  else if (id === 'voice')
    s = sing(
      [
        { hz: 220, dur: 0.6 },
        { hz: 261.63, dur: 0.6 },
        { hz: 329.63, dur: 0.6 },
        { hz: 293.66, dur: 0.75 },
      ],
      SR,
      7,
      0.05,
    );
  else s = sing([{ hz: 196, dur: 3 }], SR, 11, 0.1);
  cache.set(id, s);
  return s;
}

// ---------- speed, pitch, time ----------

function readCircular(x: Float32Array, pos: number): number {
  const n = x.length;
  let p = pos % n;
  if (p < 0) p += n;
  const i = Math.floor(p);
  const f = p - i;
  return x[i] * (1 - f) + x[(i + 1) % n] * f;
}

/**
 * Tape-style varispeed: read the recording faster or slower. Duration ÷ rate,
 * every frequency × rate (pitch, harmonics and formants alike).
 */
export function varispeed(x: Float32Array, rate: number): Float32Array {
  const n = Math.max(1, Math.round(x.length / rate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = readCircular(x, i * rate);
  return out;
}

/**
 * Granular time-stretch and pitch-shift (synchronous overlap-add). Output is
 * built from Hann-windowed grains `grainMs` long, overlapping by half. Each
 * grain is copied from the input at the position the *speed* calls for and
 * played back at the rate the *pitch* calls for. Speed and pitch are now
 * independent; the price is the seams between grains (doubled or smeared
 * attacks, a buzz at the grain rate), which no simple method can avoid.
 */
export function granular(x: Float32Array, sr: number, speed: number, pitch: number, grainMs: number): { out: Float32Array; hop: number } {
  const hop = Math.max(8, Math.round((grainMs / 2000) * sr));
  const G = 2 * hop;
  // a whole number of hops, so the circular overlap-add covers every sample exactly twice
  const n = Math.max(1, Math.round(x.length / speed / hop)) * hop;
  const out = new Float32Array(n);
  const win = new Float32Array(G);
  for (let j = 0; j < G; j++) win[j] = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / G); // periodic Hann: halves sum to 1
  for (let m = 0; m * hop < n; m++) {
    const o = m * hop - hop; // start half a grain early so the first samples are covered
    const centreOut = o + G / 2;
    const centreIn = centreOut * speed;
    const startIn = centreIn - (G / 2) * pitch;
    for (let j = 0; j < G; j++) {
      let k = (o + j) % n;
      if (k < 0) k += n;
      out[k] += win[j] * readCircular(x, startIn + j * pitch);
    }
  }
  return { out, hop };
}

export const semis = (ratio: number) => 12 * Math.log2(ratio);

// ---------- loops ----------

/** Index of the rising zero crossing nearest to i. */
export function nearestZero(x: Float32Array, i: number): number {
  for (let d = 0; d < 2000; d++) {
    for (const k of [i - d, i + d]) if (k > 0 && k < x.length && x[k - 1] < 0 && x[k] >= 0) return k;
  }
  return i;
}

export type SamplerLoop = { data: Float32Array; loopStart: number; loopEnd: number; xfade: number };

/**
 * A sampler loop over [start, end). With a crossfade of X samples, the last X
 * samples before the loop end are blended (equal power) with the X samples
 * just before the loop start, so that when playback jumps from end back to
 * start the waveform continues smoothly. The note's attack (everything before
 * `start`) plays once.
 */
export function makeLoop(x: Float32Array, start: number, end: number, xfade: number): SamplerLoop {
  start = Math.max(1, Math.min(x.length - 2, Math.round(start)));
  end = Math.max(start + 2, Math.min(x.length, Math.round(end)));
  const X = Math.max(0, Math.min(Math.round(xfade), start, end - start));
  const data = x.slice(0, end);
  for (let j = 0; j < X; j++) {
    const i = end - X + j;
    const a = (j + 0.5) / X; // 0 → 1 across the fade
    data[i] = x[i] * Math.cos((a * Math.PI) / 2) + x[start - X + j] * Math.sin((a * Math.PI) / 2);
  }
  return { data, loopStart: start, loopEnd: end, xfade: X };
}

// ---------- distortion ----------

export type Shape = 'soft' | 'hard' | 'asym' | 'crush';

export const SHAPES: { id: Shape; label: string; blurb: string }[] = [
  { id: 'soft', label: 'Soft clip', blurb: 'A smooth curve (tanh): gentle on small signals, rounding the peaks of big ones. The overdrive of a pushed tube amp. Symmetrical, so it adds odd harmonics only.' },
  { id: 'hard', label: 'Hard clip', blurb: 'Straight until the ceiling, then flat: the peaks are sliced off. Fuzz pedals and overloaded digital audio. Many more strong high harmonics than soft clipping.' },
  { id: 'asym', label: 'Asymmetric', blurb: 'Tops and bottoms clip differently (a biased tanh), as in a single-ended tube stage. The asymmetry adds even harmonics (2, 4, 6…), often heard as warmer.' },
  { id: 'crush', label: 'Bitcrush', blurb: 'Not a smooth curve but a staircase: the signal is rounded to a few levels (bit depth), and held between sparse samples (sample rate). The rounding adds hiss and grit; the slow sampling adds aliases.' },
];

/** The transfer curve: input sample → output sample (before any level matching). */
export function shapeFn(shape: Shape, driveDb: number, bits = 16): (x: number) => number {
  const g = Math.pow(10, driveDb / 20);
  if (shape === 'soft') return (x) => Math.tanh(g * x);
  if (shape === 'hard') return (x) => Math.max(-1, Math.min(1, g * x));
  if (shape === 'asym') {
    const b = 0.35;
    const off = Math.tanh(b);
    return (x) => (Math.tanh(g * x + b) - off) / (1 + off); // negative side reaches -1, positive only about +0.5
  }
  const L = Math.pow(2, bits - 1);
  return (x) => {
    const y = Math.max(-1, Math.min(1, g * x));
    return Math.round(y * L) / L;
  };
}

export type ToneSet = 'sine' | 'fifth' | 'third' | 'triad';

/** Whole-number frequencies (within 5 cents of equal temperament) so one second is exactly periodic. */
export const TONES: Record<ToneSet, { label: string; hz: number[]; blurb: string }> = {
  sine: { label: 'One note', hz: [110], blurb: 'A2 (110 Hz) alone.' },
  fifth: { label: 'Power chord', hz: [110, 165, 220], blurb: 'A2, E3 and A3: root, fifth and octave, no third.' },
  third: { label: 'Major third', hz: [110, 139], blurb: 'A2 and C♯3, a major third.' },
  triad: { label: 'Major triad', hz: [110, 139, 165], blurb: 'A2, C♯3 and E3: a full major chord.' },
};

/** Input level: peak 0.5, so 0 dB of drive leaves even the hard clipper clean. */
export const INPUT_PEAK = 0.5;

/**
 * Render `seconds` of the chosen notes (pure sines, equal level, peak
 * INPUT_PEAK) through the shaper at rate `sr`. `holdHz` reduces the sample
 * rate by sample-and-hold (0 = off).
 */
export function renderShaped(tones: number[], sr: number, seconds: number, fn: (x: number) => number, holdHz = 0): Float32Array {
  const N = Math.round(sr * seconds);
  const out = new Float32Array(N);
  const a = INPUT_PEAK / tones.length;
  let held = 0;
  let lastSlot = -1;
  for (let i = 0; i < N; i++) {
    let x = 0;
    if (holdHz > 0) {
      const slot = Math.floor((i * holdHz) / sr);
      if (slot !== lastSlot) {
        lastSlot = slot;
        const t = slot / holdHz;
        for (const f of tones) x += a * Math.sin(2 * Math.PI * f * t);
        held = fn(x);
      }
      out[i] = held;
    } else {
      const t = i / sr;
      for (const f of tones) x += a * Math.sin(2 * Math.PI * f * t);
      out[i] = fn(x);
    }
  }
  return out;
}

/** In-place iterative radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export const ANALYSIS_SR = 65536; // one second = 65536 samples = 1 Hz bins, Nyquist 32 kHz (aliasing in the display is negligible)

export type ShapedSpectrum = {
  /** Spectral lines: frequency (Hz), amplitude relative to the strongest (0..1). */
  lines: Partial[];
  /** Lines at least −40 dB below the strongest. */
  strong: number;
  roughness: number;
};

/**
 * The exact line spectrum of the shaped tones: one second of signal at
 * ANALYSIS_SR is exactly periodic (whole-number frequencies), so every
 * component falls on a 1 Hz bin with no leakage.
 */
export function shapedSpectrum(tones: number[], fn: (x: number) => number, holdHz = 0, maxHz = 5000): ShapedSpectrum {
  const N = ANALYSIS_SR;
  const x = renderShaped(tones, N, 1, fn, holdHz);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) mean += x[i];
  mean /= N;
  for (let i = 0; i < N; i++) re[i] = x[i] - mean; // drop DC (asymmetric shapes shift the average)
  fft(re, im);
  const mags: Partial[] = [];
  let mx = 1e-12;
  for (let k = 1; k <= maxHz; k++) {
    const m = Math.hypot(re[k], im[k]);
    if (m > mx) mx = m;
    mags.push({ f: k, a: m });
  }
  const lines = mags.filter((p) => p.a / mx > 1e-4).map((p) => ({ f: p.f, a: p.a / mx }));
  const strong = lines.filter((p) => p.a >= 0.01).length;
  const top = [...lines].sort((p, q) => q.a - p.a).slice(0, 160);
  return { lines, strong, roughness: roughness(top) };
}

export function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

// ---------- displays ----------

/** Min/max envelope of x in `cols` columns (for waveform overviews). */
export function envelope(x: Float32Array, cols: number, from = 0, to = x.length): { lo: number; hi: number }[] {
  const out: { lo: number; hi: number }[] = [];
  const span = Math.max(1, to - from);
  for (let c = 0; c < cols; c++) {
    const a = from + Math.floor((c / cols) * span);
    const b = Math.max(a + 1, from + Math.floor(((c + 1) / cols) * span));
    let lo = 0;
    let hi = 0;
    for (let i = a; i < b && i < x.length; i++) {
      if (x[i] < lo) lo = x[i];
      if (x[i] > hi) hi = x[i];
    }
    out.push({ lo, hi });
  }
  return out;
}

/** Average magnitude spectrum in dB (Welch: Hann frames of 4096, half overlap), sampled at `freqs`. */
export function averageSpectrum(x: Float32Array, sr: number, freqs: number[]): number[] {
  const F = 4096;
  const acc = new Float64Array(F / 2);
  let frames = 0;
  const re = new Float64Array(F);
  const im = new Float64Array(F);
  for (let s = 0; s + F <= x.length; s += F / 2) {
    for (let j = 0; j < F; j++) {
      re[j] = x[s + j] * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / F));
      im[j] = 0;
    }
    fft(re, im);
    for (let k = 0; k < F / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  const db = (k: number) => 10 * Math.log10(acc[Math.max(0, Math.min(F / 2 - 1, k))] / Math.max(1, frames) + 1e-12);
  return freqs.map((f) => {
    // take the strongest bin near f, so harmonic peaks survive the sparse sampling
    const k = (f * F) / sr;
    const lo = Math.floor(k * 0.985);
    const hi = Math.ceil(k * 1.015);
    let best = -Infinity;
    for (let i = lo; i <= hi; i++) best = Math.max(best, db(i));
    return best;
  });
}

/**
 * A lo-fi sampler imitation: sample-and-hold at `rateHz` and round to `bits`.
 * The defaults are the SP-1200's often-quoted 26.04 kHz and 12 bits. (There is
 * no anti-aliasing filter here, so the rate reduction can alias.)
 */
export function lofi(x: Float32Array, sr: number, bits = 12, rateHz = 26040): Float32Array {
  const out = new Float32Array(x.length);
  const L = Math.pow(2, bits - 1);
  let last = -1;
  let held = 0;
  for (let i = 0; i < x.length; i++) {
    const slot = Math.floor((i * rateHz) / sr);
    if (slot !== last) {
      last = slot;
      held = Math.round(x[i] * L) / L;
    }
    out[i] = held;
  }
  return out;
}

/** Scale to a target RMS (and keep peaks under 0.98), for level-matched comparisons. */
export function matchRms(x: Float32Array, target = 0.2): Float32Array {
  let s = 0;
  let pk = 1e-9;
  for (const v of x) {
    s += v * v;
    pk = Math.max(pk, Math.abs(v));
  }
  const rms = Math.sqrt(s / Math.max(1, x.length)) || 1e-9;
  const g = Math.min(target / rms, 0.98 / pk);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * g;
  return out;
}
