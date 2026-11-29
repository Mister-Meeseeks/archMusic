// Layers and attention. Two labs:
//
// - "arrange": the six layers of a two-bar loop (from loops.ts) across
//   twelve blocks, plus a stop-time row. Click cells to bring layers in and
//   out. Under the grid, the lab draws what a simple attention heuristic
//   (src/lib/layers.ts) predicts: each cell's strength is that layer's share
//   of attention, the spotlight row names the predicted focus, and the
//   texture curve plots how many layers play and how wide a range of pitch
//   they cover. Flags mark long stretches with nothing new, and several
//   layers entering at once.
// - "interplay": one short piece of material shared between two players
//   in three ways: call and response, both at once, and hocket. For the
//   hocket, a streaming estimate (van Noorden's boundaries) says whether the
//   alternating notes should hold together as one line or split into two
//   players.
//
// Everything drawn comes from the same state that schedules the audio.

import { useCallback, useMemo, useRef, useState } from 'react';
import { loop, startRun, type Run } from '../../lib/sequence';
import { playDrum } from '../../lib/rhythm';
import { DEFAULT_SYNTH, synthVoice, type SynthParams } from '../../lib/synth';
import { midiToHz, midiName } from '../../lib/tuning';
import { LAYERS, STEPS_PER_BLOCK, STYLES, type LayerId, type StyleId } from '../../lib/loops';
import {
  INTERPLAY_SLOTS,
  LAYER_PRESETS,
  analyze,
  flags as findFlags,
  hocketPercept,
  interplay,
  type Cells,
  type InterplayMode,
  type LayerPresetId,
} from '../../lib/layers';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'arrange' | 'interplay';

// ---------- sounds (the same family as LoopLab's) ----------

const BASS_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', cutoff: 380, resonance: 2, envAmount: 2.2, filterDecay: 0.14, attack: 0.003, decay: 0.18, sustain: 0.55, release: 0.05 };
const CHORD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', detune: 8, cutoff: 1300, resonance: 1.2, envAmount: 1.5, filterDecay: 0.12, attack: 0.004, decay: 0.2, sustain: 0.35, release: 0.08 };
const LEAD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'square', cutoff: 1800, resonance: 1, envAmount: 1, filterDecay: 0.2, attack: 0.006, decay: 0.15, sustain: 0.5, release: 0.08 };
const PAD_P: SynthParams = { ...DEFAULT_SYNTH, wave: 'sawtooth', detune: 12, cutoff: 1400, resonance: 0.6, envAmount: 0, attack: 0.4, decay: 0.6, sustain: 0.85, release: 0.6 };
const PLAYER_A: SynthParams = { ...DEFAULT_SYNTH, wave: 'square', cutoff: 2200, resonance: 0.8, envAmount: 0.8, filterDecay: 0.15, attack: 0.005, decay: 0.12, sustain: 0.55, release: 0.06 };
const PLAYER_B_OTHER: SynthParams = { ...DEFAULT_SYNTH, wave: 'triangle', cutoff: 5000, resonance: 0.5, envAmount: 0, attack: 0.01, decay: 0.25, sustain: 0.4, release: 0.1 };

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.5);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf = b);
}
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

const LAYER_COLOR: Record<LayerId, string> = {
  kit: 'var(--ink)',
  perc: 'var(--muted)',
  bass: 'var(--tone-a)',
  chords: 'var(--c-check)',
  lead: 'var(--tone-b)',
  pad: 'var(--match)',
};
const SHORT: Record<LayerId, string> = { kit: 'Drums', perc: 'Perc.', bass: 'Bass', chords: 'Chords', lead: 'Lead', pad: 'Pad' };

const cloneCells = (c: Cells): Cells => Object.fromEntries(LAYERS.map((l) => [l.id, [...c[l.id]]])) as Cells;
const BLOCKS = 12;

export default function LayerLab(props: { initialMode?: Mode; modes?: Mode[]; preset?: LayerPresetId; presets?: LayerPresetId[]; title?: string }) {
  const modes = props.modes ?? ['arrange', 'interplay'];
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const [playing, setPlaying] = useState(false);

  // arrange state
  const presetIds = props.presets ?? (['one', 'all', 'song', 'drop', 'blank'] as LayerPresetId[]);
  const first = LAYER_PRESETS[props.preset ?? presetIds[0]];
  const [preset, setPreset] = useState<LayerPresetId | 'custom'>(first.id);
  const [style, setStyle] = useState<StyleId>(first.style);
  const [cells, setCells] = useState<Cells>(cloneCells(first.cells));
  const [stops, setStops] = useState<boolean[]>([...first.stops]);
  const [sections, setSections] = useState<string[]>(first.sections);
  const [head, setHead] = useState<{ block: number; frac: number } | null>(null);

  // interplay state
  const [ipMode, setIpMode] = useState<InterplayMode>('call');
  const [apart, setApart] = useState(false);
  const [otherTimbre, setOtherTimbre] = useState(true);
  const [rate, setRate] = useState(5);
  const [pulse, setPulse] = useState(true);
  const [slot, setSlot] = useState<number | null>(null);

  const params = useRef({ cells, stops, style, ipMode, apart, otherTimbre, rate, pulse });
  params.current = { cells, stops, style, ipMode, apart, otherTimbre, rate, pulse };

  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const raf = useRef(0);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    run.current?.stop(0.1);
    run.current = null;
    cancelAnimationFrame(raf.current);
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setHead(null);
    setSlot(null);
  }, []);
  useAudioOwner(playing, stop);

  const loadPreset = (id: LayerPresetId) => {
    const p = LAYER_PRESETS[id];
    setPreset(id);
    setStyle(p.style);
    setCells(cloneCells(p.cells));
    setStops([...p.stops]);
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
  const toggleStop = (b: number) => {
    setStops((s) => s.map((v, i) => (i === b ? !v : v)));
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
    const gains = {} as Record<'bass' | 'chords' | 'lead' | 'pad', GainNode>;
    const levels = { bass: 0.95, chords: 0.32, lead: 0.42, pad: 0.22 };
    for (const k of Object.keys(levels) as (keyof typeof levels)[]) {
      const g = ctx.createGain();
      g.gain.value = levels[k];
      g.connect(r.bus);
      gains[k] = g;
    }
    const st0 = STYLES[params.current.style];
    const base = 60 / st0.bpm / 4;
    const blockDur = STEPS_PER_BLOCK * base;
    let ended = false;

    cancel.current = loop(r, (t, i) => {
      const { cells: c, stops: sp, style: sid } = params.current;
      const s = STYLES[sid];
      const step = i % STEPS_PER_BLOCK;
      const blk = Math.floor(i / STEPS_PER_BLOCK);
      if (blk >= BLOCKS) {
        if (!ended) {
          ended = true;
          timers.current.push(window.setTimeout(stop, Math.max(0, (t - ctx.currentTime) * 1000) + 600));
        }
        return 10;
      }
      const on = (l: LayerId) => c[l][blk];
      // Stop-time: the band plays only the downbeat of each bar (steps 0 and 16); the lead carries on.
      const band = (st: number) => !sp[blk] || st === 0 || st === 16;
      if (on('kit') && band(step)) {
        if (s.kick[step] || (sp[blk] && band(step))) playDrum('kick', t, s.kick[step] || 1, drums);
        if (s.snare[step]) playDrum('snare', t, s.snare[step], drums);
        if (s.hat[step]) playDrum('hat', t, s.hat[step] * 0.8, drums);
      }
      if (on('perc') && s.perc[step] && band(step)) shaker(ctx, drums, t, s.perc[step]);
      const hold = (len: number) => (sp[blk] ? Math.min(len, 3) : len);
      if (on('bass') && band(step))
        for (const [st, m, len] of s.bass) if (st === step || (sp[blk] && band(step) && st === nearest(s.bass, step))) synthVoice(ctx, gains.bass, BASS_P, midiToHz(m), t, hold(len) * base * 0.9);
      if (on('chords') && band(step))
        for (const [st, ms, len] of s.chords) if (st === step || (sp[blk] && st === nearest(s.chords, step))) ms.forEach((m) => synthVoice(ctx, gains.chords, CHORD_P, midiToHz(m), t, hold(len) * base * 0.85));
      if (on('lead')) for (const [st, m, len] of s.lead) if (st === step) synthVoice(ctx, gains.lead, LEAD_P, midiToHz(m), t, len * base * 0.85);
      if (on('pad') && band(step))
        for (const [st, ms, len] of s.pad) if (st === step || (sp[blk] && st === nearest(s.pad, step))) ms.forEach((m) => synthVoice(ctx, gains.pad, PAD_P, midiToHz(m), t, hold(len) * base));
      return step % 2 === 0 ? 2 * base * s.swing : 2 * base * (1 - s.swing);
    });

    const tick = () => {
      if (!run.current) return;
      const el = ctx.currentTime - r.t0;
      if (el >= 0) {
        const total = el / blockDur;
        const b = Math.floor(total);
        if (b < BLOCKS) setHead({ block: b, frac: total - b });
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  // ---------- interplay playback ----------
  const playInterplay = () => {
    const r = startRun(0.12, 0.9);
    run.current = r;
    const { ctx } = r;
    const ga = ctx.createGain();
    ga.gain.value = 0.38;
    ga.connect(r.bus);
    const gb = ctx.createGain();
    gb.gain.value = 0.38;
    gb.connect(r.bus);
    const drums = ctx.createGain();
    drums.gain.value = 0.4;
    drums.connect(r.bus);
    const sched: { t: number; s: number }[] = [];
    cancel.current = loop(r, (t, i) => {
      const p = params.current;
      const sl = i % INTERPLAY_SLOTS;
      const dur = 1 / p.rate;
      sched.push({ t, s: sl });
      if (sched.length > 48) sched.shift();
      if (p.pulse && sl % 2 === 0) playDrum(sl % 8 === 0 ? 'kick' : 'hat', t, sl % 8 === 0 ? 0.6 : 0.35, drums);
      const pB = p.otherTimbre ? PLAYER_B_OTHER : PLAYER_A;
      for (const e of interplay(p.ipMode, p.apart))
        if (e.slot === sl) synthVoice(ctx, e.player === 'A' ? ga : gb, e.player === 'A' ? PLAYER_A : pB, midiToHz(e.midi), t, dur * 0.8);
      return dur;
    });
    const tick = () => {
      if (!run.current) return;
      const now = ctx.currentTime;
      let latest: number | null = null;
      for (const x of sched) if (x.t <= now) latest = x.s;
      setSlot(latest);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  const play = () => {
    if (playing || run.current) return stop();
    setPlaying(true);
    if (mode === 'arrange') playArrange();
    else playInterplay();
  };

  // ---------- arrange analysis and drawing ----------
  const an = useMemo(() => analyze(cells, stops, style), [cells, stops, style]);
  const fl = useMemo(() => findFlags(an, stops), [an, stops]);

  const W = 680;
  const LW = 92;
  const CW = (W - LW - 8) / BLOCKS;
  const RH = 24;
  const top = 22;
  const stopY = top + LAYERS.length * RH + 2;
  const focusY = stopY + RH + 2;
  const flagY = focusY + RH;
  const curveY = flagY + 22;
  const curveH = 64;
  const H = curveY + curveH + 22;
  const spanMax = 48;
  const cx = (b: number) => r2(LW + (b + 0.5) * CW);
  const spanPts = an.map((a, b) => `${cx(b)},${r2(curveY + curveH - (Math.min(a.span, spanMax) / spanMax) * curveH)}`).join(' ');

  const arrangeSvg = (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot ly-grid" role="img" aria-label="Arrangement grid with predicted focus of attention and texture curve">
      {sections.map((s, b) =>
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
          {cells[l.id].map((v, b) => {
            const sh = an[b].share[l.id];
            const isNew = an[b].entries.includes(l.id);
            return (
              <g key={b} onClick={() => toggleCell(l.id, b)} className="ly-cellg">
                <rect
                  x={r2(LW + b * CW + 1.5)}
                  y={r2(top + li * RH + 2)}
                  width={r2(CW - 3)}
                  height={RH - 4}
                  rx={4}
                  className={'lo-cell ly-cell' + (v ? ' is-on' : '')}
                  style={v ? { fill: LAYER_COLOR[l.id], opacity: r2(0.18 + 0.82 * Math.min(1, sh * 2.2)) } : undefined}
                />
                {isNew && (
                  <text x={r2(LW + b * CW + 7)} y={r2(top + li * RH + RH / 2 + 4)} className="ly-new">
                    +
                  </text>
                )}
                <title>{`${l.label}, block ${b + 1}: ${v ? `on, ${Math.round(sh * 100)}% of attention (model)` : 'off'}`}</title>
              </g>
            );
          })}
        </g>
      ))}
      <text x={LW - 8} y={r2(stopY + RH / 2 + 4)} textAnchor="end" className="w-tick">
        Stop-time
      </text>
      {stops.map((v, b) => (
        <g key={'st' + b} onClick={() => toggleStop(b)} className="ly-cellg">
          <rect x={r2(LW + b * CW + 1.5)} y={stopY + 2} width={r2(CW - 3)} height={RH - 4} rx={4} className={'lo-cell' + (v ? ' ly-stop' : '')} />
          {v && (
            <text x={cx(b)} y={r2(stopY + RH / 2 + 4)} textAnchor="middle" className="ly-stop-t">
              stop
            </text>
          )}
          <title>{`Stop-time, block ${b + 1}: ${v ? 'on' : 'off'}`}</title>
        </g>
      ))}
      <text x={LW - 8} y={r2(focusY + RH / 2 + 4)} textAnchor="end" className="w-tick ly-strong">
        Spotlight
      </text>
      {an.map((a, b) =>
        a.focus ? (
          <g key={'f' + b}>
            <rect x={r2(LW + b * CW + 4)} y={focusY + 3} width={r2(CW - 8)} height={RH - 6} rx={9} className="ly-focus" style={{ stroke: LAYER_COLOR[a.focus] }} />
            <text x={cx(b)} y={r2(focusY + RH / 2 + 4)} textAnchor="middle" className="ly-focus-t" style={{ fill: LAYER_COLOR[a.focus] }}>
              {SHORT[a.focus]}
            </text>
          </g>
        ) : null,
      )}
      {fl.map((f, i) => (
        <text key={'fl' + i} x={cx(f.block)} y={flagY + 14} textAnchor="middle" className={'ly-flag ' + (f.kind === 'stale' ? 'is-stale' : 'is-pile')}>
          {f.kind === 'stale' ? '…' : '!'}
        </text>
      ))}
      <text x={LW - 8} y={r2(curveY + 12)} textAnchor="end" className="w-tick">
        Layers
      </text>
      <text x={LW - 8} y={r2(curveY + 26)} textAnchor="end" className="w-tick ly-span-l">
        Pitch span
      </text>
      <line x1={LW} x2={W - 8} y1={curveY + curveH} y2={curveY + curveH} className="stroke-grid" />
      {an.map((a, b) => (
        <rect key={'d' + b} x={r2(LW + b * CW + 6)} y={r2(curveY + curveH - (a.density / 6) * curveH)} width={r2(CW - 12)} height={r2((a.density / 6) * curveH)} className="lo-dens" />
      ))}
      <polyline points={spanPts} className="ly-span" />
      {an.map((a, b) => (
        <circle key={'sp' + b} cx={cx(b)} cy={r2(curveY + curveH - (Math.min(a.span, spanMax) / spanMax) * curveH)} r={2.5} className="ly-span-dot" />
      ))}
      <text x={LW} y={curveY + curveH + 16} className="w-tick">
        bars: layers playing (0–6) · line: semitones from lowest to highest pitched note (0–{spanMax})
      </text>
      {head && <line x1={r2(LW + (head.block + head.frac) * CW)} x2={r2(LW + (head.block + head.frac) * CW)} y1={top - 2} y2={curveY + curveH} className="lo-head" />}
    </svg>
  );

  // ---------- interplay drawing ----------
  const ev = useMemo(() => interplay(ipMode, apart), [ipMode, apart]);
  const hp = useMemo(() => hocketPercept(apart, rate), [apart, rate]);
  const IW = 680;
  const IH = 200;
  const IX0 = 46;
  const IX1 = IW - 10;
  const lo = 54;
  const hi = 81;
  const sw = (IX1 - IX0) / INTERPLAY_SLOTS;
  const iy = (m: number) => r2(18 + ((hi - m) / (hi - lo)) * (IH - 50));
  const ipSvg = (
    <svg viewBox={`0 0 ${IW} ${IH}`} className="w-plot" role="img" aria-label="Two players' notes over one two-bar cycle">
      {[55, 60, 67, 72, 79].map((m) => (
        <g key={m}>
          <line x1={IX0} x2={IX1} y1={iy(m)} y2={iy(m)} className="stroke-grid" />
          <text x={IX0 - 6} y={r2(iy(m) + 4)} textAnchor="end" className="w-tick">
            {midiName(m)}
          </text>
        </g>
      ))}
      {Array.from({ length: INTERPLAY_SLOTS + 1 }, (_, k) => (
        <line key={'g' + k} x1={r2(IX0 + k * sw)} x2={r2(IX0 + k * sw)} y1={14} y2={IH - 30} className={k % 8 === 0 ? 'ly-bar' : 'stroke-grid'} />
      ))}
      {ev.map((e, k) => (
        <rect
          key={k}
          x={r2(IX0 + e.slot * sw + 2)}
          y={r2(iy(e.midi) - 5)}
          width={r2(sw - 4)}
          height={10}
          rx={3}
          className={(e.player === 'A' ? 'ly-pa' : 'ly-pb') + (slot === e.slot ? ' is-now' : '')}
        />
      ))}
      {ipMode === 'hocket' &&
        ev.slice(1).map((e, k) => <line key={'l' + k} x1={r2(IX0 + (ev[k].slot + 0.5) * sw)} y1={iy(ev[k].midi)} x2={r2(IX0 + (e.slot + 0.5) * sw)} y2={iy(e.midi)} className="ly-link" />)}
      <text x={IX0} y={IH - 12} className="w-tick">
        bar 1
      </text>
      <text x={r2(IX0 + 8 * sw)} y={IH - 12} className="w-tick">
        bar 2 (then the cycle repeats)
      </text>
      <rect x={IX1 - 150} y={IH - 22} width={10} height={10} rx={2} className="ly-pa" />
      <text x={IX1 - 136} y={IH - 13} className="w-tick">
        player A
      </text>
      <rect x={IX1 - 76} y={IH - 22} width={10} height={10} rx={2} className="ly-pb" />
      <text x={IX1 - 62} y={IH - 13} className="w-tick">
        player B
      </text>
    </svg>
  );

  const cur = head ? an[head.block] : null;
  const ipText: Record<InterplayMode, string> = {
    call: 'A plays a phrase; B answers it in the next bar. Only one player at a time, so the spotlight passes back and forth.',
    stack: 'The same two phrases, played at the same time in every bar. Twice the notes, and two lines competing for attention.',
    hocket: 'One melody, shared note by note: A plays the odd notes, B the even ones. Neither part makes sense alone.',
  };
  const perceptText = { one: 'one line', either: 'one line or two players: your attention decides', two: 'two players trading notes' }[hp.percept];

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? (mode === 'arrange' ? 'Layers and the spotlight' : 'Two players, three ways to share')}
      caption={
        mode === 'arrange' ? (
          <>
            Each column is one pass of a two-bar loop; each row is a layer. Click cells to switch layers on and off, and the stop row to add stop-time
            (the band plays only the first beat of each bar; the lead carries on). Under the grid is a deliberately simple model of attention, not a
            measured one: each layer has a fixed weight (the lead highest, the pad lowest), plus a boost when it enters that fades by about half each
            block it stays. A cell's strength is that layer's share of the total; the spotlight row names the largest. “+” marks an entrance; “!”
            marks three or more layers entering at once, and “…” three blocks in a row with nothing new. Real arrangements change every 8 or 16
            bars; these blocks are 2.
          </>
        ) : (
          <>
            One two-bar cycle, looped. Each box is a note; color shows which player plays it. In the hocket, the thin line joins successive notes, which
            alternate between players. The readout estimates what you'll hear from the size of those jumps and the speed, using van Noorden's
            streaming boundaries (approximate, as in the streaming lab); it ignores the timbre switch, which also pushes toward two players.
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
            options={modes.map((m) => ({ value: m, label: m === 'arrange' ? 'Arrange' : 'Interplay' }))}
          />
        )}
      </div>

      {mode === 'arrange' && (
        <>
          <div className="w-controls">
            {presetIds.length > 1 && (
              <Segmented label="Preset" value={preset as LayerPresetId} onChange={loadPreset} options={presetIds.map((id) => ({ value: id, label: LAYER_PRESETS[id].label }))} />
            )}
            <Segmented
              label="Loop"
              value={style}
              onChange={(s) => {
                setStyle(s);
                if (run.current) stop();
              }}
              options={(['pop', 'techno'] as StyleId[]).map((id) => ({ value: id, label: STYLES[id].label }))}
            />
          </div>
          <p className="w-note">{preset === 'custom' ? 'Your arrangement.' : LAYER_PRESETS[preset].blurb}</p>
          {arrangeSvg}
          {fl.length > 0 && (
            <ul className="ly-flags">
              {fl.map((f, i) => (
                <li key={i} className={f.kind === 'stale' ? 'is-stale' : 'is-pile'}>
                  Block {f.block + 1}: {f.text}
                </li>
              ))}
            </ul>
          )}
          <div className="w-readouts">
            <Readout label="Block">{head ? `${head.block + 1} of ${BLOCKS}` : `${BLOCKS} blocks, ${BLOCKS * 2} bars`}</Readout>
            <Readout label="Spotlight">{cur ? (cur.focus ? `${SHORT[cur.focus]} (${Math.round(cur.share[cur.focus] * 100)}%)` : 'silence') : '–'}</Readout>
            <Readout label="New this block">{cur ? (cur.entries.length ? cur.entries.map((l) => SHORT[l]).join(', ') : 'nothing') : '–'}</Readout>
            <Readout label="Layers">{cur ? cur.density : '–'}</Readout>
          </div>
        </>
      )}

      {mode === 'interplay' && (
        <>
          <div className="w-controls">
            <Segmented
              label="Sharing"
              value={ipMode}
              onChange={setIpMode}
              options={[
                { value: 'call', label: 'Call and response' },
                { value: 'stack', label: 'Both at once' },
                { value: 'hocket', label: 'Hocket' },
              ]}
            />
          </div>
          <p className="w-note">{ipText[ipMode]}</p>
          {ipSvg}
          <div className="w-controls">
            <Slider label="Speed" min={3} max={14} step={1} value={rate} onChange={setRate} display={`${rate} notes/s`} />
            {ipMode === 'hocket' && (
              <Segmented
                label="Registers"
                value={apart ? 'apart' : 'same'}
                onChange={(v) => setApart(v === 'apart')}
                options={[
                  { value: 'same', label: 'Same' },
                  { value: 'apart', label: 'B an octave lower' },
                ]}
              />
            )}
            <button type="button" className={'w-chip' + (otherTimbre ? ' is-on' : '')} onClick={() => setOtherTimbre(!otherTimbre)}>
              Different timbres
            </button>
            <button type="button" className={'w-chip' + (pulse ? ' is-on' : '')} onClick={() => setPulse(!pulse)}>
              Beat
            </button>
          </div>
          <div className="w-readouts">
            <Readout label="Notes per cycle">{ev.length}</Readout>
            <Readout label="Most players at once">{Math.max(...Array.from({ length: INTERPLAY_SLOTS }, (_, s) => new Set(ev.filter((e) => e.slot === s).map((e) => e.player)).size))}</Readout>
            {ipMode === 'hocket' && <Readout label="Typical jump between notes">{`${hp.gap} semitones`}</Readout>}
            {ipMode === 'hocket' && <Readout label="Likely heard as">{perceptText}</Readout>}
          </div>
        </>
      )}
    </Widget>
  );
}

/** For stop-time: the note or chord in effect at a downbeat (the latest one starting at or before it). */
function nearest<T extends [number, unknown, number]>(list: T[], step: number): number {
  let best = -1;
  for (const [st] of list) if (st <= step && st > best) best = st;
  return best;
}
