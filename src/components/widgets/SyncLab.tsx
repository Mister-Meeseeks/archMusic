// Tapping with a metronome (sensorimotor synchronization).
//
// A trial is 36 identical clicks, scheduled up front on the audio clock. You
// tap along (Tap button, or space bar / T while the pointer is over the lab).
// Each tap is timed from the input event's own timestamp, converted to the
// audio clock with AudioContext.getOutputTimestamp(), which pairs "what the
// speakers are playing now" with a performance.now() time. That corrects for
// the browser's reported output delay. It can't see input delay (keyboard
// scanning, touch screens) or delay the system doesn't report (Bluetooth),
// so a manual correction is offered and the caption says so.
//
// After the trial, the plot overlays a model tapper: linear phase correction
// with optional period correction (see src/lib/sync.ts), started from your own
// average asynchrony.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startRun, type Run } from '../../lib/sequence';
import {
  CONDITIONS,
  TRIAL_CLICKS,
  estimateAlpha,
  matchTaps,
  mean,
  modelTapper,
  modelTapperContinue,
  planTrial,
  sd,
  type Condition,
  type TrialPlan,
} from '../../lib/sync';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

/** A short wooden click. */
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

/**
 * When (on the audio clock) the sound that was coming out of the speakers at
 * event time `evTs` (a performance.now() timestamp) had been scheduled.
 */
export function eventToAudioTime(ctx: AudioContext, evTs: number): number {
  const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ts && ts.performanceTime && ts.contextTime !== undefined && ts.performanceTime > 0) {
    return ts.contextTime + (evTs - ts.performanceTime) / 1000;
  }
  const lat = (ctx as any).outputLatency ?? ctx.baseLatency ?? 0;
  return ctx.currentTime - lat - (performance.now() - evTs) / 1000;
}

const LS_KEY = 'archmusic.synclab.inputDelay';
function loadDelay(): number {
  try {
    const v = Number(window.localStorage.getItem(LS_KEY));
    return Number.isFinite(v) ? Math.max(0, Math.min(120, v)) : 0;
  } catch {
    return 0;
  }
}

export default function SyncLab(props: {
  condition?: Condition;
  /** Which conditions to offer (default all). */
  conditions?: Condition[];
  title?: string;
}) {
  const offered = useMemo(() => (props.conditions ? CONDITIONS.filter((c) => props.conditions!.includes(c.id)) : CONDITIONS), [props.conditions]);
  const [cond, setCond] = useState<Condition>(props.condition ?? offered[0].id);
  const [ioi, setIoi] = useState(500);
  const [shift, setShift] = useState(50);
  const [stepPct, setStepPct] = useState(8);
  const [alpha, setAlpha] = useState(0.5);
  const [beta, setBeta] = useState(0.15);
  const [delay, setDelay] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [plan, setPlan] = useState<TrialPlan | null>(null);
  const [t0, setT0] = useState(0);
  const [taps, setTaps] = useState<number[]>([]); // audio-clock times, before the manual correction
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outLat, setOutLat] = useState<number | null>(null);

  useEffect(() => setDelay(loadDelay()), []);
  const changeDelay = (v: number) => {
    setDelay(v);
    try {
      window.localStorage.setItem(LS_KEY, String(v));
    } catch {}
  };

  const run = useRef<Run | null>(null);
  const timer = useRef(0);
  const raf = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    window.clearTimeout(timer.current);
    cancelAnimationFrame(raf.current);
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);

  const play = () => {
    if (playing) {
      stop();
      setDone(true);
      return;
    }
    const at = 14 + Math.floor(Math.random() * 7); // perturbation at a click between 15 and 21
    const size = cond === 'shift' ? shift * (Math.random() < 0.5 ? -1 : 1) : cond === 'step' ? stepPct * (Math.random() < 0.5 ? -1 : 1) : 0;
    const p = planTrial(cond, ioi, size, at);
    const r = startRun(0.6);
    run.current = r;
    p.times.forEach((t, i) => p.audible[i] && click(r, r.t0 + t));
    setPlan(p);
    setT0(r.t0);
    setTaps([]);
    setDone(false);
    setProgress(0);
    const lat = (r.ctx as any).outputLatency ?? r.ctx.baseLatency;
    setOutLat(Number.isFinite(lat) ? lat : null);
    const end = r.t0 + p.times[p.times.length - 1] + 0.6;
    const frame = () => {
      if (!run.current) return;
      const now = r.ctx.currentTime;
      setProgress(p.times.filter((t) => r.t0 + t <= now).length);
      if (now >= end) {
        stop();
        setDone(true);
        return;
      }
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    setPlaying(true);
  };

  const tapAt = useCallback((evTs: number) => {
    const r = run.current;
    if (!r) return;
    const t = eventToAudioTime(r.ctx, evTs);
    setTaps((prev) => [...prev, t]);
  }, []);

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.repeat || !(e.key === ' ' || e.key === 't' || e.key === 'T')) return;
      if (!root.current?.matches(':hover, :focus-within')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!run.current) return;
      e.preventDefault();
      tapAt(e.timeStamp);
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [tapAt]);

  // ---- analysis ----
  const clicks = useMemo(() => (plan ? plan.times.map((t) => t0 + t) : []), [plan, t0]);
  const asyncs = useMemo(() => matchTaps(clicks, taps.map((t) => t - delay / 1000)), [clicks, taps, delay]);
  const at = plan?.at ?? -1;
  const firstCounted = 4; // ignore the first few clicks while you find the beat
  const before = asyncs.filter((a, i): a is number => a !== null && i >= firstCounted && (at < 0 || i < at));
  const after = asyncs.filter((a, i): a is number => a !== null && at >= 0 && i >= Math.min(TRIAL_CLICKS - 8, at + 8));
  const restMean = before.length >= 4 ? mean(before) : null;
  const restSd = before.length >= 4 ? sd(before) : null;
  const alphaEst = plan && done && (cond === 'steady' || cond === 'shift') ? estimateAlpha(clicks, asyncs, plan.audible) : null;
  const model = useMemo(() => {
    if (!plan) return null;
    const off = restMean ?? -0.03;
    return cond === 'continue' ? modelTapperContinue(plan.times, plan.audible, alpha, beta, off) : modelTapper(plan.times, alpha, cond === 'step' ? beta : 0, off);
  }, [plan, alpha, beta, restMean, cond]);

  // continuation: mean tap interval in the silent part
  let contDrift: number | null = null;
  if (plan && cond === 'continue' && done) {
    const tapsC = taps.map((t) => t - delay / 1000).filter((t) => t > clicks[at] - (ioi / 2000));
    const gaps = tapsC.slice(1).map((t, i) => t - tapsC[i]).filter((g) => g > (ioi / 1000) * 0.5 && g < (ioi / 1000) * 1.5);
    if (gaps.length >= 4) contDrift = mean(gaps) * 1000;
  }

  const fmt = (s: number) => `${Math.abs(Math.round(s * 1000))} ms ${s < 0 ? 'early' : 'late'}`;
  const info = CONDITIONS.find((c) => c.id === cond)!;
  const nTapped = asyncs.filter((a) => a !== null).length;

  return (
    <div ref={root}>
      <Widget
        kicker="Lab"
        title={props.title ?? 'Tapping with a metronome'}
        caption={
          <>
            Each trial is 36 identical clicks. Tap along with <strong>Tap</strong>, or the space bar while the pointer is over the
            lab. Each dot is one tap: how far it landed before (below the line) or after (above) its click. The first four
            clicks aren't counted in the averages. After the trial, the dashed line is a model tapper that corrects a fixed
            fraction (α) of each asynchrony on the next tap (linear phase correction), plus, for a tempo change, a slower
            correction of its own tempo (β). The model has no explanation for tapping early; it simply starts from your average.{' '}
            <em>Timing:</em> taps are timed from the input event and matched to the clicks on the audio clock, corrected for
            the output delay your browser reports. Input delay (keyboards add a few ms; touch screens often 20–50 ms or more)
            and Bluetooth headphones aren't measured, so they make you look later than you are. Use wired headphones or
            speakers and a keyboard if you can, or set <strong>Input delay</strong> if you know yours. Trust the shape of the
            plot more than its exact zero.
          </>
        }
      >
        <div className="w-controls">
          <PlayButton playing={playing} onClick={play} label={playing ? 'Stop' : done ? 'New trial' : 'Start trial'} />
          <button
            type="button"
            className="w-play w-tap sync-tap"
            onPointerDown={(e) => {
              e.preventDefault();
              tapAt(e.timeStamp);
            }}
            disabled={!playing}
          >
            Tap
          </button>
          <span className="w-tick-text">
            {playing ? `click ${progress} of ${TRIAL_CLICKS} · ${nTapped} taps matched` : done ? 'trial finished' : 'ready'}
          </span>
        </div>
        {offered.length > 1 && (
          <div className="w-controls">
            <Segmented
              label="Condition"
              value={cond}
              options={offered.map((c) => ({ value: c.id, label: c.label }))}
              onChange={(c) => {
                if (playing) stop();
                setCond(c);
                setPlan(null);
                setTaps([]);
                setDone(false);
              }}
            />
          </div>
        )}
        <p className="w-note">{info.blurb}</p>

        <SyncPlot plan={plan} asyncs={asyncs} model={done ? model : null} reveal={done} restMean={restMean} />

        <div className="w-readouts">
          <Readout label="Average asynchrony">
            {restMean !== null ? `${fmt(restMean)}${at >= 0 ? ' (before the change)' : ''}` : 'tap along at least 8 times'}
          </Readout>
          <Readout label="Spread">{restSd !== null ? `±${Math.round(restSd * 1000)} ms (${((restSd / (ioi / 1000)) * 100).toFixed(1)}% of the gap)` : '—'}</Readout>
          {cond === 'shift' || cond === 'steady' ? (
            <Readout label="Your phase correction">
              {alphaEst ? `α ≈ ${alphaEst.alpha.toFixed(2)} (from ${alphaEst.n} pairs; rough)` : done ? 'too few consecutive taps' : 'after the trial'}
            </Readout>
          ) : cond === 'step' ? (
            <Readout label="After the change">
              {done && after.length >= 4 ? `${fmt(mean(after))} over the last ${after.length} taps` : done ? 'too few taps' : 'after the trial'}
            </Readout>
          ) : (
            <Readout label="Without the click">
              {contDrift !== null
                ? `taps every ${Math.round(contDrift)} ms (${contDrift > ioi ? '+' : '−'}${Math.abs(((contDrift - ioi) / ioi) * 100).toFixed(1)}% vs ${ioi})`
                : done
                  ? 'too few taps'
                  : 'after the trial'}
            </Readout>
          )}
          {done && plan && plan.change && <Readout label="What changed">{plan.change}</Readout>}
        </div>

        <div className="w-controls">
          <Slider
            label="Gap"
            min={300}
            max={1000}
            step={10}
            value={ioi}
            onChange={setIoi}
            display={`${ioi} ms · ${Math.round(60000 / ioi)} BPM`}
          />
          {cond === 'shift' && (
            <Segmented
              label="Shift size"
              value={shift}
              options={[10, 25, 50, 80].map((v) => ({ value: v, label: `${v} ms` }))}
              onChange={setShift}
            />
          )}
          {cond === 'step' && (
            <Segmented label="Tempo change" value={stepPct} options={[4, 8, 15].map((v) => ({ value: v, label: `${v}%` }))} onChange={setStepPct} />
          )}
        </div>
        <div className="w-controls">
          <Slider label="Model α" min={0} max={1.2} step={0.05} value={alpha} onChange={setAlpha} display={alpha.toFixed(2)} />
          {(cond === 'step' || cond === 'continue') && (
            <Slider label="Model β" min={0} max={0.5} step={0.05} value={beta} onChange={setBeta} display={beta.toFixed(2)} />
          )}
          <Slider label="Input delay" min={0} max={120} step={5} value={delay} onChange={changeDelay} display={`${delay} ms`} />
        </div>
        {outLat !== null && (
          <p className="w-note w-tick-text">
            Browser-reported output delay: {Math.round(outLat * 1000)} ms (already corrected for).
          </p>
        )}
      </Widget>
    </div>
  );
}

function SyncPlot(props: { plan: TrialPlan | null; asyncs: (number | null)[]; model: number[] | null; reveal: boolean; restMean: number | null }) {
  const W = 680;
  const H = 250;
  const X0 = 46;
  const X1 = W - 14;
  const Y0 = 20;
  const Y1 = H - 34;
  const LIM = 0.16; // ±160 ms
  const n = TRIAL_CLICKS;
  const x = (i: number) => r2(X0 + (i / (n - 1)) * (X1 - X0));
  const yRaw = (a: number) => Y0 + ((LIM - a) / (2 * LIM)) * (Y1 - Y0);
  const y = (a: number) => r2(Math.max(Y0, Math.min(Y1, yRaw(a))));
  const { plan, asyncs, model } = props;
  const at = plan?.at ?? -1;
  const silentFrom = plan ? plan.audible.findIndex((a) => !a) : -1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Asynchrony of each tap relative to its click, across the trial">
      {/* early / late bands */}
      <rect x={X0} y={r2(yRaw(0))} width={r2(X1 - X0)} height={r2(Y1 - yRaw(0))} className="sync-early" />
      {[-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15].map((v) => (
        <g key={v}>
          <line x1={X0} x2={X1} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-ink' : 'stroke-grid'} />
          <text x={X0 - 6} y={y(v) + 4} textAnchor="end" className="w-tick">
            {v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v * 1000)}`}
          </text>
        </g>
      ))}
      <text x={X1 - 4} y={y(0) - 6} textAnchor="end" className="w-tick halo">
        on the click
      </text>
      <text x={X1 - 4} y={y(0.15) + 4} textAnchor="end" className="w-tick halo">
        late ↑
      </text>
      <text x={X1 - 4} y={y(-0.15) + 4} textAnchor="end" className="w-tick halo">
        early ↓
      </text>
      <text x={12} y={r2((Y0 + Y1) / 2)} className="w-tick" transform={`rotate(-90 12 ${r2((Y0 + Y1) / 2)})`} textAnchor="middle">
        ms
      </text>
      {/* x axis */}
      {[1, 5, 10, 15, 20, 25, 30, 36].map((k) => (
        <text key={k} x={x(k - 1)} y={H - 18} textAnchor="middle" className="w-tick">
          {k}
        </text>
      ))}
      <text x={r2((X0 + X1) / 2)} y={H - 3} textAnchor="middle" className="w-tick">
        click number
      </text>
      <line x1={x(3.5)} x2={x(3.5)} y1={Y0} y2={Y1} className="stroke-grid dashed" />
      {/* silent clicks (continuation) */}
      {props.reveal && silentFrom >= 0 && (
        <rect x={r2(x(silentFrom) - 6)} y={Y0} width={r2(X1 - x(silentFrom) + 6)} height={r2(Y1 - Y0)} className="sync-silent" />
      )}
      {props.reveal && silentFrom >= 0 && (
        <text x={r2(x(silentFrom) + 4)} y={Y0 + 12} className="w-tick halo">
          no clicks (measured against where they would be)
        </text>
      )}
      {/* perturbation marker */}
      {props.reveal && at >= 0 && silentFrom < 0 && (
        <g>
          <line x1={x(at)} x2={x(at)} y1={Y0} y2={Y1} className="stroke-b dashed" />
          <text x={r2(x(at) + 4)} y={Y0 + 12} className="w-tick halo">
            change
          </text>
        </g>
      )}
      {/* resting mean */}
      {props.restMean !== null && (
        <line x1={x(4)} x2={x(at >= 0 ? at - 1 : n - 1)} y1={y(props.restMean)} y2={y(props.restMean)} className="stroke-b thin" />
      )}
      {/* model */}
      {model && (
        <path
          d={model.map((a, i) => `${i ? 'L' : 'M'}${x(i)},${y(a)}`).join(' ')}
          className="stroke-a dashed"
        />
      )}
      {/* taps */}
      {asyncs.map((a, i) => {
        if (a === null) return null;
        const clipped = Math.abs(a) > LIM;
        return clipped ? (
          <path key={i} d={`M${x(i) - 5},${y(a) + (a > 0 ? 7 : -7)} L${x(i) + 5},${y(a) + (a > 0 ? 7 : -7)} L${x(i)},${y(a)} z`} className="tone-b" />
        ) : (
          <circle key={i} cx={x(i)} cy={y(a)} r={4.5} className="tone-b" />
        );
      })}
      {model && (
        <text x={X0 + 6} y={Y1 - 6} className="w-tick halo">
          <tspan className="key-b">● your taps</tspan> · <tspan className="key-a">- - model tapper</tspan>
        </text>
      )}
    </svg>
  );
}
