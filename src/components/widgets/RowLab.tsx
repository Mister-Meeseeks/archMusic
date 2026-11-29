// Twelve-tone row lab (chapter 3.9). Three views:
//
//   matrix   pick a row (famous ones, a random one, or click the pitch clock
//            to build your own), see its 48 forms in the 12×12 matrix, hear
//            any form, close or leaping, in even notes or "serialized"
//            (durations and loudness taken from the row too, after Boulez)
//   compare  a tonal tune and the same rhythm with its pitches taken from a
//            row; each one's pitch-class distribution against the key profile
//            that fits it best (Krumhansl–Schmuckler, chapter 3.4)
//   quiz     hear a row, then a mystery: one of its forms, transposed, or an
//            unrelated row. Can you tell which?
//
// Model: src/lib/serial.ts. The clock, matrix and bars are drawn from the
// same pitch classes the audio plays.
//
// Reusable: <RowLab modes={['matrix']} row="berg-vc" />, <RowLab modes={['quiz']} />,
// <RowLab modes={['compare']} tune="twinkle" />. Row ids are in ROW_PRESETS.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Note } from '../../lib/melodies';
import { tuneById } from '../../lib/melodies';
import {
  DYNAMICS,
  FORM_NAMES,
  PC_NAMES,
  ROW_PRESETS,
  type Form,
  type FormType,
  type Quiz,
  type QuizAnswer,
  type Register,
  type Row,
  form,
  formCells,
  formLabel,
  intervalsOf,
  isAllInterval,
  makeQuiz,
  matrix,
  mod12,
  pcNum,
  placePcs,
  randomRow,
  rowVersion,
  serialParams,
  setName,
  tonalProfile,
} from '../../lib/serial';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { KK_MAJOR, KK_MINOR, rotated } from '../../lib/tonality';
import { midiName, midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, scale, useAudioOwner } from './ui';

type Mode = 'matrix' | 'compare' | 'quiz';
const MODE_LABEL: Record<Mode, string> = { matrix: 'Row and matrix', compare: 'Tonal vs. row', quiz: 'Recognition test' };
const TYPES: FormType[] = ['P', 'I', 'R', 'RI'];
const TUNE_IDS = ['twinkle', 'ode', 'frere', 'mary', 'yankee'];
type Labels = 'names' | 'numbers';
type Ev = { midi: number; t: number; dur: number; gain: number; step: number };

export default function RowLab(props: { modes?: Mode[]; initialMode?: Mode; row?: string; rows?: string[]; tune?: string }) {
  const modes = props.modes ?? ['matrix', 'compare', 'quiz'];
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const presets = props.rows ? ROW_PRESETS.filter((p) => props.rows!.includes(p.id)) : ROW_PRESETS;
  const p0 = presets.find((p) => p.id === props.row) ?? presets[0];
  const [presetId, setPresetId] = useState<string | null>(p0.id);
  const [row, setRow] = useState<Row>(p0.pcs);
  const [building, setBuilding] = useState<number[] | null>(null);
  const [seed, setSeed] = useState(1);
  const [f, setF] = useState<Form>({ type: 'P', n: 0 });
  const [register, setRegister] = useState<Register>('close');
  const [rhythm, setRhythm] = useState<'even' | 'serial'>('even');
  const [labels, setLabels] = useState<Labels>('names');
  const [tuneId, setTuneId] = useState(props.tune ?? 'twinkle');
  const [playing, setPlaying] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  // quiz
  const [qSeed, setQSeed] = useState(1);
  const [guess, setGuess] = useState<QuizAnswer | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    run.current?.stop(0.08);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(null);
    setStep(null);
  }, []);
  useAudioOwner(playing !== null, stop);
  useEffect(() => stop, [mode, row, f, register, rhythm, tuneId, qSeed, stop]);

  const quiz: Quiz = useMemo(() => makeQuiz(qSeed, presets.map((p) => p.pcs)), [qSeed]); // eslint-disable-line react-hooks/exhaustive-deps

  const play = (id: string, evs: Ev[]) => {
    if (playing) {
      const was = playing;
      stop();
      if (was === id) return;
    }
    const r = startRun(0.1);
    run.current = r;
    const wave = harmonicWave(r.ctx, 8, 1.4);
    const lead = (r.t0 - r.ctx.currentTime) * 1000;
    let end = 0;
    for (const e of evs) {
      note(r, { f: midiToHz(e.midi), t: r.t0 + e.t, dur: e.dur, gain: e.gain, attack: 0.008, release: 0.14, wave });
      timers.current.push(window.setTimeout(() => setStep(e.step), lead + e.t * 1000));
      end = Math.max(end, e.t + e.dur);
    }
    timers.current.push(window.setTimeout(stop, lead + (end + 0.35) * 1000));
    setPlaying(id);
  };

  const formEvents = (pcs: number[], reg: Register, rh: 'even' | 'serial', t0 = 0, stepBase = 0): Ev[] => {
    const midis = placePcs(pcs, reg);
    let t = t0;
    return midis.map((m, i) => {
      if (rh === 'even') {
        const e = { midi: m, t, dur: 0.26, gain: 0.2, step: stepBase + i };
        t += 0.32;
        return e;
      }
      const { dur32, level } = serialParams(row, pcs[i]);
      const d = dur32 * 0.075;
      const e = { midi: m, t, dur: Math.max(0.06, d * 0.9), gain: 0.025 + (level / 11) * 0.27, step: stepBase + i };
      t += d;
      return e;
    });
  };

  const notesEvents = (notes: Note[], bpm = 110): Ev[] => {
    const eighth = 30 / bpm;
    let u = 0;
    const out: Ev[] = [];
    notes.forEach(([m, d], i) => {
      if (m) out.push({ midi: m, t: u * eighth, dur: d * eighth * 0.85, gain: 0.2, step: i });
      u += d;
    });
    return out;
  };

  const choosePreset = (id: string) => {
    if (id === 'random') {
      const s = seed + 1;
      setSeed(s);
      setRow(randomRow(s * 101));
      setPresetId('random');
    } else {
      setRow(ROW_PRESETS.find((p) => p.id === id)!.pcs);
      setPresetId(id);
    }
    setBuilding(null);
    setF({ type: 'P', n: 0 });
  };
  const clickPc = (pc: number) => {
    if (!building || building.includes(pc)) return;
    const next = [...building, pc];
    if (next.length === 12) {
      setRow(next);
      setBuilding(null);
      setPresetId('own');
      setF({ type: 'P', n: 0 });
    } else setBuilding(next);
  };

  const rowOptions = [
    ...presets.map((p) => ({ value: p.id, label: p.name })),
    { value: 'random', label: 'Random' },
    ...(presetId === 'own' ? [{ value: 'own', label: 'Yours' }] : []),
  ];
  const preset = ROW_PRESETS.find((p) => p.id === presetId);

  return (
    <Widget kicker="Lab" title={MODE_LABEL[mode]} caption={<Caption mode={mode} />}>
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented label="View" value={mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={setMode} />
        </div>
      )}

      {mode === 'matrix' && (
        <MatrixView
          {...{ row, building, f, setF, register, setRegister, rhythm, setRhythm, labels, setLabels, step, playing }}
          rowOptions={rowOptions}
          presetId={presetId ?? ''}
          choosePreset={choosePreset}
          blurb={building ? null : presetId === 'own' ? 'Your row.' : presetId === 'random' ? 'A row chosen at random. Most of the 479,001,600 possible orderings sound much like this one.' : preset?.blurb ?? null}
          startBuilding={() => {
            stop();
            setBuilding([]);
          }}
          undoBuild={() => setBuilding(building && building.length ? building.slice(0, -1) : building)}
          cancelBuild={() => setBuilding(null)}
          clickPc={clickPc}
          onPlay={() => play('form', formEvents(form(row, f), register, rhythm))}
        />
      )}

      {mode === 'compare' && (
        <CompareView
          {...{ row, tuneId, setTuneId, playing, step, labels }}
          rowOptions={rowOptions}
          presetId={presetId ?? ''}
          choosePreset={choosePreset}
          onPlay={(id, notes) => play(id, notesEvents(notes))}
        />
      )}

      {mode === 'quiz' && (
        <QuizView
          quiz={quiz}
          guess={guess}
          score={score}
          playing={playing}
          step={step}
          labels={labels}
          onPlay={() => play('quiz', [...formEvents(quiz.row, 'close', 'even'), ...formEvents(quiz.mystery, 'close', 'even', 12 * 0.32 + 1.0, 12)])}
          onGuess={(g) => {
            if (guess) return;
            setGuess(g);
            setScore({ right: score.right + (g === quiz.answer ? 1 : 0), total: score.total + 1 });
          }}
          onNext={() => {
            setGuess(null);
            setQSeed(qSeed + 1);
          }}
        />
      )}
    </Widget>
  );
}

function Caption({ mode }: { mode: Mode }) {
  if (mode === 'matrix')
    return (
      <>
        The clock shows the twelve pitch classes (C at the top, one semitone per hour); the line joins the notes of the
        chosen form in order, numbered 1–12. In the matrix, each row read left to right is a prime form (P), read right
        to left a retrograde (R); each column read downward is an inversion (I), upward a retrograde inversion (RI).
        Labels count semitones up from the row as written (P0). Tap a label to pick a form. “Serialized” takes each
        note’s length and loudness from the row as well: a simplified version of Boulez’s method in <em>Structures</em>.
      </>
    );
  if (mode === 'compare')
    return (
      <>
        The bars show how much of each tune’s time goes to each pitch class; the dots show the key profile (the
        probe-tone ratings of chapter 3.4) of the best-fitting key, scaled to fit. <em>r</em> is the correlation between
        the two. The row version keeps the tune’s rhythm and register and swaps its pitches for the row, repeated. The
        key finder always reports <em>some</em> key, because it picks the best of 24; a score around 0.5 or less is what
        an essentially keyless note distribution gets.
      </>
    );
  return (
    <>
      You hear a twelve-tone row, a pause, then a mystery row: the same row transposed (P), inverted (I), backwards (R),
      inverted and backwards (RI), or a different row altogether. Every mystery is transposed, so you can’t just listen
      for the first note. Guessing at random scores 20%. Both are played in even notes, as smoothly as possible.
    </>
  );
}

// ---------- matrix view ----------

function MatrixView(p: {
  row: Row;
  building: number[] | null;
  f: Form;
  setF: (f: Form) => void;
  register: Register;
  setRegister: (r: Register) => void;
  rhythm: 'even' | 'serial';
  setRhythm: (r: 'even' | 'serial') => void;
  labels: Labels;
  setLabels: (l: Labels) => void;
  step: number | null;
  playing: string | null;
  rowOptions: { value: string; label: string }[];
  presetId: string;
  choosePreset: (id: string) => void;
  blurb: string | null;
  startBuilding: () => void;
  undoBuild: () => void;
  cancelBuild: () => void;
  clickPc: (pc: number) => void;
  onPlay: () => void;
}) {
  const pcs = form(p.row, p.f);
  const midis = placePcs(pcs, p.register);
  const ivs = intervalsOf(p.row);
  const tri = [0, 3, 6, 9].map((k) => setName(p.row.slice(k, k + 3)));
  const allSame = tri.every((t) => t === tri[0]);
  return (
    <>
      <div className="w-controls">
        <Segmented label="Row" value={p.presetId} options={p.rowOptions} onChange={p.choosePreset} />
      </div>
      <div className="w-controls">
        {!p.building ? (
          <button type="button" className="w-chip" onClick={p.startBuilding}>
            Build your own
          </button>
        ) : (
          <>
            <span className="w-note">
              Tap the clock to choose note {p.building.length + 1} of 12.
            </span>
            <button type="button" className="w-chip" disabled={!p.building.length} onClick={p.undoBuild}>
              Undo
            </button>
            <button type="button" className="w-chip" onClick={p.cancelBuild}>
              Cancel
            </button>
          </>
        )}
        <Segmented label="Labels" value={p.labels} options={[{ value: 'names', label: 'Names' }, { value: 'numbers', label: 'Numbers' }]} onChange={p.setLabels} />
      </div>
      {p.blurb && <p className="w-note">{p.blurb}</p>}

      <div className="rl-main">
        <Clock
          order={p.building ?? pcs}
          building={!!p.building}
          now={p.playing === 'form' && !p.building ? p.step : null}
          labels={p.labels}
          onPick={p.clickPc}
          title={p.building ? 'Your row so far' : formLabel(p.f)}
        />
        {!p.building ? (
          <MatrixGrid row={p.row} f={p.f} setF={p.setF} labels={p.labels} now={p.playing === 'form' ? p.step : null} />
        ) : (
          <p className="w-note rl-wait">The matrix appears once all twelve pitch classes are placed. A row uses each exactly once.</p>
        )}
      </div>

      {!p.building && (
        <>
          <div className="w-controls">
            <PlayButton playing={p.playing === 'form'} onClick={p.onPlay} label={p.playing === 'form' ? 'Stop' : `Play ${formLabel(p.f)}`} />
            <Segmented label="Form" value={p.f.type} options={TYPES.map((t) => ({ value: t, label: t }))} onChange={(t) => p.setF({ ...p.f, type: t })} />
          </div>
          <div className="w-controls">
            <Slider label="Transpose" min={0} max={11} step={1} value={p.f.n} onChange={(n) => p.setF({ ...p.f, n })} display={`${p.f.n} semitone${p.f.n === 1 ? '' : 's'}`} />
          </div>
          <div className="w-controls">
            <Segmented label="Register" value={p.register} options={[{ value: 'close', label: 'Close' }, { value: 'leaping', label: 'Leaping' }]} onChange={p.setRegister} />
            <Segmented label="Rhythm" value={p.rhythm} options={[{ value: 'even', label: 'Even' }, { value: 'serial', label: 'Serialized' }]} onChange={p.setRhythm} />
          </div>
          <MiniRoll midis={midis} now={p.playing === 'form' ? p.step : null} row={p.row} pcs={pcs} serial={p.rhythm === 'serial'} />
          <div className="w-controls">
            <Readout label={FORM_NAMES[p.f.type]}>
              <span className="w-mono">{pcs.map((pc) => (p.labels === 'names' ? PC_NAMES[pc] : pcNum(pc))).join(' ')}</span>
            </Readout>
          </div>
          <div className="w-controls">
            <Readout label="Intervals of P0 (semitones up)">
              <span className="w-mono">{ivs.join(' ')}</span>
              {isAllInterval(p.row) && <span className="rl-badge">all-interval</span>}
            </Readout>
            <Readout label="Three-note cells">
              <span className="w-mono">{tri.join(' ')}</span>
              {allSame && <span className="rl-badge">all the same set</span>}
            </Readout>
          </div>
        </>
      )}
    </>
  );
}

const CX = 120;
const CY = 122;
const R = 80;
const at = (pc: number, rad = R) => {
  const a = -Math.PI / 2 + (pc * Math.PI) / 6;
  return { x: r2(CX + rad * Math.cos(a)), y: r2(CY + rad * Math.sin(a)) };
};

function Clock(props: {
  order: number[];
  building?: boolean;
  now: number | null;
  labels: Labels;
  onPick?: (pc: number) => void;
  title: string;
  ghost?: number[];
}) {
  const { order } = props;
  const pos = new Map(order.map((pc, i) => [pc, i]));
  const path = order.map((pc) => at(pc)).map((q, i) => `${i ? 'L' : 'M'}${q.x},${q.y}`).join(' ');
  const ghostPath = props.ghost?.map((pc) => at(pc)).map((q, i) => `${i ? 'L' : 'M'}${q.x},${q.y}`).join(' ');
  return (
    <svg viewBox="0 0 240 244" className={'w-plot rl-clock' + (props.building ? ' is-clickable' : '')} role="img" aria-label={`Pitch clock showing ${props.title}`}>
      <text x={8} y={16} className="w-tick rl-cap">
        {props.title}
      </text>
      <circle cx={CX} cy={CY} r={R} className="rl-ring" />
      {ghostPath && <path d={ghostPath} className="rl-ghost" />}
      <path d={path} className="rl-path" />
      {Array.from({ length: 12 }, (_, pc) => {
        const q = at(pc);
        const l = at(pc, R + 21);
        const i = pos.get(pc);
        const placed = i !== undefined;
        const isNow = props.now !== null && i === props.now % 12;
        return (
          <g
            key={pc}
            className={'rl-pt' + (placed ? ' is-placed' : '') + (isNow ? ' is-now' : '') + (i === 0 ? ' is-first' : '')}
            onClick={props.building && props.onPick ? () => props.onPick!(pc) : undefined}
            role={props.building ? 'button' : undefined}
            aria-label={props.building ? `Add ${PC_NAMES[pc]}` : undefined}
          >
            <circle cx={l.x} cy={l.y} r={14} className="rl-hit" />
            <text x={l.x} y={l.y + 4} textAnchor="middle" className="rl-name">
              {props.labels === 'names' ? PC_NAMES[pc] : pcNum(pc)}
            </text>
            <circle cx={q.x} cy={q.y} r={placed ? 9 : 3} className="rl-dot" />
            {placed && (
              <text x={q.x} y={q.y + 3.5} textAnchor="middle" className="rl-ord">
                {i! + 1}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function MatrixGrid({ row, f, setF, labels, now }: { row: Row; f: Form; setF: (f: Form) => void; labels: Labels; now: number | null }) {
  const { cells, rowN, colN } = matrix(row);
  const lit = formCells(row, f);
  const litKey = new Map(lit.map(([i, j], k) => [i * 12 + j, k]));
  const C = 22;
  const M = 30;
  const W = M * 2 + C * 12;
  const lab = (pc: number) => (labels === 'names' ? PC_NAMES[pc] : pcNum(pc));
  const pick = (type: FormType, n: number) => setF({ type, n });
  const on = (type: FormType, n: number) => f.type === type && f.n === n;
  return (
    <svg viewBox={`0 0 ${W} ${W}`} className="w-plot rl-matrix" role="img" aria-label={`Twelve-tone matrix; ${formLabel(f)} highlighted`}>
      {rowN.map((n, i) => (
        <g key={'r' + i}>
          <text x={M - 4} y={M + i * C + 15} textAnchor="end" className={'rl-lab' + (on('P', n) ? ' is-on' : '')} onClick={() => pick('P', n)}>
            P{n}
          </text>
          <text x={M + 12 * C + 4} y={M + i * C + 15} className={'rl-lab' + (on('R', n) ? ' is-on' : '')} onClick={() => pick('R', n)}>
            R{n}
          </text>
        </g>
      ))}
      {colN.map((n, j) => (
        <g key={'c' + j}>
          <text x={M + j * C + C / 2} y={M - 8} textAnchor="middle" className={'rl-lab' + (on('I', n) ? ' is-on' : '')} onClick={() => pick('I', n)}>
            I{n}
          </text>
          <text x={M + j * C + C / 2} y={M + 12 * C + 16} textAnchor="middle" className={'rl-lab' + (on('RI', n) ? ' is-on' : '')} onClick={() => pick('RI', n)}>
            RI{n}
          </text>
        </g>
      ))}
      {cells.map((rowCells, i) =>
        rowCells.map((pc, j) => {
          const k = litKey.get(i * 12 + j);
          const isLit = k !== undefined;
          return (
            <g key={i * 12 + j}>
              <rect
                x={M + j * C + 1}
                y={M + i * C + 1}
                width={C - 2}
                height={C - 2}
                rx={3}
                className={'rl-cell' + (isLit ? ' is-lit' : '') + (isLit && now === k ? ' is-now' : '') + (i === 0 || j === 0 ? ' is-edge' : '')}
              />
              <text x={M + j * C + C / 2} y={M + i * C + 15} textAnchor="middle" className={'rl-cell-t' + (isLit ? ' is-lit' : '')}>
                {lab(pc)}
              </text>
            </g>
          );
        }),
      )}
    </svg>
  );
}

function MiniRoll({ midis, now, row, pcs, serial }: { midis: number[]; now: number | null; row: Row; pcs: number[]; serial: boolean }) {
  const W = 680;
  const H = 120;
  const durs = pcs.map((pc) => (serial ? serialParams(row, pc).dur32 : 4));
  const levels = pcs.map((pc) => (serial ? serialParams(row, pc).level : 6));
  const total = durs.reduce((a, b) => a + b, 0);
  const lo = Math.min(...midis) - 2;
  const hi = Math.max(...midis) + 2;
  const x = scale(0, total, 40, W - 8);
  const y = scale(lo, hi, H - 14, 10);
  let u = 0;
  const cs: number[] = [];
  for (let m = Math.ceil(lo / 12) * 12; m <= hi; m += 12) cs.push(m);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Piano roll of the notes as played">
      {cs.map((m) => (
        <g key={m}>
          <line x1={40} x2={W - 8} y1={y(m)} y2={y(m)} className="stroke-grid" />
          <text x={34} y={y(m) + 4} textAnchor="end" className="w-tick">
            {midiName(m)}
          </text>
        </g>
      ))}
      {midis.map((m, i) => {
        const x0 = x(u);
        u += durs[i];
        const w = Math.max(3, x(u) - x0 - 3);
        return (
          <g key={i}>
            <rect x={x0} y={r2(y(m) - 5)} width={r2(w)} height={10} rx={2} className={'note-bar' + (now === i ? ' is-now' : '')} style={serial ? { opacity: r2(0.3 + (levels[i] / 11) * 0.7) } : undefined} />
            {serial && w > 22 && (
              <text x={r2(x0 + 2)} y={r2(y(m) - 8)} className="w-tick rl-dyn">
                {DYNAMICS[levels[i]]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------- compare view ----------

function CompareView(p: {
  row: Row;
  tuneId: string;
  setTuneId: (id: string) => void;
  playing: string | null;
  step: number | null;
  labels: Labels;
  rowOptions: { value: string; label: string }[];
  presetId: string;
  choosePreset: (id: string) => void;
  onPlay: (id: string, notes: Note[]) => void;
}) {
  const tune = tuneById(p.tuneId);
  const versions = [
    { id: 'tonal', label: tune.name, notes: tune.notes },
    { id: 'row', label: 'Same rhythm, row pitches', notes: rowVersion(tune.notes, p.row) },
  ];
  return (
    <>
      <div className="w-controls">
        <Segmented label="Tune" value={p.tuneId} options={TUNE_IDS.map((id) => ({ value: id, label: tuneById(id).name }))} onChange={p.setTuneId} />
      </div>
      <div className="w-controls">
        <Segmented label="Row" value={p.presetId} options={p.rowOptions} onChange={p.choosePreset} />
      </div>
      <div className="rl-compare">
        {versions.map((v) => {
          const prof = tonalProfile(v.notes);
          return (
            <div key={v.id} className="rl-version">
              <div className="w-controls">
                <PlayButton playing={p.playing === v.id} onClick={() => p.onPlay(v.id, v.notes)} label={p.playing === v.id ? 'Stop' : v.label} />
              </div>
              <PcBars dist={prof.dist} tonicPc={prof.best.tonicPc} minor={prof.best.minor} labels={p.labels} nowPc={p.playing === v.id && p.step !== null && v.notes[p.step] ? mod12(v.notes[p.step][0]) : null} />
              <div className="w-controls">
                <Readout label="Best key">
                  {prof.best.name}, <em>r</em> = {prof.best.r.toFixed(2)}
                </Readout>
                <Readout label="Runner-up">
                  {prof.second.name}, {prof.second.r.toFixed(2)}
                </Readout>
                <Readout label="Pitch classes used">{prof.used} of 12</Readout>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function PcBars({ dist, tonicPc, minor, labels, nowPc }: { dist: number[]; tonicPc: number; minor: boolean; labels: Labels; nowPc: number | null }) {
  const W = 340;
  const H = 140;
  const bw = (W - 20) / 12;
  const prof = rotated(minor ? KK_MINOR : KK_MAJOR, tonicPc);
  const maxD = Math.max(...dist, 0.01);
  const pMin = Math.min(...prof);
  const pMax = Math.max(...prof);
  const y = scale(0, maxD, H - 22, 10);
  // scale the profile so its range spans the bars' range (correlation ignores scale and offset)
  const py = (v: number) => scale(pMin, pMax, H - 22 - (H - 32) * 0.08, 10 + (H - 32) * 0.05)(v);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Time spent on each pitch class, with the best key profile">
      {dist.map((d, pc) => (
        <g key={pc}>
          <rect x={r2(10 + pc * bw + 2)} y={y(d)} width={r2(bw - 4)} height={r2(H - 22 - y(d))} rx={2} className={'rl-bar' + (pc === tonicPc ? ' is-tonic' : '') + (pc === nowPc ? ' is-now' : '')} />
          <text x={r2(10 + pc * bw + bw / 2)} y={H - 7} textAnchor="middle" className="w-tick">
            {labels === 'names' ? PC_NAMES[pc] : pcNum(pc)}
          </text>
        </g>
      ))}
      <path d={prof.map((v, pc) => `${pc ? 'L' : 'M'}${r2(10 + pc * bw + bw / 2)},${py(v)}`).join(' ')} className="rl-prof" />
      {prof.map((v, pc) => (
        <circle key={pc} cx={r2(10 + pc * bw + bw / 2)} cy={py(v)} r={3} className="rl-prof-dot" />
      ))}
    </svg>
  );
}

// ---------- quiz view ----------

const ANSWERS: { value: QuizAnswer; label: string }[] = [
  { value: 'P', label: 'P: same row, transposed' },
  { value: 'I', label: 'I: inverted' },
  { value: 'R', label: 'R: backwards' },
  { value: 'RI', label: 'RI: inverted and backwards' },
  { value: 'X', label: 'A different row' },
];

function QuizView(p: {
  quiz: Quiz;
  guess: QuizAnswer | null;
  score: { right: number; total: number };
  playing: string | null;
  step: number | null;
  labels: Labels;
  onPlay: () => void;
  onGuess: (g: QuizAnswer) => void;
  onNext: () => void;
}) {
  const { quiz, guess } = p;
  const right = guess === quiz.answer;
  const now = p.playing === 'quiz' ? p.step : null;
  const answerText = quiz.answer === 'X' ? 'a different row' : `${quiz.answer}${quiz.n}, the ${FORM_NAMES[quiz.answer].toLowerCase()} transposed up ${quiz.n}`;
  return (
    <>
      <div className="w-controls">
        <PlayButton playing={p.playing === 'quiz'} onClick={p.onPlay} label={p.playing === 'quiz' ? 'Stop' : 'Play row, then mystery'} />
        <Readout label="Score">
          {p.score.right} / {p.score.total}
          {p.score.total > 0 && ` (${Math.round((100 * p.score.right) / p.score.total)}%)`}
        </Readout>
        {now !== null && <Readout label="Now">{now < 12 ? `the row, note ${now + 1}` : `the mystery, note ${now - 11}`}</Readout>}
      </div>
      <div className="w-quiz-answers">
        {ANSWERS.map((a) => (
          <button
            type="button"
            key={a.value}
            disabled={!!guess}
            className={'w-quiz-btn' + (guess && a.value === quiz.answer ? ' is-right' : '') + (guess === a.value && !right ? ' is-wrong' : '')}
            onClick={() => p.onGuess(a.value)}
          >
            {a.label}
          </button>
        ))}
      </div>
      {guess && (
        <>
          <p className={'w-note ' + (right ? 'w-quiz-ok' : 'w-quiz-no')}>
            {right ? 'Right: ' : 'Not quite: '}it was {answerText}. The solid line is the mystery, the faint one the row it was compared with.
          </p>
          <div className="rl-quizclock">
            <Clock order={quiz.mystery} ghost={quiz.row} now={null} labels={p.labels} title="Mystery (row faint)" />
          </div>
          <div className="w-controls">
            <button type="button" className="w-chip" onClick={p.onNext}>
              Next question
            </button>
          </div>
        </>
      )}
    </>
  );
}
