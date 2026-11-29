// Ensemble timing: several players keeping time with each other, with no
// click (the performance chapter's EnsembleLab). Framework-free.
//
// Each player is a tapper of the kind in src/lib/sync.ts (a timekeeper plus
// motor noise, Wing & Kristofferson 1973), but instead of correcting toward a
// metronome it corrects toward the other players, as in the multi-player
// linear phase-correction model Wing, Endo, Bradbury & Vorberg (2014) fitted
// to string quartets:
//
//   heard asynchrony   A_ij(n) = t_i(n) - (t_j(n) + d)      d = latency
//   error              E_i(n)  = mean over j of A_ij(n) + push
//   next onset         t_i(n+1) = t_i(n) + T_i(n) - alpha_i E_i(n) + noise
//   timekeeper         T_i(n+1) = T_i(n) - beta E_i(n)
//
// alpha_i is player i's phase-correction gain: 0 = ignores everyone (leads),
// larger = follows. One gain per player, applied to the average of what they
// hear, is a simplification: Wing et al. estimated a separate gain for every
// pair of players. `push` is an anticipation tendency: a player who aims to be
// slightly ahead of the others (like negative mean asynchrony with a click).
// The noise is Wing–Kristofferson: interval = T + timekeeper noise + M(n+1) - M(n).
//
// With latency d, every player hears everyone else late, so each one waits a
// little; with period correction (beta > 0) the waiting accumulates and the
// group slows down steadily, the effect Chafe and colleagues measured in
// pairs clapping over a delayed link. With push > 0 and very small delays, the
// same mechanism makes the group speed up.

export type EnsembleParams = {
  /** Nominal beat period (s). */
  period: number;
  /** Phase-correction gain for each player. */
  alphas: number[];
  /** Period-correction gain (shared). */
  beta: number;
  /** One-way delay (s) with which each player hears each other player. */
  latency: number;
  /** Timekeeper noise SD (s); motor noise is 60% of it. */
  noise: number;
  /** Natural periods spread evenly over period * (1 ± spread). */
  spread: number;
  /** Anticipation (s): how far ahead of what they hear each player aims to be. */
  push: number;
};

export type Player = { name: string; midi: number };

const QUARTET: Player[] = [
  { name: 'Violin 1', midi: 72 },
  { name: 'Violin 2', midi: 64 },
  { name: 'Viola', midi: 55 },
  { name: 'Cello', midi: 48 },
];

/** The players for an ensemble of n (2–4): a duo is violin and cello. */
export function playersFor(n: number): Player[] {
  if (n <= 2) return [QUARTET[0], QUARTET[3]];
  if (n === 3) return [QUARTET[0], QUARTET[2], QUARTET[3]];
  return QUARTET.slice(0, 4);
}

export type Preset = {
  id: string;
  label: string;
  blurb: string;
  n: number;
  alphas: number[];
  beta: number;
  latency: number; // ms
  noise: number; // ms
  spread: number; // percent
  push: number; // ms
};

export const PRESETS: Preset[] = [
  {
    id: 'democratic',
    label: 'Everyone listens',
    blurb: 'All four players correct by the same amount toward the others. Nobody leads; the group finds a shared tempo.',
    n: 4,
    alphas: [0.25, 0.25, 0.25, 0.25],
    beta: 0.03,
    latency: 0,
    noise: 12,
    spread: 2,
    push: 0,
  },
  {
    id: 'leader',
    label: 'One leader',
    blurb: 'The first violin hardly corrects at all; the other three follow it closely. The group takes the leader’s tempo.',
    n: 4,
    alphas: [0.05, 0.4, 0.4, 0.4],
    beta: 0.03,
    latency: 0,
    noise: 12,
    spread: 2,
    push: 0,
  },
  {
    id: 'deaf',
    label: 'Nobody listens',
    blurb: 'No correction at all. Each player keeps their own time, and small differences add up.',
    n: 4,
    alphas: [0, 0, 0, 0],
    beta: 0,
    latency: 0,
    noise: 12,
    spread: 2,
    push: 0,
  },
  {
    id: 'network',
    label: 'Over a network',
    blurb: 'Two players who hear each other 40 ms late, as over a long internet link. Each waits for the other.',
    n: 2,
    alphas: [0.3, 0.3],
    beta: 0.06,
    latency: 40,
    noise: 10,
    spread: 0,
    push: 8,
  },
];

/** Natural periods spread evenly over period * (1 ± spread), interleaved. */
export function naturalPeriods(n: number, period: number, spread: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    // alternate fast and slow, so the leader isn't always the fastest
    const k = i % 2 === 0 ? i / 2 : n - 1 - (i - 1) / 2;
    const u = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
    out.push(period * (1 + spread * u));
  }
  return out;
}

/** Box–Muller standard normal. */
export function gauss(rand: () => number = Math.random): number {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export type SimState = {
  /** Current timekeeper period of each player. */
  T: number[];
  /** Last motor-noise sample of each player. */
  M: number[];
};

export function initState(p: EnsembleParams, rand: () => number = Math.random): SimState {
  const n = p.alphas.length;
  return {
    T: naturalPeriods(n, p.period, p.spread),
    M: Array.from({ length: n }, () => gauss(rand) * p.noise * 0.6),
  };
}

/**
 * One player's heard error at a beat: the mean of t_i - (t_j + latency) over
 * the other players who played that beat, plus push. Null if nobody else did.
 */
export function heardError(onsets: (number | null)[], i: number, latency: number, push: number): number | null {
  const ti = onsets[i];
  if (ti === null) return null;
  let s = 0;
  let k = 0;
  onsets.forEach((tj, j) => {
    if (j === i || tj === null) return;
    s += ti - (tj + latency);
    k++;
  });
  return k ? s / k + push : null;
}

/**
 * Onsets for the next beat, given this beat's onsets. Players listed in
 * `skip` (the human) are left null; everyone else advances by the model, and
 * their state is updated in place. A player who has no onset this beat
 * (shouldn't happen for simulated players) keeps their period.
 */
export function advance(
  s: SimState,
  p: EnsembleParams,
  onsets: (number | null)[],
  skip: number = -1,
  rand: () => number = Math.random,
): (number | null)[] {
  return onsets.map((ti, i) => {
    if (i === skip || ti === null) return null;
    const e = heardError(onsets, i, p.latency, p.push) ?? 0;
    const Mnext = gauss(rand) * p.noise * 0.6;
    const next = ti + s.T[i] - p.alphas[i] * e + gauss(rand) * p.noise + Mnext - s.M[i];
    s.M[i] = Mnext;
    s.T[i] = Math.min(p.period * 1.6, Math.max(p.period * 0.6, s.T[i] - p.beta * e));
    return next;
  });
}

/** A whole run with no human player: `beats` rows of onsets. Starts with a small random scatter. */
export function simulate(p: EnsembleParams, beats: number, start = 0, scatter = 0.012, rand: () => number = Math.random): number[][] {
  const s = initState(p, rand);
  const rows: number[][] = [p.alphas.map(() => start + gauss(rand) * scatter)];
  for (let b = 1; b < beats; b++) rows.push(advance(s, p, rows[b - 1], -1, rand) as number[]);
  return rows;
}

// ---------------------------------------------------------------- analysis

type Rows = (number | null)[][];

function meanOf(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

/** Each player's onset relative to the mean of everyone who played that beat (s). */
export function relativeToGroup(rows: Rows): (number | null)[][] {
  return rows.map((row) => {
    const xs = row.filter((x): x is number => x !== null);
    const m = meanOf(xs);
    return row.map((x) => (x === null ? null : x - m));
  });
}

/** Group tempo (BPM) between each beat and the next, from the mean onset of each beat. */
export function groupTempo(rows: Rows): (number | null)[] {
  const centers = rows.map((row) => {
    const xs = row.filter((x): x is number => x !== null);
    return xs.length ? meanOf(xs) : null;
  });
  const out: (number | null)[] = [];
  for (let b = 0; b + 1 < centers.length; b++) {
    const a = centers[b];
    const c = centers[b + 1];
    out.push(a !== null && c !== null && c > a ? 60 / (c - a) : null);
  }
  return out;
}

/** The standard deviation of onsets across players, per beat (s); null if fewer than two played. */
export function spreadPerBeat(rows: Rows): (number | null)[] {
  return rows.map((row) => {
    const xs = row.filter((x): x is number => x !== null);
    if (xs.length < 2) return null;
    const m = meanOf(xs);
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
  });
}

/**
 * Estimate each player's phase-correction gain from a run: regress the
 * player's next interval on their asynchrony to the others' mean
 * (I_n = T - alpha * A_n). Uses true onsets, so latency only shifts the
 * intercept. Rough: ordinary least squares on a few dozen beats, ignoring the
 * slow drift that period correction adds to T. Null with too few beats.
 */
export function estimateGains(rows: Rows, from = 2): ({ alpha: number; n: number } | null)[] {
  const n = rows[0]?.length ?? 0;
  const out: ({ alpha: number; n: number } | null)[] = [];
  for (let i = 0; i < n; i++) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let b = from; b + 1 < rows.length; b++) {
      const e = heardError(rows[b], i, 0, 0);
      const t0 = rows[b][i];
      const t1 = rows[b + 1][i];
      if (e === null || t0 === null || t1 === null) continue;
      xs.push(e);
      ys.push(t1 - t0);
    }
    if (xs.length < 10) {
      out.push(null);
      continue;
    }
    const mx = meanOf(xs);
    const my = meanOf(ys);
    let sxy = 0;
    let sxx = 0;
    xs.forEach((x, k) => {
      sxy += (x - mx) * (ys[k] - my);
      sxx += (x - mx) ** 2;
    });
    out.push(sxx < 1e-10 ? null : { alpha: -sxy / sxx, n: xs.length });
  }
  return out;
}
