// Extended, jazz, and chromatic harmony (chapter 3.7). Three views:
//
//   stack    build a chord upward in thirds: a seventh chord plus a 9th, 11th
//            and 13th, natural or altered; see each tone's role and spelling,
//            the chord symbol, its roughness (chapter 1.5 model), and warnings
//            for the clashing "avoid notes"
//   changes  progressions (ii–V–I, tritone substitution, altered dominants, the
//            major-third cycle, modal vamps, chromatic mediants, planing) voiced
//            like jazz piano: root in the bass, the rest in the middle; the
//            thirds and sevenths (guide tones) are colored and linked, so their
//            stepwise lines are visible
//   reharm   one melody ("Twinkle") under several harmonizations; each melody
//            note is labeled with its role in the chord under it
//
// Model: src/lib/jazz.ts. Every picture is drawn from the same voicings the
// audio plays.

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chordRoughness, harmonic } from '../../lib/dissonance';
import { voiceChord } from '../../lib/harmony';
import {
  BASES,
  type Base,
  DEFAULT_PRESETS,
  type JChord,
  PRESETS,
  REHARMS,
  REHARM_MELODY,
  type Tensions,
  isAltered,
  isGuide,
  isTension,
  parseJazz,
  roleOf,
  roleOfPc,
  spellTone,
  stackSemis,
  stackSymbol,
  stackWarnings,
  upperMotion,
  voiceJazz,
} from '../../lib/jazz';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'stack' | 'changes' | 'reharm';
const MODE_LABEL: Record<Mode, string> = { stack: 'Stacking extensions', changes: 'Progressions', reharm: 'Same tune, new chords' };

const SPEC = harmonic(8, 0.85);
function interaction(midis: number[]): number {
  const freqs = midis.map(midiToHz);
  const self = freqs.reduce((s, f) => s + chordRoughness(SPEC, [f]), 0);
  return chordRoughness(SPEC, freqs) - self;
}
const ROUGH_REF = interaction(voiceChord(36, [0, 4, 7], 0, 'close'));

const INTERVAL_NAMES: Record<number, string> = {
  1: 'up a half step', 2: 'up a whole step', 3: 'up a minor third', 4: 'up a major third', 5: 'up a fourth', 6: 'a tritone',
  7: 'down a fourth', 8: 'down a major third', 9: 'down a minor third', 10: 'down a whole step', 11: 'down a half step',
};
const rootMove = (a: number, b: number) => {
  const d = (b - a + 12) % 12;
  if (d === 0) return 'same root';
  if (d === 5) return 'down a fifth';
  if (d === 7) return 'up a fifth';
  return INTERVAL_NAMES[d];
};

function toneClass(semi: number): string {
  if (semi % 12 === 3 || semi % 12 === 4) return 'jz-g3';
  if (semi % 12 === 10 || semi % 12 === 11) return 'jz-g7';
  if (isTension(semi)) return isAltered(semi) ? 'jz-alt' : 'jz-ten';
  return 'jz-ot';
}

// ---------- playback ----------

type Ev = { midis: number[]; t: number; dur: number; gain: number; mel?: boolean };

function usePlayer() {
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);
  const stop = useCallback(() => {
    run.current?.stop(0.2);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [stop]);
  const play = (events: Ev[], marks: number[], total: number) => {
    const r = startRun(0.1);
    run.current = r;
    const pad = harmonicWave(r.ctx, 10, 1.5);
    const lead = harmonicWave(r.ctx, 6, 1.0);
    for (const e of events) {
      for (const m of e.midis) note(r, { f: midiToHz(m), t: r.t0 + e.t, dur: e.dur, gain: e.gain, attack: e.mel ? 0.015 : 0.03, release: e.mel ? 0.15 : 0.35, wave: e.mel ? lead : pad });
    }
    const ms = (r.t0 - r.ctx.currentTime) * 1000;
    marks.forEach((t, i) => timers.current.push(window.setTimeout(() => setNow(i), ms + t * 1000)));
    timers.current.push(
      window.setTimeout(() => {
        run.current = null;
        setPlaying(false);
        setNow(null);
      }, ms + (total + 1.2) * 1000),
    );
    setPlaying(true);
  };
  return { playing, now, stop, play };
}

// ---------- shared piano roll ----------

const LO = 36;


function Roll(props: { width: number; height: number; beats: number; children: ReactNode; label: string }) {
  return (
    <svg viewBox={`0 0 ${props.width} ${props.height}`} className="w-plot jz-roll" role="img" aria-label={props.label}>
      {props.children}
    </svg>
  );
}

// ---------- stack ----------

function StackView() {
  const [base, setBase] = useState<Base>('G7');
  const [t, setT] = useState<Tensions>({ ninth: 14, eleventh: 0, thirteenth: 21 });
  const p = usePlayer();
  const b = BASES[base];
  const semis = stackSemis(base, t);
  const chord: JChord = { sym: base, root: (b.bassMidi % 12), rootName: b.root, semis, bass: b.bassMidi % 12, bassName: b.root };
  const midis = semis.map((s) => b.bassMidi + s);
  const rough = Math.round((100 * interaction(midis)) / ROUGH_REF);
  const plainRough = Math.round((100 * interaction(b.semis.map((s) => b.bassMidi + s))) / ROUGH_REF);
  const warnings = stackWarnings(base, t);
  const sym = stackSymbol(base, t);

  const change = (next: Partial<Tensions>) => {
    p.stop();
    setT({ ...t, ...next });
  };
  const play = () => {
    if (p.playing) return p.stop();
    const ev: Ev[] = midis.map((m, i) => ({ midis: [m], t: i * 0.22, dur: midis.length * 0.22 - i * 0.22 + 2.2, gain: 0.1 }));
    p.play(ev, midis.map((_, i) => i * 0.22), midis.length * 0.22 + 2.2);
  };

  const W = 340;
  const H = 300;
  const y = (m: number) => r2(H - 22 - ((m - 40) / (70 - 40)) * (H - 44));
  return (
    <>
      <div className="w-controls">
        <PlayButton playing={p.playing} onClick={play} label={p.playing ? 'Stop' : 'Play (up, then together)'} />
        <Segmented label="Seventh chord" value={base} options={(['Cmaj7', 'G7', 'Dm7'] as Base[]).map((v) => ({ value: v, label: v }))} onChange={(v) => (p.stop(), setBase(v))} />
      </div>
      <div className="w-controls">
        <Segmented label="9th" value={t.ninth} options={[{ value: 0, label: 'none' }, { value: 13, label: '♭9' }, { value: 14, label: '9' }, { value: 15, label: '♯9' }]} onChange={(v) => change({ ninth: v as Tensions['ninth'] })} />
        <Segmented label="11th" value={t.eleventh} options={[{ value: 0, label: 'none' }, { value: 17, label: '11' }, { value: 18, label: '♯11' }]} onChange={(v) => change({ eleventh: v as Tensions['eleventh'] })} />
        <Segmented label="13th" value={t.thirteenth} options={[{ value: 0, label: 'none' }, { value: 20, label: '♭13' }, { value: 21, label: '13' }]} onChange={(v) => change({ thirteenth: v as Tensions['thirteenth'] })} />
      </div>
      <div className="jz-stackmain">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-plot jz-stack" role="img" aria-label={`The chord ${sym} as a stack of thirds`}>
          {midis.map((m, i) => {
            const s = semis[i];
            const yy = y(m);
            const lit = p.now !== null && p.now >= i;
            return (
              <g key={i}>
                {i > 0 && (
                  <text x={58} y={r2((yy + y(midis[i - 1])) / 2 + 4)} textAnchor="middle" className="w-tick">
                    {({ 3: 'm3', 4: 'M3', 6: 'TT', 7: 'P5' } as Record<number, string>)[m - midis[i - 1]] ?? `${m - midis[i - 1]} st`}
                  </text>
                )}
                <rect x={80} y={yy - 9} width={150} height={18} rx={9} className={`jz-pill ${toneClass(s)}` + (lit ? ' is-lit' : '')} />
                <text x={92} y={yy + 4} className="jz-role">
                  {roleOf(s, chord)}
                </text>
                <text x={218} y={yy + 4} textAnchor="end" className="jz-name">
                  {spellTone(b.root, s, chord)}
                </text>
                <text x={240} y={yy + 4} className="w-tick">
                  {s === 0 ? 'root' : s < 12 ? 'chord tone' : isAltered(s) ? 'altered tension' : 'tension'}
                </text>
              </g>
            );
          })}
          <text x={80} y={14} className="w-tick">
            low → high; the gap between neighbors at left
          </text>
        </svg>
        <div className="w-readouts jz-readouts">
          <Readout label="Chord symbol">
            <strong>{sym}</strong>
          </Readout>
          <Readout label="Notes">{semis.map((s) => spellTone(b.root, s, chord)).join(' ')}</Readout>
          <Readout label="Roughness">
            {rough}% <span className="muted">(plain {base}: {plainRough}%; 100% = a close C major chord low on the piano)</span>
          </Readout>
          {warnings.map((w, i) => (
            <p key={i} className="jz-warn">
              {w}
            </p>
          ))}
        </div>
      </div>
    </>
  );
}

// ---------- changes ----------

function ChangesView(props: { preset?: string; presets?: string[] }) {
  const keys = props.presets ?? DEFAULT_PRESETS;
  const [key, setKey] = useState(props.preset ?? keys[0]);
  const [secs, setSecs] = useState(1.2);
  const p = usePlayer();
  const preset = PRESETS[key];
  const chords = useMemo(() => preset.steps.map((s) => parseJazz(s.sym)), [preset]);
  const voiced = useMemo(() => voiceJazz(chords, preset.parallel, preset.steps.map((s) => s.fixed)), [chords, preset]);
  const beats = preset.steps.map((s) => s.beats ?? 1);
  const starts = beats.map((_, i) => beats.slice(0, i).reduce((a, b) => a + b, 0));
  const total = beats.reduce((a, b) => a + b, 0);

  const play = () => {
    if (p.playing) return p.stop();
    const ev: Ev[] = [];
    voiced.forEach((v, i) => {
      const last = i === voiced.length - 1;
      ev.push({ midis: [v.bass], t: starts[i] * secs, dur: beats[i] * secs * (last ? 1.4 : 1) - 0.05, gain: 0.16 });
      ev.push({ midis: v.upper, t: starts[i] * secs, dur: beats[i] * secs * (last ? 1.4 : 1) - 0.05, gain: 0.085 });
    });
    p.play(ev, starts.map((s) => s * secs), total * secs * 1.1);
  };

  const W = 640;
  const H = 230;
  const X0 = 30;
  const bw = (W - X0 - 10) / total;
  const x = (b: number) => r2(X0 + b * bw);
  const allM = voiced.flatMap((v) => [v.bass, ...v.upper]);
  const lo = Math.min(LO, Math.min(...allM) - 2);
  const hi = Math.max(80, Math.max(...allM) + 2);
  const y = (m: number) => r2(H - 14 - ((m - lo) / (hi - lo)) * (H - 28));

  // guide-tone links: each guide tone to the nearest guide tone of the next chord
  const links: { x1: number; y1: number; x2: number; y2: number; d: number }[] = [];
  voiced.forEach((v, i) => {
    if (i === voiced.length - 1 || preset.parallel) return;
    const n = voiced[i + 1];
    const g = v.upper.filter((_, k) => isGuide(v.upperSemis[k]));
    const g2 = n.upper.filter((_, k) => isGuide(n.upperSemis[k]));
    g2.forEach((m2) => {
      if (!g.length) return;
      const m1 = g.reduce((a, b) => (Math.abs(b - m2) < Math.abs(a - m2) ? b : a));
      links.push({ x1: x(starts[i] + beats[i]) - 2, y1: y(m1), x2: x(starts[i + 1]) + 2, y2: y(m2), d: Math.abs(m2 - m1) });
    });
  });
  const motions = voiced.slice(1).map((v, i) => upperMotion(voiced[i], v));
  const shifts = voiced.slice(1).map((v, i) => v.bass - voiced[i].bass);
  // label a bar only if it isn't crowded by the bar labeled just below it
  const showLabel = (v: { upper: number[] }, k: number) => {
    const sorted = v.upper.slice().sort((a, b) => a - b);
    const idx = sorted.indexOf(v.upper[k]);
    if (idx === 0) return true;
    let last = sorted[0];
    for (let j = 1; j <= idx; j++) {
      if (y(last) - y(sorted[j]) >= 11) {
        if (j === idx) return true;
        last = sorted[j];
      } else if (j === idx) return false;
    }
    return false;
  };
  const bassNames = chords.map((c) => c.bassName);
  const rootMoves = chords.slice(1).map((c, i) => rootMove(chords[i].root, c.root));

  return (
    <>
      <div className="w-controls">
        <PlayButton playing={p.playing} onClick={play} />
        <Slider label="Seconds per beat" value={secs} min={0.6} max={2} step={0.1} onChange={setSecs} display={secs.toFixed(1)} />
      </div>
      {keys.length > 1 && (
        <div className="w-chips" role="group" aria-label="Progressions">
          {keys.map((k) => (
            <button type="button" key={k} className={'w-chip' + (k === key ? ' is-on' : '')} onClick={() => (p.stop(), setKey(k))}>
              {PRESETS[k].label}
            </button>
          ))}
        </div>
      )}
      <p className="jz-note">{preset.note}.</p>
      <div className="jz-cards">
        {preset.steps.map((s, i) => (
          <div key={i} className={'jz-card' + (p.now === i ? ' is-now' : '')} style={{ flexGrow: beats[i] }}>
            <span className="jz-sym">{s.sym}</span>
            <span className="jz-roman">{s.roman}</span>
          </div>
        ))}
      </div>
      <Roll width={W} height={H} beats={total} label={`Voicings of ${preset.label}, with guide tones linked`}>
        {starts.map((s, i) => (
          <line key={i} x1={x(s)} x2={x(s)} y1={8} y2={H - 8} className="stroke-grid" />
        ))}
        {links.map((l, i) => (
          <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className={'jz-link' + (l.d <= 2 ? ' is-step' : '')} />
        ))}
        {voiced.map((v, i) => (
          <g key={i} className={p.now === i ? 'is-now' : ''}>
            <rect x={x(starts[i]) + 2} y={y(v.bass) - 3} width={r2(beats[i] * bw - 4)} height={6} rx={2} className="jz-bar jz-bass" />
            {v.upper.map((m, k) => (
              <g key={k}>
                <rect x={x(starts[i]) + 2} y={y(m) - 3} width={r2(beats[i] * bw - 4)} height={6} rx={2} className={`jz-bar ${toneClass(v.upperSemis[k])}`} />
                {beats[i] * bw > 34 && showLabel(v, k) && (
                  <text x={x(starts[i]) + 5} y={y(m) - 5} className={`jz-lab ${toneClass(v.upperSemis[k])}`}>
                    {roleOf(v.upperSemis[k], chords[i])}
                  </text>
                )}
              </g>
            ))}
          </g>
        ))}
        <text x={4} y={y(v0(voiced)) + 4} className="w-tick">
          bass
        </text>
      </Roll>
      <div className="w-readouts">
        <Readout label="Bass line">{bassNames.join(' → ')}</Readout>
        <Readout label="Root motion">{rootMoves.join(', ') || '—'}</Readout>
        <Readout label="Upper voices move">
          {preset.parallel
            ? `every voice moves with the bass: ${shifts.map((d) => (d > 0 ? `+${d}` : `${d}`)).join(', ')} semitones`
            : motions.length
              ? `${motions.join(', ')} semitones per change`
              : '—'}
        </Readout>
      </div>
      <p className="jz-legend">
        <span className="jz-k jz-g3">3rd</span> <span className="jz-k jz-g7">7th</span> (the guide tones) ·{' '}
        <span className="jz-k jz-ten">tension</span> · <span className="jz-k jz-alt">altered tension</span> ·{' '}
        <span className="jz-k jz-ot">root / 5th / 6th</span> · dashed lines link each guide tone to the next chord's; solid where it moves by a step or holds.
      </p>
    </>
  );
}
const v0 = (v: { bass: number }[]) => (v.length ? v[0].bass : 48);

// ---------- reharm ----------

function ReharmView(props: { reharm?: string }) {
  const [key, setKey] = useState(props.reharm ?? 'plain');
  const [bpm, setBpm] = useState(84);
  const p = usePlayer();
  const h = REHARMS[key];
  const chords = useMemo(() => h.steps.map((s) => parseJazz(s.sym)), [h]);
  const voiced = useMemo(() => voiceJazz(chords), [chords]);
  const beats = h.steps.map((s) => s.beats ?? 1);
  const starts = beats.map((_, i) => beats.slice(0, i).reduce((a, b) => a + b, 0));
  const total = beats.reduce((a, b) => a + b, 0);
  const melStarts = REHARM_MELODY.map((_, i) => REHARM_MELODY.slice(0, i).reduce((a, n) => a + n[1], 0));
  const chordAt = (b: number) => {
    let idx = 0;
    starts.forEach((s, i) => {
      if (b >= s) idx = i;
    });
    return idx;
  };
  const roles = REHARM_MELODY.map((n, i) => roleOfPc(n[0] % 12, chords[chordAt(melStarts[i])]));
  const spb = 60 / bpm;

  const play = () => {
    if (p.playing) return p.stop();
    const ev: Ev[] = [];
    voiced.forEach((v, i) => {
      ev.push({ midis: [v.bass], t: starts[i] * spb, dur: beats[i] * spb - 0.04, gain: 0.14 });
      ev.push({ midis: v.upper, t: starts[i] * spb, dur: beats[i] * spb - 0.04, gain: 0.06 });
    });
    REHARM_MELODY.forEach((n, i) => ev.push({ midis: [n[0]], t: melStarts[i] * spb, dur: n[1] * spb - 0.08, gain: 0.13, mel: true }));
    p.play(ev, starts.map((s) => s * spb), total * spb);
  };

  const W = 640;
  const H = 250;
  const X0 = 30;
  const bw = (W - X0 - 10) / total;
  const x = (b: number) => r2(X0 + b * bw);
  const y = (m: number) => r2(H - 30 - ((m - 40) / (84 - 40)) * (H - 50));
  const colorCount = roles.filter((r) => !['R', '3', '♭3', '5'].includes(r)).length;

  return (
    <>
      <div className="w-controls">
        <PlayButton playing={p.playing} onClick={play} />
        <Segmented label="Harmonization" value={key} options={Object.keys(REHARMS).map((k) => ({ value: k, label: REHARMS[k].label }))} onChange={(v) => (p.stop(), setKey(v))} />
        <Slider label="Tempo" value={bpm} min={60} max={120} step={2} onChange={setBpm} display={`${bpm} BPM`} />
      </div>
      <p className="jz-note">{h.note}.</p>
      <Roll width={W} height={H} beats={total} label={`The melody over the ${h.label.toLowerCase()} harmonization`}>
        {starts.map((s, i) => (
          <g key={i} className={p.now === i ? 'is-now' : ''}>
            <line x1={x(s)} x2={x(s)} y1={8} y2={H - 8} className="stroke-grid" />
            <text x={x(s) + 3} y={H - 8} className="jz-chordlab">
              {h.steps[i].sym}
            </text>
            <rect x={x(s) + 2} y={y(voiced[i].bass) - 3} width={r2(beats[i] * bw - 4)} height={6} rx={2} className="jz-bar jz-bass" />
            {voiced[i].upper.map((m, k) => (
              <rect key={k} x={x(s) + 2} y={y(m) - 3} width={r2(beats[i] * bw - 4)} height={6} rx={2} className="jz-bar jz-ot" />
            ))}
          </g>
        ))}
        {REHARM_MELODY.map((n, i) => {
          const nowChord = p.now !== null && chordAt(melStarts[i]) === p.now;
          const plain = ['R', '3', '♭3', '5'].includes(roles[i]);
          return (
            <g key={i}>
              <rect x={x(melStarts[i]) + 2} y={y(n[0]) - 4} width={r2(n[1] * bw - 4)} height={8} rx={3} className={'jz-bar jz-mel' + (nowChord ? ' is-now' : '')} />
              <text x={x(melStarts[i]) + 4} y={y(n[0]) - 8} className={'jz-melrole' + (plain ? '' : ' is-color')}>
                {roles[i]}
              </text>
            </g>
          );
        })}
      </Roll>
      <div className="w-readouts">
        <Readout label="Melody notes as color tones">
          {colorCount} of {roles.length} <span className="muted">(not root, third or fifth of the chord under them)</span>
        </Readout>
        <Readout label="Chords">{h.steps.map((s) => s.roman).join(' · ')}</Readout>
      </div>
    </>
  );
}

// ---------- the lab ----------

export default function JazzLab(props: { initialMode?: Mode; modes?: Mode[]; preset?: string; presets?: string[]; reharm?: string; title?: string }) {
  const modes = props.modes ?? (['stack', 'changes', 'reharm'] as Mode[]);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const captions: Record<Mode, ReactNode> = {
    stack: (
      <>
        A seventh chord built upward in thirds, with optional 9th, 11th and 13th. Each pill is one note, low to high:{' '}
        <span className="jz-k jz-g3">third</span> and <span className="jz-k jz-g7">seventh</span>, which define the chord's quality; plain{' '}
        <span className="jz-k jz-ten">tensions</span>; and <span className="jz-k jz-alt">altered</span> ones bent a half step. Notes are spelled
        by their degree (the ♯11 of C is F♯, not G♭). Roughness is the chapter 1.5 model applied to exactly this stack, which is wider and
        lower than a pianist would play it.
      </>
    ),
    changes: (
      <>
        Each chord is voiced the way a jazz pianist might: the bass plays the root, and the rest sit in the middle register, each chord
        arranged to move as little as possible from the last (the same idea as chapter 3.5's voice leading, without the four-voice rules).
        Labels give each note's role in its chord. (Planing is the exception: each chord is a copy of the first, moved in parallel.)
      </>
    ),
    reharm: (
      <>
        The first phrase of "Twinkle, Twinkle" in C, unchanged, over three harmonizations. The label on each melody note is its role in the
        chord underneath: the same G is a fifth in one version, a flat seventh in another, a major seventh in the third.{' '}
        <span className="jz-k jz-alt">Highlighted</span> labels are color tones (not the root, third or fifth).
      </>
    ),
  };
  return (
    <Widget kicker="Lab" title={props.title ?? 'Extended and chromatic harmony'} caption={captions[mode]}>
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented label="View" value={mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={setMode} />
        </div>
      )}
      {mode === 'stack' && <StackView />}
      {mode === 'changes' && <ChangesView preset={props.preset} presets={props.presets} />}
      {mode === 'reharm' && <ReharmView reharm={props.reharm} />}
    </Widget>
  );
}
