// Emotion-cue lab: one four-bar tune, six cues you can change independently
// (mode, tempo, register, loudness, articulation, timbre), and a simple
// additive model of where the result should sit on a valence-by-arousal
// plane. The model (src/lib/emotioncues.ts) is hand-weighted to follow the
// direction and ranking of published cue effects; the bars on the right show
// exactly what each cue adds. "Hide the model" lets you judge by ear first.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHORDS, CUES, PRESETS, TEMPI, TUNE, degreeMidi, predict, quadrant, type CueId, type Settings } from '../../lib/emotioncues';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Widget, r2, useAudioOwner } from './ui';

const W = 480;
const H = 250;
const P = { x0: 28, y0: 14, size: 210 };

export default function EmotionCueLab(props: { preset?: string; hide?: boolean }) {
  const start = PRESETS.find((p) => p.id === props.preset) ?? PRESETS[0];
  const [s, setS] = useState<Settings>(start.s);
  const [show, setShow] = useState(!props.hide);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    run.current?.stop(0.1);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [s, stop]);

  const m = useMemo(() => predict(s), [s]);
  const preset = PRESETS.find((p) => (Object.keys(p.s) as CueId[]).every((k) => p.s[k] === s[k]));

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.1);
    run.current = r;
    const minor = s.mode < 0;
    const shift = 12 * s.register;
    const bright = s.timbre > 0;
    const wave = bright ? harmonicWave(r.ctx, 16, 0.75) : harmonicWave(r.ctx, 4, 2.2);
    const padWave = harmonicWave(r.ctx, bright ? 10 : 3, bright ? 1.1 : 2.4);
    const eighth = 30 / TEMPI[s.tempo];
    const level = s.loudness > 0 ? 0.24 : 0.09;
    const art = s.articulation > 0 ? 0.35 : 0.96;
    const lead = (r.t0 - r.ctx.currentTime) * 1000;
    let u = 0;
    TUNE.forEach(([deg, len], i) => {
      const t = r.t0 + u * eighth;
      note(r, { f: midiToHz(degreeMidi(deg, minor, 72 + shift)), t, dur: len * eighth * art, gain: level, attack: s.articulation > 0 ? 0.005 : 0.03, release: s.articulation > 0 ? 0.06 : 0.15, wave });
      timers.current.push(window.setTimeout(() => setNow(i), lead + u * eighth * 1000));
      u += len;
    });
    CHORDS.forEach((root, h) => {
      const t = r.t0 + h * 4 * eighth;
      [0, 2, 4].forEach((k) => {
        const mm = degreeMidi(root + k, minor, 48 + shift, true);
        note(r, { f: midiToHz(mm), t, dur: 4 * eighth * 0.95, gain: level * 0.22, attack: 0.04, release: 0.2, wave: padWave });
      });
    });
    timers.current.push(window.setTimeout(() => stop(), lead + (u * eighth + 0.4) * 1000));
    setPlaying(true);
  };

  const set = (id: CueId, v: number) => setS((old) => ({ ...old, [id]: v }));

  // Plane geometry.
  const px = (v: number) => r2(P.x0 + ((v + 1) / 2) * P.size);
  const py = (a: number) => r2(P.y0 + ((1 - a) / 2) * P.size);
  const cx = px(0);
  const cy = py(0);
  // Contribution bars.
  const bx0 = 250; // label column; bars hang off the zero line at bx0 + 150
  const bw = 140; // pixels per unit of contribution (the largest, mode, is 0.45)
  const rowH = 30;

  return (
    <Widget
      kicker="Lab"
      title="Six dials on one tune"
      caption={
        <>
          The same four-bar tune, with six cues you can set independently. Left: where a simple additive model puts the
          result, valence (unpleasant to pleasant) across, arousal (calm to energetic) up. Right: what each cue adds to valence
          (<span className="ec-key is-v">blue</span>) and arousal (<span className="ec-key is-a">orange</span>). The weights are set
          by hand to follow the direction and rough ranking of effects reported in the research, not fitted to data. Hide the
          model, listen, and decide where you would put it before you look.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <button type="button" className={'w-chip' + (show ? '' : ' is-on')} onClick={() => setShow(!show)}>
          {show ? 'Hide the model' : 'Show the model'}
        </button>
      </div>
      <div className="w-controls">
        <span className="w-label">Presets</span>
        <div className="w-chips">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={'w-chip' + (preset?.id === p.id ? ' is-on' : '')} onClick={() => setS(p.s)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="ec-cues">
        {CUES.map((c) => (
          <Segmented key={c.id} label={c.label} value={s[c.id]} options={c.levels} onChange={(v) => set(c.id, v)} />
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Valence and arousal plane with the model's prediction, and each cue's contribution">
        <rect x={P.x0} y={P.y0} width={P.size} height={P.size} className="ec-plane" />
        <line x1={P.x0} x2={P.x0 + P.size} y1={cy} y2={cy} className="stroke-grid" />
        <line x1={cx} x2={cx} y1={P.y0} y2={P.y0 + P.size} className="stroke-grid" />
        <text x={px(0.55)} y={py(0.9)} textAnchor="middle" className="ec-quad">happy</text>
        <text x={px(-0.55)} y={py(0.9)} textAnchor="middle" className="ec-quad">angry, scary</text>
        <text x={px(-0.55)} y={py(-0.85)} textAnchor="middle" className="ec-quad">sad</text>
        <text x={px(0.55)} y={py(-0.85)} textAnchor="middle" className="ec-quad">tender</text>
        <text x={P.x0 + P.size / 2} y={P.y0 + P.size + 14} textAnchor="middle" className="w-tick">
          valence: unpleasant → pleasant
        </text>
        <text x={12} y={cy} textAnchor="middle" className="w-tick" transform={`rotate(-90 12 ${cy})`}>
          arousal: calm → energetic
        </text>
        {show && (
          <>
            <line x1={cx} y1={cy} x2={px(m.v)} y2={py(m.a)} className="ec-vec" />
            <circle cx={px(m.v)} cy={py(m.a)} r={8} className={'ec-dot' + (now !== null ? ' is-playing' : '')} />
          </>
        )}
        {!show && (
          <text x={cx} y={cy - 8} textAnchor="middle" className="ec-hidden">
            ?
          </text>
        )}
        <text x={bx0 + 110} y={P.y0 + 4} textAnchor="middle" className="w-tick">
          what each cue adds
        </text>
        {m.parts.map((p, k) => {
          const y = P.y0 + 20 + k * rowH;
          const zero = bx0 + 150;
          return (
            <g key={p.id}>
              <text x={bx0} y={y + 13} className="w-tick">
                {p.label}
              </text>
              <line x1={zero} x2={zero} y1={y} y2={y + 18} className="stroke-grid" />
              {show && (
                <>
                  <rect x={r2(Math.min(zero, zero + p.v * bw))} y={y + 1} width={r2(Math.abs(p.v * bw))} height={7} className="ec-bar is-v" />
                  <rect x={r2(Math.min(zero, zero + p.a * bw))} y={y + 10} width={r2(Math.abs(p.a * bw))} height={7} className="ec-bar is-a" />
                </>
              )}
            </g>
          );
        })}
      </svg>
      <div className="w-controls">
        <Readout label="Model says">{show ? quadrant(m.v, m.a) : 'hidden'}</Readout>
        {show && (
          <Readout label="Valence, arousal">
            {m.v.toFixed(2)}, {m.a.toFixed(2)}
          </Readout>
        )}
        <Readout label="Preset">{preset ? preset.label : 'your own mix'}</Readout>
      </div>
    </Widget>
  );
}
