// Twelve-tone rows and pitch-class sets (chapter 3.9). Framework-free, so it
// can be tested in node.
//
// A row is an ordering of the twelve pitch classes (0 = C, 1 = C♯ ... 11 = B).
// Form labels use the "relative" convention: P0 is the row as given, Pn is it
// transposed up n semitones, I0 is its inversion starting on the same note,
// Rn and RIn are Pn and In played backwards. (Many American textbooks instead
// name each form by its first pitch class, so P0 always starts on C; the
// shapes are the same, only the numbers differ.)

import type { Note } from './melodies';
import { findKeys, pcDurations } from './tonality';
import { rng } from './expectation';

export const mod12 = (n: number) => ((n % 12) + 12) % 12;
export type Row = number[];
export type FormType = 'P' | 'I' | 'R' | 'RI';
export type Form = { type: FormType; n: number };

export const PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** Integer notation, with t and e for 10 and 11 as analysts write them. */
export const pcNum = (pc: number) => (pc === 10 ? 't' : pc === 11 ? 'e' : String(pc));

export type RowPreset = { id: string; name: string; pcs: Row; blurb: string };

export const ROW_PRESETS: RowPreset[] = [
  {
    id: 'webern24',
    name: 'Webern, Op. 24',
    pcs: [11, 10, 2, 3, 7, 6, 8, 4, 5, 0, 1, 9],
    blurb:
      'Webern’s Concerto for Nine Instruments (1934). The row is four three-note cells, and every cell is the same shape (a half step and a major third) turned around: the row is built from one tiny idea.',
  },
  {
    id: 'berg-vc',
    name: 'Berg, Violin Concerto',
    pcs: [7, 10, 2, 6, 9, 0, 4, 8, 11, 1, 3, 5],
    blurb:
      'Berg’s Violin Concerto (1935). The first nine notes stack up as alternating minor and major triads (G minor, D major, A minor, E major), and the last four are a rising whole-tone fragment. A row that sounds half tonal on purpose.',
  },
  {
    id: 'schoenberg25',
    name: 'Schoenberg, Op. 25',
    pcs: [4, 5, 7, 1, 6, 3, 8, 2, 11, 0, 9, 10],
    blurb:
      'Schoenberg’s Suite for Piano (1923), one of the first pieces built entirely on one row. Its last four notes, B C A B♭, are the letters B-A-C-H backwards in German note names (where B♭ is “B” and B is “H”): a tribute to Bach hidden in the row.',
  },
  {
    id: 'berg-lyric',
    name: 'Berg, Lyric Suite',
    pcs: [5, 4, 0, 9, 7, 2, 8, 1, 3, 6, 10, 11],
    blurb:
      'The row of Berg’s Lyric Suite (1926) is an “all-interval row”: its eleven successive intervals are all different, one of each size from 1 to 11 semitones. Its two halves are a white-key hexachord and a black-key one.',
  },
  {
    id: 'chromatic',
    name: 'Chromatic scale',
    pcs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    blurb:
      'Technically a row, and the one no serial composer would choose: every interval is a half step, so the inversion is just the scale going down and the matrix is boringly regular.',
  },
];

export const presetById = (id: string) => ROW_PRESETS.find((p) => p.id === id);

export function isRow(pcs: number[]): boolean {
  return pcs.length === 12 && new Set(pcs.map(mod12)).size === 12;
}

/** A random row (Fisher–Yates with a seeded PRNG). */
export function randomRow(seed: number): Row {
  const r = rng(seed);
  const a = Array.from({ length: 12 }, (_, i) => i);
  for (let i = 11; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** One of the 48 forms of a row. */
export function form(row: Row, f: Form): Row {
  const r0 = row[0];
  const base = f.type === 'P' || f.type === 'R' ? row.map((pc) => mod12(pc + f.n)) : row.map((pc) => mod12(2 * r0 - pc + f.n));
  return f.type === 'R' || f.type === 'RI' ? base.slice().reverse() : base;
}

export const formLabel = (f: Form) => `${f.type}${f.n}`;
export const FORM_NAMES: Record<FormType, string> = { P: 'Prime', I: 'Inversion', R: 'Retrograde', RI: 'Retrograde inversion' };

/**
 * The 12×12 matrix: row i is a prime form, column j an inversion.
 * cell(i, j) = row[j] + row[0] − row[i]. Reading row i left to right gives
 * P(rowN[i]); right to left gives R of the same; column j top to bottom gives
 * I(colN[j]); bottom to top gives RI.
 */
export function matrix(row: Row): { cells: number[][]; rowN: number[]; colN: number[] } {
  const r0 = row[0];
  const cells = row.map((ri) => row.map((rj) => mod12(rj + r0 - ri)));
  return { cells, rowN: row.map((ri) => mod12(r0 - ri)), colN: row.map((rj) => mod12(rj - r0)) };
}

/** Which matrix cells a form occupies, in playing order. */
export function formCells(row: Row, f: Form): [number, number][] {
  const { rowN, colN } = matrix(row);
  if (f.type === 'P' || f.type === 'R') {
    const i = rowN.indexOf(f.n);
    const cells = Array.from({ length: 12 }, (_, j): [number, number] => [i, j]);
    return f.type === 'R' ? cells.reverse() : cells;
  }
  const j = colN.indexOf(f.n);
  const cells = Array.from({ length: 12 }, (_, i): [number, number] => [i, j]);
  return f.type === 'RI' ? cells.reverse() : cells;
}

/** Successive intervals, measured upward, 1–11 semitones. */
export const intervalsOf = (pcs: number[]) => pcs.slice(1).map((pc, i) => mod12(pc - pcs[i]));
export const isAllInterval = (row: Row) => new Set(intervalsOf(row)).size === 11;

/**
 * Prime form of a pitch-class set (Rahn's algorithm, which agrees with
 * Forte's for every trichord and tetrachord): the most compact ordering of
 * the set or its inversion, transposed to start on 0.
 */
export function primeForm(pcs: number[]): number[] {
  const set = [...new Set(pcs.map(mod12))].sort((a, b) => a - b);
  if (set.length < 2) return set.map(() => 0);
  const cands: number[][] = [];
  for (const s of [set, set.map((p) => mod12(-p)).sort((a, b) => a - b)]) {
    for (let k = 0; k < s.length; k++) {
      const rot = [...s.slice(k), ...s.slice(0, k)];
      cands.push(rot.map((p) => mod12(p - rot[0])));
    }
  }
  const better = (a: number[], b: number[]) => {
    for (let i = a.length - 1; i > 0; i--) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  return cands.reduce((best, c) => (better(c, best) ? c : best));
}

export const setName = (pcs: number[]) => '(' + primeForm(pcs).map(pcNum).join('') + ')';

/** Interval-class vector: how many of each interval class (1–6) a set contains. */
export function icVector(pcs: number[]): number[] {
  const set = [...new Set(pcs.map(mod12))];
  const v = [0, 0, 0, 0, 0, 0];
  for (let a = 0; a < set.length; a++)
    for (let b = a + 1; b < set.length; b++) {
      const d = mod12(set[a] - set[b]);
      v[Math.min(d, 12 - d) - 1]++;
    }
  return v;
}

// ---------- realizing a form as a melody ----------

export type Register = 'close' | 'leaping';

/**
 * Give each pitch class an octave. "close": always the nearest octave to the
 * previous note (a smooth line in the middle register). "leaping": the
 * octave that makes the jump closest to a major seventh or minor ninth, the
 * wide, angular contour of much post-tonal writing.
 */
export function placePcs(pcs: number[], register: Register, start = 64): number[] {
  const lo = register === 'close' ? 57 : 48;
  const hi = register === 'close' ? 79 : 86;
  const out: number[] = [];
  let prev = start;
  pcs.forEach((pc, i) => {
    const cands: number[] = [];
    for (let m = lo; m <= hi; m++) if (mod12(m) === pc) cands.push(m);
    let pick: number;
    if (i === 0) pick = cands.reduce((a, b) => (Math.abs(b - start) < Math.abs(a - start) ? b : a));
    else if (register === 'close') pick = cands.reduce((a, b) => (Math.abs(b - prev) < Math.abs(a - prev) ? b : a));
    else {
      const score = (m: number) => Math.abs(Math.abs(m - prev) - 12) + (Math.abs(m - prev) < 7 ? 20 : 0) + Math.abs(m - 67) / 12;
      pick = cands.reduce((a, b) => (score(b) < score(a) ? b : a));
    }
    out.push(pick);
    prev = pick;
  });
  return out;
}

/**
 * A simplified version of the "integral serialism" of Boulez's Structures Ia
 * (1952): each pitch class is given a fixed duration and loudness from its
 * position in the row. Duration: the pitch class's position in P0 (1–12
 * thirty-second notes). Loudness: its position in I0 (12 levels, pppp–ffff).
 */
export function serialParams(row: Row, pc: number): { dur32: number; level: number } {
  const i0 = form(row, { type: 'I', n: 0 });
  return { dur32: row.indexOf(pc) + 1, level: i0.indexOf(pc) };
}
export const DYNAMICS = ['pppp', 'ppp', 'pp', 'p', 'quasi p', 'mp', 'mf', 'quasi f', 'f', 'ff', 'fff', 'ffff'];

// ---------- tonal comparison ----------

/**
 * A tonal tune's rhythm with its pitches replaced by a row (repeated as many
 * times as needed), placed near the original's register so that only the
 * pitch grammar changes.
 */
export function rowVersion(notes: Note[], row: Row): Note[] {
  let k = 0;
  let prev = notes.find(([m]) => m > 0)?.[0] ?? 64;
  return notes.map(([m, d]): Note => {
    if (!m) return [0, d];
    const pc = row[k++ % 12];
    let best = 0;
    for (let c = 55; c <= 81; c++) if (mod12(c) === pc && (!best || Math.abs(c - prev) < Math.abs(best - prev))) best = c;
    prev = best;
    return [best, d];
  });
}

/** Pitch-class durations (normalized to sum 1) and the best-matching keys. */
export function tonalProfile(notes: Note[]) {
  const h = pcDurations(notes);
  const total = h.reduce((a, b) => a + b, 0) || 1;
  const keys = findKeys(notes);
  return { dist: h.map((v) => v / total), best: keys[0], second: keys[1], used: h.filter((v) => v > 0).length };
}

// ---------- recognition quiz ----------

export type QuizAnswer = FormType | 'X';
export type Quiz = { row: Row; answer: QuizAnswer; n: number; mystery: Row };

/** A prime row, and a mystery: one of its forms (transposed at random) or an unrelated row. */
export function makeQuiz(seed: number, rows: Row[]): Quiz {
  const r = rng(seed * 7919 + 13);
  const row = r() < 0.5 && rows.length ? rows[Math.floor(r() * rows.length)] : randomRow(seed * 31 + 5);
  const answers: QuizAnswer[] = ['P', 'I', 'R', 'RI', 'X'];
  const answer = answers[Math.floor(r() * answers.length)];
  const n = 1 + Math.floor(r() * 11);
  const mystery =
    answer === 'X'
      ? (() => {
          let x = randomRow(seed * 97 + 11);
          while (x.every((pc, i) => pc === row[i])) x = randomRow(seed * 97 + 12);
          return x;
        })()
      : form(row, { type: answer, n });
  return { row, answer, n, mystery };
}
