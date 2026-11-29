// Rhythm priors by iterated reproduction (v6-05), after Jacoby & McDermott
// (2017) and Jacoby et al. (2024).
//
// A rhythm is a repeating cycle of three clicks: three intervals that sum to
// TOTAL ms. A listener hears it and taps it back; the reproduction becomes the
// next stimulus. If perception is Bayesian inference under a fixed prior,
// each pass pulls the rhythm toward the prior's peaks, and after a few passes
// the reproductions are samples from the prior.
//
// The simulated listener here is exactly that model: a prior made of
// Gaussian peaks at integer-ratio rhythms (plus a flat background), sensory
// noise on the way in, the posterior mean as the percept, motor noise on the
// way out. The peak *locations* follow the papers. The peak *weights* in each
// preset are illustrative, chosen to match the qualitative pattern Jacoby et
// al. (2024) report (which categories are present in which kinds of group),
// not fitted to their data.

export const TOTAL = 2000; // ms per cycle, as in the experiments
export const MIN_INTERVAL = 150; // ms; seeds and reproductions stay above this

export type Rhythm = [number, number, number];

/** A family of rhythms: one ratio and its cyclic permutations (1:1:2, 1:2:1, 2:1:1). */
export type Family = { id: string; ratio: Rhythm; label: string };

export const FAMILIES: Family[] = [
  { id: '111', ratio: [1, 1, 1], label: '1:1:1' },
  { id: '112', ratio: [1, 1, 2], label: '1:1:2' },
  { id: '122', ratio: [1, 2, 2], label: '1:2:2' },
  { id: '113', ratio: [1, 1, 3], label: '1:1:3' },
  { id: '133', ratio: [1, 3, 3], label: '1:3:3' },
  { id: '123', ratio: [1, 2, 3], label: '1:2:3' },
  { id: '132', ratio: [1, 3, 2], label: '1:3:2' },
  { id: '223', ratio: [2, 2, 3], label: '2:2:3' },
  { id: '332', ratio: [3, 3, 2], label: '3:3:2' },
  { id: '723', ratio: [7, 2, 3], label: '7:2:3' },
];

export type Category = { family: string; ratio: Rhythm; label: string; at: Rhythm };

function rotations(r: Rhythm): Rhythm[] {
  const out: Rhythm[] = [];
  for (let k = 0; k < 3; k++) {
    const p: Rhythm = [r[k % 3], r[(k + 1) % 3], r[(k + 2) % 3]];
    if (!out.some((q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2])) out.push(p);
  }
  return out;
}

export function toMs(r: Rhythm): Rhythm {
  const s = r[0] + r[1] + r[2];
  return [(r[0] / s) * TOTAL, (r[1] / s) * TOTAL, (r[2] / s) * TOTAL];
}

/** Every integer-ratio rhythm the lab knows, one per cyclic permutation. */
export const CATEGORIES: Category[] = FAMILIES.flatMap((f) =>
  rotations(f.ratio).map((p) => ({ family: f.id, ratio: p, label: p.join(':'), at: toMs(p) })),
);

export type Prior = {
  id: string;
  label: string;
  blurb: string;
  /** Relative weight of each family (split evenly across its permutations). */
  weights: Partial<Record<string, number>>;
  /** Weight of the flat background (rhythms not near any category). */
  background: number;
};

export const PRIORS: Prior[] = [
  {
    id: 'core',
    label: 'Shared core',
    blurb:
      'Only the categories every group in the 2024 study showed: isochrony (1:1:1) and 1:1:2, with a little of 1:2:3. Closest to the groups with the fewest categories, such as the Tsimane’ non-musicians.',
    weights: { '111': 3, '112': 3, '123': 0.4, '132': 0.4 },
    background: 0.003,
  },
  {
    id: 'boston',
    label: 'US students',
    blurb:
      'The shared core plus 1:2:2, 1:2:3, 1:3:2 and a little 2:3:3 (3:3:2 family), roughly the pattern for US participants. Students and online participants in many countries came out close to this.',
    weights: { '111': 2.5, '112': 3, '122': 1.5, '123': 0.8, '132': 0.8, '113': 0.4, '332': 0.5 },
    background: 0.003,
  },
  {
    id: 'aksak',
    label: '+ 2:2:3',
    blurb:
      'The core plus a strong 2:2:3 family, the uneven pattern of Balkan and Turkish dance metres (2 + 2 + 3). In the 2024 study it was strongest in traditional musicians in Bulgaria, Turkey, and Botswana.',
    weights: { '111': 2.5, '112': 2.5, '122': 1, '123': 0.6, '132': 0.6, '223': 2.5 },
    background: 0.003,
  },
  {
    id: 'tresillo',
    label: '+ 3:3:2',
    blurb:
      'The core plus a strong 3:3:2 family, the tresillo of African and Afro-diasporic music. Strongest in dancers from Sagele, Mali; also strong in musicians from Botswana, Uruguay, and Brazil, and in US and UK jazz musicians.',
    weights: { '111': 2.5, '112': 2.5, '123': 0.6, '132': 0.6, '332': 3 },
    background: 0.003,
  },
  {
    id: 'bamako',
    label: '+ 3:3:2 and 7:2:3',
    blurb:
      'The tresillo prior plus a peak at 7:2:3, a relatively complex ratio. Drummers in Bamako, Mali, showed it, and recognized it as the rhythm of a local dance piece, Maraka.',
    weights: { '111': 2, '112': 2.5, '123': 0.6, '132': 0.6, '332': 2.5, '723': 1.2 },
    background: 0.003,
  },
];

// ---------- the simulated listener ----------

export type ListenerParams = {
  /** Width of each prior peak (ms). */
  peak: number;
  /** Sensory noise (ms per interval). */
  sensory: number;
  /** Motor noise (ms per interval). */
  motor: number;
};

export const DEFAULT_LISTENER: ListenerParams = { peak: 35, sensory: 80, motor: 15 };

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand: () => number) {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Noise in the plane where the three intervals sum to TOTAL (projected isotropic). */
function planeNoise(rand: () => number, sd: number): Rhythm {
  const e = [gauss(rand) * sd, gauss(rand) * sd, gauss(rand) * sd];
  const m = (e[0] + e[1] + e[2]) / 3;
  return [e[0] - m, e[1] - m, e[2] - m];
}

function dist2(a: Rhythm, b: Rhythm) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

/** Keep every interval above MIN_INTERVAL and the sum at TOTAL. */
export function normalize(r: Rhythm): Rhythm {
  const c = r.map((v) => Math.max(MIN_INTERVAL, v));
  const extra = c[0] + c[1] + c[2] - TOTAL;
  // take the excess from the intervals in proportion to how far above the floor they are
  const room = c.map((v) => v - MIN_INTERVAL);
  const roomSum = room[0] + room[1] + room[2] || 1;
  return [c[0] - (extra * room[0]) / roomSum, c[1] - (extra * room[1]) / roomSum, c[2] - (extra * room[2]) / roomSum];
}

// Area of the rhythm triangle in the sum-to-TOTAL plane (ms²), for the flat background's density.
const TRI_AREA = (Math.sqrt(3) / 4) * (TOTAL * Math.SQRT2) ** 2;

type Component = { at: Rhythm; w: number };

export function components(prior: Prior): Component[] {
  const out: Component[] = [];
  for (const f of FAMILIES) {
    const w = prior.weights[f.id] ?? 0;
    if (w <= 0) continue;
    const perms = CATEGORIES.filter((c) => c.family === f.id);
    for (const c of perms) out.push({ at: c.at, w: w / perms.length });
  }
  return out;
}

/**
 * One reproduction: hear `s` through sensory noise, take the posterior mean
 * under the prior, tap it back with motor noise.
 */
export function reproduce(s: Rhythm, prior: Prior, rand: () => number, p: ListenerParams = DEFAULT_LISTENER): Rhythm {
  const n = planeNoise(rand, p.sensory);
  const obs: Rhythm = [s[0] + n[0], s[1] + n[1], s[2] + n[2]];
  const comps = components(prior);
  const wSum = comps.reduce((a, c) => a + c.w, 0) + prior.background;
  const v = p.peak ** 2 + p.sensory ** 2;
  // 2-D Gaussian likelihood of the observation under each peak (marginalizing the true rhythm)
  const lik = comps.map((c) => (c.w / wSum) * Math.exp(-dist2(obs, c.at) / (2 * v)) / (2 * Math.PI * v));
  const likBg = prior.background / wSum / TRI_AREA;
  const z = lik.reduce((a, b) => a + b, 0) + likBg;
  const k = p.peak ** 2 / v; // weight on the observation within a peak
  const est: Rhythm = [0, 0, 0];
  comps.forEach((c, i) => {
    const r = lik[i] / z;
    for (let j = 0; j < 3; j++) est[j] += r * (k * obs[j] + (1 - k) * c.at[j]);
  });
  const rBg = likBg / z;
  for (let j = 0; j < 3; j++) est[j] += rBg * obs[j];
  const m = planeNoise(rand, p.motor);
  return normalize([est[0] + m[0], est[1] + m[1], est[2] + m[2]]);
}

/** A random seed rhythm, uniform over the triangle (with every interval ≥ MIN_INTERVAL). */
export function randomRhythm(rand: () => number): Rhythm {
  const free = TOTAL - 3 * MIN_INTERVAL;
  // uniform on the simplex: sorted uniforms
  const a = rand();
  const b = rand();
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return [MIN_INTERVAL + lo * free, MIN_INTERVAL + (hi - lo) * free, MIN_INTERVAL + (1 - hi) * free];
}

/** Many chains from random seeds: result[chain][iteration], iteration 0 = the seed. */
export function runChains(prior: Prior, chains: number, iterations: number, seed: number, p: ListenerParams = DEFAULT_LISTENER): Rhythm[][] {
  const rand = rng(seed);
  const out: Rhythm[][] = [];
  for (let c = 0; c < chains; c++) {
    const path: Rhythm[] = [randomRhythm(rand)];
    for (let i = 0; i < iterations; i++) path.push(reproduce(path[i], prior, rand, p));
    out.push(path);
  }
  return out;
}

/** One chain from a given seed (for "what would the model do with my rhythm?"). */
export function runChain(start: Rhythm, prior: Prior, iterations: number, seed: number, p: ListenerParams = DEFAULT_LISTENER): Rhythm[] {
  const rand = rng(seed);
  const path: Rhythm[] = [start];
  for (let i = 0; i < iterations; i++) path.push(reproduce(path[i], prior, rand, p));
  return path;
}

/** The nearest integer-ratio rhythm and the distance to it (ms, root-sum-square over the three intervals). */
export function nearest(r: Rhythm, cats: Category[] = CATEGORIES): { cat: Category; d: number } {
  let best = cats[0];
  let bd = Infinity;
  for (const c of cats) {
    const d = dist2(r, c.at);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return { cat: best, d: Math.sqrt(bd) };
}

/** Within this distance (ms) a rhythm counts as "at" a category in the readouts. */
export const NEAR = 100;

/** Share of rhythms near each family, and the share near none. */
export function familyShares(rs: Rhythm[]): { family: string; share: number }[] {
  const counts: Record<string, number> = {};
  let none = 0;
  for (const r of rs) {
    const { cat, d } = nearest(r);
    if (d <= NEAR) counts[cat.family] = (counts[cat.family] ?? 0) + 1;
    else none++;
  }
  const out = Object.entries(counts).map(([family, n]) => ({ family, share: n / rs.length }));
  out.sort((a, b) => b.share - a.share);
  out.push({ family: 'none', share: none / rs.length });
  return out;
}

export function familyLabel(id: string) {
  return id === 'none' ? 'no category' : FAMILIES.find((f) => f.id === id)?.label ?? id;
}

/**
 * Turn taps made along with a looping rhythm into a reproduction.
 * `onsets` are the stimulus click times (s, audio clock) in order, three per
 * cycle; `taps` are tap times on the same clock. Each tap is matched to the
 * nearest click (within half the shorter neighbouring interval). For every
 * cycle where all three clicks and the next cycle's first click got a tap, the
 * tapped intervals are recorded; the result is their average, rescaled to
 * TOTAL. A constant tapping delay cancels out, because only differences
 * between taps are used. `skipCycles` ignores the first cycles, while you
 * find the pattern.
 */
export function reproductionFromTaps(onsets: number[], taps: number[], skipCycles = 2): { rhythm: Rhythm; cycles: number } | null {
  const matched: (number | null)[] = onsets.map(() => null);
  for (const tap of taps) {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < onsets.length; i++) {
      const d = Math.abs(tap - onsets[i]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) continue;
    const prev = best > 0 ? onsets[best] - onsets[best - 1] : Infinity;
    const next = best < onsets.length - 1 ? onsets[best + 1] - onsets[best] : Infinity;
    if (bd < Math.min(prev, next) / 2 && matched[best] === null) matched[best] = tap;
  }
  const sums: Rhythm = [0, 0, 0];
  let cycles = 0;
  for (let c = skipCycles; (c + 1) * 3 < onsets.length; c++) {
    const t = [matched[c * 3], matched[c * 3 + 1], matched[c * 3 + 2], matched[c * 3 + 3]];
    if (t.some((x) => x === null)) continue;
    const [a, b, d, e] = t as number[];
    sums[0] += b - a;
    sums[1] += d - b;
    sums[2] += e - d;
    cycles++;
  }
  if (cycles === 0) return null;
  const raw: Rhythm = [sums[0] / cycles, sums[1] / cycles, sums[2] / cycles];
  if (raw.some((v) => v <= 0)) return null;
  const s = raw[0] + raw[1] + raw[2];
  return { rhythm: normalize([(raw[0] / s) * TOTAL, (raw[1] / s) * TOTAL, (raw[2] / s) * TOTAL]), cycles };
}

/** "520 : 480 : 1000 ms" */
export function fmtMs(r: Rhythm) {
  return r.map((v) => Math.round(v)).join(' : ') + ' ms';
}

/** The rhythm as a ratio to one decimal, scaled so the shortest interval is 1. */
export function fmtRatio(r: Rhythm) {
  const m = Math.min(...r);
  return r.map((v) => (v / m).toFixed(1)).join(' : ');
}
