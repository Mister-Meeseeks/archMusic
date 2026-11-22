// Loops and process forms. Three labs:
//
// - "arrange": a two-bar loop in six layers, laid out as a row of blocks
//   like a DAW's arrangement view. Click a cell to switch a layer on or off
//   in that block; click the filter row to automate a low-pass filter on the
//   melodic layers (open, closed, opening, closing). Playback follows the
//   timeline, reading the grid as it goes, so edits take effect live.
// - "additive": a five-note figure played as an additive process (first two
//   notes, first three, ...) and optionally back down again.
// - "tape": seven one-note loops of different lengths drifting against each
//   other, after Eno's Music for Airports; or, for comparison, loops in
//   simple ratios that line up every 16 seconds.
//
// Everything drawn comes from the same state that schedules the audio.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loop, startRun, type Run } from '../../lib/sequence';
import { playDrum } from '../../lib/rhythm';
import { DEFAULT_SYNTH, synthVoice, type SynthParams } from '../../lib/synth';
import { midiToHz, midiName } from '../../lib/tuning';
import {
  BARS_PER_BLOCK,
  FIGURE,
  FILTER_CYCLE,
  LAYERS,
  PRESETS,
  SIMPLE_LOOPS,
  STEPS_PER_BLOCK,
  STYLES,
  TAPE_LOOPS,
  additiveNotes,
  additiveStages,
  cutoffAt,
  density,
  fmtDuration,
  realignSeconds,
  type FilterState,
  type LayerId,
  type PresetId,
  type StyleId,
  type TapeLoop,
} from '../../lib/loops';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'arrange' | 'additive' | 'tape';

// ---------- sounds ----------

const BASS_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', cutoff: 380, resonance: 2, envAmount: 2.2, filterDecay: 0.14, attack: 0.003, decay: 0.18, sustain: 0.55, release: 0.05 };
const CHORD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', detune: 8, cutoff: 1300, resonance: 1.2, envAmount: 1.5, filterDecay: 0.12, attack: 0.004, decay: 0.2, sustain: 0.35, release: 0.08 };
const LEAD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'square', cutoff: 1800, resonance: 1, envAmount: 1, filterDecay: 0.2, attack: 0.006, decay: 0.15, sustain: 0.5, release: 0.08 };
const PAD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', detune: 12, cutoff: 1400, resonance: 0.6, envAmount: 0, attack: 0.4, decay: 0.6, sustain: 0.85, release: 0.6 };
const ORGAN_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'square', cutoff: 2400, resonance: 0.7, envAmount: 0.3, filterDecay: 0.1, attack: 0.004, decay: 0.08, sustain: 0.7, release: 0.04 };
const TAPE_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'triangle', cutoff: 2200, resonance: 0.5, envAmount: 0, attack: 0.12, decay: 1.2, sustain: 0.5, release: 2.5 };

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.5);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf = b);
}

/** A shaker: band-passed noise, short. */
function shaker(ctx: BaseAudioContext, dest: AudioNode, t: number, vel: number) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 6500;
  bp.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32 * vel, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  s.connect(bp).connect(g).connect(dest);
  s.start(t, Math.random() * 0.3);
  s.stop(t + 0.08);
  s.onended = () => g.disconnect();
}

/** A small synthetic room for the tape loops. */
function reverb(ctx: BaseAudioContext, seconds = 3): ConvolverNode {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const x = (Math.random() * 2 - 1) * Math.exp((-6.9 * i) / len) * 0.45;
      const a = 0.2 + 0.75 * (i / len);
      y = y * a + x * (1 - a);
      d[i] = y;
    }
  }
  const c = ctx.createConvolver();
  c.buffer = b;
  return c;
}

const LAYER_COLOR: Record<LayerId, string> = {
  kit: 'var(--ink)',
  perc: 'var(--muted)',
  bass: 'var(--tone-a)',
  chords: 'var(--c-check)',
  lead: 'var(--tone-b)',
  pad: 'var(--match)',
};

// ---------- the component ----------

type Cells = Record<LayerId, boolean[]>;
const cloneCells = (c: Cells): Cells => Object.fromEntries(LAYERS.map((l) => [l.id, [...c[l.id]]])) as Cells;

export default function LoopLab(props: { initialMode?: Mode; modes?: Mode[]; preset?: PresetId; presets?: PresetId[]; title?: string }) {
  const modes = props.modes ?? ['arrange', 'additive', 'tape'];
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const [playing, setPlaying] = useState(false);

  // arrange state
  const presetIds = props.presets ?? (['techno', 'break', 'pop', 'blank'] as PresetId[]);
  const first = PRESETS[props.preset ?? presetIds[0]];
  const [preset, setPreset] = useState<PresetId | 'custom'>(first.id);
  const [style, setStyle] = useState<StyleId>(first.style);
  const [cells, setCells] = useState<Cells>(cloneCells(first.cells));
  const [filter, setFilter] = useState<FilterState[]>([...first.filter]);
  const [sections, setSections] = useState<string[] | undefined>(first.sections);
  const [repeat, setRepeat] = useState(false);
  const [head, setHead] = useState<{ block: number; frac: number } | null>(null);

  // additive state
  const [reps, setReps] = useState(3);
  const [subtract, setSubtract] = useState(true);
  const [rate, setRate] = useState(7);
  const [drone, setDrone] = useState(true);
  const [addPos, setAddPos] = useState<{ stage: number; idx: number; n: number } | null>(null);

  // tape state
  const [loopSet, setLoopSet] = useState<'odd' | 'simple'>('odd');
  const [speed, setSpeed] = useState(2);
  const [tapeTime, setTapeTime] = useState(0);
  const [events, setEvents] = useState<{ k: number; at: number }[]>([]);

  const blocks = filter.length;
  const params = useRef({ cells, filter, style, repeat });
  params.current = { cells, filter, style, repeat };

  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const raf = useRef(0);
  const timers = useRef<number[]>([]);
  const lp = useRef<BiquadFilterNode | null>(null);
  const eventsRef = useRef<{ k: number; at: number }[]>([]);

  const stop = useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    run.current?.stop(0.1);
    run.current = null;
    lp.current = null;
    cancelAnimationFrame(raf.current);
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setHead(null);
    setAddPos(null);
    setTapeTime(0);
    setEvents([]);
  }, []);
  useAudioOwner(playing, stop);

  // A parameter change in the additive or tape lab restarts nothing; it stops
  // playback so the next Play uses the new settings.
  useEffect(() => {
    if (run.current && mode !== 'arrange') stop();
  }, [reps, subtract, rate, drone, loopSet, speed]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPreset = (id: PresetId) => {
    const p = PRESETS[id];
    setPreset(id);
    setStyle(p.style);
    setCells(cloneCells(p.cells));
    setFilter([...p.filter]);
    setSections(p.sections);
    if (run.current) stop();
  };
  const toggleCell = (l: LayerId, b: number) => {
    setCells((c) => {
      const n = cloneCells(c);
      n[l][b] = !n[l][b];
      return n;
    });
    setPreset('custom');
  };
  const cycleFilter = (b: number) => {
    setFilter((f) => f.map((s, i) => (i === b ? FILTER_CYCLE[(FILTER_CYCLE.indexOf(s) + 1) % FILTER_CYCLE.length] : s)));
    setPreset('custom');
  };
  const clearAll = () => {
    setCells(Object.fromEntries(LAYERS.map((l) => [l.id, Array(blocks).fill(false)])) as Cells);
    setFilter(Array(blocks).fill('open'));
    setSections(undefined);
    setPreset('custom');
  };

  // ---------- arrange playback ----------
  const playArrange = () => {
    const r = startRun(0.12, 0.9);
    run.current = r;
    const { ctx } = r;
    const drums = ctx.createGain();
    drums.gain.value = 0.55;
    drums.connect(r.bus);
    const music = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 2.5;
    filt.frequency.value = 16000;
    music.connect(filt).connect(r.bus);
    lp.current = filt;
    const gains: Record<'bass' | 'chords' | 'lead' | 'pad', GainNode> = {} as never;
    const levels = { bass: 0.95, chords: 0.32, lead: 0.42, pad: 0.22 };
    for (const k of Object.keys(levels) as (keyof typeof levels)[]) {
      const g = ctx.createGain();
      g.gain.value = levels[k];
      g.connect(music);
      gains[k] = g;
    }

    const st0 = STYLES[params.current.style];
    const base = 60 / st0.bpm / 4;
    const blockDur = STEPS_PER_BLOCK * base;
    const nBlocks = params.current.filter.length;
    let ended = false;

    cancel.current = loop(r, (t, i) => {
      const { cells: c, filter: f, style: sid, repeat: rep } = params.current;
      const s = STYLES[sid];
      const step = i % STEPS_PER_BLOCK;
      let blk = Math.floor(i / STEPS_PER_BLOCK);
      if (blk >= nBlocks) {
        if (!rep) {
          if (!ended) {
            ended = true;
            timers.current.push(window.setTimeout(stop, Math.max(0, (t - ctx.currentTime) * 1000) + 600));
          }
          return 10;
        }
        blk %= nBlocks;
      }
      const on = (l: LayerId) => c[l][blk];
      if (step === 0) {
        const fs = f[blk];
        const p = filt.frequency;
        p.cancelScheduledValues(t);
        p.setValueAtTime(cutoffAt(fs, 0), t);
        if (fs === 'rise' || fs === 'fall') p.exponentialRampToValueAtTime(cutoffAt(fs, 1), t + blockDur);
      }
      if (on('kit')) {
        if (s.kick[step]) playDrum('kick', t, s.kick[step], drums);
        if (s.snare[step]) playDrum('snare', t, s.snare[step], drums);
        if (s.hat[step]) playDrum('hat', t, s.hat[step] * 0.8, drums);
      }
      if (on('perc') && s.perc[step]) shaker(ctx, drums, t, s.perc[step]);
      if (on('bass')) for (const [st, m, len] of s.bass) if (st === step) synthVoice(ctx, gains.bass, BASS_P, midiToHz(m), t, len * base * 0.9);
      if (on('chords')) for (const [st, ms, len] of s.chords) if (st === step) ms.forEach((m) => synthVoice(ctx, gains.chords, CHORD_P, midiToHz(m), t, len * base * 0.85));
      if (on('lead')) for (const [st, m, len] of s.lead) if (st === step) synthVoice(ctx, gains.lead, LEAD_P, midiToHz(m), t, len * base * 0.85);
      if (on('pad')) for (const [st, ms, len] of s.pad) if (st === step) ms.forEach((m) => synthVoice(ctx, gains.pad, PAD_P, midiToHz(m), t, len * base));
      // swing: lengthen the first sixteenth of each pair, shorten the second
      return step % 2 === 0 ? 2 * base * s.swing : 2 * base * (1 - s.swing);
    });

    const tick = () => {
      if (!run.current) return;
      const el = ctx.currentTime - r.t0;
      if (el >= 0) {
        const total = el / blockDur;
        const b = Math.floor(total);
        const rep = params.current.repeat;
        if (rep || b < nBlocks) setHead({ block: b % nBlocks, frac: total - b });
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  // ---------- additive playback ----------
  const stages = useMemo(() => additiveStages(FIGURE.length, subtract), [subtract]);
  const addNotes = useMemo(() => additiveNotes(FIGURE, stages, reps), [stages, reps]);
  const playAdditive = () => {
    const r = startRun(0.12, 0.9);
    run.current = r;
    const { ctx } = r;
    const g = ctx.createGain();
    g.gain.value = 0.55;
    g.connect(r.bus);
    const dur = 1 / rate;
    const total = addNotes.length * dur;
    if (drone) {
      const dg = ctx.createGain();
      dg.gain.value = 0.5;
      dg.connect(r.bus);
      synthVoice(ctx, dg, { ...PAD_P, cutoff: 900 }, midiToHz(40), r.t0, total);
      synthVoice(ctx, dg, { ...PAD_P, cutoff: 900 }, midiToHz(52), r.t0, total);
    }
    addNotes.forEach((n, i) => synthVoice(ctx, g, ORGAN_P, midiToHz(n.midi), r.t0 + i * dur, dur * 0.8));
    timers.current.push(window.setTimeout(stop, (total + 0.8) * 1000));
    const tick = () => {
      if (!run.current) return;
      const i = Math.floor((ctx.currentTime - r.t0) / dur);
      if (i >= 0 && i < addNotes.length) setAddPos({ stage: addNotes[i].stage, idx: addNotes[i].idx, n: i });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  // ---------- tape playback ----------
  const loops: TapeLoop[] = loopSet === 'odd' ? TAPE_LOOPS : SIMPLE_LOOPS;
  const playTape = () => {
    const r = startRun(0.12, 0.9);
    run.current = r;
    const { ctx } = r;
    const dry = ctx.createGain();
    dry.gain.value = 0.75;
    const verb = reverb(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    dry.connect(r.bus);
    dry.connect(verb).connect(wet).connect(r.bus);
    const next = loops.map((l) => l.offset);
    eventsRef.current = [];
    setEvents([]);
    cancel.current = loop(r, (t) => {
      const tauEnd = (t + 0.1 - r.t0) * speed;
      loops.forEach((l, k) => {
        while (next[k] < tauEnd) {
          const at = r.t0 + next[k] / speed;
          synthVoice(ctx, dry, TAPE_P, midiToHz(l.midi), Math.max(at, ctx.currentTime), 1.6);
          eventsRef.current = [...eventsRef.current.slice(-80), { k, at: next[k] }];
          next[k] += l.length;
        }
      });
      return 0.1;
    });
    const tick = () => {
      if (!run.current) return;
      const tau = Math.max(0, (ctx.currentTime - r.t0) * speed);
      setTapeTime(tau);
      setEvents(eventsRef.current.filter((e) => e.at <= tau));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  const play = () => {
    if (playing || run.current) return stop();
    setPlaying(true);
    if (mode === 'arrange') playArrange();
    else if (mode === 'additive') playAdditive();
    else playTape();
  };

  // ---------- drawing: arrange ----------
  const W = 680;
  const LW = 92;
  const CW = (W - LW - 8) / blocks;
  const RH = 24;
  const top = sections ? 22 : 6;
  const filterY = top + LAYERS.length * RH + 4;
  const densY = filterY + RH + 6;
  const H = densY + 46;
  const dens = density({ cells }, blocks);
  const st = STYLES[style];
  const secAt = (b: number) => {
    if (!sections) return '';
    for (let i = b; i >= 0; i--) if (sections[i]) return sections[i];
    return '';
  };

  const arrangeSvg = (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot lo-grid" role="img" aria-label="Arrangement grid: layers by block">
      {sections?.map((s, b) =>
        s ? (
          <text key={'s' + b} x={r2(LW + b * CW + 3)} y={14} className="w-tick lo-sec">
            {s}
          </text>
        ) : null,
      )}
      {LAYERS.map((l, li) => (
        <g key={l.id}>
          <text x={LW - 8} y={r2(top + li * RH + RH / 2 + 4)} textAnchor="end" className="w-tick">
            {l.label}
          </text>
          {cells[l.id].map((v, b) => (
            <rect
              key={b}
              x={r2(LW + b * CW + 1.5)}
              y={r2(top + li * RH + 2)}
              width={r2(CW - 3)}
              height={RH - 4}
              rx={4}
              className={'lo-cell' + (v ? ' is-on' : '')}
              style={v ? { fill: LAYER_COLOR[l.id] } : undefined}
              onClick={() => toggleCell(l.id, b)}
            >
              <title>{`${l.label}, block ${b + 1}: ${v ? 'on' : 'off'}`}</title>
            </rect>
          ))}
        </g>
      ))}
      <text x={LW - 8} y={r2(filterY + RH / 2 + 4)} textAnchor="end" className="w-tick">
        Filter
      </text>
      {filter.map((fs, b) => {
        const x0 = LW + b * CW + 1.5;
        const w = CW - 3;
        const yOf = (hz: number) => filterY + RH - 4 - ((Math.log(hz / 320) / Math.log(16000 / 320)) * (RH - 8));
        const pts = [0, 0.25, 0.5, 0.75, 1].map((fr) => `${r2(x0 + 3 + fr * (w - 6))},${r2(yOf(cutoffAt(fs, fr)))}`);
        return (
          <g key={'f' + b} onClick={() => cycleFilter(b)} className="lo-fcell">
            <rect x={r2(x0)} y={filterY + 2} width={r2(w)} height={RH - 4} rx={4} className="lo-cell" />
            <path d={'M' + pts.join(' L')} className="lo-fline" />
            <title>{`Filter, block ${b + 1}: ${fs}`}</title>
          </g>
        );
      })}
      <text x={LW - 8} y={r2(densY + 26)} textAnchor="end" className="w-tick">
        Layers
      </text>
      {dens.map((d, b) => (
        <rect
          key={'d' + b}
          x={r2(LW + b * CW + 4)}
          y={r2(densY + 40 - d * 6.5)}
          width={r2(CW - 8)}
          height={r2(d * 6.5)}
          className="lo-dens"
        />
      ))}
      {head && (
        <line
          x1={r2(LW + (head.block + head.frac) * CW)}
          x2={r2(LW + (head.block + head.frac) * CW)}
          y1={top - 2}
          y2={densY + 42}
          className="lo-head"
        />
      )}
    </svg>
  );

  // ---------- drawing: additive ----------
  const AW = 680;
  const AH = 170;
  const lo = Math.min(...FIGURE) - 1;
  const hi = Math.max(...FIGURE) + 1;
  const rollX0 = 20;
  const rollW = 150;
  const ny = (m: number) => r2(18 + ((hi - m) / (hi - lo)) * 100);
  const sx0 = 220;
  const sw = (AW - sx0 - 10) / stages.length;
  const additiveSvg = (
    <svg viewBox={`0 0 ${AW} ${AH}`} className="w-plot" role="img" aria-label="The additive process: groups of the figure growing and shrinking">
      <text x={rollX0} y={12} className="w-tick">The figure</text>
      {FIGURE.map((m, i) => (
        <g key={i}>
          <rect
            x={r2(rollX0 + i * (rollW / FIGURE.length) + 2)}
            y={ny(m) - 6}
            width={r2(rollW / FIGURE.length - 4)}
            height={12}
            rx={3}
            className={'tone-a' + (addPos && addPos.idx === i ? ' is-now' : '') + (addPos && i >= stages[addPos.stage] ? ' dim' : '')}
          />
          <text x={r2(rollX0 + (i + 0.5) * (rollW / FIGURE.length))} y={138} textAnchor="middle" className="w-tick">
            {i + 1}
          </text>
        </g>
      ))}
      <text x={sx0} y={12} className="w-tick">Group size at each stage (each group played {reps}×)</text>
      {stages.map((size, s) => (
        <g key={s}>
          {Array.from({ length: size }, (_, k) => (
            <rect
              key={k}
              x={r2(sx0 + s * sw + 3)}
              y={r2(124 - (k + 1) * 19)}
              width={r2(sw - 6)}
              height={16}
              rx={3}
              className={'lo-stage' + (addPos && addPos.stage === s ? ' is-now' : '') + (addPos && addPos.stage === s && addPos.idx === k ? ' is-note' : '')}
            />
          ))}
          <text x={r2(sx0 + (s + 0.5) * sw)} y={138} textAnchor="middle" className="w-tick">
            {size}
          </text>
        </g>
      ))}
      <text x={sx0} y={160} className="w-tick">
        {subtract ? 'adding one note per stage, then taking them away' : 'adding one note per stage'}
      </text>
    </svg>
  );

  // ---------- drawing: tape ----------
  const TW = 680;
  const TH = 250;
  const ringCx = 112;
  const ringCy = 120;
  const span = 60; // seconds of tape time shown in the strip
  const stripX0 = 330;
  const stripW = TW - stripX0 - 16;
  const tapeSvg = (
    <svg viewBox={`0 0 ${TW} ${TH}`} className="w-plot" role="img" aria-label="Seven tape loops of different lengths, and the notes they have sounded">
      {loops.map((l, k) => {
        const radius = r2(22 + (l.length / 32) * 72);
        const ang = ((tapeTime - l.offset) / l.length) * 2 * Math.PI - Math.PI / 2;
        const lastHit = events.filter((e) => e.k === k).slice(-1)[0];
        const lit = lastHit && tapeTime - lastHit.at < 1.2 * speed;
        return (
          <g key={k}>
            <circle cx={ringCx} cy={ringCy} r={radius} className={'lo-ring' + (lit ? ' is-lit' : '')} />
            <circle cx={r2(ringCx + radius * Math.cos(ang))} cy={r2(ringCy + radius * Math.sin(ang))} r={lit ? 5 : 3.5} className={lit ? 'lo-dot is-lit' : 'lo-dot'} />
          </g>
        );
      })}
      <line x1={ringCx} x2={ringCx} y1={ringCy - 120} y2={ringCy - 20} className="lo-mark" />
      <text x={stripX0} y={14} className="w-tick">Last {span} seconds of tape time (newest at right)</text>
      {loops.map((l, k) => {
        const y = 30 + k * 28;
        return (
          <g key={'r' + k}>
            <line x1={stripX0} x2={stripX0 + stripW} y1={y} y2={y} className="stroke-grid" />
            <text x={stripX0 - 6} y={y + 4} textAnchor="end" className="w-tick">
              {midiName(l.midi)} · {l.length}s
            </text>
          </g>
        );
      })}
      {events
        .filter((e) => tapeTime - e.at < span)
        .map((e, i) => (
          <circle key={i} cx={r2(stripX0 + stripW - ((tapeTime - e.at) / span) * stripW)} cy={30 + e.k * 28} r={4.5} className="lo-ev" />
        ))}
    </svg>
  );

  // ---------- readouts ----------
  const curBlock = head?.block ?? null;
  const align = realignSeconds(loops);

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Loops and processes'}
      caption={
        mode === 'arrange' ? (
          <>
            Each column is one pass of a two-bar loop ({st.chordNames}, {st.bpm} BPM); each row is a layer. Click cells to switch layers on and off, and
            click the filter row to cycle it through open, closed, opening and closing (it affects everything except the drums). Real tracks use blocks
            of 8 or 16 bars; these are 2 bars so a whole arrangement fits in under a minute. The bars at the bottom count the layers playing.
          </>
        ) : mode === 'additive' ? (
          <>
            An additive process on an original five-note figure: its first two notes, repeated; then its first three; and so on up to all five, and
            optionally back down. Nothing is ever new; the only change is length, and with it where the accents fall. The method is Philip Glass’s; the
            figure is not his.
          </>
        ) : (
          <>
            Seven loops, each sounding one note once per cycle. With lengths that share no simple ratio, the notes keep forming new combinations; with
            simple lengths (4, 8 and 16 seconds) the whole pattern repeats every 16 seconds. The lengths are the lab’s own, in the spirit of Eno’s method.
            Each ring is one loop (a longer loop draws a bigger ring); a note sounds whenever its dot passes the dashed line at the top. Time runs {speed}× faster than real tape so you hear more combinations.
          </>
        )
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        {modes.length > 1 && (
          <Segmented
            value={mode}
            onChange={(m) => {
              stop();
              setMode(m);
            }}
            options={modes.map((m) => ({ value: m, label: m === 'arrange' ? 'Arrange' : m === 'additive' ? 'Additive process' : 'Tape loops' }))}
          />
        )}
      </div>

      {mode === 'arrange' && (
        <>
          <div className="w-controls">
            {presetIds.length > 1 && (
              <Segmented
                label="Preset"
                value={preset as PresetId}
                onChange={loadPreset}
                options={presetIds.map((id) => ({ value: id, label: PRESETS[id].label }))}
              />
            )}
            <Segmented
              label="Loop"
              value={style}
              onChange={(s) => {
                setStyle(s);
                if (run.current) stop();
              }}
              options={(Object.keys(STYLES) as StyleId[]).map((id) => ({ value: id, label: STYLES[id].label }))}
            />
          </div>
          <p className="w-note">{preset === 'custom' ? 'Your arrangement.' : PRESETS[preset].blurb}</p>
          {arrangeSvg}
          <div className="w-controls">
            <button type="button" className={'w-chip' + (repeat ? ' is-on' : '')} onClick={() => setRepeat(!repeat)}>
              Loop the whole arrangement
            </button>
            <button type="button" className="w-chip" onClick={clearAll}>
              Clear
            </button>
          </div>
          <div className="w-readouts">
            <Readout label="Block">{curBlock === null ? `${blocks} blocks, ${blocks * BARS_PER_BLOCK} bars` : `${curBlock + 1} of ${blocks}${secAt(curBlock) ? ` · ${secAt(curBlock)}` : ''}`}</Readout>
            <Readout label="Layers playing">{curBlock === null ? '–' : dens[curBlock]}</Readout>
            <Readout label="Filter">{curBlock === null ? '–' : filter[curBlock] === 'rise' ? 'opening' : filter[curBlock] === 'fall' ? 'closing' : filter[curBlock]}</Readout>
            <Readout label="Harmony">the same {st.chordNames} in every block</Readout>
          </div>
        </>
      )}

      {mode === 'additive' && (
        <>
          <div className="w-controls">
            <Slider label="Repeats per group" min={2} max={6} step={1} value={reps} onChange={setReps} display={`${reps}×`} />
            <Slider label="Speed" min={4} max={10} step={1} value={rate} onChange={setRate} display={`${rate} notes/s`} />
            <button type="button" className={'w-chip' + (subtract ? ' is-on' : '')} onClick={() => setSubtract(!subtract)}>
              Then take notes away
            </button>
            <button type="button" className={'w-chip' + (drone ? ' is-on' : '')} onClick={() => setDrone(!drone)}>
              Drone underneath
            </button>
          </div>
          {additiveSvg}
          <div className="w-readouts">
            <Readout label="Stage">{addPos ? `${addPos.stage + 1} of ${stages.length}` : `${stages.length} stages`}</Readout>
            <Readout label="Group">{addPos ? FIGURE.slice(0, stages[addPos.stage]).map(midiName).join(' ') : '–'}</Readout>
            <Readout label="Notes">{addPos ? `${addPos.n + 1} of ${addNotes.length}` : `${addNotes.length}, about ${Math.round(addNotes.length / rate)} s`}</Readout>
          </div>
        </>
      )}

      {mode === 'tape' && (
        <>
          <div className="w-controls">
            <Segmented
              label="Loop lengths"
              value={loopSet}
              onChange={setLoopSet}
              options={[
                { value: 'odd', label: 'All different' },
                { value: 'simple', label: 'Simple ratios' },
              ]}
            />
            <Segmented
              label="Time"
              value={speed}
              onChange={setSpeed}
              options={[
                { value: 1, label: '1×' },
                { value: 2, label: '2×' },
                { value: 4, label: '4×' },
              ]}
            />
          </div>
          {tapeSvg}
          <div className="w-readouts">
            <Readout label="Tape time">{`${Math.floor(tapeTime / 60)}:${String(Math.floor(tapeTime % 60)).padStart(2, '0')}`}</Readout>
            <Readout label="Notes so far">{loops.reduce((n, l) => n + (tapeTime >= l.offset ? Math.floor((tapeTime - l.offset) / l.length) + 1 : 0), 0) * (playing ? 1 : 0)}</Readout>
            <Readout label="Whole pattern repeats after">{fmtDuration(align)}</Readout>
          </div>
        </>
      )}
    </Widget>
  );
}
