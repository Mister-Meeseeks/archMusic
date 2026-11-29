// Rule-based expressive performance (the performance chapter's
// ExpressionLab). Framework-free.
//
// A small, simplified version of the KTH rule system (Sundberg, Friberg and
// colleagues at the Royal Institute of Technology, Stockholm; the program is
// Director Musices). Each rule looks at the score and nudges every note's
// timing, loudness, or articulation; each has a weight k (0 = off, 1 = the
// rule's default amount, 2 = double). The performance is the sum of the
// rules. The rules here, and how they're simplified:
//
//   phrase arch      tempo and loudness rise into each phrase and fall at its
//                    end, at two levels (2-bar subphrase, 4-bar phrase). After
//                    Friberg (1995) and Todd (1985, 1992). Shape: a stylized
//                    curve, not the published parameterization.
//   final ritard     the last two bars slow like a runner stopping: tempo
//                    v(x) = [1 + (w^q - 1) x]^(1/q), x = position in the
//                    ritardando, q = 2, w = final tempo (Friberg & Sundberg 1999).
//   duration contrast short notes a little shorter and softer.
//   high loud        higher notes louder, about 3 dB per octave.
//   punctuation      a small lengthening and a breath (micropause) at the end
//                    of each 2-bar group. The real rule finds the groups from
//                    melodic cues; here the groups are given.
//
// Notes are [midi, length] in eighth notes (melodies.ts). Positions are in
// eighths from the start.

import type { Note } from './melodies';

export type RuleId = 'arch' | 'ritard' | 'contrast' | 'high' | 'punct';

export const RULES: { id: RuleId; label: string; blurb: string }[] = [
  { id: 'arch', label: 'Phrase arch', blurb: 'Faster and louder into the middle of each phrase, slower and softer at its end, at two levels.' },
  { id: 'ritard', label: 'Final ritardando', blurb: 'The last two bars slow down along the curve of a runner coming to a stop.' },
  { id: 'contrast', label: 'Duration contrast', blurb: 'Short notes played a little shorter and softer than written.' },
  { id: 'high', label: 'High loud', blurb: 'Higher notes played louder, about 3 dB per octave.' },
  { id: 'punct', label: 'Punctuation', blurb: 'A slight lengthening and a short breath at the end of each two-bar group.' },
];

export type Weights = Record<RuleId, number>;

export const ZERO: Weights = { arch: 0, ritard: 0, contrast: 0, high: 0, punct: 0 };
export const DEFAULTS: Weights = { arch: 1, ritard: 1, contrast: 1, high: 1, punct: 1 };

export type Performed = {
  midi: number;
  /** Written position and length (eighths). */
  pos: number;
  len: number;
  /** Performed onset (s), time to the next onset (s), and sounding duration (s). */
  t: number;
  ioi: number;
  dur: number;
  /** Loudness relative to the deadpan level (dB). */
  db: number;
  /** Local tempo while this note sounds (quarter-note BPM). */
  bpm: number;
};

/** Phrase-arch shape: -0.5 at the start, +0.5 at 40% of the way, down to -1 at the end. */
export function archShape(x: number, peak = 0.4) {
  const u = Math.max(0, Math.min(1, x));
  return u < peak ? -0.5 + u / peak : 0.5 - 1.5 * Math.pow((u - peak) / (1 - peak), 1.5);
}

/** Friberg & Sundberg's final ritardando: tempo (fraction of the pre-ritardando tempo) at position x in [0, 1]. */
export function ritardTempo(x: number, w: number, q = 2) {
  const u = Math.max(0, Math.min(1, x));
  return Math.pow(1 + (Math.pow(w, q) - 1) * u, 1 / q);
}

// The two levels of the phrase arch: [length in eighths, tempo depth, dB depth].
const LEVELS: [number, number, number][] = [
  [32, 0.1, 4],
  [16, 0.05, 2],
];

/** The phrase-arch tempo factor and dB offset at written position `pos`, with weight k. */
export function archAt(pos: number, k: number): { m: number; db: number } {
  let m = 1;
  let db = 0;
  for (const [L, a, d] of LEVELS) {
    const x = (pos % L) / L;
    const s = archShape(x);
    m *= 1 + k * a * s;
    db += k * d * s;
  }
  return { m, db };
}

/**
 * Perform `notes` at `bpm` (quarter-note beats) with the given rule weights.
 * `group` is the length (eighths) of the punctuated groups; the final
 * ritardando covers the last `ritLen` eighths.
 */
export function performRules(notes: Note[], bpm: number, k: Weights, group = 16, ritLen = 16): Performed[] {
  const eighth = 30 / bpm;
  const total = notes.reduce((s, [, d]) => s + d, 0);
  const ritStart = total - ritLen;
  const w = Math.max(0.25, 1 - 0.45 * k.ritard);
  const meanMidi = (() => {
    const ps = notes.filter(([m]) => m > 0).map(([m]) => m);
    return ps.reduce((a, b) => a + b, 0) / Math.max(1, ps.length);
  })();
  const out: Performed[] = [];
  let pos = 0;
  let t = 0;
  notes.forEach(([midi, len], i) => {
    const mid = pos + len / 2;
    // tempo-like rules: a multiplier on the local tempo
    const arch = archAt(mid, k.arch);
    let m = arch.m;
    if (k.ritard > 0 && mid > ritStart) m *= ritardTempo((mid - ritStart) / ritLen, w);
    let ioi = (len * eighth) / Math.max(0.2, m);
    let db = arch.db;
    // duration contrast: notes shorter than a half note
    if (len < 4) {
      const c = 1 - len / 4;
      ioi *= 1 - k.contrast * 0.1 * c;
      db -= k.contrast * 1.5 * c;
    }
    // high loud
    if (midi > 0) db += (k.high * 3 * (midi - meanMidi)) / 12;
    // punctuation at the end of each group (not the last note)
    const endsGroup = (pos + len) % group === 0 && i < notes.length - 1;
    let gap = 0;
    if (endsGroup) {
      ioi += k.punct * 0.05;
      gap = k.punct * 0.08;
    }
    const dur = Math.max(0.05, Math.min(ioi * 0.94, ioi - gap));
    out.push({ midi, pos, len, t, ioi, dur, db, bpm: (60 * len) / (2 * ioi) });
    t += ioi;
    pos += len;
  });
  return out;
}

/** Performed time (s) of a written position, interpolating between note onsets. */
export function timeAt(perf: Performed[], pos: number): number {
  for (const p of perf) {
    if (pos <= p.pos + p.len) return p.t + ((pos - p.pos) / p.len) * p.ioi;
  }
  const last = perf[perf.length - 1];
  return last ? last.t + last.ioi : 0;
}

/** Summary numbers for the readout. */
export function summarize(perf: Performed[]) {
  const bpms = perf.map((p) => p.bpm);
  const dbs = perf.map((p) => p.db);
  const total = perf.length ? perf[perf.length - 1].t + perf[perf.length - 1].ioi : 0;
  return {
    total,
    bpmLo: Math.min(...bpms),
    bpmHi: Math.max(...bpms),
    dbLo: Math.min(...dbs),
    dbHi: Math.max(...dbs),
  };
}
