// Extended and chromatic harmony: the model behind JazzLab (chapter 3.7).
//
//   parseJazz      a chord symbol ("G7♭9", "Dm9", "E♭m/G", "C6/9") → root, tones
//   roleOf         a tone's name relative to the root: R, 3, ♭7, 9, ♯11, 13...
//   spellTone      the note name, spelled by its scale degree (♯11 of C is F♯)
//   voiceJazz      a jazz-piano voicing: root in the bass, the rest in the middle
//                  register, each chord voiced to move as little as possible from
//                  the last (so guide tones fall out as stepwise lines); or
//                  "parallel", every chord a transposed copy of the first (planing)
//   PRESETS        progressions used in the chapter
//   REHARMS        one melody under several harmonizations
//
// Pitches are MIDI numbers; pitch classes are 0–11 with C = 0.

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const ACC: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** Semitones above the root for each suffix. Tones above an octave are tensions. */
export const SUFFIXES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '+': [0, 4, 8],
  add9: [0, 4, 7, 14],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  'maj7♯11': [0, 4, 7, 11, 14, 18],
  '6': [0, 4, 7, 9],
  '6/9': [0, 4, 7, 9, 14],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '13': [0, 4, 7, 10, 14, 21],
  '7♭9': [0, 4, 7, 10, 13],
  '7♯9': [0, 4, 7, 10, 15],
  '7♯11': [0, 4, 7, 10, 14, 18],
  '7alt': [0, 4, 10, 13, 15, 20],
  '7sus4': [0, 5, 7, 10],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  m11: [0, 3, 7, 10, 14, 17],
  m6: [0, 3, 7, 9],
  'm7♭5': [0, 3, 6, 10],
  '°7': [0, 3, 6, 9],
};

export type JChord = { sym: string; root: number; rootName: string; semis: number[]; bass: number; bassName: string };

export function pcOf(name: string): number {
  const l = LETTERS.indexOf(name[0]);
  let pc = NATURAL[l];
  for (const ch of name.slice(1)) pc += ch === '♭' ? -1 : ch === '♯' ? 1 : 0;
  return (pc + 12) % 12;
}

export function parseJazz(sym: string): JChord {
  const [main, slash] = sym.split(/\/(?=[A-G])/);
  const m = main.match(/^([A-G][♭♯]?)(.*)$/);
  if (!m) throw new Error(`bad chord symbol ${sym}`);
  const semis = SUFFIXES[m[2]];
  if (!semis) throw new Error(`unknown suffix ${m[2]} in ${sym}`);
  const root = pcOf(m[1]);
  return { sym, root, rootName: m[1], semis, bass: slash ? pcOf(slash) : root, bassName: slash ?? m[1] };
}

/** Role names by semitones above the root. 9 is "6" except in a diminished seventh. */
const ROLE: Record<number, string> = {
  0: 'R', 3: '♭3', 4: '3', 5: '4', 6: '♭5', 7: '5', 8: '♯5', 9: '6', 10: '♭7', 11: '7',
  13: '♭9', 14: '9', 15: '♯9', 17: '11', 18: '♯11', 20: '♭13', 21: '13',
};
/** Scale degree (1–13) implied by each role, for spelling. */
const DEGREE: Record<string, number> = {
  R: 1, '♭3': 3, '3': 3, '4': 4, '♭5': 5, '5': 5, '♯5': 5, '6': 6, '𝄫7': 7, '♭7': 7, '7': 7,
  '♭9': 9, '9': 9, '♯9': 9, '11': 11, '♯11': 11, '♭13': 13, '13': 13,
};

export function roleOf(semi: number, chord?: JChord): string {
  if (chord && semi % 12 === 9 && chord.semis.includes(6) && chord.semis.includes(9)) return '𝄫7';
  return ROLE[semi] ?? ROLE[semi % 12] ?? '?';
}

/** Role of an arbitrary pitch class against a chord (for melody notes). */
export function roleOfPc(pc: number, c: JChord): string {
  const d = (pc - c.root + 12) % 12;
  const hit = c.semis.find((s) => s % 12 === d);
  if (hit !== undefined) return roleOf(hit, c);
  // not a chord tone: name it as the most usual tension
  return ({ 1: '♭9', 2: '9', 3: '♯9', 5: '11', 6: '♯11', 8: '♭13', 9: '13' } as Record<number, string>)[d] ?? ROLE[d] ?? '?';
}

export function isGuide(semi: number): boolean {
  const s = semi % 12;
  return s === 3 || s === 4 || s === 10 || s === 11;
}
export function isTension(semi: number): boolean {
  return semi > 12;
}
export function isAltered(semi: number): boolean {
  return [13, 15, 18, 20].includes(semi) || semi === 8 || semi === 6;
}

/** Spell a tone by its degree: the ♯11 of C is F♯, the ♭9 of G is A♭. */
export function spellTone(rootName: string, semi: number, chord?: JChord): string {
  const role = roleOf(semi, chord);
  const deg = DEGREE[role] ?? 1;
  const l0 = LETTERS.indexOf(rootName[0]);
  const letter = (l0 + deg - 1) % 7;
  const target = (pcOf(rootName) + semi) % 12;
  let d = (target - NATURAL[letter] + 12) % 12;
  if (d > 6) d -= 12;
  return LETTERS[letter] + (ACC[d] ?? '?');
}

// ---------- voicing ----------

export type Voiced = { bass: number; upper: number[]; upperSemis: number[] };

const UP_LO = 53; // F3
const UP_HI = 79; // G5

/** Which chord tones go in the right hand: no root (the bass has it), and no fifth once there are tensions. */
function upperSemis(c: JChord): number[] {
  let s = c.semis.filter((x) => x !== 0);
  if (c.semis.length <= 3) s = c.semis.slice(); // a plain triad: keep the root too
  if (s.length >= 4 && s.includes(7)) s = s.filter((x) => x !== 7);
  return s;
}

/** The chord's own semitone value for a pitch-class distance above the root (so 2 → 14, the 9th). */
function semiFor(c: JChord, d: number): number {
  const hit = c.semis.find((s) => s % 12 === d);
  if (hit !== undefined) return hit;
  return ({ 1: 13, 2: 14, 3: 15, 5: 17, 6: 18, 8: 20, 9: 21 } as Record<number, number>)[d] ?? d;
}

function* combos(lists: number[][], i = 0, acc: number[] = []): Generator<number[]> {
  if (i === lists.length) {
    yield acc.slice();
    return;
  }
  for (const v of lists[i]) {
    acc.push(v);
    yield* combos(lists, i + 1, acc);
    acc.pop();
  }
}

export function voiceJazz(chords: JChord[], parallel = false, fixed: (number[] | undefined)[] = []): Voiced[] {
  const out: Voiced[] = [];
  let prev: Voiced | null = null;
  chords.forEach((c, ci) => {
    const us = upperSemis(c);
    if (parallel && prev && ci > 0) {
      // planing: a transposed copy of the first chord, always shifted upward (0–11 semitones)
      const k = (((c.root - chords[0].root) % 12) + 12) % 12;
      const first = out[0];
      out.push({ bass: first.bass + k, upper: first.upper.map((m) => m + k), upperSemis: first.upperSemis });
      prev = out[out.length - 1];
      return;
    }
    const fx = fixed[ci];
    if (fx) {
      // an explicit voicing (semitones above the bass), e.g. the stacked-fourths "So What" chord
      const bass = 38 + ((c.bass - 2 + 12) % 12);
      const v = { bass, upper: fx.map((s) => bass + s), upperSemis: fx.map((s) => semiFor(c, (s + c.bass - c.root + 24) % 12)) };
      out.push(v);
      prev = v;
      return;
    }
    // bass: the bass note in E2–D♯3, nearest the previous bass
    const bassCands: number[] = [];
    for (let m = 40; m < 52; m++) if (m % 12 === c.bass) bassCands.push(m);
    const bass = prev ? bassCands.reduce((a, b) => (Math.abs(b - prev!.bass) < Math.abs(a - prev!.bass) ? b : a)) : bassCands[0] < 43 ? bassCands[0] + 12 : bassCands[0];
    const lists = us.map((s) => {
      const pc = (c.root + s) % 12;
      const l: number[] = [];
      for (let m = UP_LO; m <= UP_HI; m++) if (m % 12 === pc) l.push(m);
      return l;
    });
    let best: number[] = [];
    let bestCost = Infinity;
    let bestSemis: number[] = us;
    for (const v of combos(lists)) {
      const order = v.map((m, i) => [m, us[i]] as const).sort((a, b) => a[0] - b[0]);
      const sorted = order.map((o) => o[0]);
      if (new Set(sorted).size !== sorted.length) continue;
      const span = sorted[sorted.length - 1] - sorted[0];
      if (span > 16) continue;
      if (sorted[0] - bass < 7) continue;
      let cost = span * 0.15;
      if (prev && prev.upper.length) {
        // match each new note to the nearest old one
        cost += sorted.reduce((s, m) => s + Math.min(...prev!.upper.map((p) => Math.abs(p - m))), 0);
        cost += Math.abs(sorted.reduce((a, b) => a + b, 0) / sorted.length - prev.upper.reduce((a, b) => a + b, 0) / prev.upper.length) * 0.5;
      } else {
        cost += Math.abs(sorted.reduce((a, b) => a + b, 0) / sorted.length - 65) * 2;
      }
      // a minor ninth between upper voices (other than a deliberate ♭9) is harsh
      for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) if (sorted[j] - sorted[i] === 13) cost += 3;
      if (cost < bestCost) {
        bestCost = cost;
        best = sorted;
        bestSemis = order.map((o) => o[1]);
      }
    }
    const v = { bass, upper: best, upperSemis: bestSemis };
    out.push(v);
    prev = v;
  });
  return out;
}

/** Total semitones the upper voices move between two voicings (each new note to its nearest old note). */
export function upperMotion(a: Voiced, b: Voiced): number {
  return b.upper.reduce((s, m) => s + Math.min(...a.upper.map((p) => Math.abs(p - m))), 0);
}

// ---------- presets ----------

export type Step = { sym: string; roman: string; beats?: number; fixed?: number[] };
export type Preset = { label: string; note: string; steps: Step[]; parallel?: boolean };

const S = (sym: string, roman: string, beats?: number, fixed?: number[]): Step => ({ sym, roman, beats, fixed });
/** A stacked-fourths minor eleventh voicing (as in the "So What" chord): three perfect fourths and a major third, from the root. Semitones above the bass: D G C F A over D. */
const QUARTAL = [12, 17, 22, 27, 31];

export const PRESETS: Record<string, Preset> = {
  iiVI: {
    label: 'ii–V–I',
    note: 'The basic unit of jazz harmony. Watch the third and seventh (colored): each moves by a step or holds',
    steps: [S('Dm7', 'ii7'), S('G7', 'V7'), S('Cmaj7', 'Imaj7', 2)],
  },
  extended: {
    label: 'With extensions',
    note: 'The same ii–V–I with ninths and a thirteenth added. Same function, more color',
    steps: [S('Dm9', 'ii9'), S('G13', 'V13'), S('Cmaj9', 'Imaj9'), S('C6/9', 'I6/9')],
  },
  tritone: {
    label: 'Tritone substitute',
    note: 'D♭7 in place of G7. Same tritone (F and C♭ = B), so the same pull, but the bass now slides down by half steps: D, D♭, C',
    steps: [S('Dm7', 'ii7'), S('D♭7', '♭II7'), S('Cmaj7', 'Imaj7', 2)],
  },
  altered: {
    label: 'Altered dominant',
    note: 'G7alt: the dominant with its fifth and ninth bent (♭9, ♯9, ♭13). More tension, and every altered note is a half step from a note of C',
    steps: [S('Dm7', 'ii7'), S('G7alt', 'V7alt'), S('Cmaj7', 'Imaj7', 2)],
  },
  minor: {
    label: 'Minor ii–V–i',
    note: 'Into C minor: a half-diminished ii and a dominant with a flat ninth, borrowed from the minor scale',
    steps: [S('Dm7♭5', 'iiø7'), S('G7♭9', 'V7♭9'), S('Cm6', 'i6', 2)],
  },
  turnaround: {
    label: 'Turnaround',
    note: 'I–VI7–ii–V: a secondary dominant (A7) leads into the ii–V, and the whole thing loops back to the top',
    steps: [S('Cmaj7', 'Imaj7'), S('A7', 'VI7'), S('Dm7', 'ii7'), S('G7', 'V7'), S('Cmaj7', 'Imaj7', 2)],
  },
  bossa: {
    label: 'I II7 ii ♭II7 I',
    note: 'A bossa nova staple: a secondary dominant (D7), then a ii with its tritone-substitute dominant (D♭7) gliding down to home',
    steps: [S('Cmaj7', 'Imaj7'), S('D7', 'II7'), S('Dm7', 'ii7'), S('D♭7', '♭II7'), S('Cmaj7', 'Imaj7', 2)],
  },
  coltrane: {
    label: 'Major-third cycle',
    note: 'Three keys a major third apart (B, G, E♭), each reached through its own dominant: the cycle behind "Giant Steps"',
    steps: [S('Bmaj7', 'I in B'), S('D7', 'V7 of G'), S('Gmaj7', 'I in G'), S('B♭7', 'V7 of E♭'), S('E♭maj7', 'I in E♭'), S('F♯7', 'V7 of B'), S('Bmaj7', 'I in B', 2)],
  },
  modal: {
    label: 'Modal vamp',
    note: 'One chord held for bars at a time, then the whole thing shifted up a half step: harmony as a mode, not a progression',
    steps: [S('Dm11', 'i (D Dorian)', 2, QUARTAL), S('Dm11', 'i', 2, QUARTAL), S('E♭m11', 'i (E♭ Dorian)', 2, QUARTAL), S('Dm11', 'i', 2, QUARTAL)],
  },
  mediant: {
    label: 'Chromatic mediants',
    note: 'Major chords whose roots are a major third apart: each shares one note with the last, and nothing else fits the key',
    steps: [S('C', 'I'), S('A♭', '♭VI'), S('C', 'I'), S('E', 'III'), S('C', 'I', 2)],
  },
  planing: {
    label: 'Planing',
    note: 'One chord shape slid up and down in parallel, every voice moving the same way: color instead of function',
    parallel: true,
    steps: [S('Cadd9', '—'), S('Dadd9', '—'), S('Eadd9', '—'), S('Gadd9', '—'), S('Eadd9', '—'), S('Dadd9', '—'), S('Cadd9', '—', 2)],
  },
};

export const DEFAULT_PRESETS = ['iiVI', 'extended', 'tritone', 'altered', 'minor', 'turnaround', 'bossa', 'coltrane', 'modal', 'mediant', 'planing'];

// ---------- one melody, several harmonizations ----------

/** The first phrase of "Twinkle, Twinkle" in C: [midi, beats]. */
export const REHARM_MELODY: [number, number][] = [
  [72, 1], [72, 1], [79, 1], [79, 1], [81, 1], [81, 1], [79, 2],
  [77, 1], [77, 1], [76, 1], [76, 1], [74, 1], [74, 1], [72, 2],
];

export const REHARMS: Record<string, { label: string; note: string; steps: Step[] }> = {
  plain: {
    label: 'Plain',
    note: 'Three triads, the way a children\'s songbook harmonizes it. Melody notes are mostly roots and fifths',
    steps: [S('C', 'I', 2), S('C', 'I', 2), S('F', 'IV', 2), S('C', 'I', 2), S('F', 'IV', 2), S('C', 'I', 2), S('G', 'V', 2), S('C', 'I', 2)],
  },
  jazz: {
    label: 'Jazz',
    note: 'Seventh chords, secondary dominants (A7) and ii–V pairs. The G becomes the flat seventh of A7; the E becomes the 13th of G13',
    steps: [
      S('Cmaj7', 'Imaj7', 2), S('A7', 'VI7', 2), S('Dm9', 'ii9', 2), S('Em7', 'iii7', 1), S('A7', 'VI7', 1),
      S('Dm9', 'ii9', 2), S('G13', 'V13', 2), S('Dm7', 'ii7', 1), S('G7', 'V7', 1), S('C6/9', 'I6/9', 2),
    ],
  },
  chromatic: {
    label: 'Film score',
    note: 'Chromatic mediants and borrowed chords. The same G is now the major seventh of A♭; the F is the third of D♭',
    steps: [S('C', 'I', 2), S('A♭maj7', '♭VImaj7', 2), S('F', 'IV', 2), S('C', 'I', 2), S('D♭maj7', '♭IImaj7', 2), S('A', 'III/VI', 2), S('B♭', '♭VII', 2), S('C', 'I', 2)],
  },
};

// ---------- the extension stacker ----------

export type Base = 'Cmaj7' | 'G7' | 'Dm7';
export const BASES: Record<Base, { root: string; bassMidi: number; semis: number[]; dominant: boolean; minor: boolean }> = {
  Cmaj7: { root: 'C', bassMidi: 48, semis: [0, 4, 7, 11], dominant: false, minor: false },
  G7: { root: 'G', bassMidi: 43, semis: [0, 4, 7, 10], dominant: true, minor: false },
  Dm7: { root: 'D', bassMidi: 50, semis: [0, 3, 7, 10], dominant: false, minor: true },
};

export type Tensions = { ninth: 0 | 13 | 14 | 15; eleventh: 0 | 17 | 18; thirteenth: 0 | 20 | 21 };

export function stackSemis(base: Base, t: Tensions): number[] {
  const s = BASES[base].semis.slice();
  if (t.ninth) s.push(t.ninth);
  if (t.eleventh) s.push(t.eleventh);
  if (t.thirteenth) s.push(t.thirteenth);
  return s.sort((a, b) => a - b);
}

export function stackSymbol(base: Base, t: Tensions): string {
  const b = BASES[base];
  const added: string[] = [];
  if (t.ninth) added.push(ROLE[t.ninth]);
  if (t.eleventh) added.push(ROLE[t.eleventh]);
  if (t.thirteenth) added.push(ROLE[t.thirteenth]);
  if (!added.length) return base;
  // Natural extensions that include the 9 are named by the highest one (G13, Dm11, Cmaj9).
  // A natural 11 on a major or dominant chord is unusual, so it gets listed instead.
  const natural = t.ninth === 14 && (t.eleventh === 0 || t.eleventh === 17) && (t.thirteenth === 0 || t.thirteenth === 21);
  const elevenOk = t.eleventh === 0 || b.minor;
  if (natural && elevenOk) {
    const top = t.thirteenth ? 13 : t.eleventh ? 11 : 9;
    const kind = base === 'Cmaj7' ? 'maj' : base === 'Dm7' ? 'm' : '';
    return `${b.root}${kind}${top}`;
  }
  return `${base}(${added.join(', ')})`;
}

/** Warnings: tensions a half step above a chord tone in a close stack (the "avoid notes"). */
export function stackWarnings(base: Base, t: Tensions): string[] {
  const w: string[] = [];
  const b = BASES[base];
  if (t.eleventh === 17 && !b.minor) w.push('The natural 11 sits a minor ninth above the major third: the classic "avoid note". Players raise it to ♯11 or leave it out.');
  if (t.thirteenth === 20 && !b.dominant) w.push('A ♭13 on a non-dominant chord clashes with the fifth; it belongs on dominants.');
  if ((t.ninth === 13 || t.ninth === 15) && !b.dominant) w.push('Altered ninths (♭9, ♯9) are dominant colors: on this chord they read as wrong notes.');
  if (t.thirteenth === 21 && base === 'Dm7') w.push('On a minor seventh the 13 (here B) is fine in Dorian, but it hints at the dominant G7: some players avoid it on ii.');
  return w;
}
