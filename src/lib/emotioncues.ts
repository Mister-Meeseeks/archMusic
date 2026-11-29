// Emotion cues: one short tune whose mode, tempo, register, loudness,
// articulation, and timbre can be changed independently, and a deliberately
// simple additive model of where each combination lands on a valence
// (pleasant–unpleasant) by arousal (calm–energetic) plane.
//
// The weights are NOT fitted values. They're set by hand to follow the
// direction and rough ranking of cue effects reported in reviews of the
// research (Gabrielsson & Lindström 2010; Juslin & Laukka 2003) and in a
// study that varied these same six cues systematically (Eerola, Friberg &
// Bresin 2013): mode matters most for valence, tempo and loudness most for
// arousal, and the cues combine roughly additively. Framework-free.

export type CueId = 'mode' | 'tempo' | 'register' | 'loudness' | 'articulation' | 'timbre';

export type Cue = {
  id: CueId;
  label: string;
  levels: { value: number; label: string }[];
  /** Contribution per unit level to valence and arousal. */
  v: number;
  a: number;
};

export const CUES: Cue[] = [
  { id: 'mode', label: 'Mode', levels: [{ value: 1, label: 'Major' }, { value: -1, label: 'Minor' }], v: 0.45, a: 0 },
  { id: 'tempo', label: 'Tempo', levels: [{ value: -1, label: 'Slow' }, { value: 0, label: 'Medium' }, { value: 1, label: 'Fast' }], v: 0.15, a: 0.4 },
  { id: 'register', label: 'Register', levels: [{ value: -1, label: 'Low' }, { value: 0, label: 'Middle' }, { value: 1, label: 'High' }], v: 0.12, a: 0.08 },
  { id: 'loudness', label: 'Loudness', levels: [{ value: -1, label: 'Soft' }, { value: 1, label: 'Loud' }], v: -0.05, a: 0.25 },
  { id: 'articulation', label: 'Articulation', levels: [{ value: -1, label: 'Legato' }, { value: 1, label: 'Staccato' }], v: 0.08, a: 0.15 },
  { id: 'timbre', label: 'Timbre', levels: [{ value: -1, label: 'Dark' }, { value: 1, label: 'Bright' }], v: 0, a: 0.12 },
];

export type Settings = Record<CueId, number>;

export const PRESETS: { id: string; label: string; s: Settings }[] = [
  { id: 'neutral', label: 'Neutral', s: { mode: 1, tempo: 0, register: 0, loudness: -1, articulation: -1, timbre: -1 } },
  { id: 'happy', label: 'Happy', s: { mode: 1, tempo: 1, register: 1, loudness: 1, articulation: 1, timbre: 1 } },
  { id: 'tender', label: 'Tender', s: { mode: 1, tempo: -1, register: 0, loudness: -1, articulation: -1, timbre: -1 } },
  { id: 'sad', label: 'Sad', s: { mode: -1, tempo: -1, register: -1, loudness: -1, articulation: -1, timbre: -1 } },
  { id: 'angry', label: 'Angry or scary', s: { mode: -1, tempo: 1, register: -1, loudness: 1, articulation: 1, timbre: 1 } },
  { id: 'mixed', label: 'Minor but fast', s: { mode: -1, tempo: 1, register: 1, loudness: -1, articulation: 1, timbre: -1 } },
];

export type Contribution = { id: CueId; label: string; v: number; a: number };

export function predict(s: Settings): { v: number; a: number; parts: Contribution[] } {
  const parts = CUES.map((c) => ({ id: c.id, label: c.label, v: c.v * s[c.id], a: c.a * s[c.id] }));
  const clamp = (x: number) => Math.max(-1, Math.min(1, x));
  return { v: clamp(parts.reduce((t, p) => t + p.v, 0)), a: clamp(parts.reduce((t, p) => t + p.a, 0)), parts };
}

/** The quadrant labels used on the plane, as in Russell's circumplex and most music studies. */
export function quadrant(v: number, a: number): string {
  if (Math.abs(v) < 0.1 && Math.abs(a) < 0.1) return 'neutral';
  if (v >= 0) return a >= 0 ? 'happy, joyful' : 'tender, peaceful';
  return a >= 0 ? 'angry, scary' : 'sad';
}

// The tune: scale degrees (0 = tonic, 7 = octave) and lengths in eighth notes.
// Four bars of 4/4, written for the purpose; chords are scale-degree roots per half bar.
export const TUNE: [number, number][] = [
  [0, 2], [2, 2], [4, 2], [4, 2],
  [5, 2], [4, 2], [2, 4],
  [3, 2], [3, 2], [2, 2], [1, 2],
  [0, 8],
];
export const CHORDS: number[] = [0, 0, 0, 0, 3, 4, 0, 0]; // I I | I I | IV V | I I

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const HARMONIC_MINOR = [0, 2, 3, 5, 7, 8, 11];

/** MIDI note for a scale degree in C major or C minor; chords use harmonic minor so V stays major. */
export function degreeMidi(deg: number, minor: boolean, base: number, forChord = false): number {
  const sc = minor ? (forChord ? HARMONIC_MINOR : MINOR) : MAJOR;
  const oct = Math.floor(deg / 7);
  return base + 12 * oct + sc[((deg % 7) + 7) % 7];
}

export const TEMPI: Record<number, number> = { [-1]: 66, 0: 100, 1: 152 };
