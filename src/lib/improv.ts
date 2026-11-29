// A rule-based improviser over a referent: the model behind ImprovLab
// (the improvisation chapter, Vol. V).
//
// An improviser, in Jeff Pressing's account, works from a *referent* (a tune's
// chord changes and form, a rāg, a groove) and a *knowledge base* (a
// vocabulary of stored figures, plus habits of line-making). This model has
// exactly those two ingredients and nothing else:
//
//   REFERENTS   a 12-bar blues, an 8-bar tune of ii–V–Is, a modal form
//               (16 bars, D Dorian with a half-step lift), and an unmetered
//               ālāp in rāg Yaman over a drone
//   LICKS       the vocabulary: short figures stored relative to a chord
//               root (or the key, or the ii of a ii–V, or Sa), transposed to
//               wherever they're used
//   improvise   makes one chorus. Phrases are planned first (aligned with the
//               form's sections, or not), then filled either with a lick or
//               note by note: a random walk that prefers steps, drifts back
//               toward the middle of the range, and weights each candidate
//               note by its role against the chord sounding at that moment
//   classify    a note's role against the referent at that moment:
//               chord tone (or, in the ālāp, a resting note), scale tone,
//               blue note, or outside
//
// Times are in eighth notes for metered referents and in seconds for the
// ālāp. Pitches are MIDI numbers.

import { parseJazz, type JChord } from './jazz';

export type ReferentId = 'blues' | 'changes' | 'modal' | 'alap';
export type NoteClass = 'anchor' | 'scale' | 'blue' | 'outside';

export type Section = { label: string; bar: number; len: number };

export type Referent = {
  id: ReferentId;
  label: string;
  blurb: string;
  metered: boolean;
  bpm: number;
  /** Long eighth as a fraction of the beat (0.5 = straight, 0.62 ≈ medium swing). */
  swing: number;
  /** Chord symbols per bar (one or two per bar). Empty for the ālāp. */
  bars: string[][];
  sections: Section[];
  /** Pitch class of the key / Sa. */
  key: number;
  /** Soloist's range. */
  lo: number;
  hi: number;
};

export const REFERENTS: Record<ReferentId, Referent> = {
  blues: {
    id: 'blues',
    label: '12-bar blues in F',
    blurb: 'Three four-bar lines over F7, B♭7 and C7. The blue notes of F (A♭, B, E♭) are part of the idiom, not mistakes.',
    metered: true,
    bpm: 120,
    swing: 0.64,
    bars: [['F7'], ['B♭7'], ['F7'], ['F7'], ['B♭7'], ['B♭7'], ['F7'], ['F7'], ['C7'], ['B♭7'], ['F7'], ['C7']],
    sections: [
      { label: 'line 1', bar: 0, len: 4 },
      { label: 'line 2', bar: 4, len: 4 },
      { label: 'line 3', bar: 8, len: 4 },
    ],
    key: 5,
    lo: 58,
    hi: 81,
  },
  changes: {
    id: 'changes',
    label: 'ii–V–Is',
    blurb: 'An eight-bar tune built from ii–V–Is that move the key from C to B♭ to D♭ and back: the notes that fit change every two beats.',
    metered: true,
    bpm: 132,
    swing: 0.62,
    bars: [['Dm7', 'G7'], ['Cmaj7'], ['Cm7', 'F7'], ['B♭maj7'], ['E♭m7', 'A♭7'], ['D♭maj7'], ['Dm7', 'G7'], ['Cmaj7']],
    sections: [
      { label: 'phrase 1', bar: 0, len: 4 },
      { label: 'phrase 2', bar: 4, len: 4 },
    ],
    key: 0,
    lo: 58,
    hi: 81,
  },
  modal: {
    id: 'modal',
    label: 'Modal (D Dorian)',
    blurb: 'An AABA form in miniature: eight bars of Dm7, four of E♭m7 (the same mode a half step up), four of Dm7 again. Few changes, so the form is what there is to follow.',
    metered: true,
    bpm: 132,
    swing: 0.62,
    bars: [['Dm7'], ['Dm7'], ['Dm7'], ['Dm7'], ['Dm7'], ['Dm7'], ['Dm7'], ['Dm7'], ['E♭m7'], ['E♭m7'], ['E♭m7'], ['E♭m7'], ['Dm7'], ['Dm7'], ['Dm7'], ['Dm7']],
    sections: [
      { label: 'A', bar: 0, len: 4 },
      { label: 'A', bar: 4, len: 4 },
      { label: 'B', bar: 8, len: 4 },
      { label: 'A', bar: 12, len: 4 },
    ],
    key: 2,
    lo: 57,
    hi: 81,
  },
  alap: {
    id: 'alap',
    label: 'Ālāp in rāg Yaman',
    blurb: 'No beat and no chords: a drone on Sa (here D) and the rāg’s notes, S R G M′ P D N, with a raised Ma. Phrases rest on Sa, Ga, Pa and Ni, and the ceiling climbs slowly.',
    metered: false,
    bpm: 0,
    swing: 0.5,
    bars: [],
    sections: [],
    key: 2,
    lo: 57,
    hi: 79,
  },
};

export const REFERENT_IDS: ReferentId[] = ['blues', 'changes', 'modal', 'alap'];

// ---------- the referent at a moment ----------

const SCALES: Record<string, number[]> = {
  dom: [0, 2, 4, 5, 7, 9, 10], // Mixolydian
  min: [0, 2, 3, 5, 7, 9, 10], // Dorian
  maj: [0, 2, 4, 5, 7, 9, 11], // major (Ionian)
};
type Quality = 'dom' | 'min' | 'maj';

export type ChordAt = { chord: JChord; quality: Quality; tones: number[]; scale: number[]; start: number; end: number };

function qualityOf(c: JChord): Quality {
  const s = c.semis.map((x) => x % 12);
  if (s.includes(3)) return 'min';
  if (s.includes(11)) return 'maj';
  return 'dom';
}

/** The chord sounding at eighth-note slot `slot` (wraps around the form). */
export function chordAt(ref: Referent, slot: number): ChordAt {
  const total = ref.bars.length * 8;
  const s = ((slot % total) + total) % total;
  const bar = Math.floor(s / 8);
  const syms = ref.bars[bar];
  const half = syms.length === 2 && s % 8 >= 4 ? 1 : 0;
  const chord = parseJazz(syms[half]);
  const q = qualityOf(chord);
  const start = bar * 8 + (syms.length === 2 ? half * 4 : 0);
  const end = syms.length === 2 ? start + 4 : bar * 8 + 8;
  return { chord, quality: q, tones: chord.semis.map((x) => x % 12), scale: SCALES[q], start, end };
}

// Rāg Yaman, relative to Sa: S R G M′ P D N = 0 2 4 6 7 9 11.
export const YAMAN = [0, 2, 4, 6, 7, 9, 11];
/** Resting notes (nyās) used by the model: Sa, Ga, Pa, Ni. */
export const YAMAN_REST = [0, 4, 7, 11];
const SARGAM: Record<number, string> = { 0: 'S', 2: 'R', 4: 'G', 6: 'M′', 7: 'P', 9: 'D', 11: 'N' };

export function sargam(ref: Referent, midi: number): string {
  const d = (((midi - ref.key) % 12) + 12) % 12;
  const name = SARGAM[d];
  if (!name) return '';
  const oct = Math.floor((midi - (ref.key + 60)) / 12);
  // Sa of the middle octave is MIDI 62 (D4); dots mark the octave above/below
  return name + (oct > 0 ? '̇' : oct < 0 ? '̣' : '');
}

/** A note's role against the referent at slot (metered) or at any time (ālāp). */
export function classify(ref: Referent, midi: number, slot: number): NoteClass {
  if (!ref.metered) {
    const d = (((midi - ref.key) % 12) + 12) % 12;
    if (YAMAN_REST.includes(d)) return 'anchor';
    if (YAMAN.includes(d)) return 'scale';
    return 'outside';
  }
  const c = chordAt(ref, slot);
  const d = (((midi - c.chord.root) % 12) + 12) % 12;
  if (c.tones.includes(d)) return 'anchor';
  if (c.scale.includes(d)) return 'scale';
  if (ref.id === 'blues') {
    const k = (((midi - ref.key) % 12) + 12) % 12;
    if (k === 3 || k === 6 || k === 10) return 'blue';
  }
  return 'outside';
}

/** Role label of a pitch against the chord at slot ("R", "3", "♭7", "9"...), or sargam for the ālāp. */
export function roleLabel(ref: Referent, midi: number, slot: number): string {
  if (!ref.metered) return sargam(ref, midi).replace(/[̣̇]/g, '');
  const c = chordAt(ref, slot);
  const d = (((midi - c.chord.root) % 12) + 12) % 12;
  const names: Record<number, string> = { 0: 'R', 1: '♭9', 2: '9', 3: c.quality === 'min' ? '♭3' : '♯9', 4: '3', 5: '11', 6: '♯11', 7: '5', 8: '♭13', 9: '13', 10: '♭7', 11: '7' };
  return names[d];
}

// ---------- vocabulary ----------

type LickFit = 'dom' | 'min' | 'maj' | 'iiV' | 'blues' | 'modal' | 'raga';
export type Lick = {
  name: string;
  fit: LickFit;
  /** [onset in eighths, length in eighths, semitones above the reference root]. For the ālāp: [order, weight, semitones above Sa]. */
  notes: [number, number, number][];
};

export const LICKS: Lick[] = [
  { name: 'Arpeggio up', fit: 'dom', notes: [[0, 1, 0], [1, 1, 4], [2, 1, 7], [3, 1, 10], [4, 2, 14]] },
  { name: 'Enclosure', fit: 'dom', notes: [[0, 1, 5], [1, 1, 3], [2, 2, 4]] },
  { name: 'Run down', fit: 'dom', notes: [[0, 1, 12], [1, 1, 10], [2, 1, 9], [3, 1, 7], [4, 1, 5], [5, 1, 4]] },
  { name: 'Minor arpeggio', fit: 'min', notes: [[0, 1, 0], [1, 1, 3], [2, 1, 7], [3, 1, 10], [4, 2, 14]] },
  { name: 'Enclosure', fit: 'min', notes: [[0, 1, 5], [1, 1, 2], [2, 2, 3]] },
  { name: 'Pentatonic run', fit: 'min', notes: [[0, 1, 15], [1, 1, 12], [2, 1, 10], [3, 1, 7], [4, 2, 5]] },
  { name: 'Major arpeggio', fit: 'maj', notes: [[0, 1, 0], [1, 1, 4], [2, 1, 7], [3, 1, 11], [4, 2, 14]] },
  { name: 'Down to the 3rd', fit: 'maj', notes: [[0, 1, 9], [1, 1, 7], [2, 1, 5], [3, 2, 4]] },
  // over a ii–V (relative to the ii's root): up the ii chord, down the V with a ♭9
  { name: 'ii–V line', fit: 'iiV', notes: [[0, 1, 3], [1, 1, 7], [2, 1, 10], [3, 1, 14], [4, 1, 15], [5, 1, 12], [6, 1, 9], [7, 1, 6]] },
  // blues figures (relative to the key, over any chord of the blues)
  { name: 'Blue third', fit: 'blues', notes: [[0, 1, 3], [1, 1, 4], [2, 2, 0]] },
  { name: 'Blues scale down', fit: 'blues', notes: [[0, 1, 10], [1, 1, 7], [2, 1, 6], [3, 1, 5], [4, 1, 3], [5, 2, 0]] },
  { name: 'Octave riff', fit: 'blues', notes: [[0, 1, 12], [1, 1, 10], [2, 1, 12], [3, 1, 10], [4, 2, 7]] },
  // modal
  { name: 'Fourths', fit: 'modal', notes: [[0, 1, 0], [1, 1, 5], [2, 1, 10], [3, 2, 15]] },
  // rāg Yaman phrases (characteristic movements; the first is the signature approach to Ga)
  { name: 'Ṇ R G', fit: 'raga', notes: [[0, 1, -1], [1, 1, 2], [2, 2, 4]] },
  { name: 'Ṇ R S', fit: 'raga', notes: [[0, 1, -1], [1, 1, 2], [2, 2, 0]] },
  { name: 'P M′ G R', fit: 'raga', notes: [[0, 1, 7], [1, 1, 6], [2, 1, 4], [3, 2, 2]] },
  { name: 'G M′ D N Ṡ', fit: 'raga', notes: [[0, 1, 4], [1, 1, 6], [2, 1, 9], [3, 1, 11], [4, 2, 12]] },
  { name: 'N D P M′ G', fit: 'raga', notes: [[0, 1, 11], [1, 1, 9], [2, 1, 7], [3, 1, 6], [4, 2, 4]] },
];

// ---------- the solo ----------

export type ImpNote = {
  t: number;
  dur: number;
  midi: number;
  cls: NoteClass;
  /** On a beat (metered only). */
  strong: boolean;
  /** Index into Solo.licks if this note came from the vocabulary. */
  lick?: number;
};
export type LickUse = { name: string; start: number; end: number; top: number };
export type Solo = {
  notes: ImpNote[];
  licks: LickUse[];
  phrases: { start: number; end: number }[];
  /** Ālāp only: the register ceiling for each phrase. */
  ceilings?: { start: number; end: number; midi: number }[];
  /** Length of the chorus: eighths (metered) or seconds (ālāp). */
  length: number;
};

export type Params = {
  /** 0–1: how often the improviser reaches for a stored figure. */
  vocab: number;
  /** 0–1: how closely the line tracks the chord of the moment (or the rāg's grammar). */
  adherence: number;
  /** 0–1: how much silence between phrases. */
  space: number;
  /** Plan phrases around the form's sections. */
  formPhrasing: boolean;
};

export const DEFAULT_PARAMS: Params = { vocab: 0.5, adherence: 0.8, space: 0.4, formPhrasing: true };

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(r: () => number, items: T[], w: number[]): T {
  const total = w.reduce((s, x) => s + x, 0);
  let x = r() * total;
  for (let i = 0; i < items.length; i++) {
    x -= w[i];
    if (x <= 0) return items[i];
  }
  return items[items.length - 1];
}

function stepWeight(d: number): number {
  const a = Math.abs(d);
  if (a === 0) return 0.25;
  if (a <= 2) return 1;
  if (a <= 4) return 0.55;
  if (a === 5) return 0.35;
  if (a <= 7) return 0.2;
  return 0.1;
}

/** Place a lick so its first note is as close as possible to `prev`, inside the range. */
function placeLick(l: Lick, rootPc: number, prev: number, lo: number, hi: number): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  for (let base = rootPc + 36; base <= 96; base += 12) {
    const ms = l.notes.map((n) => base + n[2]);
    if (Math.min(...ms) < lo - 1 || Math.max(...ms) > hi + 1) continue;
    const d = Math.abs(ms[0] - prev);
    if (d < bestD) {
      bestD = d;
      best = base;
    }
  }
  return best !== null && bestD <= 9 ? best : null;
}

function improviseMetered(ref: Referent, p: Params, seed: number): Solo {
  const r = rng(seed);
  const total = ref.bars.length * 8;
  const center = Math.round((ref.lo + ref.hi) / 2);
  const home = chordAt(ref, 0);
  const notes: ImpNote[] = [];
  const licks: LickUse[] = [];

  // ----- plan phrases
  const phrases: { start: number; end: number }[] = [];
  if (p.formPhrasing) {
    for (const s of ref.sections) {
      const s0 = s.bar * 8;
      const span = s.len * 8;
      // long sections (or little space) can hold two phrases
      const count = span >= 32 && p.space < 0.5 ? 2 : 1;
      const sub = span / count;
      for (let k = 0; k < count; k++) {
        const a = s0 + k * sub;
        const start = a + Math.floor(r() * 3) - (r() < 0.25 && a > 0 ? 1 : 0);
        const rest = Math.max(2, Math.round(sub * (0.12 + 0.5 * p.space * (0.7 + 0.6 * r()))));
        const end = a + sub - rest;
        if (end - start >= 3) phrases.push({ start, end });
      }
    }
  } else {
    let cur = Math.floor(r() * 4);
    while (cur < total - 4) {
      const len = 5 + Math.floor(r() * (8 + 18 * (1 - p.space)));
      const end = Math.min(total - 1, cur + len);
      phrases.push({ start: cur, end });
      cur = end + 1 + Math.floor(r() * (2 + 12 * p.space));
    }
  }

  // ----- fill them
  let prev = center + Math.floor(r() * 5) - 2;
  for (const ph of phrases) {
    let pos = ph.start;
    while (pos < ph.end) {
      const remaining = ph.end - pos;
      const c = chordAt(ref, pos);
      // a stored figure?
      if (pos % 2 === 0 && r() < p.vocab * 0.75) {
        const options: { l: Lick; root: number }[] = [];
        for (const l of LICKS) {
          const len = Math.max(...l.notes.map((n) => n[0] + n[1]));
          if (len > remaining) continue;
          if (l.fit === c.quality && c.end >= pos + len) options.push({ l, root: c.chord.root });
          else if (l.fit === 'blues' && ref.id === 'blues') options.push({ l, root: ref.key });
          else if (l.fit === 'modal' && ref.id === 'modal' && c.end >= pos + len) options.push({ l, root: c.chord.root });
          else if (l.fit === 'iiV' && c.quality === 'min' && pos === c.start && c.end - c.start === 4) {
            const v = chordAt(ref, c.end);
            if (v.quality === 'dom' && (v.chord.root - c.chord.root + 12) % 12 === 5 && v.end - v.start === 4) options.push({ l, root: c.chord.root });
          }
        }
        if (options.length) {
          const o = options[Math.floor(r() * options.length)];
          const base = placeLick(o.l, o.root, prev, ref.lo, ref.hi);
          if (base !== null) {
            const li = licks.length;
            let top = 0;
            for (const [on, len, semi] of o.l.notes) {
              const midi = base + semi;
              top = Math.max(top, midi);
              const t = pos + on;
              notes.push({ t, dur: len, midi, cls: classify(ref, midi, t), strong: t % 2 === 0, lick: li });
              prev = midi;
            }
            const len = Math.max(...o.l.notes.map((n) => n[0] + n[1]));
            licks.push({ name: o.l.name, start: pos, end: pos + len, top });
            pos += len;
            continue;
          }
        }
      }
      // note by note
      if (r() < 0.06 && remaining > 3) {
        pos += 1;
        continue;
      }
      let dur = pickWeighted(r, [1, 2, 3], [0.66, 0.28, 0.06]);
      const last = pos + dur >= ph.end;
      if (last) dur = Math.max(dur, Math.min(remaining + 1, 2 + Math.floor(r() * 3)));
      const strong = pos % 2 === 0;
      const follow = r() < p.adherence;
      const ref2 = follow ? c : home;
      const cands: number[] = [];
      const w: number[] = [];
      for (let m = Math.max(ref.lo, prev - 9); m <= Math.min(ref.hi, prev + 9); m++) {
        const d = (((m - ref2.chord.root) % 12) + 12) % 12;
        const isTone = ref2.tones.includes(d);
        const inScale = ref2.scale.includes(d);
        const k = (((m - ref.key) % 12) + 12) % 12;
        const blue = ref.id === 'blues' && (k === 3 || k === 6 || k === 10);
        let cw: number;
        if (last && p.formPhrasing && follow) cw = isTone ? 1 : 0;
        else if (follow) cw = isTone ? (strong ? 6 : 2) : inScale ? (strong ? 1 : 2) : blue ? 1.3 : strong ? 0.04 : 0.3;
        else cw = isTone ? 3 : inScale ? 2 : 0.45;
        // regression to the middle of the range
        const pull = (m - prev) * (prev - center) < 0 ? 1.4 : 1;
        const wt = cw * stepWeight(m - prev) * pull;
        if (wt > 0) {
          cands.push(m);
          w.push(wt);
        }
      }
      const midi = cands.length ? pickWeighted(r, cands, w) : prev;
      notes.push({ t: pos, dur: Math.min(dur, total - pos), midi, cls: classify(ref, midi, pos), strong });
      prev = midi;
      pos += dur;
    }
  }
  return { notes, licks, phrases, length: total };
}

function improviseAlap(ref: Referent, p: Params, seed: number): Solo {
  const r = rng(seed);
  const sa = 60 + ref.key; // D4
  // the rāg's notes across the range, as MIDI numbers
  const ladder: number[] = [];
  for (let m = ref.lo; m <= ref.hi; m++) if (YAMAN.includes((((m - sa) % 12) + 12) % 12)) ladder.push(m);
  const OUT: Record<number, number> = { 6: 5, 11: 10, 4: 3 }; // M′→M, N→♭N, G→♭G: the "wrong" neighbours
  const PH = 12;
  const notes: ImpNote[] = [];
  const licks: LickUse[] = [];
  const phrases: { start: number; end: number }[] = [];
  const ceilings: { start: number; end: number; midi: number }[] = [];
  let t = 0.6;
  let prev = sa;
  for (let k = 0; k < PH; k++) {
    // the ceiling climbs from Ga to the upper Ga over most of the ālāp, then the last phrases come home
    const climb = Math.min(1, k / (PH * 0.75));
    let ceil = sa + 2 + Math.round(climb * 12);
    if (k >= PH - 2) ceil = sa + 7;
    ceil = ladder.reduce((best, m) => (m <= ceil ? m : best), ladder[0]);
    const start = t;
    const pts: { midi: number; dur: number; lick?: number }[] = [];
    // a stored phrase?
    if (r() < p.vocab * 0.7) {
      const fits = LICKS.filter((l) => l.fit === 'raga' && Math.max(...l.notes.map((n) => n[2])) + sa <= ceil + 2 && Math.max(...l.notes.map((n) => n[2])) + sa >= ceil - 7);
      if (fits.length) {
        const l = fits[Math.floor(r() * fits.length)];
        const li = licks.length;
        l.notes.forEach(([, len, semi]) => pts.push({ midi: sa + semi, dur: len === 2 ? 1.3 : 0.45 + r() * 0.35, lick: li }));
        licks.push({ name: l.name, start: 0, end: 0, top: sa + Math.max(...l.notes.map((n) => n[2])) });
      }
    }
    if (!pts.length) {
      // note by note: wander up toward the ceiling, then settle on a resting note
      const n = 3 + Math.floor(r() * 4);
      let i = ladder.indexOf(ladder.reduce((b, m) => (Math.abs(m - prev) < Math.abs(b - prev) ? m : b), ladder[0]));
      for (let j = 0; j < n; j++) {
        const goingUp = j < n - 1 && ladder[i] < ceil && r() < 0.65;
        let step = goingUp ? 1 : r() < 0.5 ? -1 : 1;
        if (r() < 0.2) step *= 2;
        let ni = Math.max(0, Math.min(ladder.length - 1, i + step));
        if (ladder[ni] > ceil) ni = i - 1 >= 0 ? i - 1 : i;
        // Yaman's ascent usually skips Sa and Pa (Ṇ R G M′ D N Ṡ)
        if (ni > i && r() < p.adherence) {
          const d = (((ladder[ni] - sa) % 12) + 12) % 12;
          if ((d === 0 || d === 7) && ni + 1 < ladder.length && ladder[ni + 1] <= ceil) ni += 1;
        }
        i = ni;
        let midi = ladder[i];
        const d = (((midi - sa) % 12) + 12) % 12;
        if (OUT[d] !== undefined && r() < (1 - p.adherence) * 0.45) midi = midi - d + OUT[d];
        pts.push({ midi, dur: 0.4 + r() * 0.5 });
      }
      // end on a resting note at or below where we are
      const lastM = pts[pts.length - 1].midi;
      const rests = ladder.filter((m) => YAMAN_REST.includes((((m - sa) % 12) + 12) % 12) && m <= Math.max(lastM, sa) && m <= ceil);
      const target = rests.length ? rests[rests.length - 1] : sa;
      if (target !== lastM) pts.push({ midi: target, dur: 0 });
    }
    // the last note of a phrase is long
    pts[pts.length - 1].dur = 1.5 + r() * 1.1;
    for (const q of pts) {
      notes.push({ t, dur: q.dur, midi: q.midi, cls: classify(ref, q.midi, 0), strong: false, lick: q.lick });
      t += q.dur;
      prev = q.midi;
    }
    const li = pts[0].lick;
    if (li !== undefined) {
      licks[li].start = start;
      licks[li].end = t;
    }
    phrases.push({ start, end: t });
    ceilings.push({ start, end: t, midi: ceil });
    t += 0.5 + r() * 0.6 + p.space * 1.6;
  }
  return { notes, licks, phrases, ceilings, length: t + 0.4 };
}

export function improvise(ref: Referent, p: Params, seed: number): Solo {
  return ref.metered ? improviseMetered(ref, p, seed) : improviseAlap(ref, p, seed);
}

// ---------- measures ----------

export type SoloStats = {
  notes: number;
  /** Share of notes taken from the vocabulary. */
  fromVocab: number;
  /** Share of on-beat notes that are chord tones (ālāp: share of phrase endings on resting notes). */
  anchored: number;
  /** Share of notes outside the chord's scale (blue notes excluded). */
  outside: number;
  blue: number;
};

export function stats(ref: Referent, notes: ImpNote[], phrases?: { end: number }[]): SoloStats {
  const n = notes.length || 1;
  const fromVocab = notes.filter((x) => x.lick !== undefined).length / n;
  const outside = notes.filter((x) => x.cls === 'outside').length / n;
  const blue = notes.filter((x) => x.cls === 'blue').length / n;
  let anchored: number;
  if (ref.metered) {
    const strong = notes.filter((x) => x.strong);
    anchored = strong.length ? strong.filter((x) => x.cls === 'anchor').length / strong.length : 0;
  } else {
    const ends = (phrases ?? []).map((ph) => {
      let lastNote: ImpNote | undefined;
      for (const x of notes) if (x.t < ph.end - 0.01) lastNote = x;
      return lastNote;
    }).filter(Boolean) as ImpNote[];
    anchored = ends.length ? ends.filter((x) => x.cls === 'anchor').length / ends.length : 0;
  }
  return { notes: notes.length, fromVocab, anchored, outside, blue };
}

// ---------- accompaniment ----------


/** A walking bass line for one chorus: one note per beat, the root on each chord's first beat, a half-step approach into each change. */
export function walkingBass(ref: Referent, seed: number): number[] {
  const r = rng(seed * 7 + 3);
  const beats = ref.bars.length * 4;
  const out: number[] = [];
  const near = (pc: number, to: number) => {
    let best = 33 + ((pc - 33 + 120) % 12);
    for (let m = best; m <= 55; m += 12) if (Math.abs(m - to) < Math.abs(best - to)) best = m;
    return best;
  };
  let prev = 41;
  for (let b = 0; b < beats; b++) {
    const c = chordAt(ref, b * 2);
    const next = chordAt(ref, b * 2 + 2);
    let m: number;
    if (c.start === b * 2) m = near(c.chord.root, prev);
    else if (next.start === b * 2 + 2 && next.chord.sym !== c.chord.sym) m = near(next.chord.root, prev) + (r() < 0.5 ? 1 : -1);
    else {
      const pool = [c.tones[1], c.tones[2], c.tones[3] ?? c.tones[2], c.scale[1], c.scale[5]];
      m = near((c.chord.root + pool[Math.floor(r() * pool.length)]) % 12, prev);
    }
    out.push(m);
    prev = m;
  }
  return out;
}

/** Shell-plus voicing for comping: 3rd, 7th and one colour tone (13 on dominants, 9 otherwise), in the middle register. */
export function compVoicing(c: ChordAt): number[] {
  const ivs = [c.quality === 'min' ? 3 : 4, c.quality === 'maj' ? 11 : 10, c.quality === 'dom' ? 9 : 2];
  return ivs.map((iv) => 55 + ((((c.chord.root + iv) % 12) - 55 + 120) % 12)).sort((a, b) => a - b);
}
