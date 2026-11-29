// Phrases and their parts (chapter 5.1). Framework-free.
//
//   UNITS / assemble     two-bar units in C major (a basic idea, the same idea
//                        answered on the dominant, a continuation, and a
//                        contrasting idea with four different cadences). Four
//                        slots of two bars make an eight-bar theme; an optional
//                        extension adds two more.
//   classify             names what the slots add up to: a period, a sentence,
//                        or something else, with the role of each half.
//   cadenceAt / closure  each unit's ending as a cadence type, with two separate
//                        numbers: how strongly it marks a boundary, and how
//                        finished it sounds. A half cadence is a clear boundary
//                        that isn't closed.
//   boundaryCues         a simplified version of Lerdahl & Jackendoff's grouping
//                        preference rules: for every gap between two notes, the
//                        cues that suggest "a group ends here" (a rest, a long
//                        note, a leap, a change of note length, a return of the
//                        opening). Used to compare the reader's marks with the model.
//
// Notes are [midi, length] as in melodies.ts: length in eighth notes, midi 0 = rest.
// Chords are one symbol per half bar (4 eighths), as in development.ts.

import { applyOp, MAJOR } from './development';
import type { Note } from './melodies';

export const BAR = 8; // eighths per 4/4 bar
export const UNIT_BARS = 2;

export type Cadence = 'PAC' | 'IAC' | 'HC' | 'DC' | 'none';

export type UnitId = 'bi' | 'biV' | 'cont' | 'hc' | 'pac' | 'iac' | 'dc';

export type Unit = {
  id: UnitId;
  label: string; // short, for chips and slot cards
  long: string; // name used in prose
  blurb: string;
  notes: Note[]; // 16 eighths
  chords: string[]; // 4 half-bar chords
  cadence: Cadence;
};

// ---------- the units ----------

/** Basic idea: up through the tonic chord, then a turn onto the dominant (I → V). */
const BI: Note[] = [[64, 2], [67, 2], [72, 3], [71, 1], [74, 2], [71, 2], [67, 4]];

/** The same shape answered on the dominant (V → I), as in a sentence's presentation. */
const BI_V: Note[] = [[65, 2], [67, 2], [71, 3], [69, 1], [72, 2], [67, 2], [64, 4]];

/** Continuation: the first bar of the basic idea, then the same fragment a step higher. */
const FRAG = applyOp(BI, 'head', MAJOR);
const CONT: Note[] = [...FRAG, ...applyOp(FRAG, 'seqUp', MAJOR)];

/** Contrasting idea, first bar (over the predominant chords F and Dm). */
const CI: Note[] = [[69, 2], [72, 2], [74, 2], [69, 2]];

export const UNITS: Unit[] = [
  {
    id: 'bi',
    label: 'Basic idea',
    long: 'basic idea',
    blurb: 'Two bars that state the theme: up through the home chord, then a turn that stops on the dominant. It pauses but doesn’t cadence.',
    notes: BI,
    chords: ['C', 'C', 'G', 'G'],
    cadence: 'none',
  },
  {
    id: 'biV',
    label: 'Basic idea on V',
    long: 'basic idea, answered on the dominant',
    blurb: 'The same shape again, starting on the dominant chord and turning back home (V → I). Repetition, so the idea sticks.',
    notes: BI_V,
    chords: ['G7', 'G7', 'C', 'C'],
    cadence: 'none',
  },
  {
    id: 'cont',
    label: 'Continuation',
    long: 'continuation',
    blurb: 'Fragmentation and sequence: the idea cut to its first bar, then that bar a step higher, with the chords changing twice as fast. It drives forward and doesn’t stop.',
    notes: CONT,
    chords: ['C', 'Am', 'Dm', 'G'],
    cadence: 'none',
  },
  {
    id: 'hc',
    label: '→ Half cadence',
    long: 'contrasting idea ending on a half cadence',
    blurb: 'A new idea over the predominant chords, stopping on the dominant with the melody on degree 2. A comma: clearly a boundary, clearly not the end.',
    notes: [...CI, [71, 3], [72, 1], [74, 4]],
    chords: ['F', 'Dm', 'G', 'G'],
    cadence: 'HC',
  },
  {
    id: 'pac',
    label: '→ Authentic, on 1',
    long: 'contrasting idea ending on a perfect authentic cadence',
    blurb: 'The same new idea, now going dominant → tonic with the melody landing on the tonic note. A full stop.',
    notes: [...CI, [71, 2], [74, 2], [72, 4]],
    chords: ['F', 'Dm', 'G7', 'C'],
    cadence: 'PAC',
  },
  {
    id: 'iac',
    label: '→ Authentic, on 3',
    long: 'contrasting idea ending on an imperfect authentic cadence',
    blurb: 'Dominant → tonic, but the melody ends on degree 3 (E) instead of the tonic note. Home, but not quite settled.',
    notes: [...CI, [71, 2], [74, 2], [76, 4]],
    chords: ['F', 'Dm', 'G7', 'C'],
    cadence: 'IAC',
  },
  {
    id: 'dc',
    label: '→ Deceptive',
    long: 'contrasting idea ending on a deceptive cadence',
    blurb: 'Exactly the melody of the authentic cadence, but the last chord is A minor instead of C. The tune says “end”; the harmony says “not yet.”',
    notes: [...CI, [71, 2], [74, 2], [72, 4]],
    chords: ['F', 'Dm', 'G7', 'Am'],
    cadence: 'DC',
  },
];

export const unitById = (id: UnitId) => UNITS.find((u) => u.id === id) ?? UNITS[0];

// ---------- cadences: boundary versus closure ----------

/**
 * Two numbers per cadence type. `boundary`: how strongly the ending marks the
 * end of a group (a cadence of any kind is a strong boundary; a pause on the
 * dominant inside a basic idea is a weak one). `closure`: how finished it
 * sounds. These are the conventional ranking of cadence strength in tonal
 * theory (PAC > IAC > HC; the deceptive cadence promises closure and withholds
 * it), turned into rough numbers for display. They are not measurements.
 */
export const CADENCE_INFO: Record<Cadence, { name: string; short: string; boundary: number; closure: number; gloss: string }> = {
  PAC: { name: 'Perfect authentic cadence', short: 'PAC', boundary: 1, closure: 1, gloss: 'V → I, melody on the tonic: a full stop' },
  IAC: { name: 'Imperfect authentic cadence', short: 'IAC', boundary: 0.85, closure: 0.65, gloss: 'V → I, melody on 3 or 5: home, less final' },
  HC: { name: 'Half cadence', short: 'HC', boundary: 0.8, closure: 0.2, gloss: 'stops on V: a comma' },
  DC: { name: 'Deceptive cadence', short: 'DC', boundary: 0.5, closure: 0.25, gloss: 'V → vi: the expected ending sidestepped' },
  none: { name: 'No cadence', short: '—', boundary: 0.25, closure: 0, gloss: 'a pause or a link, not an ending' },
};

// ---------- assembling and classifying ----------

export type Slots = [UnitId, UnitId, UnitId, UnitId];

export type Assembled = {
  units: Unit[]; // 4 or 5 units
  notes: Note[];
  chords: string[];
  bars: number;
  /** Eighth-note position where each unit starts. */
  starts: number[];
};

export function assemble(slots: UnitId[], extension: UnitId | null = null): Assembled {
  const units = [...slots, ...(extension ? [extension] : [])].map(unitById);
  const starts = units.map((_, i) => i * UNIT_BARS * BAR);
  return {
    units,
    notes: units.flatMap((u) => u.notes),
    chords: units.flatMap((u) => u.chords),
    bars: units.length * UNIT_BARS,
    starts,
  };
}

export type Verdict = {
  type: 'period' | 'sentence' | 'double-close' | 'open' | 'deceptive' | 'other';
  name: string;
  explain: string;
  /** Labels for the two four-bar halves (bars 1–4, 5–8). */
  halves: [string, string];
  /** Labels for the four two-bar units. */
  parts: [string, string, string, string];
};

const isCadential = (id: UnitId) => id === 'hc' || id === 'pac' || id === 'iac' || id === 'dc';
const isBasic = (id: UnitId) => id === 'bi' || id === 'biV';

/**
 * What the four slots add up to. The rules follow Caplin's definitions in
 * simplified form: a period is two four-bar phrases that begin alike, the
 * first ending with a weaker cadence than the second; a sentence states an
 * idea, repeats it, then fragments it on the way to a cadence.
 */
export function classify(s: UnitId[], extension: UnitId | null = null): Verdict {
  const [a, b, c, d] = s;
  const c2 = unitById(b).cadence;
  const c4 = unitById(d).cadence;
  const strength = (k: Cadence) => CADENCE_INFO[k].closure;
  const ext = extension ? unitById(extension).cadence : null;
  const endsClosed = c4 === 'PAC' || ext === 'PAC';

  if (isBasic(a) && isBasic(b) && c === 'cont' && isCadential(d)) {
    return {
      type: 'sentence',
      name: endsClosed ? 'Sentence' : 'Sentence, ending open',
      explain: endsClosed
        ? 'An idea, the idea again, then a continuation that breaks it into pieces and speeds up toward the cadence. Repetition, then acceleration, then arrival.'
        : `The shape of a sentence (idea, repeat, continuation), but it ends on a ${CADENCE_INFO[c4].name.toLowerCase()}. A sentence ending on a half cadence often serves as the first half of something bigger.`,
      halves: ['presentation', 'continuation → cadence'],
      parts: ['basic idea', 'repetition', 'fragmentation', 'cadential idea'],
    };
  }

  if (isBasic(a) && isCadential(b) && a === c && isCadential(d)) {
    const parts: Verdict['parts'] = ['basic idea', 'contrasting idea', 'basic idea', 'contrasting idea'];
    if (strength(c4) > strength(c2) && c4 === 'PAC') {
      return {
        type: 'period',
        name: 'Period',
        explain: `Two phrases that begin the same way. The first (the antecedent) ends on a ${CADENCE_INFO[c2].name.toLowerCase()}, a question; the second (the consequent) answers it with a perfect authentic cadence.`,
        halves: ['antecedent', 'consequent'],
        parts,
      };
    }
    if (c2 === 'PAC' && c4 === 'PAC') {
      return {
        type: 'double-close',
        name: 'Two closed phrases',
        explain: 'Both halves end with a full stop, so the second sounds like a restatement rather than an answer. Nothing was left open for it to complete.',
        halves: ['closed phrase', 'the same again'],
        parts,
      };
    }
    if (c4 === 'DC') {
      return {
        type: 'deceptive',
        name: endsClosed ? 'Period, expanded by a deceptive cadence' : 'Deceptive ending: unfinished',
        explain: endsClosed
          ? 'The consequent heads for its cadence and is deflected to A minor, so the music goes round the cadence again and closes two bars later. The phrase is ten bars instead of eight.'
          : 'The consequent heads for a full stop and is deflected to A minor. The theme can’t end here; it needs to try again. Add the extension.',
        halves: ['antecedent', 'consequent (evaded)'],
        parts,
      };
    }
    return {
      type: 'open',
      name: endsClosed ? 'Open, then closed by the extension' : 'Never closes',
      explain: endsClosed
        ? 'The second phrase doesn’t close, so the closing comes only in the extension.'
        : `The second phrase ends no more firmly than the first (${CADENCE_INFO[c4].short} after ${CADENCE_INFO[c2].short}). It sounds like a theme waiting for its real ending.`,
      halves: ['first phrase', 'second phrase'],
      parts,
    };
  }

  return {
    type: 'other',
    name: 'Neither period nor sentence',
    explain:
      'This combination doesn’t fit either standard type. That isn’t wrong: plenty of real themes are hybrids. Listen for where it sounds most open and most closed, and compare the numbers under each unit.',
    halves: ['bars 1–4', 'bars 5–8'],
    parts: ['', '', '', ''],
  };
}

export type Preset = { id: string; label: string; slots: Slots; extension: UnitId | null; blurb: string };

export const PRESETS: Preset[] = [
  { id: 'period', label: 'Period', slots: ['bi', 'hc', 'bi', 'pac'], extension: null, blurb: 'Question and answer: the same start twice, a half cadence, then a full stop.' },
  { id: 'sentence', label: 'Sentence', slots: ['bi', 'biV', 'cont', 'pac'], extension: null, blurb: 'Idea, idea again, then break it up and drive to the cadence.' },
  { id: 'twice', label: 'Ends twice', slots: ['bi', 'pac', 'bi', 'pac'], extension: null, blurb: 'Both halves close. Compare with the period: the second half no longer answers anything.' },
  { id: 'open', label: 'Never closes', slots: ['bi', 'hc', 'bi', 'hc'], extension: null, blurb: 'Both halves stop on the dominant. Listen to how much you want a ninth bar.' },
  { id: 'evaded', label: 'Deceptive + extension', slots: ['bi', 'hc', 'bi', 'dc'], extension: 'pac', blurb: 'The consequent is deflected at the last moment, so it tries again: a ten-bar phrase.' },
];

// ---------- boundary cues (after Lerdahl & Jackendoff) ----------

export type CueId = 'rest' | 'long' | 'leap' | 'length' | 'return' | 'cadence';

export const CUES: { id: CueId; label: string; rule: string; weight: number }[] = [
  { id: 'rest', label: 'Rest', rule: 'a silence between the notes (GPR 2a)', weight: 1 },
  { id: 'long', label: 'Long note', rule: 'the note before the gap lasts longer than its neighbors (GPR 2b)', weight: 1 },
  { id: 'leap', label: 'Leap', rule: 'a bigger jump in pitch across the gap than on either side (GPR 3a)', weight: 0.6 },
  { id: 'length', label: 'Change of note length', rule: 'the rhythm changes from short notes to long ones or back (GPR 3d)', weight: 0.4 },
  { id: 'return', label: 'Opening returns', rule: 'the next notes repeat the opening of the tune (parallelism, GPR 6)', weight: 0.8 },
  { id: 'cadence', label: 'Lands on the tonic', rule: 'the note before the gap is the tonic, held, on a strong beat', weight: 0.6 },
];

export type Gap = {
  /** Index of the note after the gap (the gap sits between note i-1 and note i). */
  i: number;
  /** Eighth-note position of the gap (the onset of note i). */
  u: number;
  cues: CueId[];
  score: number; // weighted sum, scaled so the strongest gap in the tune is 1
  peak: boolean; // a local maximum strong enough to count as the model's boundary
};

/**
 * Score every gap between consecutive pitched notes. Rests are folded into the
 * gap they sit in. This is a deliberately small model: it knows nothing about
 * meter or harmony except the tonic, and it weights all cues by fixed numbers.
 */
export function boundaryCues(notes: Note[], tonicPc = 0): Gap[] {
  // pitched notes with onset, sounding length, and any rest that follows
  type P = { m: number; u: number; d: number; restAfter: number; idx: number };
  const ps: P[] = [];
  let u = 0;
  notes.forEach(([m, d], idx) => {
    if (m > 0) ps.push({ m, u, d, restAfter: 0, idx });
    else if (ps.length) ps[ps.length - 1].restAfter += d;
    u += d;
  });
  const span = (k: number) => ps[k].d + ps[k].restAfter; // inter-onset interval
  const leap = (k: number) => Math.abs(ps[k + 1].m - ps[k].m); // interval from note k to k+1
  const opening = ps.slice(0, 4).map((p, k, a) => (k ? p.m - a[k - 1].m : 0)).slice(1);

  const raw: { i: number; u: number; cues: CueId[]; s: number }[] = [];
  for (let k = 0; k < ps.length - 1; k++) {
    const cues: CueId[] = [];
    if (ps[k].restAfter > 0) cues.push('rest');
    const before = k > 0 ? span(k - 1) : 0;
    const after = span(k + 1);
    if (span(k) > before && span(k) > after) cues.push('long');
    const prevLeap = k > 0 ? leap(k - 1) : 0;
    const nextLeap = k + 2 < ps.length ? leap(k + 1) : 0;
    if (leap(k) >= 3 && leap(k) > prevLeap && leap(k) > nextLeap) cues.push('leap');
    const ratio = span(k + 1) / span(k);
    if (k > 0 && (ratio >= 2 || ratio <= 0.5) && !cues.includes('long')) cues.push('length');
    if (k + 4 <= ps.length - 1 && k > 2) {
      const next = ps.slice(k + 1, k + 5).map((p, j, a) => (j ? p.m - a[j - 1].m : 0)).slice(1);
      if (next.length === opening.length && next.every((v, j) => v === opening[j]) && ps[k + 1].m === ps[0].m) cues.push('return');
    }
    if (ps[k].m % 12 === tonicPc && span(k) >= 4 && ps[k].u % 4 === 0) cues.push('cadence');
    const s = cues.reduce((acc, c) => acc + (CUES.find((x) => x.id === c)?.weight ?? 0), 0);
    raw.push({ i: ps[k + 1].idx, u: ps[k + 1].u, cues, s });
  }
  const max = Math.max(1e-9, ...raw.map((g) => g.s));
  return raw.map((g, k) => {
    const score = g.s / max;
    const prev = raw[k - 1]?.s ?? -1;
    const next = raw[k + 1]?.s ?? -1;
    return { i: g.i, u: g.u, cues: g.cues, score, peak: score >= 0.4 && g.s >= prev && g.s > next };
  });
}

/** Compare the reader's marks (gap indices) with the model's peaks. */
export function compareMarks(gaps: Gap[], marked: number[]) {
  const peaks = gaps.filter((g) => g.peak).map((g) => g.i);
  const hit = marked.filter((i) => peaks.includes(i));
  return { peaks, hit: hit.length, extra: marked.length - hit.length, missed: peaks.length - hit.length };
}
