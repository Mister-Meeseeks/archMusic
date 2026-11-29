// Phrase lab (chapter 5.1). Two modes:
// - "build": four two-bar slots make an eight-bar theme. Fill each slot from a
//   palette of units (a basic idea, the idea answered on V, a continuation, and
//   a contrasting idea with four different cadences), optionally add a two-bar
//   extension, and hear the result. The rows above the roll show what the
//   slots add up to (period, sentence, or neither) as the model in
//   src/lib/phrase.ts classifies them; the meters under each unit show its
//   cadence's boundary strength and closure.
// - "boundaries": play a tune and mark where you hear a group end (tap the roll
//   between two notes, or press the button while it plays), then reveal the
//   boundary cues of a simplified Lerdahl–Jackendoff model and compare.
//
// Reusable: <PhraseLab initialMode="boundaries" tune="..."> works for any tune
// in src/lib/melodies.ts, or "built" for the theme from the build mode.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseSymbol, QUALITIES } from '../../lib/harmony';
import { tuneById, type Note } from '../../lib/melodies';
import {
  assemble,
  BAR,
  boundaryCues,
  CADENCE_INFO,
  classify,
  compareMarks,
  CUES,
  PRESETS,
  UNITS,
  unitById,
  type UnitId,
} from '../../lib/phrase';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiName, midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Widget, r2, scale, useAudioOwner } from './ui';

type Mode = 'build' | 'boundaries';
const BPM = 104;
const TUNE_CHOICES = [
  { value: 'built', label: 'Your theme' },
  { value: 'ode', label: 'Ode to Joy' },
  { value: 'twinkle', label: 'Twinkle' },
  { value: 'frere', label: 'Frère Jacques' },
  { value: 'birthday', label: 'Happy Birthday' },
];

export default function PhraseLab(props: { initialMode?: Mode; modes?: Mode[]; preset?: string; tune?: string }) {
  const modes = props.modes ?? ['build', 'boundaries'];
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const p0 = PRESETS.find((p) => p.id === props.preset) ?? PRESETS[0];
  const [slots, setSlots] = useState<UnitId[]>([...p0.slots]);
  const [extension, setExtension] = useState<UnitId | null>(p0.extension);
  const [presetId, setPresetId] = useState<string | null>(p0.id);
  const [sel, setSel] = useState(3);
  const [tuneId, setTuneId] = useState(props.tune ?? (modes.includes('build') ? 'built' : 'ode'));
  const [marks, setMarks] = useState<number[]>([]);
  const [showModel, setShowModel] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);
  const clock = useRef<{ t0: number; eighth: number } | null>(null);

  const built = useMemo(() => assemble(slots, extension), [slots, extension]);
  const verdict = useMemo(() => classify(slots, extension), [slots, extension]);

  // boundaries mode: the tune being marked
  const useBuilt = tuneId === 'built';
  const tune = useMemo(() => {
    if (useBuilt) return { notes: built.notes, chords: built.chords, bpm: BPM, name: 'your theme' };
    const t = tuneById(tuneId);
    return { notes: t.notes, chords: null as string[] | null, bpm: t.bpm ?? BPM, name: t.name };
  }, [useBuilt, tuneId, built]);
  const gaps = useMemo(() => boundaryCues(tune.notes), [tune.notes]);
  const cmp = compareMarks(gaps, marks);

  const stop = useCallback(() => {
    run.current?.stop(0.12);
    run.current = null;
    clock.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [mode, slots, extension, tuneId, stop]);
  useEffect(() => {
    setMarks([]);
    setShowModel(false);
  }, [tuneId, mode, mode === 'boundaries' && useBuilt ? built.notes : null]);

  const play = () => {
    if (playing || run.current) return stop();
    const notes = mode === 'build' ? built.notes : tune.notes;
    const chords = mode === 'build' ? built.chords : tune.chords;
    const bpm = mode === 'build' ? BPM : tune.bpm;
    const r = startRun(0.1);
    run.current = r;
    const eighth = 30 / bpm;
    clock.current = { t0: r.t0, eighth };
    const lead = (r.t0 - r.ctx.currentTime) * 1000;
    const wave = harmonicWave(r.ctx, 8, 1.5);
    let u = 0;
    notes.forEach(([m, d], i) => {
      const t = r.t0 + u * eighth;
      const last = i === notes.length - 1;
      if (m) note(r, { f: midiToHz(m), t, dur: d * eighth * (last ? 1 : 0.86), gain: 0.2, attack: 0.008, release: last ? 0.6 : 0.12, wave });
      timers.current.push(window.setTimeout(() => setNow(i), lead + u * eighth * 1000));
      u += d;
    });
    if (chords) chords.forEach((sym, k) => block(r, sym, r.t0 + k * 4 * eighth, 4 * eighth, k === chords.length - 1));
    timers.current.push(window.setTimeout(() => stop(), lead + (u * eighth + 0.8) * 1000));
    setPlaying(true);
  };

  const choosePreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPresetId(id);
    setSlots([...p.slots]);
    setExtension(p.extension);
  };
  const putUnit = (id: UnitId) => {
    const s = [...slots];
    s[sel] = id;
    setSlots(s);
    setPresetId(null);
  };

  const toggleMark = (i: number) => setMarks((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i].sort((a, b) => a - b)));
  const tapNow = () => {
    const c = clock.current;
    if (!c || !run.current) return;
    const u = (run.current.ctx.currentTime - c.t0) / c.eighth;
    // the gap the listener just heard: the latest gap at or before now (allowing a little reaction time)
    let best: number | null = null;
    for (const g of gaps) if (g.u <= u + 0.5) best = g.i;
    if (best !== null && !marks.includes(best)) setMarks([...marks, best].sort((a, b) => a - b));
  };

  const preset = PRESETS.find((p) => p.id === presetId);
  const n = built.units.length;
  const cols = { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };

  return (
    <Widget
      kicker="Lab"
      title={mode === 'build' ? 'Build a theme from two-bar units' : 'Where does a group end?'}
      caption={
        mode === 'build' ? (
          <>
            Eight bars of 4/4 in C major, built from four two-bar units (the slot cards). The rows above the roll name
            what the slots add up to, using simplified versions of the textbook definitions of the period and the
            sentence. The roll shows exactly the notes that play (pitch up, time across); chord symbols sit under each
            half bar. The dots over the bar numbers are the hypermeter: big for the strongest bars, small for the weakest. Under each unit, <strong>boundary</strong> is how clearly its ending
            marks the end of a group and <strong>closure</strong> is how finished it sounds. Those two numbers are a
            conventional ranking of cadences turned into bars, not measurements.
          </>
        ) : (
          <>
            Tap the roll between two notes wherever you hear a group end, or press <em>Mark a boundary</em> while it
            plays. Then show the model: the bars between the notes are a simplified version of Lerdahl and
            Jackendoff's grouping rules, adding up local cues (a rest, a long note, a leap, a change of note length, the
            opening coming back, a held tonic). Outlined bars are the model's boundaries. It knows nothing about
            harmony or style, so expect it to disagree with you in places; where it does is the interesting part.
          </>
        )
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        {modes.length > 1 && (
          <Segmented
            label="Lab"
            value={mode}
            options={[
              { value: 'build', label: 'Build' },
              { value: 'boundaries', label: 'Boundaries' },
            ].filter((o) => modes.includes(o.value as Mode)) as { value: Mode; label: string }[]}
            onChange={setMode}
          />
        )}
        {mode === 'boundaries' && (
          <button type="button" className="w-chip" disabled={!playing} onClick={tapNow}>
            Mark a boundary
          </button>
        )}
      </div>

      {mode === 'build' ? (
        <>
          <div className="w-controls">
            <Segmented label="Example" value={presetId ?? ''} options={PRESETS.map((p) => ({ value: p.id, label: p.label }))} onChange={choosePreset} />
          </div>

          <div className="ph-stack">
            <div className="ph-row" style={cols}>
              <div className={'ph-verdict is-' + verdict.type} style={{ gridColumn: `1 / span ${n}` }}>
                {verdict.name}
              </div>
            </div>
            <div className="ph-row" style={cols}>
              <div className="ph-half" style={{ gridColumn: '1 / span 2' }}>{verdict.halves[0]}</div>
              <div className="ph-half" style={{ gridColumn: '3 / span 2' }}>{verdict.halves[1]}</div>
              {n > 4 && <div className="ph-half is-ext">extension</div>}
            </div>
            <div className="ph-row" style={cols} role="radiogroup" aria-label="Choose a slot to fill">
              {built.units.map((u, k) => {
                const isExt = k >= 4;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={sel === k}
                    disabled={isExt}
                    className={'ph-slot' + (sel === k && !isExt ? ' is-sel' : '') + (isExt ? ' is-ext' : '')}
                    onClick={() => setSel(k)}
                  >
                    <span className="ph-slot-bars">
                      bars {k * 2 + 1}–{k * 2 + 2}
                    </span>
                    <span className="ph-slot-unit">{u.label}</span>
                    {!isExt && verdict.parts[k] && <span className="ph-slot-role">{verdict.parts[k]}</span>}
                  </button>
                );
              })}
            </div>
            <BuildRoll notes={built.notes} chords={built.chords} bars={built.bars} now={now} />
            <div className="ph-row" style={cols} aria-label="Boundary strength and closure of each unit's ending">
              {built.units.map((u, k) => {
                const c = CADENCE_INFO[u.cadence];
                return (
                  <div key={k} className="ph-meter">
                    <span className="ph-cad" title={c.name}>
                      {c.short}
                    </span>
                    <span className="ph-mrow">
                      <span className="ph-mlabel">boundary</span>
                      <span className="ph-track">
                        <span className="ph-fill is-b" style={{ width: `${Math.round(c.boundary * 100)}%` }} />
                      </span>
                    </span>
                    <span className="ph-mrow">
                      <span className="ph-mlabel">closure</span>
                      <span className="ph-track">
                        <span className="ph-fill is-c" style={{ width: `${Math.round(c.closure * 100)}%` }} />
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="w-controls">
            <span className="w-label">Bars {sel * 2 + 1}–{sel * 2 + 2}:</span>
            <div className="w-chips">
              {UNITS.map((u) => (
                <button key={u.id} type="button" title={u.blurb} className={'w-chip' + (slots[sel] === u.id ? ' is-on' : '')} aria-pressed={slots[sel] === u.id} onClick={() => putUnit(u.id)}>
                  {u.label}
                </button>
              ))}
            </div>
          </div>
          <div className="w-controls">
            <button
              type="button"
              className={'w-chip' + (extension ? ' is-on' : '')}
              aria-pressed={!!extension}
              onClick={() => {
                setExtension(extension ? null : 'pac');
                setPresetId(null);
              }}
            >
              + Two more bars (cadence again)
            </button>
          </div>
          <p className="w-note">
            <strong>{verdict.name}.</strong> {verdict.explain}
          </p>
          <p className="w-note ph-muted">
            Bars {sel * 2 + 1}–{sel * 2 + 2}: {unitById(slots[sel]).blurb}
            {preset ? ` (${preset.label}: ${preset.blurb})` : ''}
          </p>
        </>
      ) : (
        <>
          <div className="w-controls">
            <Segmented
              label="Tune"
              value={tuneId}
              options={TUNE_CHOICES.filter((t) => t.value !== 'built' || modes.includes('build'))}
              onChange={setTuneId}
            />
          </div>
          <MarkRoll notes={tune.notes} gaps={gaps} marks={marks} showModel={showModel} now={now} onToggle={toggleMark} />
          <div className="w-controls">
            <button type="button" className={'w-chip' + (showModel ? ' is-on' : '')} aria-pressed={showModel} onClick={() => setShowModel(!showModel)}>
              {showModel ? 'Hide the model' : 'Show the model'}
            </button>
            <button type="button" className="w-chip" disabled={!marks.length} onClick={() => setMarks([])}>
              Clear my marks
            </button>
            <Readout label="Your marks">{marks.length}</Readout>
            {showModel && (
              <>
                <Readout label="Model's boundaries">{cmp.peaks.length}</Readout>
                <Readout label="Agree">{cmp.hit}</Readout>
              </>
            )}
          </div>
          {showModel && (
            <ul className="ph-cuelist">
              {gaps
                .filter((g) => g.peak)
                .map((g) => (
                  <li key={g.i} className={marks.includes(g.i) ? 'is-hit' : ''}>
                    <span className="ph-cuebar">bar {Math.floor(g.u / BAR) + 1}</span>{' '}
                    {g.cues.map((c) => CUES.find((x) => x.id === c)!.label.toLowerCase()).join(', ')}
                    {marks.includes(g.i) ? ' · you marked it' : ''}
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </Widget>
  );
}

// ---------- audio ----------

function block(r: Run, sym: string, t: number, len: number, last: boolean) {
  const c = parseSymbol(sym);
  const semis = QUALITIES[c.q].semis;
  const soft = { attack: 0.012, release: last ? 0.7 : 0.16, wave: 'triangle' as OscillatorType };
  const bass = 36 + c.rootPc;
  const mid = semis.map((s) => 52 + ((((c.rootPc + s - 52) % 12) + 12) % 12)).sort((a, b) => a - b);
  note(r, { f: midiToHz(bass), t, dur: len * 0.9, gain: 0.12, ...soft });
  mid.forEach((m) => note(r, { f: midiToHz(m), t, dur: len * 0.9, gain: 0.04, ...soft }));
}

// ---------- displays ----------

function place(n: Note[]) {
  let u = 0;
  return n.map(([m, d], i) => {
    const p = { m, u, d, i };
    u += d;
    return p;
  });
}

/** Hypermetric weight of a bar in a regular four-bar hypermeter (bar 1 strongest). */
const hyperWeight = (bar: number) => (bar % 4 === 0 ? 3 : bar % 2 === 0 ? 2 : 1);

function BuildRoll({ notes, chords, bars, now }: { notes: Note[]; chords: string[]; bars: number; now: number | null }) {
  const W = 680;
  const H = 190;
  const total = bars * BAR;
  const x = scale(0, total, 0, W);
  const ps = place(notes);
  const all = notes.map(([m]) => m).filter((m) => m > 0);
  const lo = Math.min(...all) - 2;
  const hi = Math.max(...all) + 2;
  const y = scale(lo, hi, H - 34, 34);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Piano roll of the assembled theme, with bar numbers, hypermeter, and chords">
      {Array.from({ length: bars }, (_, b) => (
        <g key={b}>
          {b > 0 && <line x1={x(b * BAR)} x2={x(b * BAR)} y1={6} y2={H - 26} className={b % 2 === 0 ? 'ph-unitline' : 'stroke-grid'} />}
          {b >= 8 && <rect x={x(b * BAR)} y={6} width={r2(x(BAR) - x(0))} height={H - 32} className="ph-extband" />}
          <text x={r2(x(b * BAR) + 6)} y={16} className="w-tick">
            {b + 1}
          </text>
          <circle cx={r2(x(b * BAR) + 24)} cy={12} r={[0, 2, 3, 4.5][hyperWeight(b)]} className={'ph-hyper' + (b >= 8 ? ' is-ext' : '')} />
        </g>
      ))}
      {[60, 72].filter((m) => m > lo && m < hi).map((m) => (
        <text key={m} x={W - 4} y={r2(y(m) - 3)} textAnchor="end" className="w-tick">
          {midiName(m)}
        </text>
      ))}
      {ps
        .filter((p) => p.m > 0)
        .map((p) => (
          <rect
            key={p.i}
            x={r2(x(p.u) + 1)}
            y={r2(y(p.m) - 4)}
            width={r2(Math.max(2, x(p.u + p.d) - x(p.u) - 2))}
            height={8}
            rx={2}
            className={'note-bar' + (now === p.i ? ' is-now' : '')}
          />
        ))}
      {chords.map((c, k) => (
        <text key={k} x={r2(x(k * 4) + 4)} y={H - 10} className="dev-chord">
          {c}
        </text>
      ))}
    </svg>
  );
}

function MarkRoll(props: {
  notes: Note[];
  gaps: ReturnType<typeof boundaryCues>;
  marks: number[];
  showModel: boolean;
  now: number | null;
  onToggle: (i: number) => void;
}) {
  const { notes, gaps, marks, showModel, now, onToggle } = props;
  const W = 680;
  const H = 210;
  const ps = place(notes);
  const total = Math.max(16, ps.reduce((a, p) => Math.max(a, p.u + p.d), 0));
  const x = scale(0, total, 6, W - 6);
  const pitched = notes.map(([m]) => m).filter((m) => m > 0);
  const lo = Math.min(...pitched) - 2;
  const hi = Math.max(...pitched) + 2;
  const y = scale(lo, hi, H - 70, 22);
  const base = H - 14;
  const barMax = 46;
  const bars = Math.ceil(total / BAR);
  // hit areas: from the middle of the note before the gap to the middle of the note after it
  const mid = (i: number) => {
    const p = ps[i];
    return p.u + p.d / 2;
  };
  const prevPitched = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (ps[k].m > 0) return k;
    return 0;
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot is-clickable" role="img" aria-label="Piano roll of the tune; tap between notes to mark a boundary">
      {Array.from({ length: bars }, (_, b) => (
        <g key={b}>
          {b > 0 && <line x1={x(b * BAR)} x2={x(b * BAR)} y1={6} y2={H - 66} className="stroke-grid" />}
          <text x={r2(x(b * BAR) + 3)} y={14} className="w-tick">
            {b + 1}
          </text>
        </g>
      ))}
      <line x1={6} x2={W - 6} y1={base} y2={base} className="stroke-grid" />
      {ps
        .filter((p) => p.m > 0)
        .map((p) => (
          <rect
            key={p.i}
            x={r2(x(p.u) + 1)}
            y={r2(y(p.m) - 4)}
            width={r2(Math.max(2, x(p.u + p.d) - x(p.u) - 2))}
            height={8}
            rx={2}
            className={'note-bar' + (now === p.i ? ' is-now' : '')}
          />
        ))}
      {gaps.map((g) => {
        const gx = x(g.u);
        const marked = marks.includes(g.i);
        const h = r2(Math.max(1.5, g.score * barMax));
        return (
          <g key={g.i}>
            {marked && <line x1={gx} x2={gx} y1={20} y2={H - 66} className="ph-mark" />}
            {marked && <path d={`M${r2(gx - 5)},20 L${r2(gx + 5)},20 L${gx},28 Z`} className="ph-mark-head" />}
            {showModel && <rect x={r2(gx - 4)} y={r2(base - h)} width={8} height={h} rx={1.5} className={'ph-cue' + (g.peak ? ' is-peak' : '')} />}
          </g>
        );
      })}
      {showModel && (
        <text x={8} y={base - barMax - 4} className="w-tick">
          model's boundary cues
        </text>
      )}
      {gaps.map((g) => {
        const x0 = x(mid(prevPitched(g.i)));
        const x1 = x(mid(g.i));
        return (
          <rect
            key={'hit' + g.i}
            x={x0}
            y={0}
            width={r2(Math.max(4, x1 - x0))}
            height={H}
            className="ph-hit"
            onClick={() => onToggle(g.i)}
          >
            <title>Mark a boundary before note {g.i + 1}</title>
          </rect>
        );
      })}
    </svg>
  );
}
