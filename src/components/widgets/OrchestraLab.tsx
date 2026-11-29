// Orchestration lab (chapter 4.4). A four-bar melody over four chords,
// played by modeled instruments. The reader chooses who plays the melody
// (and how loud, in which octave), whether and how it is doubled, and who
// plays the chords (how loud, how voiced). Two views of the same sound:
//
//   balance   the masking picture for one melody note: the accompaniment's
//             partials and the masking threshold they spread (shaded), and
//             the melody's partials, solid where they rise above it. A strip
//             below rates every note of the melody.
//   doubling  the melody note's harmonic series as a grid, with every
//             partial of the melody and its doublings drawn on it, plus the
//             onset spread. Shows whether the doubling gives the ear
//             harmonicity and common onset (fusion cues from chapter 1.4).
//
// The models are in src/lib/orchestration.ts. The sound is synthesized from
// exactly the spectra drawn, at the levels the model uses.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BEAT,
  CHORDS,
  DOUBLINGS,
  INSTRUMENTS,
  MELODY,
  MELODY_FLAT,
  VOICINGS,
  audibility,
  cam,
  centroid,
  doublingParts,
  harmonicAmps,
  inRange,
  inst,
  maskThreshold,
  notePartials,
  seriesFit,
  totalLevel,
  voiceChord,
  type Audibility,
  type Doubling,
  type InstId,
  type Loud,
  type Partial as Prt,
  type Voicing,
} from '../../lib/orchestration';
import { loop, startRun, type Run } from '../../lib/sequence';
import { midiName, midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, scale, useAudioOwner } from './ui';

type Mode = 'balance' | 'doubling';
type Acc = InstId | 'none';
type Setup = {
  mel: InstId;
  melLoud: Loud;
  oct: number;
  dbl: Doubling;
  dblWith: InstId;
  loose: number; // ms
  acc: Acc;
  accLoud: Loud;
  voicing: Voicing;
};
type PresetId = 'buried' | 'quiet' | 'register' | 'oboe' | 'spread' | 'solo' | 'unison' | 'octave' | 'loose' | 'bolero';

const BASE: Setup = { mel: 'flute', melLoud: 1, oct: 0, dbl: 'none', dblWith: 'oboe', loose: 0, acc: 'none', accLoud: 1, voicing: 'close-mid' };
const PRESETS: Record<PresetId, { label: string; mode: Mode; s: Partial<Setup> }> = {
  buried: { label: 'Buried', mode: 'balance', s: { mel: 'flute', acc: 'trumpet', accLoud: 2, voicing: 'close-mid' } },
  quiet: { label: 'Brass down', mode: 'balance', s: { mel: 'flute', acc: 'trumpet', accLoud: 0, voicing: 'close-mid' } },
  register: { label: 'Melody up', mode: 'balance', s: { mel: 'flute', melLoud: 2, oct: 1, acc: 'trumpet', accLoud: 2, voicing: 'close-low' } },
  oboe: { label: 'Oboe instead', mode: 'balance', s: { mel: 'oboe', acc: 'trumpet', accLoud: 2, voicing: 'close-mid' } },
  spread: { label: 'Strings, spread', mode: 'balance', s: { mel: 'flute', acc: 'violins', accLoud: 1, voicing: 'spread' } },
  solo: { label: 'Flute alone', mode: 'doubling', s: { mel: 'flute' } },
  unison: { label: 'Flute + oboe', mode: 'doubling', s: { mel: 'flute', dbl: 'unison', dblWith: 'oboe' } },
  octave: { label: 'Flute + clarinet 8vb', mode: 'doubling', s: { mel: 'flute', oct: 1, dbl: 'octave-down', dblWith: 'clarinet' } },
  loose: { label: 'Sloppy unison', mode: 'doubling', s: { mel: 'flute', dbl: 'unison', dblWith: 'oboe', loose: 70 } },
  bolero: { label: 'Boléro mixture', mode: 'doubling', s: { mel: 'horn', dbl: 'bolero' } },
};
const BAL_PRESETS: PresetId[] = ['buried', 'quiet', 'register', 'oboe', 'spread'];
const DBL_PRESETS: PresetId[] = ['solo', 'unison', 'octave', 'loose', 'bolero'];

const LOUD_OPTS = [
  { value: 0 as Loud, label: 'Soft' },
  { value: 1 as Loud, label: 'Medium' },
  { value: 2 as Loud, label: 'Loud' },
];

// thresholds for the note ratings (dB of the melody's best partial above the masking threshold)
const STANDS_OUT = 10;
const AUDIBLE = 3;
type Rating = 'out' | 'weak' | 'covered';
const rate = (a: Audibility): Rating => (a.best >= STANDS_OUT ? 'out' : a.best >= AUDIBLE ? 'weak' : 'covered');
const RATING_LABEL: Record<Rating, string> = { out: 'stands out', weak: 'audible but weak', covered: 'covered' };

// ---------- analysis of a setup ----------

type NoteAnalysis = {
  midi: number;
  chord: number[];
  melody: Prt[];
  doubles: { label: string; inst: InstId; ps: Prt[] }[];
  maskers: Prt[];
  aud: Audibility;
  rating: Rating;
};

function analyse(s: Setup): NoteAnalysis[] {
  const dparts = doublingParts(s.dbl, s.dblWith);
  return MELODY_FLAT.map((n) => {
    const midi = n.midi + 12 * s.oct;
    const melody = notePartials(inst(s.mel), midi, s.melLoud);
    const doubles = dparts.map((d) => ({ label: d.label, inst: d.inst, ps: notePartials(inst(d.inst), midi + d.semis, s.melLoud) }));
    const chord = s.acc === 'none' ? [] : voiceChord(n.bar, s.voicing);
    const maskers = s.acc === 'none' ? [] : chord.flatMap((m) => notePartials(inst(s.acc as InstId), m, s.accLoud));
    const aud = audibility(melody.concat(...doubles.map((d) => d.ps)), maskers);
    return { midi, chord, melody, doubles, maskers, aud, rating: rate(aud) };
  });
}

function rangeWarnings(s: Setup): string[] {
  const out: string[] = [];
  const check = (id: InstId, notes: number[], what: string) => {
    const i = inst(id);
    const bad = notes.filter((m) => !inRange(i, m)).length;
    if (bad) out.push(`${what} (${i.label}): ${bad} note${bad > 1 ? 's' : ''} outside its range, ${midiName(i.range[0])}–${midiName(i.range[1])}`);
  };
  const mel = MELODY_FLAT.map((n) => n.midi + 12 * s.oct);
  check(s.mel, mel, 'Melody');
  // (The Boléro mixture's top celesta note lands a step above the celesta's
  // range because this tune peaks higher than Ravel's; not worth a warning.)
  if (s.dbl !== 'bolero') for (const d of doublingParts(s.dbl, s.dblWith)) check(d.inst, mel.map((m) => m + d.semis), `Doubling ${d.label}`);
  if (s.acc !== 'none') check(s.acc, CHORDS.flatMap((_, c) => voiceChord(c, s.voicing)), 'Chords');
  return out;
}

// ---------- sound ----------

const REF_DB = 90;
const REF_AMP = 0.22;
const waveCache = new WeakMap<AudioContext, Map<string, PeriodicWave>>();
function waveFor(ctx: AudioContext, id: InstId, midi: number, loud: Loud): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) waveCache.set(ctx, (m = new Map()));
  const key = `${id}:${midi}:${loud}`;
  let w = m.get(key);
  if (!w) {
    const amps = harmonicAmps(inst(id), midi, loud);
    const real = new Float32Array(amps.length + 1);
    const imag = new Float32Array(amps.length + 1);
    amps.forEach((a, k) => (imag[k + 1] = a));
    w = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
    m.set(key, w);
  }
  return w;
}

/** One note of one part: `players` slightly detuned oscillators, each with its own vibrato. */
function playPart(run: Run, id: InstId, midi: number, loud: Loud, t: number, dur: number, detune = 0) {
  const { ctx } = run;
  const i = inst(id);
  const wave = waveFor(ctx, id, midi, loud);
  const amp = REF_AMP * 10 ** ((i.levels[loud] - REF_DB) / 20) * Math.SQRT2;
  const spreads = i.players === 1 ? [0] : [-7, 0, 6];
  const per = amp / Math.sqrt(spreads.length);
  const end = i.decay ? t + i.decay * 4 : t + dur;
  for (const sp of spreads) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = midiToHz(midi);
    osc.detune.value = detune + sp;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    if (i.decay) {
      g.gain.linearRampToValueAtTime(per, t + i.attack);
      g.gain.setTargetAtTime(0, t + i.attack, i.decay);
    } else {
      g.gain.linearRampToValueAtTime(per, t + i.attack);
      g.gain.setValueAtTime(per, t + Math.max(i.attack, dur));
      g.gain.setTargetAtTime(0, t + Math.max(i.attack, dur), i.release / 3);
    }
    let lfo: OscillatorNode | null = null;
    if (i.vibrato) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5 + Math.random() * 1.2;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(i.vibrato, t + 0.35); // vibrato blooms after the attack
      lfo.connect(depth).connect(osc.detune);
      lfo.start(t);
    }
    osc.connect(g).connect(run.bus);
    const stopAt = (i.decay ? end : t + Math.max(i.attack, dur) + i.release * 2) + 0.05;
    osc.start(t);
    osc.stop(stopAt);
    lfo?.stop(stopAt);
    osc.onended = () => {
      g.disconnect();
      lfo?.disconnect();
    };
  }
}

// ---------- drawing helpers ----------

const W = 680;
const F_LO = 60;
const F_HI = 10000;
const DB_LO = 0;
const DB_HI = 100;
const F_TICKS = [100, 200, 500, 1000, 2000, 5000, 10000];
const fLabel = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));
const PART_CLASS = ['orch-p1', 'orch-p2', 'orch-p3', 'orch-p4'];

export default function OrchestraLab(props: { modes?: Mode[]; initialMode?: Mode; preset?: PresetId; title?: string }) {
  const modes = props.modes ?? ['balance', 'doubling'];
  const startPreset = props.preset ?? ((props.initialMode ?? modes[0]) === 'doubling' ? 'unison' : 'buried');
  const [mode, setMode] = useState<Mode>(props.initialMode ?? PRESETS[startPreset].mode);
  const [preset, setPreset] = useState<PresetId | null>(startPreset);
  const [s, setS] = useState<Setup>({ ...BASE, ...PRESETS[startPreset].s });
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [picked, setPicked] = useState(0);

  const live = useRef(s);
  live.current = s;
  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const events = useRef<{ t: number; idx: number }[]>([]);
  const raf = useRef(0);

  const update = (patch: Partial<Setup>) => {
    setPreset(null);
    setS((p) => ({ ...p, ...patch }));
  };
  const applyPreset = (id: PresetId) => {
    setPreset(id);
    setS({ ...BASE, ...PRESETS[id].s });
  };

  const stop = useCallback(() => {
    run.current?.stop(0.15);
    run.current = null;
    cancel.current?.();
    cancel.current = null;
    cancelAnimationFrame(raf.current);
    events.current = [];
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [stop]);

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.12);
    run.current = r;
    events.current = [];
    cancel.current = loop(
      r,
      (t, i) => {
        const p = live.current;
        const bar = i % MELODY.length;
        if (p.acc !== 'none') {
          for (const m of voiceChord(bar, p.voicing)) playPart(r, p.acc, m, p.accLoud, t, 4 * BEAT - 0.08);
        }
        const dparts = doublingParts(p.dbl, p.dblWith);
        MELODY_FLAT.forEach((n, idx) => {
          if (n.bar !== bar) return;
          const at = t + (n.beat - bar * 4) * BEAT;
          const dur = n.dur * BEAT - 0.06;
          const midi = n.midi + 12 * p.oct;
          playPart(r, p.mel, midi, p.melLoud, at, dur);
          for (const d of dparts) {
            const off = (Math.random() * p.loose) / 1000;
            const cents = p.loose ? (Math.random() * 2 - 1) * p.loose * 0.15 : 0;
            playPart(r, d.inst, midi + d.semis, p.melLoud, at + off, dur - off, cents);
          }
          events.current.push({ t: at, idx });
        });
        return 4 * BEAT;
      },
      0.4,
    );
    const tick = () => {
      if (!run.current) return;
      const now = run.current.ctx.currentTime;
      const ev = events.current;
      while (ev.length > 1 && ev[1].t <= now) ev.shift();
      if (ev.length && ev[0].t <= now) setCur(ev[0].idx);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    setPlaying(true);
  };

  const notes = useMemo(() => analyse(s), [s]);
  const warnings = useMemo(() => rangeWarnings(s), [s]);
  const shown = playing ? cur : picked;
  const na = notes[shown];
  const outCount = notes.filter((n) => n.rating === 'out').length;
  const coveredCount = notes.filter((n) => n.rating === 'covered').length;

  // ---------- balance view ----------
  const zx = scale(cam(F_LO), cam(F_HI), 34, W - 10);
  const fx = (f: number) => zx(cam(Math.min(F_HI, Math.max(F_LO, f))));
  const BH = 230;
  const dy = scale(DB_LO, DB_HI, BH - 26, 12);
  const clampDb = (v: number) => Math.min(DB_HI, Math.max(DB_LO, v));
  const thresholdPath = useMemo(() => {
    if (!na.maskers.length) return null;
    const pts: string[] = [];
    const N = 120;
    for (let k = 0; k <= N; k++) {
      const z = cam(F_LO) + ((cam(F_HI) - cam(F_LO)) * k) / N;
      const f = (10 ** (z / 21.4) - 1) / 0.00437;
      pts.push(`${r2(zx(z))},${r2(dy(clampDb(maskThreshold(f, na.maskers))))}`);
    }
    return { line: 'M' + pts.join(' L'), area: `M${zx(cam(F_LO))},${dy(DB_LO)} L` + pts.join(' L') + ` L${zx(cam(F_HI))},${dy(DB_LO)} Z` };
  }, [na]); // eslint-disable-line react-hooks/exhaustive-deps

  const balanceSvg = (
    <svg viewBox={`0 0 ${W} ${BH + 70}`} className="w-plot" role="img" aria-label="Masking picture: accompaniment partials, the masking threshold they produce, and the melody's partials">
      {[20, 40, 60, 80, 100].map((d) => (
        <g key={'d' + d}>
          <line x1={34} x2={W - 10} y1={dy(d)} y2={dy(d)} className="stroke-grid" />
          <text x={30} y={dy(d) + 4} textAnchor="end" className="w-tick">
            {d}
          </text>
        </g>
      ))}
      {F_TICKS.map((f) => (
        <g key={'f' + f}>
          <line x1={fx(f)} x2={fx(f)} y1={12} y2={BH - 26} className="stroke-grid" />
          <text x={fx(f)} y={BH - 12} textAnchor="middle" className="w-tick">
            {fLabel(f)}
          </text>
        </g>
      ))}
      <text x={34} y={BH} className="w-tick">
        frequency (Hz), spaced as the ear's critical bands → · level (dB) ↑
      </text>
      {thresholdPath && (
        <>
          <path d={thresholdPath.area} className="orch-mask" />
          <path d={thresholdPath.line} className="orch-mask-line" />
        </>
      )}
      {na.maskers.map((p, k) => (
        <line key={'m' + k} x1={fx(p.f)} x2={fx(p.f)} y1={dy(DB_LO)} y2={dy(clampDb(p.L))} className="orch-acc" />
      ))}
      {na.aud.partials.map((p, k) => (
        <g key={'p' + k}>
          <line x1={fx(p.f)} x2={fx(p.f)} y1={dy(DB_LO)} y2={dy(clampDb(p.L))} className={'orch-mel' + (p.heard ? '' : ' is-masked')} />
          <circle cx={fx(p.f)} cy={dy(clampDb(p.L))} r={3.5} className={'orch-mel-dot' + (p.heard ? '' : ' is-masked')} />
        </g>
      ))}
      {/* the melody strip */}
      {(() => {
        const total = MELODY.length * 4;
        const sx = scale(0, total, 34, W - 10);
        const y = BH + 22;
        return (
          <g>
            <text x={34} y={BH + 16} className="w-tick">
              each melody note (tap one to inspect it):
            </text>
            {MELODY_FLAT.map((n, k) => (
              <g key={'n' + k} onClick={() => !playing && setPicked(k)} style={{ cursor: playing ? 'default' : 'pointer' }}>
                <rect
                  x={r2(sx(n.beat) + 1)}
                  y={y}
                  width={r2(sx(n.beat + n.dur) - sx(n.beat) - 2)}
                  height={26}
                  rx={4}
                  className={'orch-note is-' + notes[k].rating + (k === shown ? ' is-now' : '')}
                />
                <text x={r2((sx(n.beat) + sx(n.beat + n.dur)) / 2)} y={y + 17} textAnchor="middle" className="orch-note-label">
                  {midiName(notes[k].midi)}
                </text>
              </g>
            ))}
          </g>
        );
      })()}
    </svg>
  );

  // ---------- doubling view ----------
  const H2 = 210;
  const hx = scale(Math.log2(0.8), Math.log2(18), 34, W - 10);
  const hy = scale(0, 50, H2 - 30, 14);
  const f0 = midiToHz(na.midi);
  const allParts = [{ label: inst(s.mel).label, ps: na.melody }, ...na.doubles.map((d) => ({ label: `${inst(d.inst).label} ${d.label}`, ps: d.ps }))];
  const topL = Math.max(...allParts.flatMap((p) => p.ps.map((q) => q.L)));
  const fit = seriesFit(na.midi, na.doubles.map((d) => d.ps));
  const cMel = centroid(na.melody);
  const cAll = centroid(allParts.flatMap((p) => p.ps));
  const nSeries = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];

  let verdict: string;
  if (!na.doubles.length) verdict = 'One instrument: nothing to fuse or separate.';
  else if (fit.on / Math.max(1, fit.total) < 0.8) verdict = 'Many doubling partials fall between the melody’s harmonics: expect to hear a second voice (or a chord), not one color.';
  else if (s.loose > 25) verdict = 'The harmonics line up, but the onsets are spread: expect the doubling to flicker apart at each note’s start, a “sloppy unison.”';
  else verdict = 'Harmonicity and common onset both say “one source”: expect the parts to blend into a single new color.';

  const doublingSvg = (
    <svg viewBox={`0 0 ${W} ${H2 + 64}`} className="w-plot" role="img" aria-label="The melody note's harmonic series with every partial of the melody and its doublings">
      {nSeries.map((n) => (
        <g key={'h' + n}>
          <line x1={hx(Math.log2(n))} x2={hx(Math.log2(n))} y1={14} y2={H2 - 30} className="stroke-grid" />
          <text x={hx(Math.log2(n))} y={H2 - 16} textAnchor="middle" className="w-tick">
            {n}
          </text>
        </g>
      ))}
      <text x={34} y={H2 - 2} className="w-tick">
        harmonic number of the melody note ({midiName(na.midi)}, {Math.round(f0)} Hz), octaves equally spaced →
      </text>
      {allParts.map((part, pi) =>
        part.ps
          .filter((p) => p.L > topL - 50 && p.f / f0 < 18)
          .map((p, k) => {
            const h = p.f / f0;
            const n = Math.round(h);
            const off = Math.abs(h / Math.max(1, n) - 1) > 0.015;
            const x = hx(Math.log2(h)) + (pi - (allParts.length - 1) / 2) * 3;
            return (
              <g key={pi + '-' + k}>
                <line x1={r2(x)} x2={r2(x)} y1={hy(0)} y2={hy(Math.max(1, p.L - (topL - 50)))} className={'orch-h ' + PART_CLASS[Math.min(pi, 3)]} />
                {off && pi > 0 && <circle cx={r2(x)} cy={hy(Math.max(1, p.L - (topL - 50))) - 6} r={3} className="orch-off" />}
              </g>
            );
          }),
      )}
      {/* onset strip */}
      {(() => {
        const y0 = H2 + 8;
        const tx = scale(-10, 100, 34, W - 10);
        return (
          <g>
            <text x={34} y={y0 + 4} className="w-tick">
              onsets (ms after the melody starts):
            </text>
            {allParts.map((part, pi) => (
              <g key={'o' + pi}>
                <rect
                  x={tx(0)}
                  y={y0 + 12 + pi * 9}
                  width={pi === 0 ? 3 : Math.max(3, r2(tx(s.loose) - tx(0)))}
                  height={6}
                  rx={2}
                  className={'orch-on ' + PART_CLASS[Math.min(pi, 3)]}
                />
              </g>
            ))}
            {[0, 25, 50, 75, 100].map((ms) => (
              <text key={ms} x={tx(ms)} y={y0 + 12 + allParts.length * 9 + 10} textAnchor="middle" className="w-tick">
                {ms}
              </text>
            ))}
          </g>
        );
      })()}
    </svg>
  );

  const presetList = mode === 'balance' ? BAL_PRESETS : DBL_PRESETS;
  const melLevel = totalLevel(na.melody.concat(...na.doubles.map((d) => d.ps)));
  const accLevel = na.maskers.length ? totalLevel(na.maskers) : null;

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Orchestrate a melody'}
      caption={
        mode === 'balance' ? (
          <>
            A four-bar tune over four chords, played by modeled instruments (additive synthesis of rough, published
            spectra; levels are approximate). <strong>Picture:</strong> for one melody note, the chords' partials (thin
            blue lines) and the <em>masking threshold</em> they spread (shaded): any sound below it is covered. Note how
            the shading spreads further toward high frequencies than low, and further the louder the chords. The
            melody's partials are orange, solid where they rise above the threshold, hollow where they're covered. The
            strip rates every note by how far its best partial clears the threshold (10 dB or more: stands out). The
            masking model is a textbook simplification (Terhardt-style spreading); real listeners also use onsets,
            vibrato, and attention, so it errs on the pessimistic side.
          </>
        ) : (
          <>
            The same tune, now looking at a <em>doubling</em>. <strong>Picture:</strong> the harmonic series of the
            melody note, with octaves equally spaced. Orange: the melody instrument's partials. Other colors: each
            doubling part's partials, nudged sideways so you can see them; a red dot marks a partial that falls between
            the melody's harmonics. Below: how far each part's onsets can scatter. These are the fusion cues of chapter
            1.4 (harmonicity, common onset); whether parts actually blend also depends on matched loudness, vibrato,
            and the room, which the picture doesn't show.
          </>
        )
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        {modes.length > 1 && (
          <Segmented
            label="View"
            value={mode}
            options={modes.map((m) => ({ value: m, label: m === 'balance' ? 'Balance' : 'Doubling' }))}
            onChange={setMode}
          />
        )}
      </div>
      <div className="w-controls">
        <div className="w-seg" role="group" aria-label="Presets">
          <span className="w-label">Try</span>
          {presetList.map((id) => (
            <button type="button" key={id} className={preset === id ? 'is-on' : ''} onClick={() => applyPreset(id)}>
              {PRESETS[id].label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'balance' ? balanceSvg : doublingSvg}

      <div className="w-readouts">
        <Readout label="This note">
          {midiName(na.midi)}
          {na.chord.length ? ` over ${CHORDS[MELODY_FLAT[shown].bar].name}` : ''}
        </Readout>
        {mode === 'balance' ? (
          <>
            <Readout label="Best partial vs threshold">
              <span className={'orch-rate is-' + na.rating}>
                {na.aud.best > -99 ? `${na.aud.best >= 0 ? '+' : ''}${Math.round(na.aud.best)} dB` : '—'} · {RATING_LABEL[na.rating]}
              </span>
            </Readout>
            <Readout label="Notes that stand out">
              {outCount} of {notes.length}
              {coveredCount ? ` (${coveredCount} covered)` : ''}
            </Readout>
            <Readout label="Melody vs chords">
              {Math.round(melLevel)} dB vs {accLevel === null ? '—' : `${Math.round(accLevel)} dB`}
            </Readout>
          </>
        ) : (
          <>
            <Readout label="Doubling on the series">{na.doubles.length ? `${fit.on} of ${fit.total} partials` : '—'}</Readout>
            <Readout label="Onset spread">{na.doubles.length ? `up to ${s.loose} ms` : '—'}</Readout>
            <Readout label="Brightness (centroid)">
              {Math.round(cAll)} Hz{na.doubles.length ? ` (melody alone ${Math.round(cMel)})` : ''}
            </Readout>
          </>
        )}
      </div>
      {mode === 'doubling' && <p className="w-note">{verdict}</p>}
      {mode === 'doubling' && na.doubles.length > 0 && (
        <div className="orch-legend">
          {allParts.map((p, pi) => (
            <span key={pi} className="orch-legend-item">
              <span className={'orch-swatch ' + PART_CLASS[Math.min(pi, 3)]} />
              {p.label}
            </span>
          ))}
        </div>
      )}

      <div className="orch-panel">
        <span className="w-label">Melody</span>
        <select className="orch-select" value={s.mel} onChange={(e) => update({ mel: e.target.value as InstId })} aria-label="Melody instrument">
          {INSTRUMENTS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
        <Segmented value={s.melLoud} options={LOUD_OPTS} onChange={(v) => update({ melLoud: v })} />
        <Segmented
          label="Octave"
          value={s.oct}
          options={[
            { value: -1, label: '−1' },
            { value: 0, label: '0' },
            { value: 1, label: '+1' },
          ]}
          onChange={(v) => update({ oct: v })}
        />
      </div>
      <div className="orch-panel">
        <span className="w-label">Doubling</span>
        <Segmented value={s.dbl} options={DOUBLINGS.map((d) => ({ value: d.id, label: d.label }))} onChange={(v) => update({ dbl: v })} />
        {s.dbl !== 'none' && s.dbl !== 'bolero' && (
          <select className="orch-select" value={s.dblWith} onChange={(e) => update({ dblWith: e.target.value as InstId })} aria-label="Doubling instrument">
            {INSTRUMENTS.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </select>
        )}
        {s.dbl !== 'none' && (
          <Slider label="Looseness" min={0} max={100} step={5} value={s.loose} onChange={(v) => update({ loose: v })} display={`${s.loose} ms`} />
        )}
      </div>
      <div className="orch-panel">
        <span className="w-label">Chords</span>
        <select className="orch-select" value={s.acc} onChange={(e) => update({ acc: e.target.value as Acc })} aria-label="Accompaniment instrument">
          <option value="none">None</option>
          {INSTRUMENTS.filter((i) => i.id !== 'celesta' && i.id !== 'piccolo').map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
        {s.acc !== 'none' && (
          <>
            <Segmented value={s.accLoud} options={LOUD_OPTS} onChange={(v) => update({ accLoud: v })} />
            <Segmented value={s.voicing} options={VOICINGS.map((v) => ({ value: v.id, label: v.label }))} onChange={(v) => update({ voicing: v })} />
          </>
        )}
      </div>
      {warnings.length > 0 && (
        <p className="w-note w-warn">
          {warnings.join('; ')}. The lab plays them anyway.
        </p>
      )}
    </Widget>
  );
}
