// Can a sequence of timbres carry structure the way a sequence of pitches
// does? Two modes:
//
//   contour  An 8-note "melody" whose ups and downs can be carried by pitch,
//            by brightness (the spectral envelope moves; the pitch stays put),
//            or by loudness. Compose one, or test yourself the way McDermott,
//            Lehr & Oxenham (2008) tested listeners: two 5-note contours, the
//            second shifted up or down; same contour or different?
//   wessel   Wessel's (1979) demonstration: three rising notes repeated, with
//            the timbre alternating on every note. With similar timbres you
//            hear the rising figure; with very different ones the ear groups
//            by timbre and hears two slower, falling lines.
//
// Every tone is drawn from src/lib/spectral.ts; the pictures show the levels
// that are actually played.

import { useCallback, useEffect, useRef, useState } from 'react';
import { loop, startRun, type Run } from '../../lib/sequence';
import {
  STEP,
  TS_CENTRE,
  TS_F0,
  brightAmps,
  centroidOf,
  flipOneStep,
  levelToNote,
  randomContour,
  rng,
  wesselNote,
  type Dimension,
} from '../../lib/spectral';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'contour' | 'wessel';
const DIM_LABEL: Record<Dimension, string> = { pitch: 'Pitch', bright: 'Brightness', loud: 'Loudness' };
const W = 680;

// ---------- audio ----------
const waveCache = new WeakMap<AudioContext, Map<string, PeriodicWave>>();
function brightWave(ctx: AudioContext, f0: number, centre: number): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) waveCache.set(ctx, (m = new Map()));
  const key = `${Math.round(f0)}:${Math.round(centre)}`;
  let w = m.get(key);
  if (!w) {
    const amps = brightAmps(f0, centre);
    const real = new Float32Array(amps.length + 1);
    const imag = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => (imag[i + 1] = a));
    w = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
    m.set(key, w);
  }
  return w;
}

function tone(r: Run, t: number, dur: number, f0: number, centre: number, db: number) {
  const { ctx } = r;
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(brightWave(ctx, f0, centre));
  osc.frequency.value = f0;
  const g = ctx.createGain();
  const a = 0.09 * Math.pow(10, db / 20);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(a, t + 0.012);
  g.gain.setValueAtTime(a, t + dur - 0.04);
  g.gain.linearRampToValueAtTime(0, t + dur);
  osc.connect(g).connect(r.bus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  osc.onended = () => g.disconnect();
}

function usePlayer() {
  const [playing, setPlaying] = useState(false);
  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    cancel.current?.();
    cancel.current = null;
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [stop]);
  /** Loop a scheduler; or, with `once`, stop after `total` seconds. */
  const start = (schedule: (r: Run, t: number, i: number) => number, once?: number) => {
    stop();
    const r = startRun(0.1);
    run.current = r;
    if (once !== undefined) {
      let t = r.t0;
      let i = 0;
      while (t < r.t0 + once - 1e-6) t += schedule(r, t, i++);
      const id = window.setTimeout(() => stop(), (once + 0.3) * 1000);
      cancel.current = () => window.clearTimeout(id);
    } else {
      cancel.current = loop(r, (t, i) => schedule(r, t, i));
    }
    setPlaying(true);
  };
  return { playing, stop, start };
}

// ---------- contour mode ----------
const NOTE = 0.32;
const LEVELS = [-3, -2, -1, 0, 1, 2, 3];

function ContourPlot(props: { seqs: number[][]; dim: Dimension; size: number; onSet?: (i: number, lv: number) => void; hide?: boolean }) {
  const H = 200;
  const cols = props.seqs.reduce((n, s) => n + s.length, 0) + (props.seqs.length - 1);
  const cw = (W - 70) / Math.max(1, cols);
  const ly = (lv: number) => r2(H / 2 - lv * ((H - 50) / 12));
  let col = 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={'w-plot' + (props.onSet ? ' is-clickable' : '')} role="img" aria-label="The contour being played">
      {LEVELS.concat([-6, -5, -4, 4, 5, 6]).sort((a, b) => a - b).map((lv) => (
        <line key={lv} x1={50} x2={W - 14} y1={ly(lv)} y2={ly(lv)} className="stroke-grid" />
      ))}
      <text x={6} y={14} className="w-tick">
        {props.dim === 'pitch' ? 'higher' : props.dim === 'bright' ? 'brighter' : 'louder'}
      </text>
      <text x={6} y={H - 6} className="w-tick">
        {props.dim === 'pitch' ? 'lower' : props.dim === 'bright' ? 'darker' : 'softer'}
      </text>
      {props.seqs.map((seq, si) => {
        const start = col;
        col += seq.length + 1;
        const xs = seq.map((_, i) => r2(56 + (start + i + 0.5) * cw));
        return (
          <g key={si}>
            {!props.hide && <path d={seq.map((lv, i) => `${i ? 'L' : 'M'}${xs[i]},${ly(lv)}`).join(' ')} className={si ? 'stroke-b' : 'stroke-a'} />}
            {seq.map((lv, i) => (
              <g key={i}>
                {props.onSet &&
                  LEVELS.map((l) => (
                    <rect
                      key={l}
                      x={r2(xs[i] - cw / 2)}
                      y={r2(ly(l) - (H - 50) / 24)}
                      width={r2(cw)}
                      height={r2((H - 50) / 12)}
                      className="ts-hit"
                      onClick={() => props.onSet!(i, l)}
                    />
                  ))}
                <circle cx={xs[i]} cy={props.hide ? H / 2 : ly(lv)} r={7} className={props.hide ? 'ts-dot is-hidden' : si ? 'ts-dot is-b' : 'ts-dot'} pointerEvents="none" />
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function Contour() {
  const [dim, setDim] = useState<Dimension>('bright');
  const [size, setSize] = useState(1);
  const [task, setTask] = useState<'compose' | 'test'>('compose');
  const [mel, setMel] = useState<number[]>([0, 1, 2, 1, 0, -1, 1, 0]);
  const [trial, setTrial] = useState<{ a: number[]; b: number[]; same: boolean } | null>(null);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [score, setScore] = useState<Record<Dimension, [number, number]>>({ pitch: [0, 0], bright: [0, 0], loud: [0, 0] });
  const seed = useRef(Math.floor(Math.random() * 1e6));
  const { playing, stop, start } = usePlayer();
  const live = useRef({ dim, size, mel });
  live.current = { dim, size, mel };

  const playSeq = (seqs: number[][], once: boolean) => {
    const flat: (number | null)[] = [];
    seqs.forEach((s, i) => {
      if (i) flat.push(null, null);
      flat.push(...s);
    });
    const total = flat.length * NOTE + (once ? 0 : NOTE * 2);
    start(
      (r, t, i) => {
        const { dim: d, size: z } = live.current;
        const lv = flat[i % flat.length];
        if (once || i % flat.length < flat.length) {
          if (lv !== null && lv !== undefined) {
            const n = levelToNote(d, lv, z);
            tone(r, t, NOTE * 0.9, n.f0, n.centre, n.db);
          }
        }
        return i % flat.length === flat.length - 1 && !once ? NOTE * 3 : NOTE;
      },
      once ? total : undefined,
    );
  };

  const newTrial = () => {
    const r = rng(seed.current++);
    const a0 = randomContour(r);
    const same = r() < 0.5;
    const b0 = same ? a0 : flipOneStep(a0, r);
    const shift = r() < 0.5 ? 2 : -2;
    const centre = (c: number[]) => {
      const mid = Math.round((Math.max(...c) + Math.min(...c)) / 2);
      return c.map((v) => v - mid);
    };
    const a = centre(a0).map((v) => v - shift / 2);
    const b = centre(b0).map((v) => v + shift / 2);
    const tr = { a, b, same };
    setTrial(tr);
    setAnswer(null);
    playSeq([tr.a, tr.b], true);
  };

  const respond = (saySame: boolean) => {
    if (!trial || answer !== null) return;
    const right = saySame === trial.same;
    setAnswer(right);
    setScore((s) => ({ ...s, [dim]: [s[dim][0] + (right ? 1 : 0), s[dim][1] + 1] }));
  };

  const stepText =
    dim === 'pitch'
      ? `${r2(STEP.pitch * size)} semitone per step`
      : dim === 'bright'
        ? `${r2(STEP.bright * size)} octave per step`
        : `${r2(STEP.loud * size)} dB per step`;
  const n0 = levelToNote('bright', -3, size);
  const n1 = levelToNote('bright', 3, size);
  const c0 = Math.round(centroidOf(TS_F0, brightAmps(TS_F0, n0.centre)));
  const c1 = Math.round(centroidOf(TS_F0, brightAmps(TS_F0, n1.centre)));

  return (
    <>
      <div className="w-controls">
        <Segmented
          label="Task"
          value={task}
          options={[
            { value: 'compose', label: 'Compose' },
            { value: 'test', label: 'Test yourself' },
          ]}
          onChange={(v) => {
            stop();
            setTask(v);
          }}
        />
        <Segmented
          label="Carried by"
          value={dim}
          options={(['pitch', 'bright', 'loud'] as Dimension[]).map((d) => ({ value: d, label: DIM_LABEL[d] }))}
          onChange={(v) => {
            setDim(v);
            setTrial(null);
            setAnswer(null);
          }}
        />
      </div>
      {task === 'compose' ? (
        <>
          <div className="w-controls">
            <PlayButton playing={playing} onClick={() => (playing ? stop() : playSeq([mel], false))} />
            <div className="w-seg">
              <span className="w-label">Start from</span>
              <button type="button" className="w-chip" onClick={() => setMel([0, 1, 2, 1, 0, -1, 1, 0])}>
                Arch
              </button>
              <button type="button" className="w-chip" onClick={() => setMel([-3, -2, -1, 0, 1, 2, 3, 3])}>
                Rising
              </button>
              <button type="button" className="w-chip" onClick={() => setMel([0, 0, 2, 2, 3, 3, 2, 0])}>
                Twinkle (start)
              </button>
              <button type="button" className="w-chip" onClick={() => setMel([0, 3, -3, 2, -2, 1, -1, 0])}>
                Zigzag
              </button>
            </div>
          </div>
          <ContourPlot seqs={[mel]} dim={dim} size={size} onSet={(i, lv) => setMel((m) => m.map((v, k) => (k === i ? lv : v)))} />
        </>
      ) : (
        <>
          <div className="w-controls">
            <button type="button" className="w-play" onClick={newTrial}>
              {trial ? 'Next pair' : 'Play a pair'}
            </button>
            {trial && (
              <button type="button" className="w-chip" onClick={() => playSeq([trial.a, trial.b], true)}>
                Hear it again
              </button>
            )}
            <button type="button" className="w-quiz-btn" disabled={!trial || answer !== null} onClick={() => respond(true)}>
              Same contour
            </button>
            <button type="button" className="w-quiz-btn" disabled={!trial || answer !== null} onClick={() => respond(false)}>
              Different
            </button>
          </div>
          <ContourPlot seqs={trial ? [trial.a, trial.b] : [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]} dim={dim} size={size} hide={!trial || answer === null} />
          {answer !== null && trial && (
            <p className={'w-note ' + (answer ? 'w-quiz-ok' : 'w-quiz-no')}>
              {answer ? 'Right.' : 'Not quite.'} The second contour was {trial.same ? 'the same, shifted' : 'different: one step went the other way'}.
            </p>
          )}
        </>
      )}
      <div className="w-controls">
        <Slider label="Step size" min={0.25} max={2} step={0.05} value={size} onChange={setSize} display={stepText} />
      </div>
      <div className="w-readouts">
        <Readout label="Pitch">{dim === 'pitch' ? 'moves' : `fixed at ${TS_F0} Hz`}</Readout>
        <Readout label="Brightness range">{dim === 'bright' ? `centroid ${c0}–${c1} Hz` : `fixed (envelope centred at ${TS_CENTRE} Hz)`}</Readout>
        {task === 'test' && (
          <Readout label="Your score">
            {(['pitch', 'bright', 'loud'] as Dimension[])
              .filter((d) => score[d][1])
              .map((d) => `${DIM_LABEL[d]} ${score[d][0]}/${score[d][1]}`)
              .join(' · ') || '—'}
          </Readout>
        )}
      </div>
    </>
  );
}

// ---------- Wessel mode ----------
const WESSEL_SEMIS = [0, 4, 7]; // a rising major triad on F4

function Wessel() {
  const [diff, setDiff] = useState(0.1);
  const [rate, setRate] = useState(8);
  const live = useRef({ diff, rate });
  live.current = { diff, rate };
  const { playing, stop, start } = usePlayer();
  const f0 = 349.2;
  const centres = (d: number) => [TS_CENTRE * Math.pow(2, 1.6 * d), TS_CENTRE * Math.pow(2, -1.6 * d)];

  const play = () => {
    if (playing) return stop();
    start((r, t, i) => {
      const { diff: d, rate: rt } = live.current;
      const { step, timbre } = wesselNote(i);
      const f = f0 * Math.pow(2, WESSEL_SEMIS[step] / 12);
      tone(r, t, (1 / rt) * 0.85, f, centres(d)[timbre], 0);
      return 1 / rt;
    });
  };

  const H = 200;
  const N = 12;
  const xs = (i: number) => r2(50 + (i + 0.5) * ((W - 70) / N));
  const ys = (step: number) => r2(H - 40 - step * 55);
  const notes = Array.from({ length: N }, (_, i) => ({ i, ...wesselNote(i) }));
  const [cA, cB] = centres(diff).map((c, k) => Math.round(centroidOf(f0, brightAmps(f0 * Math.pow(2, WESSEL_SEMIS[k] / 12), c))));
  const split = diff >= 0.5;
  return (
    <>
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Notes in pitch and time, colored by timbre">
        {[0, 1, 2].map((s) => (
          <g key={s}>
            <line x1={50} x2={W - 14} y1={ys(s)} y2={ys(s)} className="stroke-grid" />
            <text x={8} y={ys(s) + 4} className="w-tick">
              {['F4', 'A4', 'C5'][s]}
            </text>
          </g>
        ))}
        {/* the rising figures (pitch grouping) */}
        {[0, 3, 6, 9].map((k) => (
          <path
            key={'r' + k}
            d={`M${xs(k)},${ys(0)} L${xs(k + 1)},${ys(1)} L${xs(k + 2)},${ys(2)}`}
            className="stroke-ink"
            strokeOpacity={r2(Math.max(0.12, 1 - diff * 1.4))}
          />
        ))}
        {/* the two falling streams (timbre grouping) */}
        {[0, 1].map((tb) => {
          const pts = notes.filter((n) => n.timbre === tb);
          return (
            <path
              key={'s' + tb}
              d={pts.map((n, k) => `${k ? 'L' : 'M'}${xs(n.i)},${ys(n.step)}`).join(' ')}
              className={tb ? 'stroke-b dashed' : 'stroke-a dashed'}
              strokeOpacity={r2(Math.min(1, 0.1 + diff * 1.2))}
            />
          );
        })}
        {notes.map((n) => (
          <circle key={n.i} cx={xs(n.i)} cy={ys(n.step)} r={7} className={n.timbre ? 'ts-dot is-b' : 'ts-dot'} />
        ))}
        <text x={50} y={16} className="w-tick">
          solid: the rising three-note figure · dashed: the falling lines each timbre makes on its own
        </text>
      </svg>
      <div className="w-controls">
        <Slider label="Timbre difference" min={0} max={1} step={0.05} value={diff} onChange={setDiff} display={diff === 0 ? 'none' : `${Math.round(diff * 100)}%`} />
        <Slider label="Speed" min={3} max={14} step={0.5} value={rate} onChange={setRate} display={`${rate} notes/s`} />
      </div>
      <div className="w-readouts">
        <Readout label="Blue notes: centroid">{cA} Hz</Readout>
        <Readout label="Orange notes: centroid">{cB} Hz</Readout>
        <Readout label="Picture's guess">{split ? 'two falling streams (try it)' : 'one rising figure (try it)'}</Readout>
      </div>
    </>
  );
}

const CAPTIONS: Record<Mode, string> = {
  contour:
    'Each dot is one note. In Pitch mode the dots set the pitch; in Brightness mode every note has the same pitch (about middle C) and the dots move the peak of its spectral envelope, so only the tone color changes; in Loudness mode they set the level. Click a column to move a note. The test plays two five-note contours, the second shifted as a whole; decide whether their ups and downs match. Speakers and headphones color brightness and loudness, so treat your score as a demonstration, not a measurement.',
  wessel:
    'Twelve notes of a repeating rising figure (F, A, C), with the timbre alternating blue, orange, blue on every note. The solid lines connect notes by pitch order, the dashed lines connect notes of the same timbre. The picture just fades one set of lines in as the timbres separate; which grouping you actually hear is the experiment. The changeover point depends on the speed and on the listener.',
};

export default function TimbreSeqLab(props: { initialMode?: Mode; modes?: Mode[]; title?: string }) {
  const modes = props.modes ?? (['contour', 'wessel'] as Mode[]);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  return (
    <Widget
      kicker="Lab"
      title={props.title ?? (mode === 'contour' ? 'A melody in tone color' : 'Timbre against pitch')}
      caption={CAPTIONS[mode]}
    >
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented
            label="Demonstration"
            value={mode}
            options={modes.map((m) => ({ value: m, label: m === 'contour' ? 'Contours' : 'Wessel’s illusion' }))}
            onChange={setMode}
          />
        </div>
      )}
      {mode === 'contour' ? <Contour /> : <Wessel />}
    </Widget>
  );
}
