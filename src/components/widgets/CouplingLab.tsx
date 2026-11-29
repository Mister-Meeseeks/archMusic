// Metronomes on a shared board: the Kuramoto model of coupled oscillators.
//
// Each metronome is a phase oscillator with its own natural tempo (spread
// evenly around 120 ticks per minute). Coupling pulls each one toward the
// group's average phase, in proportion to how in step the group already is
// (the mean-field form of the Kuramoto model; src/lib/sync.ts). The
// simulation runs on the audio clock a little ahead of time, so each tick is
// scheduled exactly when its metronome reaches the end of its swing; the
// drawing shows the state at the moment you hear it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { startRun, type Run } from '../../lib/sequence';
import { criticalK, makeOscillators, order, setFrequencies, step, type Oscillators } from '../../lib/sync';
import { PlayButton, Readout, Slider, Widget, r2, useAudioOwner } from './ui';

const F0 = 1; // one full swing cycle per second = two ticks per second = 120 per minute
const DT = 0.004;
const AHEAD = 0.12;
const K_MAX = 2;
const HISTORY = 20; // seconds of r shown

type Snap = { t: number; theta: number[]; r: number; psi: number };

function tick(run: Run, t: number, f: number, level: number) {
  const { ctx } = run;
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.85, t + 0.04);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(run.bus);
  o.start(t);
  o.stop(t + 0.07);
}

/** Deterministic, well-scattered starting phases (golden angle), so server and client render the same picture. */
const scattered = (n: number) => Array.from({ length: n }, (_, i) => (i * 2.39996 + 0.7) % (2 * Math.PI));

const pitch = (i: number, n: number) => 820 * Math.pow(2, (n === 1 ? 0 : i / (n - 1)) * 1.1);

function initialSnap(o: Oscillators): Snap {
  const { r, psi } = order(o.theta);
  return { t: 0, theta: Array.from(o.theta), r, psi };
}

export default function CouplingLab(props: { title?: string; count?: number; spread?: number; coupling?: number }) {
  const [n, setN] = useState(props.count ?? 5);
  const [spread, setSpread] = useState(props.spread ?? 3); // percent
  const [kFrac, setKFrac] = useState(props.coupling ?? 0); // 0..1 of K_MAX
  const [playing, setPlaying] = useState(false);
  const osc = useRef<Oscillators>(makeOscillators(n, F0, spread / 100, scattered(n)));
  const [snap, setSnap] = useState<Snap>(() => initialSnap(osc.current));
  const [hist, setHist] = useState<{ t: number; r: number }[]>([]);

  const live = useRef({ K: kFrac * K_MAX, n });
  live.current = { K: kFrac * K_MAX, n };
  const run = useRef<Run | null>(null);
  const timer = useRef(0);
  const raf = useRef(0);
  const simT = useRef(0);
  const snaps = useRef<Snap[]>([]);
  const histRef = useRef<{ t: number; r: number }[]>([]);
  const startT = useRef(0);

  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    window.clearInterval(timer.current);
    cancelAnimationFrame(raf.current);
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);

  // rebuild when the number of metronomes changes
  useEffect(() => {
    osc.current = makeOscillators(n, F0, spread / 100, scattered(n));
    snaps.current = [];
    histRef.current = [];
    setHist([]);
    setSnap(initialSnap(osc.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  useEffect(() => setFrequencies(osc.current, F0, spread / 100), [spread]);

  const scatter = () => {
    const o = osc.current;
    for (let i = 0; i < o.theta.length; i++) o.theta[i] = Math.random() * 2 * Math.PI;
    if (!run.current) setSnap(initialSnap(o));
  };

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.1);
    run.current = r;
    simT.current = r.t0;
    startT.current = r.t0;
    snaps.current = [];
    histRef.current = [];
    setHist([]);
    const advance = () => {
      if (!run.current) return;
      const o = osc.current;
      const N = o.theta.length;
      const level = 0.45 / Math.sqrt(N);
      let lastHist = histRef.current.length ? histRef.current[histRef.current.length - 1].t : -1;
      while (simT.current < r.ctx.currentTime + AHEAD) {
        const t = simT.current;
        step(o, live.current.K, DT, (i, frac) => tick(r, t + frac * DT, pitch(i, N), level));
        simT.current = t + DT;
        const { r: rr, psi } = order(o.theta);
        snaps.current.push({ t: simT.current, theta: Array.from(o.theta), r: rr, psi });
        if (simT.current - lastHist >= 0.05) {
          histRef.current.push({ t: simT.current, r: rr });
          lastHist = simT.current;
        }
      }
      if (snaps.current.length > 200) snaps.current.splice(0, snaps.current.length - 200);
      const cutoff = simT.current - HISTORY - 1;
      while (histRef.current.length && histRef.current[0].t < cutoff) histRef.current.shift();
    };
    advance();
    timer.current = window.setInterval(advance, 30);
    const frame = () => {
      if (!run.current) return;
      const lat = (r.ctx as any).outputLatency ?? 0;
      const now = r.ctx.currentTime - (Number.isFinite(lat) ? lat : 0);
      let s: Snap | null = null;
      for (const x of snaps.current) {
        if (x.t <= now) s = x;
        else break;
      }
      if (s) setSnap(s);
      setHist(histRef.current.filter((h) => h.t <= now));
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    setPlaying(true);
  };

  const Kc = criticalK(F0, spread / 100);
  const K = kFrac * K_MAX;
  const now = snap.t;

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Metronomes on a shared board'}
      caption={
        <>
          A simulation, not a recording: each metronome is a phase oscillator with its own natural tempo, spread evenly
          within ±<strong>Spread</strong> of 120 ticks per minute, and each ticks (at its own pitch) at the ends of its swing.
          <strong> Coupling</strong> stands in for the board: every metronome is nudged toward the group's average phase, and
          the nudge is stronger the more in step the group already is (the Kuramoto model). The circle shows each
          metronome's place in its cycle; the arrow's length is the synchrony <em>r</em> (0 = scattered, 1 = perfectly
          together), traced on the right over the last {HISTORY} seconds. The threshold readout is the model's large-group
          estimate; with a handful of metronomes it's only a rough guide.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <button type="button" className="w-play small" onClick={scatter}>
          Scatter them
        </button>
      </div>
      <CouplingPlot snap={snap} n={n} hist={hist} now={now} />
      <div className="w-readouts">
        <Readout label="Synchrony r">{snap.r.toFixed(2)}</Readout>
        <Readout label="Coupling vs threshold">
          {spread === 0 ? 'no spread: any coupling locks them' : `${(K / Kc).toFixed(1)}× the threshold (≈ ${Kc.toFixed(2)})`}
        </Readout>
      </div>
      <div className="w-controls">
        <Slider label="Coupling" min={0} max={1} step={0.01} value={kFrac} onChange={setKFrac} display={K.toFixed(2)} />
        <Slider label="Spread" min={0} max={10} step={0.5} value={spread} onChange={setSpread} display={`±${spread}%`} />
        <Slider label="Metronomes" min={2} max={8} step={1} value={n} onChange={setN} display={n} />
      </div>
    </Widget>
  );
}

function CouplingPlot(props: { snap: Snap; n: number; hist: { t: number; r: number }[]; now: number }) {
  const { snap, n } = props;
  const W = 680;
  const H = 330;
  const boardY = 150;
  const swing = 0.42; // radians at the end of the swing
  const L = 100;
  const gap = (W - 80) / n;
  // phase circle
  const cx = 120;
  const cy = 248;
  const R = 62;
  // r trace
  const TX0 = 230;
  const TX1 = W - 16;
  const TY0 = 196;
  const TY1 = 300;
  const tx = (t: number) => r2(TX1 - ((props.now - t) / HISTORY) * (TX1 - TX0));
  const ty = (r: number) => r2(TY1 - r * (TY1 - TY0));
  const theta = snap.theta.length === n ? snap.theta : Array.from({ length: n }, () => 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Metronomes swinging on a board, their phases on a circle, and synchrony over time">
      {/* board */}
      <rect x={24} y={boardY} width={W - 48} height={12} rx={3} className="coupling-board" />
      {theta.map((th, i) => {
        const bx = r2(40 + gap * (i + 0.5));
        const a = swing * Math.sin(th);
        const tipX = r2(bx + L * Math.sin(a));
        const tipY = r2(boardY - 8 - L * Math.cos(a));
        const wx = r2(bx + L * 0.62 * Math.sin(a));
        const wy = r2(boardY - 8 - L * 0.62 * Math.cos(a));
        return (
          <g key={i}>
            <path d={`M${bx - 20},${boardY} L${bx - 9},${boardY - 118} L${bx + 9},${boardY - 118} L${bx + 20},${boardY} z`} className="coupling-body" />
            <line x1={bx} y1={boardY - 8} x2={tipX} y2={tipY} className="coupling-arm" />
            <rect x={wx - 6} y={wy - 4} width={12} height={8} rx={2} className={`coupling-weight m${i % 8}`} />
          </g>
        );
      })}
      {/* phase circle */}
      <circle cx={cx} cy={cy} r={R} className="stroke-grid" fill="none" />
      <text x={cx} y={cy - R - 6} textAnchor="middle" className="w-tick">
        phase in the cycle
      </text>
      {theta.map((th, i) => (
        <circle key={i} cx={r2(cx + R * Math.cos(th))} cy={r2(cy - R * Math.sin(th))} r={6} className={`coupling-dot m${i % 8}`} />
      ))}
      <line
        x1={cx}
        y1={cy}
        x2={r2(cx + R * snap.r * Math.cos(snap.psi))}
        y2={r2(cy - R * snap.r * Math.sin(snap.psi))}
        className="stroke-ink thick"
      />
      <circle cx={cx} cy={cy} r={3} className="fill-ink" />
      {/* r trace */}
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line x1={TX0} x2={TX1} y1={ty(v)} y2={ty(v)} className="stroke-grid" />
          <text x={TX0 - 6} y={ty(v) + 4} textAnchor="end" className="w-tick">
            {v}
          </text>
        </g>
      ))}
      <text x={TX0} y={TY0 - 10} className="w-tick">
        synchrony r, last {HISTORY} s
      </text>
      {props.hist.length > 1 && (
        <path
          d={props.hist
            .filter((h) => props.now - h.t <= HISTORY)
            .map((h, i) => `${i ? 'L' : 'M'}${tx(h.t)},${ty(h.r)}`)
            .join(' ')}
          className="stroke-a"
        />
      )}
      <text x={TX1} y={TY1 + 16} textAnchor="end" className="w-tick">
        now
      </text>
    </svg>
  );
}
