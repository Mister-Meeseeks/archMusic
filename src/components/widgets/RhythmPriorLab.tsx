// Rhythm prior lab (v6-05): iterated reproduction of three-interval rhythms,
// after Jacoby & McDermott (2017) and Jacoby et al. (2024).
//
// "You" mode: the lab loops a random rhythm (three clicks in a 2-second
// cycle); you tap along; your tapped intervals become the next stimulus; five
// passes. The path is drawn in the rhythm triangle, where each point is one
// three-interval rhythm and the crosses are integer-ratio rhythms.
//
// "Simulated group" mode: hundreds of chains run through a Bayesian listener
// whose prior has peaks at the categories of the chosen preset
// (src/lib/rhythmprior.ts). The dots show where the chains are after the
// chosen number of passes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startRun, type Run } from '../../lib/sequence';
import {
  CATEGORIES,
  PRIORS,
  TOTAL,
  familyLabel,
  familyShares,
  fmtMs,
  fmtRatio,
  nearest,
  randomRhythm,
  reproductionFromTaps,
  rng,
  runChain,
  runChains,
  NEAR,
  type Rhythm,
} from '../../lib/rhythmprior';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

const PASSES = 5; // reproductions per trial, as in the experiments
const CYCLES = 7; // cycles of the rhythm per pass
const SKIP = 2; // cycles ignored at the start of each pass
const CHAINS = 300;

type Mode = 'you' | 'sim';

function click(run: Run, t: number) {
  const { ctx } = run;
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(1250, t);
  o.frequency.exponentialRampToValueAtTime(1080, t + 0.05);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  o.connect(g).connect(run.bus);
  o.start(t);
  o.stop(t + 0.09);
}

/** Input-event timestamp (performance clock, ms) → audio-clock time (s). */
function eventToAudioTime(ctx: AudioContext, evTs: number): number {
  const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ts && ts.performanceTime && ts.contextTime !== undefined && ts.performanceTime > 0) {
    return ts.contextTime + (evTs - ts.performanceTime) / 1000;
  }
  const lat = (ctx as any).outputLatency ?? ctx.baseLatency ?? 0;
  return ctx.currentTime - lat - (performance.now() - evTs) / 1000;
}

/** Click times (s from t0) for `cycles` repetitions of a rhythm, plus the closing downbeat. */
function onsetTimes(r: Rhythm, cycles: number): number[] {
  const out: number[] = [];
  let t = 0;
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < 3; k++) {
      out.push(t);
      t += r[k] / 1000;
    }
  }
  out.push(t);
  return out;
}

export default function RhythmPriorLab(props: { mode?: Mode; prior?: string; title?: string }) {
  const [mode, setMode] = useState<Mode>(props.mode ?? 'you');
  const [priorId, setPriorId] = useState(props.prior ?? 'boston');
  const prior = PRIORS.find((p) => p.id === priorId) ?? PRIORS[0];

  // ---- you mode ----
  const [path, setPath] = useState<Rhythm[]>([]);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'done' | 'failed'>('idle');
  const [cycle, setCycle] = useState(0);
  const [nTaps, setNTaps] = useState(0);
  const [compare, setCompare] = useState(true);
  const [trialSeed, setTrialSeed] = useState(1);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);
  const taps = useRef<number[]>([]);
  const onsets = useRef<number[]>([]);
  const pathRef = useRef<Rhythm[]>([]);
  const root = useRef<HTMLDivElement>(null);

  // ---- sim mode ----
  const [iters, setIters] = useState(PASSES);
  const [simSeed, setSimSeed] = useState(3);
  const [simPlaying, setSimPlaying] = useState(false);
  const chains = useMemo(() => runChains(prior, CHAINS, 8, simSeed * 104729 + 17), [prior, simSeed]);
  const simPoints = useMemo(() => chains.map((c) => c[iters]), [chains, iters]);
  const shares = useMemo(() => familyShares(simPoints), [simPoints]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setSimPlaying(false);
    setPhase((p) => (p === 'playing' ? 'idle' : p));
  }, []);
  useAudioOwner(phase === 'playing' || simPlaying, stop);
  useEffect(() => stop, [mode, stop]);

  /** Play one pass of rhythm r; when it ends, turn the taps into the next rhythm. */
  const playPass = (r: Rhythm) => {
    const rr = startRun(0.5);
    run.current = rr;
    const times = onsetTimes(r, CYCLES);
    times.forEach((t) => click(rr, rr.t0 + t));
    onsets.current = times.map((t) => rr.t0 + t);
    taps.current = [];
    setNTaps(0);
    setCycle(0);
    setPhase('playing');
    const lead = (rr.t0 - rr.ctx.currentTime) * 1000;
    for (let c = 1; c <= CYCLES; c++) timers.current.push(window.setTimeout(() => setCycle(c), lead + times[(c - 1) * 3] * 1000));
    timers.current.push(
      window.setTimeout(() => {
        rr.stop(0.05);
        run.current = null;
        const rep = reproductionFromTaps(onsets.current, taps.current, SKIP);
        if (!rep) {
          setPhase('failed');
          return;
        }
        const next = [...pathRef.current, rep.rhythm];
        pathRef.current = next;
        setPath(next);
        if (next.length > PASSES) {
          setPhase('done');
          return;
        }
        timers.current.push(window.setTimeout(() => playPass(rep.rhythm), 900));
      }, lead + times[times.length - 1] * 1000 + 450),
    );
  };

  const startTrial = (fresh: boolean) => {
    if (phase === 'playing') {
      stop();
      return;
    }
    clearTimers();
    let p = pathRef.current;
    if (fresh || p.length === 0 || phase === 'done') {
      const seedNo = trialSeed + 1;
      setTrialSeed(seedNo);
      p = [randomRhythm(rng(Date.now() % 1e9))];
    }
    pathRef.current = p;
    setPath(p);
    playPass(p[p.length - 1]);
  };

  const tapAt = useCallback((evTs: number) => {
    const r = run.current;
    if (!r) return;
    taps.current.push(eventToAudioTime(r.ctx, evTs));
    setNTaps(taps.current.length);
  }, []);

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.repeat || !(e.key === ' ' || e.key === 't' || e.key === 'T')) return;
      if (!root.current?.matches(':hover, :focus-within')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!run.current || mode !== 'you') return;
      e.preventDefault();
      tapAt(e.timeStamp);
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [tapAt, mode]);

  const modelPath = useMemo(
    () => (path.length ? runChain(path[0], prior, PASSES, trialSeed * 7919 + 5) : []),
    [path.length ? path[0] : null, prior, trialSeed],
  );

  /** Sim mode: play one chain's rhythm at the current pass, four cycles. */
  const playExample = () => {
    if (simPlaying) {
      stop();
      return;
    }
    const pick = simPoints[Math.floor(Math.random() * simPoints.length)];
    const rr = startRun(0.1);
    run.current = rr;
    const times = onsetTimes(pick, 4);
    times.slice(0, -1).forEach((t) => click(rr, rr.t0 + t));
    setExample(pick);
    setSimPlaying(true);
    timers.current.push(window.setTimeout(() => stop(), (times[times.length - 1] + 0.4) * 1000));
  };
  const [example, setExample] = useState<Rhythm | null>(null);

  const last = path.length ? path[path.length - 1] : null;
  const near = last ? nearest(last) : null;
  const status =
    phase === 'playing'
      ? `pass ${path.length} of ${PASSES} · cycle ${cycle} of ${CYCLES} · ${nTaps} taps`
      : phase === 'done'
        ? 'trial finished'
        : phase === 'failed'
          ? 'too few matched taps: tap every click, then press Continue'
          : 'ready';

  return (
    <div ref={root}>
      <Widget
        kicker="Lab"
        title={props.title ?? 'Tap it back'}
        caption={
          <>
            Each point in the triangle is one rhythm: three clicks repeating every {TOTAL / 1000} seconds, with the three gaps
            between them adding up to the cycle. The closer a point is to a corner, the longer that gap; the centre is three
            equal gaps (1:1:1). Crosses mark integer-ratio rhythms; the ones in colour are the categories in the chosen prior.{' '}
            <strong>You:</strong> tap along with a random rhythm (the <strong>Tap</strong> button, or the space bar while the
            pointer is over the lab). The first {SKIP} cycles of each pass aren't counted; your average tapped gaps become the
            next rhythm, {PASSES} times. A constant delay in your taps or your device cancels out, because only the gaps
            between taps count. The dashed path is a simulated listener with the chosen prior, starting from the same rhythm.{' '}
            <strong>Simulated group:</strong> {CHAINS} chains from random rhythms, each passed through a Bayesian listener (a
            prior with peaks at the coloured categories, noise in hearing and in tapping). The peak positions follow Jacoby
            and colleagues; the presets' weights are illustrative, not fitted to their data.
          </>
        }
      >
        <div className="w-controls">
          <Segmented
            label="Listener"
            value={mode}
            options={[
              { value: 'you', label: 'You' },
              { value: 'sim', label: 'Simulated group' },
            ]}
            onChange={setMode}
          />
        </div>
        <div className="w-controls">
          <Segmented label="Prior" value={priorId} options={PRIORS.map((p) => ({ value: p.id, label: p.label }))} onChange={setPriorId} />
        </div>
        <p className="rp-blurb">{prior.blurb}</p>

        {mode === 'you' ? (
          <>
            <div className="w-controls">
              <PlayButton
                playing={phase === 'playing'}
                onClick={() => startTrial(phase !== 'failed')}
                label={phase === 'playing' ? 'Stop' : phase === 'failed' ? 'Continue' : path.length ? 'New rhythm' : 'Start'}
              />
              <button
                type="button"
                className="w-play w-tap sync-tap"
                onPointerDown={(e) => {
                  e.preventDefault();
                  tapAt(e.timeStamp);
                }}
                disabled={phase !== 'playing'}
              >
                Tap
              </button>
              <span className="w-tick-text">{status}</span>
            </div>
            <div className="w-controls">
              <button type="button" className={'w-chip' + (compare ? ' is-on' : '')} aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
                {compare ? 'Hide' : 'Show'} the simulated listener (same start)
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="w-controls">
              <Slider label="Passes" value={iters} min={0} max={8} step={1} onChange={setIters} display={iters === 0 ? 'the random seeds' : `after ${iters}`} />
            </div>
            <div className="w-controls">
              <PlayButton playing={simPlaying} onClick={playExample} label={simPlaying ? 'Stop' : 'Play one of these rhythms'} />
              <button type="button" className="w-chip" onClick={() => setSimSeed((s) => s + 1)}>
                New seeds
              </button>
            </div>
          </>
        )}

        <Triangle
          prior={prior.weights}
          you={mode === 'you' ? path : []}
          model={mode === 'you' && compare && path.length > 1 ? modelPath.slice(0, path.length) : []}
          dots={mode === 'sim' ? simPoints : []}
          mark={mode === 'sim' && simPlaying ? example : null}
        />

        {mode === 'you' ? (
          <div className="w-readouts">
            <Readout label="Start">{path.length ? `${fmtMs(path[0])} (${fmtRatio(path[0])})` : '—'}</Readout>
            <Readout label={path.length > 1 ? `After pass ${path.length - 1}` : 'Latest'}>
              {path.length > 1 && last ? `${fmtMs(last)} (${fmtRatio(last)})` : '—'}
            </Readout>
            <Readout label="Nearest integer ratio">
              {path.length > 1 && near ? `${near.cat.label}, ${Math.round(near.d)} ms away` : '—'}
            </Readout>
            {compare && path.length > 1 && (
              <Readout label="Simulated listener">
                {(() => {
                  const m = modelPath[Math.min(path.length - 1, modelPath.length - 1)];
                  const n = nearest(m);
                  return `${fmtRatio(m)}, nearest ${n.cat.label}`;
                })()}
              </Readout>
            )}
          </div>
        ) : (
          <div className="w-readouts">
            {shares
              .filter((s) => s.family !== 'none')
              .slice(0, 4)
              .map((s) => (
                <Readout key={s.family} label={`Near ${familyLabel(s.family)}`}>
                  {Math.round(s.share * 100)}%
                </Readout>
              ))}
            <Readout label={`Not within ${NEAR} ms of any`}>{Math.round((shares.find((s) => s.family === 'none')?.share ?? 0) * 100)}%</Readout>
            {example && simPlaying && <Readout label="Playing">{fmtRatio(example)}</Readout>}
          </div>
        )}
      </Widget>
    </div>
  );
}

// ---------- the rhythm triangle ----------

const W = 520;
const H = 470;
const V1 = [44, 420]; // first gap long
const V2 = [476, 420]; // second gap long
const V3 = [260, 46]; // third gap long

function xy(r: Rhythm): [number, number] {
  const a = r[0] / TOTAL;
  const b = r[1] / TOTAL;
  const c = r[2] / TOTAL;
  return [r2(a * V1[0] + b * V2[0] + c * V3[0]), r2(a * V1[1] + b * V2[1] + c * V3[1])];
}

function Triangle({
  prior,
  you,
  model,
  dots,
  mark,
}: {
  prior: Partial<Record<string, number>>;
  you: Rhythm[];
  model: Rhythm[];
  dots: Rhythm[];
  mark: Rhythm | null;
}) {
  const line = (p: Rhythm[]) => p.map((r, i) => `${i ? 'L' : 'M'}${xy(r).join(',')}`).join(' ');
  const centre: [number, number] = [r2((V1[0] + V2[0] + V3[0]) / 3), r2((V1[1] + V2[1] + V3[1]) / 3)];
  // labels go outward from the centre
  const labelAt = (r: Rhythm): [number, number] => {
    const [x, y] = xy(r);
    const dx = x - centre[0];
    const dy = y - centre[1];
    const d = Math.hypot(dx, dy) || 1;
    return [r2(x + (dx / d) * 15), r2(y + (dy / d) * 15 + 4)];
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot rp-tri" role="img" aria-label="Rhythm triangle: each point is a three-interval rhythm">
      <polygon points={[V1, V2, V3].map((v) => v.join(',')).join(' ')} className="rp-frame" />
      <text x={V1[0]} y={V1[1] + 22} textAnchor="start" className="w-tick">
        1st gap long
      </text>
      <text x={V2[0]} y={V2[1] + 22} textAnchor="end" className="w-tick">
        2nd gap long
      </text>
      <text x={V3[0]} y={V3[1] - 12} textAnchor="middle" className="w-tick">
        3rd gap long
      </text>

      {dots.map((r, i) => {
        const [x, y] = xy(r);
        return <circle key={i} cx={x} cy={y} r={2.6} className="rp-dot" />;
      })}

      {CATEGORIES.map((c) => {
        const [x, y] = xy(c.at);
        const on = (prior[c.family] ?? 0) > 0;
        const [lx, ly] = labelAt(c.at);
        return (
          <g key={c.label} className={'rp-cat' + (on ? ' is-on' : '')}>
            <path d={`M${x - 5},${y} L${x + 5},${y} M${x},${y - 5} L${x},${y + 5}`} />
            {on && (
              <text x={lx} y={ly} textAnchor="middle" className="rp-cat-label">
                {c.label}
              </text>
            )}
          </g>
        );
      })}

      {model.length > 1 && <path d={line(model)} className="rp-model" />}
      {model.map((r, i) => {
        const [x, y] = xy(r);
        return <circle key={'m' + i} cx={x} cy={y} r={3} className="rp-model-dot" />;
      })}

      {you.length > 1 && <path d={line(you)} className="rp-you" />}
      {you.map((r, i) => {
        const [x, y] = xy(r);
        return (
          <g key={'y' + i}>
            <circle cx={x} cy={y} r={i === you.length - 1 ? 7 : 5} className={'rp-you-dot' + (i === 0 ? ' is-seed' : '')} />
            <text x={x + 9} y={y - 7} className="rp-step">
              {i === 0 ? 'start' : i}
            </text>
          </g>
        );
      })}

      {mark && (() => {
        const [x, y] = xy(mark);
        return <circle cx={x} cy={y} r={8} className="rp-mark" />;
      })()}
    </svg>
  );
}
