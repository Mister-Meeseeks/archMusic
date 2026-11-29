// Playing together without a click: two to four simulated players (a string
// quartet, or a duo) keep time with each other by linear phase correction
// (src/lib/ensemble.ts). You can take over one part by tapping; the others
// hear your taps and correct toward them, as they do toward each other.
//
// Timing: the count-in and each beat's notes are scheduled on the audio
// clock. A beat's next onsets are computed shortly after the beat (once your
// tap for it has had time to arrive), about two-thirds of a beat ahead of when
// they sound. Taps are timed as in SyncLab (input event timestamp → audio
// clock). With latency, you hear the others late and they hear you late,
// exactly as on a network link; your own tap sound is immediate.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import {
  PRESETS,
  advance,
  estimateGains,
  gauss,
  groupTempo,
  initState,
  playersFor,
  relativeToGroup,
  spreadPerBeat,
  type EnsembleParams,
  type SimState,
} from '../../lib/ensemble';
import { eventToAudioTime } from './SyncLab';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

const BEATS = 40;
const COUNT_IN = 4;

function pluck(run: Run, midi: number, t: number, gain = 0.16) {
  note(run, { f: midiToHz(midi), t, dur: 0.05, gain, attack: 0.004, release: 0.35, wave: harmonicWave(run.ctx, 8, 1.4) });
}

function countClick(run: Run, t: number, strong: boolean) {
  note(run, { f: strong ? 1568 : 1175, t, dur: 0.012, gain: 0.14, attack: 0.002, release: 0.04, wave: 'triangle' });
}

type Live = { params: EnsembleParams; human: number };

export default function EnsembleLab(props: { preset?: string; presets?: string[]; title?: string; human?: boolean }) {
  const offered = useMemo(() => (props.presets ? PRESETS.filter((p) => props.presets!.includes(p.id)) : PRESETS), [props.presets]);
  const first = offered.find((p) => p.id === props.preset) ?? offered[0];
  const [presetId, setPresetId] = useState(first.id);
  const [n, setN] = useState(first.n);
  const [alphas, setAlphas] = useState<number[]>(first.alphas);
  const [beta, setBeta] = useState(first.beta);
  const [latency, setLatency] = useState(first.latency);
  const [noise, setNoise] = useState(first.noise);
  const [spread, setSpread] = useState(first.spread);
  const [push, setPush] = useState(first.push);
  const [bpm, setBpm] = useState(112);
  const [human, setHuman] = useState(-1); // index of the part you play, or -1
  const [playing, setPlaying] = useState(false);
  const [rows, setRows] = useState<(number | null)[][]>([]);
  const [done, setDone] = useState(false);

  const players = playersFor(n);

  const applyPreset = (id: string) => {
    const p = PRESETS.find((q) => q.id === id)!;
    if (playing) stop();
    setPresetId(id);
    setN(p.n);
    setAlphas(p.alphas);
    setBeta(p.beta);
    setLatency(p.latency);
    setNoise(p.noise);
    setSpread(p.spread);
    setPush(p.push);
    setHuman((h) => (h >= p.n ? -1 : h));
    setRows([]);
    setDone(false);
  };

  const params: EnsembleParams = {
    period: 60 / bpm,
    alphas: alphas.slice(0, n),
    beta,
    latency: latency / 1000,
    noise: noise / 1000,
    spread: spread / 100,
    push: push / 1000,
  };
  const live = useRef<Live>({ params, human });
  live.current = { params, human };

  const run = useRef<Run | null>(null);
  const timer = useRef(0);
  const sim = useRef<SimState | null>(null);
  const rowsRef = useRef<(number | null)[][]>([]);
  const taps = useRef<number[]>([]);
  const root = useRef<HTMLDivElement>(null);

  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    window.clearInterval(timer.current);
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);

  /** Schedule the sound of one beat. Others' notes reach you `latency` late if you're playing. */
  const sound = (r: Run, row: (number | null)[], h: number, lat: number) => {
    const ps = playersFor(row.length);
    row.forEach((t, i) => {
      if (t === null || i === h) return;
      pluck(r, ps[i].midi, t + (h >= 0 ? lat : 0));
    });
  };

  const play = () => {
    if (playing) {
      stop();
      setDone(true);
      return;
    }
    const { params: p, human: h } = live.current;
    const r = startRun(0.25);
    run.current = r;
    const s = initState(p);
    sim.current = s;
    taps.current = [];
    const c0 = r.t0 + COUNT_IN * p.period;
    for (let k = 0; k < COUNT_IN; k++) countClick(r, r.t0 + k * p.period, k === 0);
    const row0 = p.alphas.map((_, i) => (i === h ? null : c0 + gauss() * 0.012));
    rowsRef.current = [row0];
    setRows([row0]);
    sound(r, row0, h, p.latency);
    setDone(false);

    timer.current = window.setInterval(() => {
      const rr = run.current;
      if (!rr) return;
      const { params: q, human: hh } = live.current;
      const all = rowsRef.current;
      const b = all.length - 1;
      const row = all[b];
      const sims = row.filter((x): x is number => x !== null);
      if (!sims.length) return;
      // the moment by which your tap for this beat should have arrived
      const heardCenter = sims.reduce((a, x) => a + x, 0) / sims.length + (hh >= 0 ? q.latency : 0);
      const decide = Math.max(...sims) + (hh >= 0 ? q.latency : 0) + 0.3 * q.period;
      if (rr.ctx.currentTime < decide) return;
      // match your tap to this beat
      const finished = [...row];
      if (hh >= 0) {
        const win = 0.42 * q.period;
        const cand = taps.current.filter((t) => Math.abs(t - heardCenter) < win);
        finished[hh] = cand.length ? cand.reduce((best, t) => (Math.abs(t - heardCenter) < Math.abs(best - heardCenter) ? t : best)) : null;
      }
      all[b] = finished;
      if (all.length >= BEATS) {
        rowsRef.current = all;
        setRows([...all]);
        window.setTimeout(() => {
          stop();
          setDone(true);
        }, 600);
        window.clearInterval(timer.current);
        return;
      }
      const next = advance(sim.current!, q, finished, hh);
      // never schedule in the past
      const floor = rr.ctx.currentTime + 0.02;
      const safe = next.map((t) => (t === null ? null : Math.max(t, floor)));
      all.push(safe);
      sound(rr, safe, hh, q.latency);
      rowsRef.current = all;
      setRows([...all]);
    }, 15);
    setPlaying(true);
  };

  const tapAt = useCallback((evTs: number) => {
    const r = run.current;
    const h = live.current.human;
    if (!r || h < 0) return;
    const t = eventToAudioTime(r.ctx, evTs);
    taps.current.push(t);
    pluck(r, playersFor(live.current.params.alphas.length)[h].midi, r.ctx.currentTime, 0.2);
  }, []);

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.repeat || !(e.key === ' ' || e.key === 't' || e.key === 'T')) return;
      if (!root.current?.matches(':hover, :focus-within')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!run.current || live.current.human < 0) return;
      e.preventDefault();
      tapAt(e.timeStamp);
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [tapAt]);

  // ---- analysis ----
  const rel = useMemo(() => relativeToGroup(rows), [rows]);
  const tempo = useMemo(() => groupTempo(rows), [rows]);
  const spreads = useMemo(() => spreadPerBeat(rows), [rows]);
  const gains = useMemo(() => (done ? estimateGains(rows) : null), [rows, done]);
  const settled = spreads.slice(6).filter((x): x is number => x !== null);
  const meanSpread = settled.length ? settled.reduce((a, b) => a + b, 0) / settled.length : null;
  const tv = tempo.filter((x): x is number => x !== null);
  const tempoChange = done && tv.length >= 16 ? (tv.slice(-6).reduce((a, b) => a + b, 0) / 6 / (tv.slice(0, 6).reduce((a, b) => a + b, 0) / 6) - 1) * 100 : null;
  const humanTaps = human >= 0 ? rows.filter((row) => row[human] !== null && row[human] !== undefined).length : 0;
  const preset = PRESETS.find((p) => p.id === presetId);

  const setAlpha = (i: number, v: number) => setAlphas((a) => a.map((x, k) => (k === i ? v : x)));
  const changeN = (v: number) => {
    if (playing) stop();
    setN(v);
    setAlphas((a) => Array.from({ length: 4 }, (_, k) => a[k] ?? a[a.length - 1] ?? 0.25));
    if (human >= v) setHuman(-1);
    setRows([]);
    setDone(false);
  };

  return (
    <div ref={root}>
      <Widget
        kicker="Lab"
        title={props.title ?? 'Playing together without a click'}
        caption={
          <>
            Simulated players keep time with each other, with no metronome after the four-click count-in. Each one has a
            slightly noisy internal timekeeper and, on every beat, corrects a fraction <strong>α</strong> of how far ahead of
            or behind the others it heard itself (linear phase correction, the model Wing and colleagues fitted to string
            quartets, simplified to one gain per player). <strong>Period correction</strong> lets each player also nudge their
            own tempo. The top plot shows where each player's notes land relative to the group's average on that beat; the
            bottom plot shows the group's tempo. After a run, the lab estimates each player's α back from the timing alone,
            as researchers do from recordings; with 40 beats the estimate is rough and tends to come out a little high.{' '}
            <strong>Latency</strong> makes every player hear every other player late, as over a network. To play a part
            yourself, choose it under <strong>You play</strong> and tap with <strong>Tap</strong> or the space bar (the timing
            caveats of the tapping lab apply: wired headphones and a keyboard are best).
          </>
        }
      >
        {offered.length > 1 && (
          <div className="w-controls">
            <Segmented label="Setup" value={presetId} options={offered.map((p) => ({ value: p.id, label: p.label }))} onChange={applyPreset} />
          </div>
        )}
        {preset && <p className="w-note">{preset.blurb}</p>}
        <div className="w-controls">
          <PlayButton playing={playing} onClick={play} label={playing ? 'Stop' : done ? 'Play again' : 'Play'} />
          {human >= 0 && (
            <button
              type="button"
              className="w-play w-tap sync-tap"
              onPointerDown={(e) => {
                e.preventDefault();
                tapAt(e.timeStamp);
              }}
              disabled={!playing}
            >
              Tap ({players[human].name})
            </button>
          )}
          <span className="w-tick-text">
            {playing ? `beat ${Math.max(0, rows.length)} of ${BEATS}${human >= 0 ? ` · ${humanTaps} of your taps matched` : ''}` : done ? 'run finished' : 'ready'}
          </span>
        </div>
        {props.human !== false && (
          <div className="w-controls">
            <Segmented
              label="You play"
              value={human}
              options={[{ value: -1, label: 'Nobody (listen)' }, ...players.map((p, i) => ({ value: i, label: p.name }))]}
              onChange={(v) => {
                if (playing) stop();
                setHuman(v);
                setRows([]);
                setDone(false);
              }}
            />
          </div>
        )}

        <EnsemblePlot rel={rel} names={players.map((p) => p.name)} human={human} />
        <TempoPlot tempo={tempo} bpm={bpm} />

        <div className="w-readouts">
          <Readout label="Spread across players">{meanSpread !== null ? `±${Math.round(meanSpread * 1000)} ms (after the first beats)` : '—'}</Readout>
          <Readout label="Tempo change">
            {tempoChange !== null ? `${tempoChange >= 0 ? '+' : '−'}${Math.abs(tempoChange).toFixed(1)}% from start to end` : 'after the run'}
          </Readout>
          <Readout label="Estimated α">
            {gains
              ? players.map((p, i) => `${i === human ? 'you' : p.name} ${gains[i] ? gains[i]!.alpha.toFixed(2) : '?'}`).join(' · ')
              : 'after the run'}
          </Readout>
        </div>

        <div className="w-controls ens-gains">
          {players.map((p, i) =>
            i === human ? (
              <span key={i} className="w-tick-text">
                {p.name}: you
              </span>
            ) : (
              <Slider key={i} label={`${p.name} α`} min={0} max={0.8} step={0.05} value={alphas[i]} onChange={(v) => setAlpha(i, v)} display={alphas[i].toFixed(2)} />
            ),
          )}
        </div>
        <div className="w-controls">
          <Segmented label="Players" value={n} options={[2, 3, 4].map((v) => ({ value: v, label: String(v) }))} onChange={changeN} />
          <Slider label="Tempo" min={80} max={140} step={2} value={bpm} onChange={setBpm} display={`${bpm} BPM`} />
          <Slider label="Latency" min={0} max={100} step={5} value={latency} onChange={setLatency} display={`${latency} ms`} />
        </div>
        <div className="w-controls">
          <Slider label="Timing noise" min={0} max={25} step={1} value={noise} onChange={setNoise} display={`${noise} ms`} />
          <Slider label="Natural tempos differ" min={0} max={5} step={0.5} value={spread} onChange={setSpread} display={`±${spread}%`} />
          <Slider label="Period correction" min={0} max={0.2} step={0.01} value={beta} onChange={setBeta} display={beta.toFixed(2)} />
          <Slider label="Anticipation" min={0} max={20} step={1} value={push} onChange={setPush} display={`${push} ms`} />
        </div>
      </Widget>
    </div>
  );
}

const PLOT_W = 680;
const X0 = 46;
const X1 = PLOT_W - 14;
const bx = (b: number) => r2(X0 + (b / (BEATS - 1)) * (X1 - X0));

function EnsemblePlot(props: { rel: (number | null)[][]; names: string[]; human: number }) {
  const H = 230;
  const Y0 = 16;
  const Y1 = H - 34;
  const LIM = 0.1;
  const y = (a: number) => r2(Y0 + ((LIM - Math.max(-LIM, Math.min(LIM, a))) / (2 * LIM)) * (Y1 - Y0));
  const n = props.names.length;
  return (
    <svg viewBox={`0 0 ${PLOT_W} ${H}`} className="w-plot" role="img" aria-label="Each player's timing relative to the group average, beat by beat">
      {[-0.1, -0.05, 0, 0.05, 0.1].map((v) => (
        <g key={v}>
          <line x1={X0} x2={X1} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-ink' : 'stroke-grid'} />
          <text x={X0 - 6} y={y(v) + 4} textAnchor="end" className="w-tick">
            {v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v * 1000)}`}
          </text>
        </g>
      ))}
      <text x={X1 - 4} y={y(0.1) + 12} textAnchor="end" className="w-tick halo">
        behind the group ↑
      </text>
      <text x={X1 - 4} y={y(-0.1) - 6} textAnchor="end" className="w-tick halo">
        ahead ↓
      </text>
      <text x={12} y={r2((Y0 + Y1) / 2)} className="w-tick" transform={`rotate(-90 12 ${r2((Y0 + Y1) / 2)})`} textAnchor="middle">
        ms
      </text>
      {[1, 10, 20, 30, 40].map((k) => (
        <text key={k} x={bx(k - 1)} y={H - 18} textAnchor="middle" className="w-tick">
          {k}
        </text>
      ))}
      <text x={r2((X0 + X1) / 2)} y={H - 3} textAnchor="middle" className="w-tick">
        beat
      </text>
      {Array.from({ length: n }, (_, i) => {
        const pts = props.rel.map((row, b) => (row[i] === null || row[i] === undefined ? null : ([bx(b), y(row[i]!)] as const)));
        let d = '';
        let pen = false;
        pts.forEach((p) => {
          if (!p) {
            pen = false;
            return;
          }
          d += `${pen ? 'L' : 'M'}${p[0]},${p[1]} `;
          pen = true;
        });
        return (
          <g key={i} className={`ens-p${i}`}>
            <path d={d} className="ens-line" />
            {pts.map((p, b) => (p ? <circle key={b} cx={p[0]} cy={p[1]} r={i === props.human ? 4 : 2.6} className="ens-dot" /> : null))}
          </g>
        );
      })}
      <text x={X0 + 6} y={Y0 + 10} className="w-tick halo">
        {props.names.map((nm, i) => (
          <tspan key={i} className={`ens-key ens-p${i}`}>
            {i ? '  ' : ''}● {i === props.human ? 'you' : nm}
          </tspan>
        ))}
      </text>
    </svg>
  );
}

function TempoPlot(props: { tempo: (number | null)[]; bpm: number }) {
  const H = 130;
  const Y0 = 12;
  const Y1 = H - 22;
  const lo = props.bpm * 0.75;
  const hi = props.bpm * 1.25;
  const y = (v: number) => r2(Y0 + ((hi - Math.max(lo, Math.min(hi, v))) / (hi - lo)) * (Y1 - Y0));
  const pts = props.tempo.map((v, b) => (v === null ? null : `${bx(b + 0.5)},${y(v)}`)).filter((p): p is string => p !== null);
  return (
    <svg viewBox={`0 0 ${PLOT_W} ${H}`} className="w-plot" role="img" aria-label="The group's tempo, beat by beat">
      {[lo, props.bpm, hi].map((v) => (
        <g key={v}>
          <line x1={X0} x2={X1} y1={y(v)} y2={y(v)} className={v === props.bpm ? 'stroke-grid dashed' : 'stroke-grid'} />
          <text x={X0 - 6} y={y(v) + 4} textAnchor="end" className="w-tick">
            {Math.round(v)}
          </text>
        </g>
      ))}
      <text x={X1 - 4} y={y(props.bpm) - 5} textAnchor="end" className="w-tick halo">
        count-in tempo
      </text>
      <text x={X0 + 6} y={H - 6} className="w-tick">
        group tempo (BPM)
      </text>
      {pts.length > 1 && <path d={`M${pts.join(' L')}`} className="stroke-a" />}
    </svg>
  );
}
