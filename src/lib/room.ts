// A microphone in a room: the small acoustic model behind RoomLab.
// Framework-free, so a figure or another widget can reuse it.
//
// What is modeled (and how crudely):
// - A shoebox room (length × width × height) with one average absorption
//   coefficient α for every surface. Sabine's formula gives RT60.
// - Source and microphone at 1.5 m height, the mic on the room's long axis,
//   `distance` meters in front of the source, pointing at it.
// - Direct sound: amplitude 1/r (inverse-square law in energy), delay r/c.
// - Early reflections: image sources up to third order. Each bounce keeps
//   √(1−α) of the amplitude; each arrival is weighted by the mic's polar
//   pattern at its angle of arrival (a figure-8 flips the sign at the back).
// - Late reverb: exponentially decaying noise (60 dB in RT60; the highs die
//   faster), fading in from the first reflection and scaled to the
//   diffuse-field prediction behind the "critical distance": at the critical
//   distance, direct = reverberant.
//   A directional mic hears 1/DF of the diffuse energy (DF = directivity factor).
// - Proximity effect: a pressure-gradient mic's response to a point source at
//   distance r is |A + B(1 + 1/(jkr))| (A = pressure part, B = gradient part),
//   with the mic's own bass roll-off below ~40 Hz.
// Not modeled: diffraction, scattering, frequency-dependent wall absorption,
// room modes (they matter below the Schroeder frequency, reported separately).

export const C = 343; // speed of sound, m/s
export const EAR_H = 1.5;

export type PatternId = 'omni' | 'cardioid' | 'hyper' | 'fig8';
export const PATTERNS: Record<PatternId, { label: string; a: number; b: number; df: number }> = {
  // response(θ) = a + b·cos θ ; DF = directivity factor (diffuse-field rejection)
  omni: { label: 'Omni', a: 1, b: 0, df: 1 },
  cardioid: { label: 'Cardioid', a: 0.5, b: 0.5, df: 3 },
  hyper: { label: 'Hypercardioid', a: 0.25, b: 0.75, df: 4 },
  fig8: { label: 'Figure-8', a: 0, b: 1, df: 3 },
};
export const patternGain = (p: PatternId, cosTheta: number) => PATTERNS[p].a + PATTERNS[p].b * cosTheta;

export type RoomId = 'booth' | 'living' | 'studio' | 'hall' | 'cathedral';
export type Room = { label: string; L: number; W: number; H: number; alpha: number; blurb: string };
export const ROOMS: Record<RoomId, Room> = {
  booth: { label: 'Vocal booth', L: 2.4, W: 1.8, H: 2.4, alpha: 0.7, blurb: 'A small, heavily padded booth: almost no reverb.' },
  living: { label: 'Living room', L: 6, W: 4.5, H: 2.5, alpha: 0.3, blurb: 'Soft furnishings, carpet, a sofa.' },
  studio: { label: 'Studio live room', L: 12, W: 9, H: 4.5, alpha: 0.28, blurb: 'A large studio room, treated but not dead.' },
  hall: { label: 'Concert hall', L: 45, W: 26, H: 18, alpha: 0.32, blurb: 'A large shoebox hall (Boston and Vienna are this shape).' },
  cathedral: { label: 'Stone cathedral', L: 100, W: 30, H: 28, alpha: 0.14, blurb: 'Stone and glass, very little to absorb sound.' },
};

export type RoomState = { room: Room; scale: number; alpha: number; distance: number; pattern: PatternId };

export function dims(s: RoomState) {
  return { L: s.room.L * s.scale, W: s.room.W * s.scale, H: Math.max(2.2, s.room.H * s.scale) };
}

/** Source and mic positions (x along the length, y across, z up). */
export function positions(s: RoomState) {
  const { L, W } = dims(s);
  const sx = Math.max(0.5, L * 0.22);
  const maxD = Math.max(0.05, L - sx - 0.3);
  const d = Math.min(s.distance, maxD);
  // a little off-center, so the side walls aren't symmetric
  const sy = W * 0.45;
  return { src: [sx, sy, EAR_H] as const, mic: [sx + d, sy, EAR_H] as const, d, maxD };
}

export function acoustics(s: RoomState) {
  const { L, W, H } = dims(s);
  const V = L * W * H;
  const S = 2 * (L * W + L * H + W * H);
  const alpha = Math.min(0.95, Math.max(0.01, s.alpha));
  const rt60 = (0.161 * V) / (S * alpha); // Sabine
  const df = PATTERNS[s.pattern].df;
  const rcOmni = 0.057 * Math.sqrt(V / rt60); // critical distance, omni source and mic
  const rc = rcOmni * Math.sqrt(df);
  const { d } = positions(s);
  const drr = 20 * Math.log10(rc / d); // direct-to-reverberant ratio, dB
  const schroeder = 2000 * Math.sqrt(rt60 / V);
  return { L, W, H, V, S, alpha, rt60, rc, rcOmni, drr, d, schroeder, df };
}

export type Arrival = { t: number; amp: number; order: number };

/** Direct sound and image-source reflections up to `maxOrder`, as heard by the mic. */
export function arrivals(s: RoomState, maxOrder = 3): Arrival[] {
  const { L, W, H } = dims(s);
  const { src, mic } = positions(s);
  const beta = Math.sqrt(1 - Math.min(0.95, Math.max(0.01, s.alpha)));
  const out: Arrival[] = [];
  // mic points toward the source: axis = -x
  const axis = [-1, 0, 0];
  const dimsArr = [L, W, H];
  const range = (n: number) => Array.from({ length: 2 * n + 1 }, (_, i) => i - n);
  for (const nx of range(maxOrder))
    for (const ny of range(maxOrder))
      for (const nz of range(maxOrder)) {
        // each axis: image index n, and for each, two images (p = 0 or 1)
        for (let px = 0; px < 2; px++)
          for (let py = 0; py < 2; py++)
            for (let pz = 0; pz < 2; pz++) {
              const n = [nx, ny, nz];
              const p = [px, py, pz];
              let order = 0;
              const img = [0, 0, 0];
              for (let k = 0; k < 3; k++) {
                // image coordinate: (1 - 2p)·s + 2nL ; bounces |n - p| + |n|
                img[k] = (1 - 2 * p[k]) * src[k] + 2 * n[k] * dimsArr[k];
                order += Math.abs(n[k] - p[k]) + Math.abs(n[k]);
              }
              if (order > maxOrder) continue;
              const v = [img[0] - mic[0], img[1] - mic[1], img[2] - mic[2]];
              const dist = Math.hypot(v[0], v[1], v[2]);
              if (dist < 1e-6) continue;
              const cos = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / dist;
              const amp = (Math.pow(beta, order) / dist) * patternGain(s.pattern, cos);
              out.push({ t: dist / C, amp, order });
            }
      }
  return out.sort((a, b) => a.t - b.t);
}

/** Proximity effect: on-axis response magnitude (re 1) at frequency f, distance r. */
export function proximityGain(p: PatternId, r: number, f: number, rolloff = 40): number {
  const { a, b } = PATTERNS[p];
  // gradient part: B(1 + 1/(jkr)) with the 1/(jω) integrator tamed below `rolloff` Hz
  const w = 2 * Math.PI * f;
  const w0 = C / r;
  const e = 2 * Math.PI * rolloff;
  // b·w0/(jw + e) = b·w0·(e - jw)/(e² + w²)
  const re = a + b + (b * w0 * e) / (e * e + w * w);
  const im = -(b * w0 * w) / (e * e + w * w);
  return Math.hypot(re, im);
}
export const proximityDb = (p: PatternId, r: number, f = 100) => 20 * Math.log10(proximityGain(p, r, f));

/** Deterministic pseudo-random numbers, so the IR (and its picture) is stable. */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * The mic's impulse response WITHOUT the direct sound (that path is handled
 * separately so the proximity filter can act on it alone). Amplitudes are
 * relative to the direct sound at 1 m from an omni mic. Starts at t = 0
 * (the moment the source emits).
 */
export function reflectionsIR(s: RoomState, sampleRate: number): { data: Float32Array; firstReflection: number; tailEnergy: number; earlyEnergy: number } {
  const ac = acoustics(s);
  const arr = arrivals(s, 3);
  const direct = arr[0];
  const refl = arr.slice(1);
  const length = Math.min(12, ac.rt60 * 1.15 + direct.t + 0.05);
  const n = Math.max(1, Math.floor(length * sampleRate));
  const data = new Float32Array(n);
  let earlyEnergy = 0;
  for (const a of refl) {
    const i = Math.round(a.t * sampleRate);
    if (i < n) {
      data[i] += a.amp;
      earlyEnergy += a.amp * a.amp;
    }
  }
  const t1 = refl.length ? refl[0].t : direct.t + 0.005;
  // The tail carries the diffuse-field energy (equal to the direct sound at
  // the critical distance), relative to the direct sound at 1 m. The discrete
  // early reflections (floor bounce, nearby walls) come on top of it: the
  // diffuse-field theory describes the late, well-mixed sound and
  // underestimates strong early reflections.
  const tailTarget = 1 / (ac.rc * ac.rc);
  // build the tail: two bands with different decay rates
  const rand = rng(12345);
  const tail = new Float32Array(n);
  const mixing = Math.max(0.01, Math.min(0.12, Math.sqrt(ac.V) / 1000)); // ~√V ms
  const rtHigh = ac.rt60 * 0.55;
  const lpA = Math.exp((-2 * Math.PI * 1500) / sampleRate);
  let lp = 0;
  let energy = 0;
  const i1 = Math.floor(t1 * sampleRate);
  for (let i = i1; i < n; i++) {
    const t = i / sampleRate - t1;
    const x = rand();
    lp = lp * lpA + x * (1 - lpA);
    const hi = x - lp;
    const ramp = Math.min(1, t / mixing);
    const v = ramp * (lp * 3 * Math.exp((-6.91 * t) / ac.rt60) + hi * Math.exp((-6.91 * t) / rtHigh) * 0.4);
    tail[i] = v;
    energy += v * v;
  }
  const g = energy > 0 ? Math.sqrt(tailTarget / energy) : 0;
  for (let i = i1; i < n; i++) data[i] += tail[i] * g;
  return { data, firstReflection: t1, tailEnergy: tailTarget, earlyEnergy };
}

/**
 * Energy echogram: energy per time bin, in dB re the direct sound at 1 m,
 * computed from the actual IR plus the direct arrival.
 */
export function echogram(ir: Float32Array, sampleRate: number, direct: { t: number; amp: number }, tMax: number, bins: number) {
  const out = new Float64Array(bins);
  const per = tMax / bins;
  const lim = Math.min(ir.length, Math.floor(tMax * sampleRate));
  for (let i = 0; i < lim; i++) {
    const b = Math.floor(i / sampleRate / per);
    if (b < bins) out[b] += ir[i] * ir[i];
  }
  const db = Array.from(out, (e) => (e > 0 ? 10 * Math.log10(e) : -200));
  const bd = Math.floor(direct.t / per);
  if (bd < bins) db[bd] = 10 * Math.log10(Math.pow(10, db[bd] / 10) + direct.amp * direct.amp);
  return { db, per };
}

/** Two copies of a sound, the second `extra` meters further away: magnitude response in dB. */
export function combResponse(f: number, delay: number, g: number, invert = false): number {
  const s = invert ? -1 : 1;
  const ph = 2 * Math.PI * f * delay;
  const re = 1 + s * g * Math.cos(ph);
  const im = -s * g * Math.sin(ph);
  return 20 * Math.log10(Math.max(1e-6, Math.hypot(re, im)));
}
