// Performance by rule: an eight-bar period played by a simplified version of
// the KTH performance rules (src/lib/expression.ts). Each rule has a weight;
// the performance is their sum. The roll shows performed time across, with
// the deadpan version ghosted underneath; note height shows loudness.

import { useCallback, useMemo, useRef, useState } from 'react';
import { RULES, DEFAULTS, ZERO, performRules, summarize, timeAt, type RuleId, type Weights } from '../../lib/expression';
import { parseSymbol, QUALITIES } from '../../lib/harmony';
import { assemble } from '../../lib/phrase';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

const BPM = 92;
const THEME = assemble(['bi', 'hc', 'bi', 'pac']);

type PresetId = 'deadpan' | 'rules' | 'double' | 'custom';
const PRESETS: { id: PresetId; label: string; k?: Weights }[] = [
  { id: 'deadpan', label: 'Deadpan', k: ZERO },
  { id: 'rules', label: 'All rules', k: DEFAULTS },
  { id: 'double', label: 'All doubled', k: { arch: 2, ritard: 2, contrast: 2, high: 2, punct: 2 } },
  { id: 'custom', label: 'Custom' },
];

const gainOf = (db: number) => 0.2 * Math.pow(10, db / 20);

function chord(r: Run, sym: string, t: number, len: number, db: number, last: boolean) {
  const c = parseSymbol(sym);
  const semis = QUALITIES[c.q].semis;
  const soft = { attack: 0.015, release: last ? 0.9 : 0.18, wave: 'triangle' as OscillatorType };
  const g = Math.pow(10, db / 20);
  note(r, { f: midiToHz(36 + c.rootPc), t, dur: len * 0.92, gain: 0.1 * g, ...soft });
  semis
    .map((s) => 52 + ((((c.rootPc + s - 52) % 12) + 12) % 12))
    .forEach((m) => note(r, { f: midiToHz(m), t, dur: len * 0.92, gain: 0.035 * g, ...soft }));
}

export default function ExpressionLab(props: { title?: string; preset?: PresetId }) {
  const [presetId, setPresetId] = useState<PresetId>(props.preset ?? 'rules');
  const [k, setK] = useState<Weights>(PRESETS.find((p) => p.id === (props.preset ?? 'rules'))?.k ?? DEFAULTS);
  const [chords, setChords] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  const perf = useMemo(() => performRules(THEME.notes, BPM, k), [k]);
  const dead = useMemo(() => performRules(THEME.notes, BPM, ZERO), []);
  const sum = summarize(perf);

  const run = useRef<Run | null>(null);
  const raf = useRef(0);
  const stop = useCallback(() => {
    run.current?.stop(0.08);
    run.current = null;
    cancelAnimationFrame(raf.current);
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.12);
    run.current = r;
    const wave = harmonicWave(r.ctx, 10, 1.3);
    perf.forEach((p) => {
      if (p.midi) note(r, { f: midiToHz(p.midi), t: r.t0 + p.t, dur: p.dur, gain: gainOf(p.db), attack: 0.012, release: 0.14, wave });
    });
    if (chords) {
      THEME.chords.forEach((sym, i) => {
        const a = timeAt(perf, i * 4);
        const b = timeAt(perf, i * 4 + 4);
        const near = perf.find((p) => p.pos <= i * 4 && i * 4 < p.pos + p.len) ?? perf[0];
        chord(r, sym, r.t0 + a, b - a, near.db * 0.6, i === THEME.chords.length - 1);
      });
    }
    const end = r.t0 + sum.total + 0.8;
    const frame = () => {
      if (!run.current) return;
      const t = r.ctx.currentTime;
      if (t >= end) return stop();
      setNow(t - r.t0);
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    setPlaying(true);
  };

  const choosePreset = (id: PresetId) => {
    if (playing) stop();
    setPresetId(id);
    const p = PRESETS.find((q) => q.id === id);
    if (p?.k) setK(p.k);
  };
  const setRule = (id: RuleId, v: number) => {
    if (playing) stop();
    setPresetId('custom');
    setK((old) => ({ ...old, [id]: v }));
  };

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Performance by rule'}
      caption={
        <>
          An eight-bar theme (the period from the phrase lab: two four-bar phrases, the first ending on a half cadence,
          the second on a full cadence) played by rules. Each rule reads the score and adjusts every note; its weight sets
          how much (1 is the rule's default, 0 turns it off), and the performance is the sum. The rules are simplified
          versions of five from the KTH rule system (Sundberg, Friberg and colleagues), and the amounts are illustrative,
          not fitted to any pianist. In the roll, time runs left to right in seconds: grey outlines are the deadpan
          performance, filled bars this one; a taller bar is louder. The strip underneath shows the local tempo of every
          note (line) and its loudness relative to deadpan (bars).
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Segmented label="Preset" value={presetId} options={PRESETS.map((p) => ({ value: p.id, label: p.label }))} onChange={choosePreset} />
        <Segmented label="Chords" value={chords ? 'on' : 'off'} options={[{ value: 'on', label: 'With chords' }, { value: 'off', label: 'Melody only' }]} onChange={(v) => setChords(v === 'on')} />
      </div>
      <ExpressionRoll perf={perf} dead={dead} now={now} />
      <div className="w-readouts">
        <Readout label="Length">
          {sum.total.toFixed(1)} s (deadpan {summarize(dead).total.toFixed(1)} s)
        </Readout>
        <Readout label="Tempo range">
          {Math.round(sum.bpmLo)}–{Math.round(sum.bpmHi)} BPM (written {BPM})
        </Readout>
        <Readout label="Loudness range">
          {sum.dbHi - sum.dbLo < 0.05 ? 'flat' : `${(sum.dbHi - sum.dbLo).toFixed(1)} dB`}
        </Readout>
      </div>
      <div className="w-controls xp-rules">
        {RULES.map((rule) => (
          <Slider key={rule.id} label={rule.label} min={0} max={2} step={0.1} value={k[rule.id]} onChange={(v) => setRule(rule.id, v)} display={`k = ${k[rule.id].toFixed(1)}`} />
        ))}
      </div>
      <ul className="w-note xp-blurbs">
        {RULES.map((rule) => (
          <li key={rule.id}>
            <strong>{rule.label}:</strong> {rule.blurb}
          </li>
        ))}
      </ul>
    </Widget>
  );
}

function ExpressionRoll(props: { perf: ReturnType<typeof performRules>; dead: ReturnType<typeof performRules>; now: number | null }) {
  const W = 680;
  const X0 = 40;
  const X1 = W - 10;
  const RT = 10;
  const RB = 170;
  const ST = 196;
  const SB = 276;
  const H = 300;
  const end = (ps: typeof props.perf) => (ps.length ? ps[ps.length - 1].t + ps[ps.length - 1].ioi : 1);
  const span = Math.max(end(props.perf), end(props.dead));
  const x = (t: number) => r2(X0 + (t / span) * (X1 - X0));
  const pitches = props.perf.filter((p) => p.midi).map((p) => p.midi);
  const lo = Math.min(...pitches) - 2;
  const hi = Math.max(...pitches) + 2;
  const y = (m: number) => r2(RT + ((hi - m) / (hi - lo)) * (RB - RT));
  const bpmLo = 50;
  const bpmHi = 130;
  const yb = (v: number) => r2(ST + ((bpmHi - Math.max(bpmLo, Math.min(bpmHi, v))) / (bpmHi - bpmLo)) * (SB - ST));
  const mid = (ST + SB) / 2;
  const tempoPath = props.perf.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${yb(p.bpm)} L${x(p.t + p.ioi)},${yb(p.bpm)}`).join(' ');
  const seconds = Array.from({ length: Math.floor(span) + 1 }, (_, s) => s).filter((s) => s % 2 === 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Piano roll of the performance against the deadpan version, with local tempo and loudness">
      {seconds.map((s) => (
        <g key={s}>
          <line x1={x(s)} x2={x(s)} y1={RT} y2={SB} className="stroke-grid" />
          <text x={x(s)} y={H - 6} textAnchor="middle" className="w-tick">
            {s} s
          </text>
        </g>
      ))}
      {props.dead.map((p, i) =>
        p.midi ? <rect key={`d${i}`} x={x(p.t)} y={y(p.midi) - 4} width={r2(x(p.t + p.dur) - x(p.t))} height={8} rx={2} className="xp-ghost" /> : null,
      )}
      {props.perf.map((p, i) => {
        if (!p.midi) return null;
        const h = r2(Math.max(3, 8 * Math.pow(10, p.db / 20)));
        const on = props.now !== null && props.now >= p.t && props.now < p.t + p.dur;
        return <rect key={i} x={x(p.t)} y={r2(y(p.midi) - h / 2)} width={r2(x(p.t + p.dur) - x(p.t))} height={h} rx={2} className={'xp-note' + (on ? ' is-now' : '')} />;
      })}
      {/* tempo and loudness strip */}
      <line x1={X0} x2={X1} y1={yb(BPM)} y2={yb(BPM)} className="stroke-grid dashed" />
      <text x={X0 - 4} y={yb(BPM) + 4} textAnchor="end" className="w-tick">
        {BPM}
      </text>
      <text x={X0 - 4} y={yb(bpmHi) + 8} textAnchor="end" className="w-tick">
        {bpmHi}
      </text>
      <text x={X0 - 4} y={yb(bpmLo)} textAnchor="end" className="w-tick">
        {bpmLo}
      </text>
      {props.perf.map((p, i) => {
        const hgt = r2(p.db * 4);
        return (
          <rect
            key={`b${i}`}
            x={r2(x(p.t) + 1)}
            y={r2(hgt > 0 ? mid - hgt : mid)}
            width={r2(Math.max(1, x(p.t + p.ioi) - x(p.t) - 2))}
            height={r2(Math.abs(hgt))}
            className="xp-db"
          />
        );
      })}
      <path d={tempoPath} className="stroke-a" />
      <text x={X1 - 4} y={ST - 4} textAnchor="end" className="w-tick halo">
        <tspan className="key-a">— tempo (BPM)</tspan> · <tspan className="key-b">▮ louder / softer</tspan>
      </text>
      {props.now !== null && <line x1={x(props.now)} x2={x(props.now)} y1={RT} y2={SB} className="stroke-b" />}
    </svg>
  );
}
