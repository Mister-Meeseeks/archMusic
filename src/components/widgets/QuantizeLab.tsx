// The grid and the player (v6-04). A two-bar drum-and-bass groove, "played"
// by a simulated human with swing, a laid-back snare and random scatter,
// loops while you quantize it: pull every hit toward a grid by 0–100%.
// Quantizing to straight sixteenths removes the swing and the lay-back along
// with the sloppiness; a swung grid keeps the swing but still flattens each
// instrument's own placement; too coarse a grid (eighth notes) drags notes
// into the wrong slot. A separate "humanize" control adds fresh random
// scatter on every pass, to hear that random is not the same as feel.
//
// The plot is computed from the same placements the audio uses: one strip per
// part, each hit drawn at its distance from the straight sixteenth grid (ms),
// with a hollow ring where it was originally played.

import { useCallback, useMemo, useRef, useState } from 'react';
import { playDrum } from '../../lib/rhythm';
import { loop, startRun, type Run } from '../../lib/sequence';
import { DEFAULT_SYNTH, SYNTH_PRESETS, synthVoice, type SynthParams } from '../../lib/synth';
import { midiToHz } from '../../lib/tuning';
import {
  GRID_LABELS,
  PARTS,
  PART_LABELS,
  STEPS,
  makePerformance,
  quantize,
  sixteenth,
  straightTime,
  summarize,
  type GridId,
  type Part,
} from '../../lib/quantize';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

const BASS: SynthParams = { ...DEFAULT_SYNTH, ...(SYNTH_PRESETS.find((p) => p.id === 'seqbass')?.p ?? {}), cutoff: 420, envAmount: 2 };
const PERF = makePerformance();

// ---- drawing ----
const W = 680;
const LX = 74;
const GX1 = W - 10;
const SW = (GX1 - LX) / STEPS;
const TOP = 22;
const ROW = 66;
const GAP = 8;
const RANGE = 60; // ms shown above/below the grid line
const H = TOP + PARTS.length * (ROW + GAP) + 22;
const rowTop = (k: number) => TOP + k * (ROW + GAP);
const cx = (step: number) => r2(LX + (step + 0.5) * SW);

function gauss() {
  const u = 1 - Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function click(ctx: BaseAudioContext, dest: AudioNode, t: number, accent: boolean) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.22, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.07);
  o.onended = () => g.disconnect();
}

export default function QuantizeLab(props: { grid?: GridId; strength?: number; gridSwing?: number; title?: string }) {
  const [strength, setStrength] = useState(props.strength ?? 0);
  const [grid, setGrid] = useState<GridId>(props.grid ?? 'straight16');
  const [gridSwing, setGridSwing] = useState(props.gridSwing ?? 0.58);
  const [humanize, setHumanize] = useState(0);
  const [clickOn, setClickOn] = useState(false);
  const [bpm, setBpm] = useState(90);
  const [playing, setPlaying] = useState(false);
  const [nowStep, setNowStep] = useState<number | null>(null);

  const placed = useMemo(() => quantize(PERF, { bpm, grid, strength, gridSwing }), [bpm, grid, strength, gridSwing]);
  const summary = useMemo(() => summarize(placed, bpm), [placed, bpm]);

  const params = useRef({ placed, bpm, humanize, clickOn });
  params.current = { placed, bpm, humanize, clickOn };
  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const marks = useRef<{ t: number; step: number }[]>([]);
  const raf = useRef(0);

  const stop = useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    run.current?.stop(0.06);
    run.current = null;
    cancelAnimationFrame(raf.current);
    marks.current = [];
    setPlaying(false);
    setNowStep(null);
  }, []);
  useAudioOwner(playing, stop);

  const play = () => {
    if (playing || run.current) return stop();
    const r = startRun(0.3, 0.7);
    run.current = r;
    const { ctx } = r;
    cancel.current = loop(
      r,
      (t, i) => {
        const p = params.current;
        const step = i % STEPS;
        const d = sixteenth(p.bpm);
        const ref = straightTime(step, p.bpm);
        if (p.clickOn && step % 4 === 0) click(ctx, r.bus, t, step % 16 === 0);
        for (const h of p.placed) {
          if (h.step !== step) continue;
          const jitter = p.humanize > 0 ? (gauss() * p.humanize) / 1000 : 0;
          const at = Math.max(ctx.currentTime, t + (h.t - ref) + jitter);
          if (h.part === 'bass') {
            synthVoice(ctx, r.bus, BASS, midiToHz(h.midi ?? 36), at, (h.len ?? 2) * d * 0.9);
          } else {
            playDrum(h.part as Exclude<Part, 'bass'>, at, h.vel * 0.8, r.bus);
          }
        }
        marks.current.push({ t, step });
        if (marks.current.length > 64) marks.current.splice(0, marks.current.length - 64);
        return d;
      },
      0.35,
    );
    const frame = () => {
      if (!run.current) return;
      const tn = r.ctx.currentTime;
      let cur: number | null = null;
      for (const m of marks.current) if (m.t <= tn) cur = m.step;
      setNowStep((prev) => (prev === cur ? prev : cur));
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    setPlaying(true);
  };

  // ---- what to draw ----
  const d = sixteenth(bpm);
  const swingTargetMs = r2(2 * d * (gridSwing - 0.5) * 1000);
  const yOf = (k: number, ms: number) => r2(rowTop(k) + ROW / 2 + (Math.max(-RANGE, Math.min(RANGE, ms)) / RANGE) * (ROW / 2 - 4));
  const hatsCollided = placed.some((h) => h.part === 'hat' && h.moved);
  const pct = Math.round(strength * 100);
  const snare = Math.round(summary.snareMs);

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'The grid and the player'}
      caption={
        <>
          Two bars of a drum-and-bass groove as a simulated player performed it, looping. Each strip is one part; each
          dot is one hit, drawn by how far it lands from the straight sixteenth-note grid (the middle line):{' '}
          <strong>late above, early below</strong>, up to 60 ms either way. Bigger dots are louder. Hollow rings show where
          a hit was originally played; short ticks show where the chosen grid wants it. Hits dragged into a
          neighbouring slot are drawn at the edge in the second colour. The fresh randomness added by{' '}
          <em>Random humanize</em> changes on every pass, so it isn't drawn. The player's habits are modelled on
          microtiming studies (the groove chapter), not measured from a particular drummer.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Slider label="Quantize" value={pct} min={0} max={100} step={5} onChange={(v) => setStrength(v / 100)} display={pct === 0 ? '0% (as played)' : `${pct}%`} />
      </div>
      <div className="w-controls">
        <Segmented label="Grid" value={grid} onChange={(v) => setGrid(v as GridId)} options={(Object.keys(GRID_LABELS) as GridId[]).map((g) => ({ value: g, label: GRID_LABELS[g] }))} />
        {grid === 'swing16' && (
          <Slider label="Grid swing" value={Math.round(gridSwing * 100)} min={50} max={70} step={1} onChange={(v) => setGridSwing(v / 100)} display={`${Math.round(gridSwing * 100)}%`} />
        )}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Timing of every hit relative to the sixteenth-note grid, one strip per instrument">
        {nowStep !== null && <rect x={r2(LX + nowStep * SW)} y={TOP - 6} width={r2(SW)} height={H - TOP - 16} className="qz-now" />}
        {Array.from({ length: STEPS + 1 }, (_, s) => (
          <line key={'v' + s} x1={r2(LX + s * SW)} x2={r2(LX + s * SW)} y1={TOP - 6} y2={H - 22} className="stroke-grid" strokeWidth={s % 16 === 0 ? 2 : s % 4 === 0 ? 1.2 : 0.5} />
        ))}
        {Array.from({ length: STEPS / 4 }, (_, b) => (
          <text key={'b' + b} x={r2(LX + b * 4 * SW + 3)} y={H - 8} className="w-tick" fontWeight={b % 4 === 0 ? 700 : 400}>
            {b % 4 === 0 ? `bar ${b / 4 + 1}` : String((b % 4) + 1)}
          </text>
        ))}
        {PARTS.map((part, k) => {
          const y0 = rowTop(k) + ROW / 2;
          const hits = placed.filter((h) => h.part === part);
          return (
            <g key={part}>
              <text x={6} y={r2(y0 - 4)} className="w-tick" fontWeight={700}>{PART_LABELS[part]}</text>
              {k === 0 && <text x={LX - 6} y={r2(y0 - ROW / 2 + 12)} textAnchor="end" className="w-tick">late ↑</text>}
              {k === 0 && <text x={LX - 6} y={r2(y0 + ROW / 2 - 4)} textAnchor="end" className="w-tick">early ↓</text>}
              <line x1={LX} x2={GX1} y1={y0} y2={y0} className="qz-zero" />
              <line x1={LX} x2={GX1} y1={yOf(k, RANGE)} y2={yOf(k, RANGE)} className="stroke-grid" strokeDasharray="2 4" />
              <line x1={LX} x2={GX1} y1={yOf(k, -RANGE)} y2={yOf(k, -RANGE)} className="stroke-grid" strokeDasharray="2 4" />
              {grid !== 'eighths' &&
                hits.map((h, j) => {
                  const tgt = grid === 'swing16' && h.step % 2 === 1 ? swingTargetMs : 0;
                  // late = up, so negate for SVG
                  return <line key={'t' + j} x1={r2(cx(h.step) - 5)} x2={r2(cx(h.step) + 5)} y1={yOf(k, -tgt)} y2={yOf(k, -tgt)} className="qz-target" />;
                })}
              {hits.map((h, j) => {
                const out = Math.abs(h.devMs) > RANGE || h.moved;
                const y = yOf(k, -h.devMs);
                const yp = yOf(k, -h.playedDevMs);
                return (
                  <g key={'h' + j}>
                    {strength > 0 && <line x1={cx(h.step)} x2={cx(h.step)} y1={yp} y2={y} className="qz-move" />}
                    {strength > 0 && <circle cx={cx(h.step)} cy={yp} r={3.5} className="qz-ghost" />}
                    <circle cx={cx(h.step)} cy={y} r={r2(2.5 + h.vel * 2.5)} className={out ? 'qz-hit is-out' : `qz-hit is-${part}`} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>

      <div className="w-controls">
        <Readout label="Snare on 2 and 4">{Math.abs(snare) < 1 ? 'on the grid' : `${Math.abs(snare)} ms ${snare > 0 ? 'late' : 'early'}`}</Readout>
        <Readout label="Hi-hat swing">{hatsCollided ? 'pairs merged' : `${Math.round(summary.swingPct)}%${Math.round(summary.swingPct) <= 50 ? ' (straight)' : ''}`}</Readout>
        <Readout label="Random scatter">{summary.scatterMs < 0.5 ? 'none' : `±${Math.round(summary.scatterMs)} ms`}{humanize > 0 ? ` + ${humanize} ms fresh` : ''}</Readout>
        <Readout label="Notes dragged to another slot">{summary.moved}</Readout>
      </div>
      <div className="w-controls">
        <Slider label="Random humanize" value={humanize} min={0} max={20} step={1} onChange={setHumanize} display={humanize ? `±${humanize} ms` : 'off'} />
        <button type="button" className={'w-chip' + (clickOn ? ' is-on' : '')} aria-pressed={clickOn} onClick={() => setClickOn((v) => !v)}>
          Click on the beat
        </button>
        <Slider label="Tempo" value={bpm} min={70} max={110} step={1} onChange={setBpm} display={`${bpm} BPM`} />
      </div>
    </Widget>
  );
}
