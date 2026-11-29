// Transmission lab (v6-03): a tune passed from singer to singer.
//
// Four "villages" each start from the same tune and pass it down a chain of
// singers. Each singer makes a few memory errors, biased the way
// serial-reproduction experiments find (src/lib/transmission.ts). In oral
// mode each singer learns from the previous one, so errors accumulate; in
// written mode each learns from a fixed copy, so they don't.
//
// Top: the chosen village's version at the chosen generation (solid) over the
// original (faint). Bottom: how much of the original survives, generation by
// generation, in each village. Click the lower plot to pick a generation.

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Note } from '../../lib/melodies';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { SEED_TUNES, chain, contourSimilarity, shape, similarity, type Mode } from '../../lib/transmission';
import { midiName, midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, scale, useAudioOwner } from './ui';

const MAXGEN = 40;
const VILLAGES = ['A', 'B', 'C', 'D'];

export default function TransmissionLab(props: {
  tune?: string;
  mode?: Mode;
  error?: number;
  generation?: number;
  title?: string;
}) {
  const [tuneId, setTuneId] = useState(props.tune ?? SEED_TUNES[0].id);
  const [mode, setMode] = useState<Mode>(props.mode ?? 'oral');
  const [error, setError] = useState(props.error ?? 0.05);
  const [gen, setGen] = useState(props.generation ?? 10);
  const [village, setVillage] = useState(0);
  const [seed, setSeed] = useState(1);
  const [playing, setPlaying] = useState<'orig' | 'now' | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);

  const tune = SEED_TUNES.find((t) => t.id === tuneId) ?? SEED_TUNES[0];
  const chains = useMemo(
    () => VILLAGES.map((_, v) => chain(tune, { error, generations: MAXGEN, mode, seed: seed * 7919 + v * 104729 + 13 })),
    [tune, error, mode, seed],
  );
  const curves = useMemo(() => chains.map((c) => c.map((g) => similarity(tune.notes, g))), [chains, tune]);
  const version = chains[village][gen];

  const stop = useCallback(() => {
    run.current?.stop(0.1);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(null);
    setNow(null);
  }, []);
  useAudioOwner(playing !== null, stop);
  useEffect(() => stop, [tuneId, mode, error, gen, village, seed, stop]);

  const play = (which: 'orig' | 'now') => {
    if (playing) {
      const same = playing === which;
      stop();
      if (same) return;
    }
    const notes = which === 'orig' ? tune.notes : version;
    const r = startRun(0.1);
    run.current = r;
    const wave = harmonicWave(r.ctx, 8, 1.5);
    const eighth = 30 / (tune.bpm ?? 120);
    const lead = (r.t0 - r.ctx.currentTime) * 1000;
    let u = 0;
    notes.forEach(([m, d], i) => {
      const t = r.t0 + u * eighth;
      if (m) note(r, { f: midiToHz(m), t, dur: d * eighth * 0.85, gain: 0.2, attack: 0.01, release: 0.12, wave });
      if (which === 'now') timers.current.push(window.setTimeout(() => setNow(i), lead + u * eighth * 1000));
      u += d;
    });
    timers.current.push(window.setTimeout(() => stop(), lead + (u * eighth + 0.3) * 1000));
    setPlaying(which);
  };

  const s0 = shape(tune.notes);
  const s1 = shape(version);
  const others = chains.filter((_, v) => v !== village).map((c) => similarity(version, c[gen]));
  const between = others.reduce((a, b) => a + b, 0) / others.length;
  const pct = (v: number) => `${Math.round(100 * v)}%`;

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Pass it on'}
      caption={
        <>
          A toy model of oral transmission. Four villages start from the same tune; in each, every generation of singers
          learns it from the one before and makes a few memory errors. The errors lean the way serial-reproduction
          experiments find: an unexpected note slips more often than an expected one, a slip lands near the old note and on
          what the style predicts (the expectation chapter's predictor, trained on other tunes), dotted rhythms even out,
          and the start and end are remembered best. <strong>Top:</strong> the chosen version (solid) over the original
          (faint). <strong>Bottom:</strong> how much of the original survives, note for note, in each village; click to
          choose a generation.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing === 'now'} onClick={() => play('now')} label={playing === 'now' ? 'Stop' : `Play village ${VILLAGES[village]}, gen. ${gen}`} />
        <button type="button" className={'w-chip' + (playing === 'orig' ? ' is-on' : '')} onClick={() => play('orig')}>
          {playing === 'orig' ? 'Stop' : 'Play the original'}
        </button>
      </div>
      <div className="w-controls">
        <Segmented label="Tune" value={tuneId} options={SEED_TUNES.map((t) => ({ value: t.id, label: t.name }))} onChange={setTuneId} />
      </div>
      <div className="w-controls">
        <Segmented
          label="Learn from"
          value={mode}
          options={[
            { value: 'oral', label: 'the previous singer' },
            { value: 'written', label: 'a written copy' },
          ]}
          onChange={setMode}
        />
      </div>
      <div className="w-controls">
        <Slider label="Memory errors" value={error} min={0.01} max={0.15} step={0.01} onChange={setError} display={`${Math.round(error * 100)}% of notes`} />
      </div>
      <div className="w-controls">
        <Slider label="Generation" value={gen} min={0} max={MAXGEN} step={1} onChange={setGen} display={gen === 0 ? 'the original' : `singer ${gen}`} />
      </div>
      <div className="w-controls">
        <Segmented label="Village" value={village} options={VILLAGES.map((v, i) => ({ value: i, label: v }))} onChange={setVillage} />
        <button type="button" className="w-chip" onClick={() => setSeed((s) => s + 1)}>
          New villages
        </button>
      </div>

      <Roll original={tune.notes} notes={version} now={now} showOriginal={gen > 0} />
      <Survival curves={curves} village={village} gen={gen} onGen={setGen} />

      <div className="w-readouts">
        <Readout label="Same notes as the original">{pct(curves[village][gen])}</Readout>
        <Readout label="Same contour">{pct(contourSimilarity(tune.notes, version))}</Readout>
        <Readout label="Like the other villages">{gen === 0 ? '100%' : pct(between)}</Readout>
        <Readout label="Out-of-scale notes">
          {s0.outOfScale} → {s1.outOfScale}
        </Readout>
        <Readout label="Average interval">
          {s0.meanInterval.toFixed(1)} → {s1.meanInterval.toFixed(1)} semitones
        </Readout>
        <Readout label="Dotted figures">
          {s0.uneven} → {s1.uneven}
        </Readout>
      </div>
    </Widget>
  );
}

function Roll({ original, notes, now, showOriginal }: { original: Note[]; notes: Note[]; now: number | null; showOriginal: boolean }) {
  const W = 680;
  const H = 170;
  const len = (n: Note[]) => n.reduce((s, [, d]) => s + d, 0);
  const total = Math.max(len(original), len(notes));
  const all = [...original, ...notes].map(([m]) => m).filter((m) => m > 0);
  const lo = Math.min(...all) - 2;
  const hi = Math.max(...all) + 2;
  const x = scale(0, total, 36, W - 10);
  const y = scale(lo, hi, H - 14, 10);
  const place = (n: Note[]) => {
    let u = 0;
    return n.map(([m, d], i) => {
      const r = { m, i, x0: x(u), x1: x(u + d) };
      u += d;
      return r;
    });
  };
  const orig = place(original).filter((n) => n.m > 0);
  const cur = place(notes).filter((n) => n.m > 0);
  const contour = cur.map((n, k) => `${k ? 'L' : 'M'}${r2((n.x0 + n.x1) / 2)},${y(n.m)}`).join(' ');
  const cs: number[] = [];
  for (let m = Math.ceil(lo / 12) * 12; m <= hi; m += 12) cs.push(m);
  const bars: number[] = [];
  for (let u = 8; u < total; u += 8) bars.push(u);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Piano roll of the current version over the original">
      {bars.map((u) => (
        <line key={'b' + u} x1={x(u)} x2={x(u)} y1={6} y2={H - 8} className="stroke-grid" />
      ))}
      {cs.map((m) => (
        <g key={m}>
          <line x1={36} x2={W - 10} y1={y(m)} y2={y(m)} className="stroke-grid" />
          <text x={30} y={y(m) + 4} textAnchor="end" className="w-tick">
            {midiName(m)}
          </text>
        </g>
      ))}
      {showOriginal &&
        orig.map((n) => <rect key={'o' + n.i} x={n.x0} y={r2(y(n.m) - 3)} width={r2(Math.max(2, n.x1 - n.x0 - 2))} height={6} rx={2} className="note-ghost" />)}
      <path d={contour} className="contour-line" />
      {cur.map((n) => (
        <rect
          key={n.i}
          x={n.x0}
          y={r2(y(n.m) - 4)}
          width={r2(Math.max(2, n.x1 - n.x0 - 2))}
          height={8}
          rx={2}
          className={'note-bar' + (now === n.i ? ' is-now' : '')}
        />
      ))}
    </svg>
  );
}

function Survival({ curves, village, gen, onGen }: { curves: number[][]; village: number; gen: number; onGen: (g: number) => void }) {
  const W = 680;
  const H = 170;
  const X0 = 44;
  const X1 = W - 12;
  const Y0 = 12;
  const Y1 = H - 30;
  const x = scale(0, MAXGEN, X0, X1);
  const y = scale(0, 1, Y1, Y0);
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const g = Math.round(((vx - X0) / (X1 - X0)) * MAXGEN);
    onGen(Math.max(0, Math.min(MAXGEN, g)));
  };
  const order = curves.map((_, v) => v).filter((v) => v !== village).concat(village);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-plot is-clickable"
      role="img"
      aria-label="Share of the original tune surviving in each village, by generation"
      onPointerDown={pick}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <line x1={X0} x2={X1} y1={y(v)} y2={y(v)} className="stroke-grid" />
          <text x={X0 - 6} y={y(v) + 4} textAnchor="end" className="w-tick">
            {Math.round(v * 100)}%
          </text>
        </g>
      ))}
      {[0, 10, 20, 30, 40].map((g) => (
        <text key={g} x={x(g)} y={Y1 + 14} textAnchor="middle" className="w-tick">
          {g}
        </text>
      ))}
      <text x={X1} y={H - 4} textAnchor="end" className="w-tick">
        generation (singers since the original)
      </text>
      <line x1={x(gen)} x2={x(gen)} y1={Y0} y2={Y1} className="tx-marker" />
      {order.map((v) => (
        <path
          key={v}
          d={curves[v].map((s, g) => `${g ? 'L' : 'M'}${x(g)},${y(s)}`).join(' ')}
          className={`tx-line tx-v${v}` + (v === village ? ' is-on' : '')}
        />
      ))}
      <circle cx={x(gen)} cy={y(curves[village][gen])} r={4.5} className={`tx-dot tx-v${village}`} />
      {VILLAGES.map((name, v) => (
        <text key={name} x={X0 + 8 + v * 22} y={Y1 - 6} className={`tx-key tx-v${v}`}>
          {name}
        </text>
      ))}
    </svg>
  );
}
