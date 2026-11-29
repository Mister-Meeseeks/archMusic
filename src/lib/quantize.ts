// The grid and the player: a model for what a sequencer's or DAW's "quantize"
// command does to a performance (v6-04).
//
// A two-bar drum-and-bass groove is "played" by a simulated human. Every hit
// has a fixed, recorded deviation from the straight sixteenth-note grid,
// built from three ingredients, as microtiming studies describe them
// (chapter 2.5):
//   1. swing: the player delays every off-beat sixteenth (the "e" and "a")
//      so each pair is long-short (here 57% / 43%);
//   2. systematic offsets per instrument: the snare sits behind the beat,
//      the bass a little behind, the hi-hat slightly ahead;
//   3. random scatter: no one hits the same place twice.
// The performance is generated once from a fixed seed, so it behaves like a
// recording: the same every time it loops.
//
// Quantizing moves each hit toward the nearest point of a chosen grid by a
// strength from 0 (untouched) to 1 (exactly on the grid), as DAW quantize
// commands do. Nearest point means nearest to where the hit was *played*,
// not to where it was written, which is why quantizing to too coarse a grid
// can drag notes into a neighbouring slot.

export type Part = 'hat' | 'snare' | 'kick' | 'bass';
export const PARTS: Part[] = ['hat', 'snare', 'kick', 'bass'];
export const PART_LABELS: Record<Part, string> = { hat: 'Hi-hat', snare: 'Snare', kick: 'Kick', bass: 'Bass' };

export const STEPS = 32; // two bars of sixteenth notes
export const STEPS_PER_BEAT = 4;

export type Hit = {
  part: Part;
  /** Written position: sixteenth-note step 0..31. */
  step: number;
  vel: number;
  /** Bass only: MIDI note and length in steps. */
  midi?: number;
  len?: number;
  /** The player's swing fraction for the pair this hit is in (0.5 = straight). */
  swing: number;
  /** Systematic + random offset, in ms (positive = late). */
  offsetMs: number;
};

export type GridId = 'straight16' | 'swing16' | 'eighths';
export const GRID_LABELS: Record<GridId, string> = {
  straight16: 'Straight sixteenths',
  swing16: 'Swung sixteenths',
  eighths: 'Eighth notes',
};

/** The simulated player's habits, in ms and swing fraction. */
export const PLAYER = {
  swing: 0.57,
  offset: { hat: -4, snare: 24, kick: 3, bass: 14 } as Record<Part, number>,
  scatter: { hat: 7, snare: 6, kick: 5, bass: 8 } as Record<Part, number>,
};

// small deterministic PRNG (mulberry32) + Box–Muller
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
function gaussFrom(rand: () => number) {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// The written groove: a laid-back, boom-bap-style two-bar pattern.
const HATS = Array.from({ length: STEPS }, (_, i) => i);
const SNARES: [number, number][] = [[4, 0.9], [12, 0.9], [20, 0.9], [28, 0.9], [15, 0.28], [30, 0.25]];
const KICKS: [number, number][] = [[0, 1], [7, 0.75], [10, 0.9], [16, 1], [26, 0.85], [27, 0.6]];
// [step, midi, length in steps]
const BASS: [number, number, number][] = [
  [0, 36, 3], [3, 36, 2], [7, 39, 2], [10, 41, 4], [14, 43, 2],
  [16, 36, 3], [19, 36, 2], [22, 34, 2], [26, 39, 2], [27, 41, 4],
];

/** Build the fixed "recorded" performance. */
export function makePerformance(seed = 7): Hit[] {
  const rand = rng(seed);
  const g = () => gaussFrom(rand);
  // each sixteenth pair gets its own slightly varying swing
  const pairSwing = Array.from({ length: STEPS / 2 }, () => PLAYER.swing + g() * 0.012);
  const off = (part: Part) => PLAYER.offset[part] + g() * PLAYER.scatter[part];
  const hits: Hit[] = [];
  for (const s of HATS) {
    const vel = s % 4 === 0 ? 0.75 : s % 2 === 0 ? 0.55 : 0.36;
    hits.push({ part: 'hat', step: s, vel, swing: pairSwing[s >> 1], offsetMs: off('hat') });
  }
  for (const [s, v] of SNARES) hits.push({ part: 'snare', step: s, vel: v, swing: pairSwing[s >> 1], offsetMs: off('snare') });
  for (const [s, v] of KICKS) hits.push({ part: 'kick', step: s, vel: v, swing: pairSwing[s >> 1], offsetMs: off('kick') });
  for (const [s, m, l] of BASS) hits.push({ part: 'bass', step: s, vel: 0.8, midi: m, len: l, swing: pairSwing[s >> 1], offsetMs: off('bass') });
  return hits;
}

/** Length of one sixteenth at a tempo, in seconds. */
export const sixteenth = (bpm: number) => 60 / bpm / STEPS_PER_BEAT;

/** Time of a straight-grid step from the start of the loop, in seconds. */
export const straightTime = (step: number, bpm: number) => step * sixteenth(bpm);

/** Time of a step on a swung sixteenth grid (swing = fraction of the pair taken by the first note). */
export function swungTime(step: number, bpm: number, swing: number) {
  const d = sixteenth(bpm);
  const pairStart = (step - (step % 2)) * d;
  return step % 2 === 0 ? pairStart : pairStart + 2 * d * swing;
}

/** Where the player actually put the hit, in seconds from the loop start (may be slightly negative). */
export function playedTime(h: Hit, bpm: number) {
  return swungTime(h.step, bpm, h.swing) + h.offsetMs / 1000;
}

/** Nearest grid point to time t (seconds). */
export function nearestGridPoint(t: number, grid: GridId, bpm: number, gridSwing: number) {
  const d = sixteenth(bpm);
  const candidates: number[] = [];
  if (grid === 'eighths') {
    const k = Math.round(t / (2 * d));
    candidates.push(k * 2 * d);
  } else if (grid === 'straight16') {
    candidates.push(Math.round(t / d) * d);
  } else {
    const pair = Math.floor(t / (2 * d));
    for (let p = pair - 1; p <= pair + 1; p++) {
      candidates.push(p * 2 * d, p * 2 * d + 2 * d * gridSwing);
    }
  }
  let best = candidates[0];
  for (const c of candidates) if (Math.abs(c - t) < Math.abs(best - t)) best = c;
  return best;
}

export type Placed = Hit & {
  /** Final time after quantizing (seconds from loop start). */
  t: number;
  /** As played, before quantizing. */
  played: number;
  /** Final deviation from the straight grid position of the written step, ms. */
  devMs: number;
  /** As-played deviation from the straight grid position, ms. */
  playedDevMs: number;
  /** True if quantizing dragged the hit into a different sixteenth slot than the one written. */
  moved: boolean;
};

export function quantize(perf: Hit[], opts: { bpm: number; grid: GridId; strength: number; gridSwing: number }): Placed[] {
  const { bpm, grid, strength, gridSwing } = opts;
  const d = sixteenth(bpm);
  return perf.map((h) => {
    const played = playedTime(h, bpm);
    const target = nearestGridPoint(played, grid, bpm, gridSwing);
    const t = played + strength * (target - played);
    const ref = straightTime(h.step, bpm);
    const slot = Math.round(t / d);
    return {
      ...h,
      t,
      played,
      devMs: (t - ref) * 1000,
      playedDevMs: (played - ref) * 1000,
      moved: slot !== h.step,
    };
  });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export type Summary = {
  /** Mean snare deviation from the straight grid on the backbeats, ms. */
  snareMs: number;
  /** Mean bass deviation, ms. */
  bassMs: number;
  /** Hi-hat swing as a percentage (50 = straight). */
  swingPct: number;
  /** Random scatter: SD of each part's deviations around its own pattern, ms. */
  scatterMs: number;
  /** Hits dragged into a neighbouring slot. */
  moved: number;
  /** Hits landing within 1 ms of another hit of the same part (doubled up). */
  collided: number;
};

export function summarize(placed: Placed[], bpm: number): Summary {
  const d = sixteenth(bpm);
  const by = (p: Part) => placed.filter((h) => h.part === p);
  const backbeats = by('snare').filter((h) => h.vel > 0.5);
  const hats = by('hat').sort((a, b) => a.step - b.step);
  const fr: number[] = [];
  for (let i = 0; i + 1 < hats.length; i += 2) {
    const a = hats[i];
    const b = hats[i + 1];
    const next = hats[i + 2]?.t ?? a.t + 2 * d;
    const span = next - a.t;
    if (span > 0) fr.push((b.t - a.t) / span);
  }
  // scatter: deviations around each group's own mean, where a group is one
  // part on one kind of position (on-beat-pair vs off-beat sixteenth), so
  // swing and systematic offsets don't count as scatter
  const resid: number[] = [];
  const groups: Placed[][] = [backbeats];
  for (const p of ['hat', 'kick', 'bass'] as Part[]) {
    groups.push(by(p).filter((h) => h.step % 2 === 0), by(p).filter((h) => h.step % 2 === 1));
  }
  for (const g of groups) {
    if (g.length < 2) continue;
    const m = mean(g.map((h) => h.devMs));
    for (const h of g) resid.push(h.devMs - m);
  }
  let collided = 0;
  for (const p of PARTS) {
    const ts = by(p).map((h) => h.t).sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] < 0.001) collided++;
  }
  return {
    snareMs: mean(backbeats.map((h) => h.devMs)),
    bassMs: mean(by('bass').map((h) => h.devMs)),
    swingPct: mean(fr) * 100,
    scatterMs: sd(resid),
    moved: placed.filter((h) => h.moved).length,
    collided,
  };
}
