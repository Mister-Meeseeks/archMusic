// Envelopes and spectral evolution (Vol IV ch. 3).
//
// Seven schematic instrument models, each a set of partials with their own
// amplitude-over-time curves, plus a filtered-noise component (hammer thump,
// pick click, bow scrape, breath). They are rendered offline to a sample
// buffer, so the lab can play the note, reverse it, cut its attack, give all
// partials one shared envelope, or splice one model's attack onto another's
// body, and then analyze exactly what it plays (a short-time Fourier
// transform: the spectrogram).
//
// The models are caricatures built from textbook behavior, not measurements:
//   piano    stiff-string partials; higher partials decay faster; a two-stage
//            ("prompt" then "aftersound") decay; felt hammer brighter when hit harder
//   guitar   plucked-string recipe; high partials die first; a pick click
//   bell     inharmonic partials (hum, prime, tierce, quint, nominal...);
//            the hum lasts longest
//   bowed    sawtooth-like partials; slow, scratchy start; vibrato; sustained
//   trumpet  Risset's rule: harmonic n grows like (overall level)^(1 + γ(n−1)),
//            so the tone brightens as it gets louder, and the high harmonics
//            arrive late in the attack
//   flute    few harmonics, a breathy "chiff" and continuous breath noise
//   organ    one steady spectrum with one envelope: the control case
//
// Every display in EnvelopeLab is computed from these arrays: the partial
// view from the control-rate amplitude tracks, the spectrogram and the
// brightness line from the rendered samples.

export const SR = 32000; // render rate; every partial stays far below Nyquist
const CTL = 2000; // control rate for envelopes (0.5 ms steps)

export type InstrumentId = 'piano' | 'guitar' | 'bell' | 'bowed' | 'trumpet' | 'flute' | 'organ';
export type Experiment = 'normal' | 'reverse' | 'cut' | 'freeze' | 'swap';

type PartialSpec = { ratio: number; amp: (t: number) => number };
type NoiseSpec = { lo: number; hi: number; env: (t: number) => number };
type Model = {
  dur: number;
  partials: PartialSpec[];
  noise?: NoiseSpec[];
  vibrato?: (t: number) => number; // fractional frequency deviation
};

export type Instrument = {
  id: InstrumentId;
  label: string;
  f0: number;
  sustained: boolean;
  blurb: string;
  build: (level: number, f0: number) => Model;
};

// ---------- envelope building blocks ----------

/** Smooth rise from 0 to 1 over `a` seconds (raised cosine). */
const rise = (t: number, a: number) => (t <= 0 ? 0 : t >= a ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * t) / a));
/** Sustained note: rise, optional overshoot decay to sustain, release after `off`. */
function held(t: number, a: number, off: number, rel: number, sus = 1, over = 0, overTau = 0.08) {
  if (t < 0) return 0;
  let v = rise(t, a) * (sus + over * Math.exp(-Math.max(0, t - a) / overTau));
  if (t > off) v *= Math.exp(-(t - off) / rel);
  return v;
}
const tail = (t: number, end: number, fade = 0.06) => (t > end - fade ? Math.max(0, (end - t) / fade) : 1);

// ---------- the models ----------

export const INSTRUMENTS: Instrument[] = [
  {
    id: 'piano',
    label: 'Piano',
    f0: 220,
    sustained: false,
    blurb:
      'A felt hammer hits a stiff string and bounces off. Every partial starts at once, then each decays at its own rate, the high ones fastest; the decay also changes gear, from a fast "prompt" drop to a slow "aftersound". A low thump from the hammer and action comes first.',
    build: (level, f0) => {
      const B = 0.0004; // stiffness: partial n sits at n·sqrt(1 + B n²)
      const tilt = 1.7 - 0.9 * level; // a harder blow puts more energy up high
      const dur = 3.2;
      const partials: PartialSpec[] = [];
      for (let n = 1; n <= 26; n++) {
        const ratio = n * Math.sqrt(1 + B * n * n);
        if (ratio * f0 > 7000) break;
        const a0 = Math.pow(n, -tilt) * (n === 1 ? 0.8 : 1);
        const tau1 = 0.9 / (1 + 0.32 * (n - 1)); // prompt sound
        const tau2 = 6 / (1 + 0.25 * (n - 1)); // aftersound
        const mix = 0.12;
        partials.push({
          ratio,
          amp: (t) => (t < 0 ? 0 : a0 * rise(t, 0.002) * ((1 - mix) * Math.exp(-t / tau1) + mix * Math.exp(-t / tau2)) * tail(t, dur)),
        });
      }
      return {
        dur,
        partials,
        noise: [{ lo: 120, hi: 1400, env: (t) => (t < 0 ? 0 : 0.5 * (0.6 + 0.6 * level) * rise(t, 0.001) * Math.exp(-t / 0.025)) }],
      };
    },
  },
  {
    id: 'guitar',
    label: 'Guitar',
    f0: 196,
    sustained: false,
    blurb:
      'A plucked string: the pick leaves a triangle shape, so the harmonics start strong and fall roughly as 1/n² (gaps where the pluck point is a node). The high ones die first, so the note mellows as it fades. A short click from the pick comes first.',
    build: (level, f0) => {
      const p = 0.17; // pluck point, as a fraction of the string length
      const dur = 2.8;
      const partials: PartialSpec[] = [];
      for (let n = 1; n <= 30; n++) {
        if (n * f0 > 7000) break;
        const a0 = (Math.abs(Math.sin(n * Math.PI * p)) / Math.pow(n, 1.6 - 0.4 * level)) * 2;
        const tau = 1.5 / (1 + 0.22 * (n - 1));
        partials.push({ ratio: n * (1 + 0.00004 * n * n), amp: (t) => (t < 0 ? 0 : a0 * rise(t, 0.0015) * Math.exp(-t / tau) * tail(t, dur)) });
      }
      return {
        dur,
        partials,
        noise: [{ lo: 2500, hi: 9000, env: (t) => (t < 0 ? 0 : 0.35 * (0.5 + level) * rise(t, 0.0005) * Math.exp(-t / 0.008)) }],
      };
    },
  },
  {
    id: 'bell',
    label: 'Bell',
    f0: 330,
    sustained: false,
    blurb:
      'A struck bronze shell: inharmonic partials (hum, prime, minor-third "tierce", quint, nominal and higher). Struck hard, the upper partials are strong at first and die within a second; the low hum note lingers longest.',
    build: (level, f0) => {
      // ratio, relative level, decay time constant (s)
      const P: [number, number, number][] = [
        [0.5, 0.7, 3.2], // hum
        [1.0, 0.8, 2.0], // prime (fundamental)
        [1.2, 0.9, 1.6], // tierce (minor third)
        [1.5, 0.35, 1.2], // quint
        [2.0, 0.85, 1.0], // nominal
        [2.5, 0.4, 0.6],
        [2.67, 0.35, 0.55],
        [3.01, 0.4, 0.45],
        [4.1, 0.3, 0.3],
        [5.4, 0.25, 0.22],
        [6.8, 0.2, 0.15],
        [8.4, 0.16, 0.1],
      ];
      const dur = 3.6;
      const bright = 1.4 - 0.9 * level;
      return {
        dur,
        partials: P.filter(([r]) => r * f0 < 7500).map(([ratio, a, tau]) => {
          const a0 = a * Math.pow(Math.max(1, ratio), -bright);
          return { ratio, amp: (t: number) => (t < 0 ? 0 : a0 * rise(t, 0.001) * Math.exp(-t / tau) * tail(t, dur)) };
        }),
        noise: [{ lo: 1500, hi: 8000, env: (t) => (t < 0 ? 0 : 0.25 * level * rise(t, 0.0005) * Math.exp(-t / 0.006)) }],
      };
    },
  },
  {
    id: 'bowed',
    label: 'Bowed string',
    f0: 294,
    sustained: true,
    blurb:
      'A bowed string: the bow drives a sawtooth-like motion (every harmonic, about 1/n). The note takes a tenth of a second or more to settle, with a burst of scratchy noise while the string catches; then a steady tone with vibrato and a little bow hiss; then a quick fade when the bow stops.',
    build: (level, f0) => {
      const dur = 2.2;
      const off = 1.85;
      const tilt = 1.25 - 0.35 * level;
      const partials: PartialSpec[] = [];
      for (let n = 1; n <= 24; n++) {
        if (n * f0 > 7000) break;
        const a0 = Math.pow(n, -tilt) * (n === 2 ? 1.25 : n === 4 ? 1.15 : 1); // a crude body resonance
        const a = 0.07 + 0.006 * n; // higher harmonics settle a little later
        partials.push({ ratio: n, amp: (t) => a0 * held(t, a, off, 0.08) });
      }
      return {
        dur,
        partials,
        vibrato: (t) => 0.004 * rise(t - 0.35, 0.4) * Math.sin(2 * Math.PI * 5.6 * t),
        noise: [
          { lo: 1200, hi: 7000, env: (t) => (t < 0 ? 0 : 0.45 * rise(t, 0.01) * Math.exp(-t / 0.07)) }, // the scrape
          { lo: 2000, hi: 8000, env: (t) => 0.04 * held(t, 0.05, off, 0.06) }, // bow hiss
        ],
      };
    },
  },
  {
    id: 'trumpet',
    label: 'Trumpet',
    f0: 233,
    sustained: true,
    blurb:
      'Brass, after Risset: each harmonic follows the overall level raised to a power that grows with its number. So the high harmonics enter late in the attack and fade first at the end, and a loud note is far brighter than a soft one, not just louder.',
    build: (level, f0) => {
      const dur = 2.0;
      const off = 1.65;
      const g = 0.28; // γ in (level)^(1 + γ(n−1))
      const A = [0.7, 0.9, 1, 0.95, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.29, 0.24, 0.2, 0.16, 0.13, 0.1, 0.08, 0.06, 0.05, 0.04];
      const E = (t: number) => level * held(t, 0.045, off, 0.07, 1, 0.12, 0.06);
      const partials: PartialSpec[] = [];
      A.forEach((a, k) => {
        if ((k + 1) * f0 > 7000) return;
        const p = 1 + g * k;
        partials.push({ ratio: k + 1, amp: (t) => a * Math.pow(Math.max(0, E(t)), p) });
      });
      return {
        dur,
        partials,
        vibrato: (t) => 0.0015 * rise(t - 0.6, 0.4) * Math.sin(2 * Math.PI * 5 * t),
        noise: [{ lo: 600, hi: 4000, env: (t) => (t < 0 ? 0 : 0.12 * level * rise(t, 0.004) * Math.exp(-t / 0.02)) }],
      };
    },
  },
  {
    id: 'flute',
    label: 'Flute',
    f0: 392,
    sustained: true,
    blurb:
      'A jet of breath across an edge: few harmonics, a breathy "chiff" while the jet finds its rhythm, and steady breath noise under the tone. Blown harder, the upper harmonics strengthen and the noise becomes relatively quieter.',
    build: (level, f0) => {
      const dur = 2.0;
      const off = 1.7;
      const A = [1, 0.45 + 0.3 * level, 0.15 + 0.2 * level, 0.06 + 0.12 * level, 0.03 + 0.06 * level, 0.015 + 0.03 * level];
      return {
        dur,
        partials: A.map((a, k) => ({ ratio: k + 1, amp: (t: number) => a * held(t, 0.06 + 0.01 * k, off, 0.06, 1, k === 1 ? 0.6 : 0, 0.05) })),
        vibrato: (t) => 0.003 * rise(t - 0.3, 0.4) * Math.sin(2 * Math.PI * 5 * t),
        noise: [
          { lo: 1200, hi: 6000, env: (t) => (t < 0 ? 0 : 0.5 * rise(t, 0.008) * Math.exp(-t / 0.05)) }, // chiff
          { lo: 800, hi: 7000, env: (t) => (0.05 - 0.03 * level) * held(t, 0.04, off, 0.05) }, // breath
        ],
      };
    },
  },
  {
    id: 'organ',
    label: 'Organ',
    f0: 262,
    sustained: true,
    blurb:
      'A flue pipe, simplified: one spectrum that never changes, switched on and off with one envelope. A pipe speaks at one level, so "Played" does nothing here. The control case: no spectral change at all.',
    build: (_level, f0) => {
      const dur = 2.0;
      const off = 1.7;
      const partials: PartialSpec[] = [];
      for (let n = 1; n <= 12; n++) {
        if (n * f0 > 7000) break;
        const a0 = Math.pow(n, -1.6);
        partials.push({ ratio: n, amp: (t) => a0 * held(t, 0.03, off, 0.06) });
      }
      return { dur, partials };
    },
  },
];

export const instrument = (id: InstrumentId) => INSTRUMENTS.find((i) => i.id === id)!;

// ---------- rendering ----------

export type Track = { f: number; amp: Float32Array }; // amplitude at control rate
export type Rendered = {
  samples: Float32Array;
  tracks: Track[];
  ctl: number; // control rate (Hz) of the tracks
  dur: number;
  /** Where a splice or cut happened, in seconds (for marking the display). */
  mark?: number;
};

/** Deterministic noise, so the picture doesn't change between renders. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/** Band-pass filtered noise (RBJ band-pass biquad). */
function bandNoise(len: number, lo: number, hi: number, seed: number): Float32Array {
  const r = rng(seed);
  const fc = Math.sqrt(lo * hi);
  const Q = fc / (hi - lo);
  const w = (2 * Math.PI * fc) / SR;
  const alpha = Math.sin(w) / (2 * Q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  const out = new Float32Array(len);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < len; i++) {
    const x = r();
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  // normalize to unit RMS so the envelope sets the level
  let s = 0;
  for (const v of out) s += v * v;
  const k = 1 / Math.sqrt(s / len || 1);
  for (let i = 0; i < len; i++) out[i] *= k;
  return out;
}

/** Sample a control-rate array at time t (linear interpolation). */
function at(arr: Float32Array, t: number): number {
  const x = t * CTL;
  const i = Math.floor(x);
  if (i < 0) return arr[0] ?? 0;
  if (i >= arr.length - 1) return arr[arr.length - 1] ?? 0;
  const fr = x - i;
  return arr[i] * (1 - fr) + arr[i + 1] * fr;
}

/**
 * Render one note. `freeze` replaces every partial's own curve with one shared
 * loudness curve (the time-averaged spectrum, scaled by the overall level) and
 * drops the noise: what a basic one-oscillator, one-envelope synth does.
 */
export function renderNote(id: InstrumentId, level: number, f0?: number, freeze = false): Rendered {
  const inst = instrument(id);
  const f = f0 ?? inst.f0;
  const m = inst.build(level, f);
  const nCtl = Math.ceil(m.dur * CTL) + 2;
  const len = Math.ceil(m.dur * SR);

  let tracks: Track[] = m.partials.map((p) => {
    const amp = new Float32Array(nCtl);
    for (let i = 0; i < nCtl; i++) amp[i] = Math.max(0, p.amp(i / CTL));
    return { f: p.ratio * f, amp };
  });

  if (freeze) {
    const total = new Float32Array(nCtl);
    const avg = tracks.map(() => 0);
    for (let i = 0; i < nCtl; i++) {
      let s = 0;
      tracks.forEach((tr, k) => {
        s += tr.amp[i] ** 2;
        avg[k] += tr.amp[i] ** 2;
      });
      total[i] = Math.sqrt(s);
    }
    const norm = Math.sqrt(avg.reduce((s, v) => s + v, 0)) || 1;
    tracks = tracks.map((tr, k) => {
      const share = Math.sqrt(avg[k]) / norm;
      const amp = new Float32Array(nCtl);
      for (let i = 0; i < nCtl; i++) amp[i] = share * total[i];
      return { f: tr.f, amp };
    });
  }

  const out = new Float32Array(len);
  // vibrato at control rate
  const vib = new Float32Array(nCtl);
  if (m.vibrato) for (let i = 0; i < nCtl; i++) vib[i] = m.vibrato(i / CTL);
  tracks.forEach((tr, k) => {
    let ph = ((k * 2.399) % 1) * 2 * Math.PI; // fixed, spread phases
    const w0 = (2 * Math.PI * tr.f) / SR;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const a = at(tr.amp, t);
      if (a > 1e-6) out[i] += a * Math.sin(ph);
      ph += w0 * (1 + at(vib, t));
      if (ph > 2 * Math.PI) ph -= 2 * Math.PI;
    }
  });

  if (!freeze && m.noise) {
    // scale noise relative to the tone's peak so the models' noise levels mean the same thing
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    m.noise.forEach((ns, j) => {
      const nz = bandNoise(len, ns.lo, ns.hi, 7 + j * 31 + id.length);
      for (let i = 0; i < len; i++) out[i] += nz[i] * ns.env(i / SR) * peak * 0.5;
    });
  }

  return { samples: out, tracks, ctl: CTL, dur: m.dur };
}

/** Peak-normalize; louder playing levels end up somewhat louder (but never clip). */
export function normalize(x: Float32Array, level: number): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const k = (0.35 + 0.5 * level) / (peak || 1);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * k;
  return out;
}

export const CUT_AT = 0.15; // seconds removed by "attack removed"
export const SPLICE_AT = 0.08; // the donor attack's length in "swap"

const rmsWin = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  const i0 = Math.max(0, Math.floor(a * SR));
  const i1 = Math.min(x.length, Math.floor(b * SR));
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, i1 - i0));
};

/** Apply an experiment. Returns new samples and tracks (tracks transformed to match the time axis). */
export function experiment(id: InstrumentId, level: number, exp: Experiment, donor: InstrumentId = 'piano'): Rendered {
  const base = renderNote(id, level, undefined, exp === 'freeze');
  if (exp === 'normal' || exp === 'freeze') return { ...base, samples: normalize(base.samples, level) };

  if (exp === 'reverse') {
    const s = base.samples.slice().reverse();
    const tracks = base.tracks.map((tr) => ({ f: tr.f, amp: tr.amp.slice().reverse() }));
    return { ...base, samples: normalize(s, level), tracks };
  }

  if (exp === 'cut') {
    const i0 = Math.floor(CUT_AT * SR);
    const s = base.samples.slice(i0);
    const fade = Math.floor(0.03 * SR);
    for (let i = 0; i < fade && i < s.length; i++) s[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    const c0 = Math.floor(CUT_AT * base.ctl);
    const cf = Math.floor(0.03 * base.ctl);
    const tracks = base.tracks.map((tr) => {
      const amp = tr.amp.slice(c0);
      for (let i = 0; i < cf && i < amp.length; i++) amp[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / cf);
      return { f: tr.f, amp };
    });
    return { samples: normalize(s, level), tracks, ctl: base.ctl, dur: base.dur - CUT_AT };
  }

  // swap: the donor's first SPLICE_AT seconds (at this note's pitch), crossfaded into this note's body
  const d = renderNote(donor, level, instrument(id).f0);
  const T = SPLICE_AT;
  const X = 0.015; // crossfade
  const gain = Math.min(6, rmsWin(base.samples, T, T + 0.01) / (rmsWin(d.samples, T - 0.01, T) || 1));
  const s = new Float32Array(base.samples.length);
  for (let i = 0; i < s.length; i++) {
    const t = i / SR;
    const w = t < T - X / 2 ? 1 : t > T + X / 2 ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (t - (T - X / 2))) / X);
    s[i] = w * (d.samples[i] ?? 0) * gain + (1 - w) * base.samples[i];
  }
  const cT = Math.floor(T * base.ctl);
  const tracks: Track[] = [
    ...d.tracks.map((tr) => {
      const amp = new Float32Array(base.tracks[0].amp.length);
      for (let i = 0; i < cT && i < tr.amp.length; i++) amp[i] = tr.amp[i] * gain;
      return { f: tr.f, amp };
    }),
    ...base.tracks.map((tr) => {
      const amp = tr.amp.slice();
      for (let i = 0; i < cT; i++) amp[i] = 0;
      return { f: tr.f, amp };
    }),
  ];
  return { samples: normalize(s, level), tracks, ctl: base.ctl, dur: base.dur, mark: T };
}

// ---------- analysis ----------

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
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
      let cr = 1, ci = 0;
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

/** Bins more than this many dB below a frame's peak are left out of its centroid. */
export const CENTROID_GATE = 40;

export type Spectrogram = {
  /** frames[j][b]: magnitude in dB of bin b in frame j */
  frames: Float32Array[];
  hop: number; // seconds between frames
  binHz: number;
  /** Frame times (centers), seconds */
  times: number[];
  /** Spectral centroid per frame (Hz), null where the frame is near-silent */
  centroid: (number | null)[];
  /** RMS level per frame, dB re the loudest frame */
  level: number[];
};

/**
 * Short-time Fourier transform with a Hann window. A long window resolves
 * frequency finely but smears time; a short one does the reverse.
 */
export function stft(x: Float32Array, size: number, hop: number, from = 0, to = x.length): Spectrogram {
  const win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  const winSum = win.reduce((s, v) => s + v, 0);
  const frames: Float32Array[] = [];
  const times: number[] = [];
  const centroid: (number | null)[] = [];
  const rms: number[] = [];
  const binHz = SR / size;
  for (let start = from - size / 2; start < to - size / 2; start += hop) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    let e = 0;
    for (let i = 0; i < size; i++) {
      const v = x[start + i] ?? 0;
      re[i] = v * win[i];
      e += v * v * win[i];
    }
    fft(re, im);
    const mag = new Float32Array(size / 2);
    let mMax = 0;
    for (let b = 0; b < size / 2; b++) {
      const m = (2 * Math.hypot(re[b], im[b])) / winSum;
      mag[b] = 20 * Math.log10(m + 1e-9);
      mMax = Math.max(mMax, m);
    }
    // Centroid: magnitude-weighted mean frequency, counting only bins within
    // CENTROID_GATE dB of the frame's strongest bin (otherwise a faint
    // broadband noise floor, summed over hundreds of bins, dominates it).
    let num = 0;
    let den = 0;
    const gate = mMax * Math.pow(10, -CENTROID_GATE / 20);
    for (let b = 0; b < size / 2; b++) {
      const m = Math.pow(10, mag[b] / 20);
      if (b * binHz >= 40 && m >= gate) {
        num += b * binHz * m;
        den += m;
      }
    }
    frames.push(mag);
    times.push((start + size / 2) / SR);
    const r = Math.sqrt(e / winSum);
    rms.push(r);
    centroid.push(r > 1e-4 && den > 0 ? num / den : null);
  }
  const top = Math.max(1e-9, ...rms);
  const level = rms.map((r) => 20 * Math.log10(r / top + 1e-9));
  // hide the centroid where the sound is more than 45 dB down: it's meaningless in near-silence
  level.forEach((l, j) => {
    if (l < -45) centroid[j] = null;
  });
  return { frames, hop: hop / SR, binHz, times, centroid, level };
}

/** Attack time: from 10% to 90% of the peak of a smoothed RMS envelope (seconds). */
export function attackTime(x: Float32Array): number {
  const w = Math.floor(0.004 * SR);
  const env: number[] = [];
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0;
    for (let k = 0; k < w; k++) s += x[i + k] ** 2;
    env.push(Math.sqrt(s / w));
  }
  const peak = Math.max(...env);
  const iPeak = env.indexOf(peak);
  let i10 = 0;
  while (i10 < iPeak && env[i10] < 0.1 * peak) i10++;
  let i90 = i10;
  while (i90 < iPeak && env[i90] < 0.9 * peak) i90++;
  return ((i90 - i10) * w) / SR;
}
