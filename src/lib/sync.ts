// Sensorimotor synchronization (tapping with a metronome) and coupled
// oscillators. Framework-free: the SyncLab and CouplingLab widgets use this.
//
// Tapping model: linear phase correction (Vorberg & Wing 1996; Repp 2005),
// with optional period correction (Mates 1994; Repp & Keller 2004).
//   asynchrony  A_n = t_n - s_n   (tap time minus click time; negative = early)
//   tap interval     I_n = T_n - alpha * A_n
//   timekeeper       T_{n+1} = T_n - beta * A_n
// so A_{n+1} = (1 - alpha) A_n + T_n - S_n, where S_n = s_{n+1} - s_n.
// The model says nothing about *why* taps are early on average (negative
// mean asynchrony); the lab adds the measured mean as an offset.
//
// Coupled oscillators: the Kuramoto model,
//   dtheta_i/dt = omega_i + (K/N) * sum_j sin(theta_j - theta_i).

// ---------------------------------------------------------------- tapping

export type Condition = 'steady' | 'shift' | 'step' | 'continue';

export const CONDITIONS: { id: Condition; label: string; blurb: string }[] = [
  { id: 'steady', label: 'Steady', blurb: 'A steady click. Watch where your taps land relative to it.' },
  {
    id: 'shift',
    label: 'Phase shift',
    blurb: 'Somewhere in the middle, one gap between clicks is longer or shorter than the rest; then the click carries on at the same tempo.',
  },
  {
    id: 'step',
    label: 'Tempo change',
    blurb: 'Somewhere in the middle, the tempo changes and stays changed.',
  },
  {
    id: 'continue',
    label: 'Clicks stop',
    blurb: 'The click stops partway through. Keep tapping at the same tempo; the lab measures you against where the clicks would have been.',
  },
];

export type TrialPlan = {
  /** Audio-clock offsets (s) of every click from the trial start, including silent "virtual" clicks. */
  times: number[];
  /** Which clicks are actually sounded. */
  audible: boolean[];
  /** Index of the first click after the perturbation (or -1). */
  at: number;
  /** Description of what changed, for the readout. */
  change: string;
};

export const TRIAL_CLICKS = 36;

/**
 * The click times for one trial. `size` is the shift in ms (phase shift),
 * the tempo change in percent (tempo change), and unused otherwise.
 * `at` is the index of the first click whose timing differs.
 */
export function planTrial(cond: Condition, ioiMs: number, size: number, at: number): TrialPlan {
  const C = ioiMs / 1000;
  const times: number[] = [];
  const audible: boolean[] = [];
  let t = 0;
  for (let i = 0; i < TRIAL_CLICKS; i++) {
    times.push(t);
    audible.push(cond !== 'continue' || i < at);
    let gap = C;
    if (cond === 'shift' && i === at - 1) gap = C + size / 1000;
    if (cond === 'step' && i >= at - 1) gap = C * (1 + size / 100);
    t += gap;
  }
  let change = '';
  if (cond === 'shift') change = `click ${at + 1} came ${Math.abs(size)} ms ${size > 0 ? 'late' : 'early'}`;
  if (cond === 'step') change = `from click ${at + 1}, ${Math.abs(size)}% ${size > 0 ? 'slower' : 'faster'} (${Math.round(ioiMs * (1 + size / 100))} ms apart)`;
  if (cond === 'continue') change = `clicks stopped after click ${at}`;
  return { times, audible, at: cond === 'steady' ? -1 : at, change };
}

/**
 * Pair taps with clicks: each tap goes to the nearest click, if it is within
 * half the local gap; a click keeps only its first tap. Returns the asynchrony
 * (s) for each click, or null if it got no tap.
 */
export function matchTaps(clicks: number[], taps: number[]): (number | null)[] {
  const out: (number | null)[] = clicks.map(() => null);
  for (const tap of taps) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < clicks.length; i++) {
      const d = Math.abs(tap - clicks[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) continue;
    const gapPrev = best > 0 ? clicks[best] - clicks[best - 1] : Infinity;
    const gapNext = best < clicks.length - 1 ? clicks[best + 1] - clicks[best] : Infinity;
    const half = Math.min(gapPrev, gapNext) / 2;
    if (bestD < half && out[best] === null) out[best] = tap - clicks[best];
  }
  return out;
}

export function mean(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

export function sd(xs: number[]) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/**
 * Estimate the phase-correction gain alpha from a run of taps: regress each
 * tap interval on the asynchrony before it (I_n = T - alpha * A_n). Only
 * pairs where both clicks were tapped and sounded are used. Returns null if
 * there are too few pairs. Steady or phase-shift trials only (a tempo change
 * also changes T, which this simple fit ignores).
 */
export function estimateAlpha(clicks: number[], asyncs: (number | null)[], audible: boolean[]): { alpha: number; n: number } | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < clicks.length; i++) {
    const a0 = asyncs[i];
    const a1 = asyncs[i + 1];
    if (a0 === null || a1 === null || !audible[i] || !audible[i + 1]) continue;
    // The tap interval depends only on the timekeeper and the last asynchrony,
    // not on the click gap, so a phase shift's odd gap needs no special case.
    xs.push(a0);
    ys.push(clicks[i + 1] + a1 - (clicks[i] + a0));
  }
  if (xs.length < 8) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  if (sxx < 1e-9) return null;
  return { alpha: -sxy / sxx, n: xs.length };
}

/**
 * The model tapper's asynchronies for a given click sequence, with no noise:
 * a deterministic picture of how phase and period correction respond to the
 * perturbation. `offset` (s) is the tapper's resting mean asynchrony.
 */
export function modelTapper(clicks: number[], alpha: number, beta: number, offset: number): number[] {
  const out: number[] = [];
  const C0 = clicks.length > 1 ? clicks[1] - clicks[0] : 0.5;
  let A = 0; // asynchrony relative to the resting offset
  let T = C0;
  for (let i = 0; i < clicks.length; i++) {
    out.push(A + offset);
    if (i + 1 >= clicks.length) break;
    const S = clicks[i + 1] - clicks[i];
    const nextA = (1 - alpha) * A + T - S;
    T = T - beta * A;
    A = nextA;
  }
  return out;
}

/** Continuation tapping: in the silent part the model simply keeps its last period (no correction possible). */
export function modelTapperContinue(clicks: number[], audible: boolean[], alpha: number, beta: number, offset: number): number[] {
  const out: number[] = [];
  let A = 0;
  let T = clicks.length > 1 ? clicks[1] - clicks[0] : 0.5;
  for (let i = 0; i < clicks.length; i++) {
    out.push(A + offset);
    if (i + 1 >= clicks.length) break;
    const S = clicks[i + 1] - clicks[i];
    const heard = audible[i];
    const nextA = (heard ? 1 - alpha : 1) * A + T - S;
    if (heard) T = T - beta * A;
    A = nextA;
  }
  return out;
}

// ---------------------------------------------------------------- coupled oscillators

export type Oscillators = {
  theta: Float64Array; // phase, radians
  omega: Float64Array; // natural angular frequency, rad/s
};

/**
 * N oscillators with natural frequencies evenly spread over
 * f0 * (1 ± spread), so runs are reproducible. Phases random unless given.
 */
export function makeOscillators(n: number, f0: number, spread: number, theta?: number[]): Oscillators {
  const o: Oscillators = { theta: new Float64Array(n), omega: new Float64Array(n) };
  for (let i = 0; i < n; i++) o.theta[i] = theta?.[i] ?? Math.random() * 2 * Math.PI;
  setFrequencies(o, f0, spread);
  return o;
}

/**
 * Spread the natural frequencies evenly over f0 * (1 ± spread), in place
 * (keeps phases). Interleaved, so neighbours on the board aren't neighbours
 * in frequency.
 */
export function setFrequencies(o: Oscillators, f0: number, spread: number) {
  const n = o.omega.length;
  for (let i = 0; i < n; i++) {
    const k = i % 2 === 0 ? i / 2 : n - 1 - (i - 1) / 2;
    const uk = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
    o.omega[i] = 2 * Math.PI * f0 * (1 + spread * uk);
  }
}

/** Kuramoto order parameter: r (0 = scattered, 1 = in step) and mean phase psi. */
export function order(theta: ArrayLike<number>): { r: number; psi: number } {
  let x = 0;
  let y = 0;
  const n = theta.length;
  for (let i = 0; i < n; i++) {
    x += Math.cos(theta[i]);
    y += Math.sin(theta[i]);
  }
  x /= n;
  y /= n;
  return { r: Math.hypot(x, y), psi: Math.atan2(y, x) };
}

/**
 * Advance by dt (s) with coupling K (rad/s), using the mean-field form
 * dtheta_i/dt = omega_i + K r sin(psi - theta_i), with midpoint (RK2) steps.
 * Calls onCross(i, fraction) whenever oscillator i passes a tick phase
 * (pi/2 or 3pi/2: the ends of a metronome's swing); fraction is how far
 * through the step the crossing happened.
 */
export function step(o: Oscillators, K: number, dt: number, onCross?: (i: number, frac: number) => void) {
  const n = o.theta.length;
  const deriv = (th: ArrayLike<number>, out: Float64Array) => {
    const { r, psi } = order(th);
    for (let i = 0; i < n; i++) out[i] = o.omega[i] + K * r * Math.sin(psi - th[i]);
  };
  const k1 = new Float64Array(n);
  const mid = new Float64Array(n);
  const k2 = new Float64Array(n);
  deriv(o.theta, k1);
  for (let i = 0; i < n; i++) mid[i] = o.theta[i] + (k1[i] * dt) / 2;
  deriv(mid, k2);
  for (let i = 0; i < n; i++) {
    const before = o.theta[i];
    const after = before + k2[i] * dt;
    if (onCross) {
      // tick phases are pi/2 + m*pi; count crossings of (theta - pi/2)/pi
      const a = Math.floor((before - Math.PI / 2) / Math.PI);
      const b = Math.floor((after - Math.PI / 2) / Math.PI);
      if (b > a) {
        const target = Math.PI / 2 + b * Math.PI;
        onCross(i, (target - before) / (after - before || 1));
      }
    }
    o.theta[i] = after;
  }
  // keep phases bounded without changing crossings (wrap by 2pi multiples)
  for (let i = 0; i < n; i++) if (o.theta[i] > 1000) o.theta[i] -= 2 * Math.PI * 150;
}

/**
 * Critical coupling for the Kuramoto model with natural frequencies spread
 * uniformly over omega0 * (1 ± spread), in the large-N limit: K_c = 2 / (pi g(0)),
 * g(0) = 1 / (2 * delta) → K_c = 4 delta / pi. With only a few oscillators
 * this is a rough guide, not a sharp threshold.
 */
export function criticalK(f0: number, spread: number) {
  const delta = 2 * Math.PI * f0 * spread;
  return (4 * delta) / Math.PI;
}
