// A source–filter model of the singing voice (after Fant 1960 and the
// Klatt cascade synthesizer), shared by VoiceLab and the voice figure.
//
// Source: a glottal pulse train, modelled by its spectrum: harmonic n has
// amplitude n^-tilt. Real glottal flow falls about 12 dB per octave and lip
// radiation adds about 6, so a "modal" voice radiates roughly n^-1. Breathy
// phonation falls faster (and adds aspiration noise); pressed phonation
// falls more slowly. A whisper is noise alone.
//
// Filter: the vocal tract as five resonances in series. Each is a two-pole
// low-pass resonator with unity gain at 0 Hz and a peak at its formant
// frequency F with bandwidth B, the same thing a Web Audio "lowpass"
// BiquadFilter computes. The drawn response below is the analog prototype of
// exactly those filters, so the picture and the sound come from one model.

export type Formants = { f: number[]; b: number[] }; // five frequencies, five bandwidths (Hz)

/** Peterson & Barney (1952), average formants of American English vowels, adult men. */
export const VOWELS: { id: string; ipa: string; word: string; f1: number; f2: number; f3: number }[] = [
  { id: 'i', ipa: 'i', word: 'heed', f1: 270, f2: 2290, f3: 3010 },
  { id: 'I', ipa: 'ɪ', word: 'hid', f1: 390, f2: 1990, f3: 2550 },
  { id: 'e', ipa: 'ɛ', word: 'head', f1: 530, f2: 1840, f3: 2480 },
  { id: 'ae', ipa: 'æ', word: 'had', f1: 660, f2: 1720, f3: 2410 },
  { id: 'a', ipa: 'ɑ', word: 'hod', f1: 730, f2: 1090, f3: 2440 },
  { id: 'o', ipa: 'ɔ', word: 'hawed', f1: 570, f2: 840, f3: 2410 },
  { id: 'U', ipa: 'ʊ', word: 'hood', f1: 440, f2: 1020, f3: 2240 },
  { id: 'u', ipa: 'u', word: "who'd", f1: 300, f2: 870, f3: 2240 },
  { id: 'V', ipa: 'ʌ', word: 'hud', f1: 640, f2: 1190, f3: 2390 },
  { id: 'r', ipa: 'ɝ', word: 'heard', f1: 490, f2: 1350, f3: 1690 },
];

export type Phonation = 'whisper' | 'breathy' | 'modal' | 'pressed';
export const PHONATION: Record<Phonation, { tilt: number; h1: number; noise: number; voiced: boolean; label: string }> = {
  whisper: { tilt: 1, h1: 1, noise: 1, voiced: false, label: 'Whisper' },
  breathy: { tilt: 1.6, h1: 2, noise: 0.35, voiced: true, label: 'Breathy' },
  modal: { tilt: 1.0, h1: 1, noise: 0.04, voiced: true, label: 'Normal' },
  pressed: { tilt: 0.7, h1: 0.6, noise: 0, voiced: true, label: 'Pressed' },
};

export const F_TOP = 6000; // highest harmonic synthesized (Hz)

/** Amplitudes of the glottal source harmonics (index 0 = harmonic 1). */
export function sourceAmps(f0: number, ph: Phonation): number[] {
  const p = PHONATION[ph];
  const n = Math.max(1, Math.floor(F_TOP / f0));
  return Array.from({ length: n }, (_, i) => (i === 0 ? p.h1 : 1) * Math.pow(i + 1, -p.tilt));
}

/** |H(f)| of one formant resonator (unity DC gain, peak near F). */
export function resonator(f: number, F: number, B: number): number {
  const x = f / F;
  const q = F / B;
  return 1 / Math.sqrt((1 - x * x) ** 2 + (x / q) ** 2);
}

/** Magnitude response of the whole tract at frequency f. */
export function tract(f: number, fm: Formants): number {
  let h = 1;
  for (let i = 0; i < fm.f.length; i++) h *= resonator(f, fm.f[i], fm.b[i]);
  return h;
}

/** Web Audio's lowpass Q is in dB: this converts a formant's F/B to it. */
export function biquadQ(F: number, B: number): number {
  return 20 * Math.log10(F / B);
}

const DEFAULT_B = [70, 90, 130, 170, 220];
const DEFAULT_F45 = [3300, 3750];

/** F3 for any point on the chart: inverse-distance blend of the reference vowels. */
export function blendF3(f1: number, f2: number): number {
  let w = 0;
  let s = 0;
  for (const v of VOWELS) {
    const d = Math.hypot((v.f1 - f1) / 300, (v.f2 - f2) / 900) + 0.02;
    const k = 1 / d ** 3;
    w += k;
    s += k * v.f3;
  }
  return s / w;
}

export type VoiceSettings = {
  f1: number;
  f2: number;
  /** Vocal-tract size: 1 = adult man; shorter tracts raise every formant. */
  size: number;
  singersFormant?: boolean;
  /** Raise F1 to sit on the fundamental when the note is above it (formant tuning). */
  tuneF1?: boolean;
  f0: number;
};

/** The five formants for a setting (chart point × tract size, plus options). */
export function formantsFor(s: VoiceSettings): Formants {
  const f3 = blendF3(s.f1, s.f2);
  let f = [s.f1, s.f2, f3, ...DEFAULT_F45].map((v) => v * s.size);
  let b = [...DEFAULT_B];
  if (s.singersFormant) {
    // F3–F5 drawn close together (Sundberg): one strong peak near 2.8 kHz
    // for a man's voice, scaled with tract size.
    f = [f[0], f[1], 2500 * s.size, 2800 * s.size, 3150 * s.size];
    b = [b[0], b[1], 110, 110, 140];
  }
  if (s.tuneF1 && s.f0 > f[0]) f[0] = s.f0 * 1.02;
  // keep formants ordered and apart (a resonator crossing another is unphysical)
  for (let i = 1; i < f.length; i++) if (f[i] < f[i - 1] + 150) f[i] = f[i - 1] + 150;
  // bandwidths widen with frequency (at least 10% of F1 and F2, 5% of the higher formants)
  b = b.map((w, i) => Math.max(w, (i < 2 ? 0.1 : 0.05) * f[i]));
  return { f, b };
}

/** Output harmonic amplitudes (source × tract). */
export function outputAmps(f0: number, ph: Phonation, fm: Formants): number[] {
  return sourceAmps(f0, ph).map((a, i) => a * tract(f0 * (i + 1), fm));
}

/** RMS of a set of sinusoid peak amplitudes. */
export function rmsOf(amps: number[]): number {
  return Math.sqrt(amps.reduce((s, a) => s + a * a, 0) / 2);
}

/**
 * RMS of uniform white noise (±1) passed through a first-order-ish high-pass
 * (cutoff hp) and the tract, estimated by integrating the response.
 */
export function noiseRms(fm: Formants, sampleRate = 48000, hp = 400): number {
  const nyq = sampleRate / 2;
  const step = 10;
  let s = 0;
  for (let f = step / 2; f < Math.min(nyq, 16000); f += step) {
    const x = f / hp;
    const hpMag = (x * x) / Math.sqrt((1 - x * x) ** 2 + (x / 0.707) ** 2); // 2nd-order Butterworth high-pass
    const h = tract(f, fm) * hpMag;
    s += h * h * step;
  }
  const variance = 1 / 3; // uniform on [-1, 1]
  return Math.sqrt((variance * s) / nyq);
}

/** Nearest reference vowel to a chart point. */
export function nearestVowel(f1: number, f2: number) {
  let best = VOWELS[0];
  let bd = Infinity;
  for (const v of VOWELS) {
    const d = Math.hypot((v.f1 - f1) / 300, (v.f2 - f2) / 900);
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return { vowel: best, dist: bd };
}

/** Energy (sum of squared amplitudes) of partials falling in [lo, hi). */
export function bandEnergy(partials: { f: number; a: number }[], lo: number, hi: number): number {
  return partials.reduce((s, p) => (p.f >= lo && p.f < hi ? s + p.a * p.a : s), 0);
}

export const dB = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

// ---- a stand-in orchestra for the singer's-formant demonstration ----
// A sustained major chord on sawtooth-like tones, darkened by a 1 kHz
// low-pass: most of its energy sits below 1 kHz and it falls steeply
// above that, the broad shape of an orchestra's long-term spectrum.

export const ORCH_RATIOS = [0.25, 0.375, 0.5, 0.625, 0.75, 1, 1.25];

export function orchestraPartials(f0: number): { f: number; a: number }[] {
  const out: { f: number; a: number }[] = [];
  for (const r of ORCH_RATIOS) {
    const fr = f0 * r;
    for (let n = 1; fr * n < F_TOP; n++) {
      const f = fr * n;
      out.push({ f, a: (1 / n) * resonator(f, 1000, 1000 / 0.707) });
    }
  }
  return out;
}

/** Per-note harmonic amplitudes for the orchestra (what the oscillators play). */
export function orchestraNoteAmps(fr: number): number[] {
  const n = Math.floor(F_TOP / fr);
  return Array.from({ length: n }, (_, i) => (1 / (i + 1)) * resonator(fr * (i + 1), 1000, 1000 / 0.707));
}

/** Overtone singing: harmonic numbers of a short tune over a drone. */
export const OVERTONE_TUNE = [8, 9, 10, 12, 10, 9, 8, 6, 8, 9, 10, 9, 8, 8];

/** Formants for overtone singing: F2 narrowed and parked on one harmonic, F3 just above it. */
export function overtoneFormants(target: number, size = 1): Formants {
  return {
    f: [420 * size, target, target + 180, 3300 * size, 3750 * size],
    b: [120, 18, 60, 170, 220],
  };
}
