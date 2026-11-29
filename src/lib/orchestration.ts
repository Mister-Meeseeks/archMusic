// Orchestration (chapter 4.4): modeled instrument timbres, a short passage
// (a melody over four chords), and two simple perceptual models:
//
//  1. Masking. Every partial of the accompaniment spreads a masking
//     threshold across the ERB-number (Cam) scale, with level-dependent
//     slopes after Terhardt (1979): about 27 dB/Bark toward lower
//     frequencies and (24 + 230/f − 0.2·L) dB/Bark toward higher ones, so
//     loud maskers spread much further upward. Slopes are converted to Cam
//     (≈1.2 Cam per Bark mid-range). Thresholds add in power, plus the
//     threshold of hearing in quiet (Terhardt's approximation). A melody
//     partial is "heard" if its level exceeds that threshold.
//  2. Fusion cues for a doubling: how many of the doubling's partials land
//     on the melody's harmonic series, and how far apart the onsets are.
//     These are the cues of chapter 1.4 (harmonicity, common onset), not a
//     validated predictor of blend.
//
// Instrument spectra are caricatures built from published descriptions
// (Benade 1976; Fletcher & Rossing 1998; Meyer 2009): a source rolloff,
// fixed resonances ("formants"), the clarinet's weak low even harmonics, and
// brass that brightens as it gets louder. Levels are rough sound levels at a
// listener in a hall for soft / medium / loud playing. All approximate; see
// the chapter's verify callouts.

import { midiToHz } from './tuning';

export type Loud = 0 | 1 | 2; // soft, medium, loud
export type Family = 'woodwind' | 'brass' | 'strings' | 'keyboard';
export type InstId =
  | 'flute'
  | 'piccolo'
  | 'oboe'
  | 'clarinet'
  | 'bassoon'
  | 'horn'
  | 'trumpet'
  | 'trombone'
  | 'violins'
  | 'cellos'
  | 'celesta';

export type Inst = {
  id: InstId;
  label: string;
  family: Family;
  /** sounding range, MIDI note numbers */
  range: [number, number];
  /** approximate level (dB SPL at a listener) for soft, medium, loud */
  levels: [number, number, number];
  attack: number;
  release: number;
  /** struck instruments decay freely (time constant, s) */
  decay?: number;
  /** vibrato depth in cents (0 = none) */
  vibrato: number;
  /** how many slightly detuned players make up one part (string sections) */
  players: number;
  /** how much quieter playing darkens the tone (exponent per loudness step) */
  dark: number;
  /** relative amplitude of harmonic n at frequency f (before loudness) */
  amp: (n: number, f: number, loud: Loud) => number;
};

/** A resonance: a bump centered on F (Hz) with bandwidth B. */
const bump = (f: number, F: number, B: number) => 1 / Math.sqrt(1 + ((f - F) / (B / 2)) ** 2);
/** A gentle low-pass: flat below fc, falling ~12 dB/octave above. */
const lowpass = (f: number, fc: number) => 1 / Math.sqrt(1 + (f / fc) ** 4);

export const INSTRUMENTS: Inst[] = [
  {
    id: 'flute', label: 'Flute', family: 'woodwind', range: [60, 96], levels: [62, 70, 78],
    attack: 0.06, release: 0.12, vibrato: 12, players: 1, dark: 0.35,
    amp: (n) => (n === 1 ? 1 : 0.45 * n ** -1.8),
  },
  {
    id: 'piccolo', label: 'Piccolo', family: 'woodwind', range: [74, 108], levels: [66, 76, 86],
    attack: 0.05, release: 0.1, vibrato: 10, players: 1, dark: 0.35,
    amp: (n) => (n === 1 ? 1 : 0.3 * n ** -2),
  },
  {
    id: 'oboe', label: 'Oboe', family: 'woodwind', range: [58, 91], levels: [64, 72, 80],
    attack: 0.04, release: 0.1, vibrato: 10, players: 1, dark: 0.25,
    amp: (n, f) => n ** -0.4 * (0.25 + bump(f, 1150, 700) + 0.45 * bump(f, 2800, 1400)) * (n === 1 ? 0.5 : 1),
  },
  {
    id: 'clarinet', label: 'Clarinet', family: 'woodwind', range: [50, 91], levels: [58, 70, 80],
    attack: 0.04, release: 0.1, vibrato: 0, players: 1, dark: 0.3,
    // below ~1.8 kHz the cylindrical bore suppresses even harmonics (chapter 4.1)
    amp: (n, f) => n ** -1 * (n % 2 === 0 && f < 1800 ? 0.12 : 1) * lowpass(f, 3500),
  },
  {
    id: 'bassoon', label: 'Bassoon', family: 'woodwind', range: [34, 75], levels: [60, 70, 80],
    attack: 0.05, release: 0.1, vibrato: 6, players: 1, dark: 0.25,
    amp: (n, f) => n ** -0.6 * (0.2 + bump(f, 480, 350) + 0.4 * bump(f, 1200, 600)),
  },
  {
    id: 'horn', label: 'Horn', family: 'brass', range: [41, 77], levels: [60, 70, 82],
    attack: 0.07, release: 0.15, vibrato: 0, players: 1, dark: 0.15,
    amp: (n, f) => n ** -0.9 * lowpass(f, 650),
  },
  {
    id: 'trumpet', label: 'Trumpet', family: 'brass', range: [54, 84], levels: [62, 74, 86],
    attack: 0.03, release: 0.1, vibrato: 0, players: 1, dark: 0.15,
    amp: (n, f) => n ** -0.3 * (0.5 + bump(f, 1300, 1200)) * lowpass(f, 1600),
  },
  {
    id: 'trombone', label: 'Trombone', family: 'brass', range: [40, 72], levels: [62, 74, 86],
    attack: 0.04, release: 0.12, vibrato: 0, players: 1, dark: 0.15,
    amp: (n, f) => n ** -0.4 * (0.5 + bump(f, 550, 600)) * lowpass(f, 1100),
  },
  {
    id: 'violins', label: 'Violins (section)', family: 'strings', range: [55, 100], levels: [60, 70, 80],
    attack: 0.12, release: 0.2, vibrato: 14, players: 3, dark: 0.2,
    // sawtooth-like bowed string through a body with a low "air" resonance and a "bridge hill"
    amp: (n, f) => n ** -1 * (0.35 + 0.8 * bump(f, 480, 250) + 0.6 * bump(f, 2700, 1800)),
  },
  {
    id: 'cellos', label: 'Cellos (section)', family: 'strings', range: [36, 81], levels: [58, 68, 78],
    attack: 0.12, release: 0.2, vibrato: 12, players: 3, dark: 0.2,
    amp: (n, f) => n ** -1 * (0.35 + 0.9 * bump(f, 220, 150) + 0.5 * bump(f, 1500, 1200)),
  },
  {
    id: 'celesta', label: 'Celesta', family: 'keyboard', range: [60, 108], levels: [56, 62, 68],
    attack: 0.004, release: 0.3, decay: 0.7, vibrato: 0, players: 1, dark: 0,
    // struck steel bars over resonators: almost a pure fundamental
    amp: (n) => (n === 1 ? 1 : n === 4 ? 0.12 : n === 2 ? 0.05 : 0),
  },
];

export const inst = (id: InstId) => INSTRUMENTS.find((i) => i.id === id)!;

const F_MAX = 12000;
const N_MAX = 30;

/** Normalized harmonic amplitudes (sum of squares = 1) for one note. */
export function harmonicAmps(i: Inst, midi: number, loud: Loud): number[] {
  const f0 = midiToHz(midi);
  const out: number[] = [];
  for (let n = 1; n <= N_MAX && n * f0 < F_MAX; n++) {
    const a = i.amp(n, n * f0, loud) * n ** (-i.dark * (2 - loud));
    out.push(Math.max(0, a));
  }
  const p = Math.sqrt(out.reduce((s, a) => s + a * a, 0)) || 1;
  return out.map((a) => a / p);
}

export type Partial = { f: number; L: number }; // Hz, dB SPL

/** The partials of one note as absolute levels (dB SPL). A section's level already counts all its players. */
export function notePartials(i: Inst, midi: number, loud: Loud, shift = 1): Partial[] {
  const f0 = midiToHz(midi) * shift;
  const L = i.levels[loud];
  return harmonicAmps(i, midi, loud)
    .map((a, k) => ({ f: f0 * (k + 1), L: L + 20 * Math.log10(Math.max(a, 1e-6)) }))
    .filter((p) => p.L > -10);
}

/** Spectral centroid (Hz) of a set of partials, weighted by amplitude. */
export function centroid(ps: Partial[]): number {
  let s = 0;
  let w = 0;
  for (const p of ps) {
    const a = 10 ** (p.L / 20);
    s += a * p.f;
    w += a;
  }
  return w ? s / w : 0;
}

/** Total level (dB) of a set of partials (power sum). */
export function totalLevel(ps: Partial[]): number {
  return 10 * Math.log10(ps.reduce((s, p) => s + 10 ** (p.L / 10), 0) || 1e-12);
}

// ---------- masking ----------

/** ERB-number (Cam) scale, Glasberg & Moore (1990). */
export const cam = (f: number) => 21.4 * Math.log10(0.00437 * f + 1);

/** Threshold of hearing in quiet, dB SPL (Terhardt 1979 approximation). */
export function quietThreshold(f: number): number {
  const k = Math.max(f, 20) / 1000;
  return 3.64 * k ** -0.8 - 6.5 * Math.exp(-0.6 * (k - 3.3) ** 2) + 1e-3 * k ** 4;
}

const CAM_PER_BARK = 1.2;
/** How far below a masker's level its masking threshold sits at its own frequency (tone on tone). */
export const MASK_OFFSET = 12;

/** Masking threshold (dB SPL) at frequency f produced by `maskers`. */
export function maskThreshold(f: number, maskers: Partial[]): number {
  const z = cam(f);
  let pow = 10 ** (quietThreshold(f) / 10);
  for (const m of maskers) {
    const dz = z - cam(m.f);
    const slope = dz < 0 ? 27 / CAM_PER_BARK : Math.max(2, 24 + 230 / m.f - 0.2 * m.L) / CAM_PER_BARK;
    const T = m.L - MASK_OFFSET - slope * Math.abs(dz);
    if (T > -20) pow += 10 ** (T / 10);
  }
  return 10 * Math.log10(pow);
}

export type Audibility = { partials: (Partial & { T: number; heard: boolean })[]; heard: number; total: number; best: number };

/** Which partials of `target` rise above the masking threshold of `maskers`. */
export function audibility(target: Partial[], maskers: Partial[]): Audibility {
  // only partials that matter to the sound: audible in quiet and within 30 dB of the strongest
  const top = Math.max(-99, ...target.map((p) => p.L));
  const partials = target
    .filter((p) => p.L > quietThreshold(p.f) && p.L > top - 30)
    .map((p) => {
      const T = maskThreshold(p.f, maskers);
      return { ...p, T, heard: p.L > T };
    });
  const heard = partials.filter((p) => p.heard).length;
  const best = partials.reduce((b, p) => Math.max(b, p.L - p.T), -99);
  return { partials, heard, total: partials.length, best };
}

export type Clarity = 'clear' | 'thin' | 'masked';
/** Clear: three or more partials above threshold; thin: one or two; masked: none. */
export const clarity = (a: Audibility): Clarity => (a.heard >= 3 ? 'clear' : a.heard >= 1 ? 'thin' : 'masked');

// ---------- the passage ----------

export const BPM = 76;
export const BEAT = 60 / BPM;
export const BARS = 4;

/** Melody: [MIDI, beats], four bars of 4/4 in C major (an original tune). */
export const MELODY: [number, number][][] = [
  [[64, 1], [67, 1], [72, 1.5], [71, 0.5]],
  [[69, 1], [67, 1], [64, 2]],
  [[65, 1], [69, 1], [72, 1], [74, 1]],
  [[71, 1.5], [69, 0.5], [67, 2]],
];
export const MELODY_FLAT = MELODY.flatMap((bar, b) => {
  let t = 0;
  return bar.map(([m, d]) => {
    const n = { midi: m, beat: b * 4 + t, dur: d, bar: b };
    t += d;
    return n;
  });
});

/** Chord roots and qualities: C, Am, F, G. */
export const CHORDS: { name: string; root: number; third: number }[] = [
  { name: 'C', root: 0, third: 4 },
  { name: 'Am', root: 9, third: 3 },
  { name: 'F', root: 5, third: 4 },
  { name: 'G', root: 7, third: 4 },
];

export type Voicing = 'close-mid' | 'close-low' | 'spread';
export const VOICINGS: { id: Voicing; label: string }[] = [
  { id: 'close-mid', label: 'Close, middle' },
  { id: 'close-low', label: 'Close, low' },
  { id: 'spread', label: 'Spread (wide low, close high)' },
];

/** Four-note voicing of chord `c`. */
export function voiceChord(c: number, v: Voicing): number[] {
  const { root, third } = CHORDS[c];
  if (v === 'spread') {
    // like the harmonic series: root, fifth, then third and root above (C2 G2 E3 C4 for C)
    const r = 36 + root;
    const r0 = r > 43 ? r - 12 : r;
    return [r0, r0 + 7, r0 + 12 + third, r0 + 24];
  }
  const base = v === 'close-mid' ? 60 : 48;
  const r = base + (root > 7 ? root - 12 : root);
  return [r, r + third, r + 7, r + 12];
}

export type Doubling = 'none' | 'unison' | 'octave-up' | 'octave-down' | 'bolero';
export const DOUBLINGS: { id: Doubling; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'unison', label: 'Unison' },
  { id: 'octave-up', label: 'Octave above' },
  { id: 'octave-down', label: 'Octave below' },
  { id: 'bolero', label: 'Boléro mixture' },
];

/** The extra parts a doubling adds: instrument and transposition (semitones) relative to the melody. */
export function doublingParts(d: Doubling, with_: InstId): { inst: InstId; semis: number; label: string }[] {
  switch (d) {
    case 'none':
      return [];
    case 'unison':
      return [{ inst: with_, semis: 0, label: 'unison' }];
    case 'octave-up':
      return [{ inst: with_, semis: 12, label: '+1 octave' }];
    case 'octave-down':
      return [{ inst: with_, semis: -12, label: '−1 octave' }];
    case 'bolero':
      // Ravel's statement for horn, celesta, and two piccolos: celesta two and
      // three octaves up; piccolos a twelfth (≈ harmonic 3) and two octaves and
      // a major third (≈ harmonic 5) up, in equal temperament.
      return [
        { inst: 'celesta', semis: 24, label: '+2 octaves' },
        { inst: 'celesta', semis: 36, label: '+3 octaves' },
        { inst: 'piccolo', semis: 19, label: '+12th (≈ harmonic 3)' },
        { inst: 'piccolo', semis: 28, label: '+17th (≈ harmonic 5)' },
      ];
  }
}

/**
 * Fraction of a doubling's audible partials (within 30 dB of its strongest)
 * that land within `tol` of a harmonic of the melody note.
 */
export function seriesFit(melodyMidi: number, parts: Partial[][], tol = 0.015): { on: number; total: number } {
  const f0 = midiToHz(melodyMidi);
  let on = 0;
  let total = 0;
  for (const ps of parts) {
    const top = Math.max(...ps.map((p) => p.L));
    for (const p of ps) {
      if (p.L < top - 30) continue;
      total++;
      const n = Math.round(p.f / f0);
      if (n >= 1 && Math.abs(p.f / (n * f0) - 1) <= tol) on++;
    }
  }
  return { on, total };
}

/** Is a MIDI note inside an instrument's range? */
export const inRange = (i: Inst, m: number) => m >= i.range[0] && m <= i.range[1];
