// Instrumental synthesis, after Grisey's *Partiels* (1975): a model
// spectrum (a generic brass-like E2) whose partials are handed to separate
// players. The reader controls the four things that decide whether the
// result is heard as one timbre or as a chord of separate notes:
//   - when the partials enter (spread and order of entries),
//   - how exactly they are tuned (exact, quarter tones, semitones),
//   - whether the series is harmonic or bent (stretched / compressed),
//   - who plays them (sine waves, or "instruments" with their own harmonics)
//     and how loosely (onset jitter, slight detuning, independent vibrato).
// The picture is a score of the spectrum: time across, log frequency up, one
// bar per partial, drawn from the same numbers that drive the sound.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loop, startRun, type Run } from '../../lib/sequence';
import {
  E2,
  N_PARTIALS,
  cents,
  orchestrate,
  partialHz,
  quarterName,
  rng,
  type Family,
  type Grid,
  type Order,
} from '../../lib/spectral';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Voices = 'sine' | 'inst';
type Settings = {
  spread: number;
  order: Order;
  grid: Grid;
  stretch: number;
  voices: Voices;
  loose: number;
  model: boolean;
  active: boolean[];
};

const ALL = Array.from({ length: N_PARTIALS }, () => true);
const UPPER = Array.from({ length: N_PARTIALS }, (_, i) => i >= 2 && i <= 11);

export const SPECTRAL_PRESETS: { id: string; label: string; s: Settings }[] = [
  { id: 'fused', label: 'One tone', s: { spread: 0, order: 'up', grid: 'exact', stretch: 0, voices: 'sine', loose: 0, model: false, active: ALL } },
  { id: 'unfold', label: 'Unfolding', s: { spread: 6, order: 'up', grid: 'exact', stretch: 0, voices: 'sine', loose: 0, model: false, active: ALL } },
  { id: 'partiels', label: 'Partiels-style', s: { spread: 4, order: 'up', grid: 'quarter', stretch: 0, voices: 'inst', loose: 0.3, model: true, active: ALL } },
  { id: 'chord', label: 'A chord', s: { spread: 0, order: 'up', grid: 'semi', stretch: 0, voices: 'inst', loose: 0.8, model: false, active: UPPER } },
  { id: 'bell', label: 'Bent spectrum', s: { spread: 0, order: 'up', grid: 'exact', stretch: 0.8, voices: 'sine', loose: 0, model: false, active: ALL } },
];

const HOLD = 2.2;
const RELEASE = 0.6;
const GAP = 0.9;
const MODEL_LEN = 1.4;
const FAMILY_LABEL: Record<Family, string> = { low: 'low strings / brass', mid: 'clarinets / horns', high: 'flutes / violins' };

// One small cache of instrument waveforms per audio context.
const waves = new WeakMap<AudioContext, Record<Family, PeriodicWave>>();
function instrumentWaves(ctx: AudioContext): Record<Family, PeriodicWave> {
  let w = waves.get(ctx);
  if (w) return w;
  const make = (amps: number[]) => {
    const real = new Float32Array(amps.length + 1);
    const imag = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => (imag[i + 1] = a));
    return ctx.createPeriodicWave(real, imag);
  };
  w = {
    low: make([1, 0.6, 0.42, 0.3, 0.22, 0.16, 0.12, 0.09]), // bowed / brassy: all harmonics
    mid: make([1, 0.08, 0.38, 0.05, 0.2, 0.03, 0.1]), // reedy: odd harmonics strongest
    high: make([1, 0.25, 0.08, 0.03]), // flute-like: nearly pure
  };
  waves.set(ctx, w);
  return w;
}

export default function SpectralLab(props: { preset?: string; presets?: string[]; title?: string }) {
  const offered = props.presets ? SPECTRAL_PRESETS.filter((p) => props.presets!.includes(p.id)) : SPECTRAL_PRESETS;
  const initial = SPECTRAL_PRESETS.find((p) => p.id === props.preset) ?? offered[0] ?? SPECTRAL_PRESETS[0];
  const [s, setS] = useState<Settings>(initial.s);
  const [presetId, setPresetId] = useState(initial.id);
  const [playing, setPlaying] = useState(false);
  const live = useRef(s);
  live.current = s;
  const run = useRef<Run | null>(null);
  const cancel = useRef<(() => void) | null>(null);

  const set = (q: Partial<Settings>) => {
    setPresetId('');
    setS((o) => ({ ...o, ...q }));
  };

  const stop = useCallback(() => {
    run.current?.stop(0.1);
    run.current = null;
    cancel.current?.();
    cancel.current = null;
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [stop]);

  const parts = useMemo(
    () => orchestrate({ f0: E2, active: s.active, stretch: s.stretch, grid: s.grid, spread: s.spread, order: s.order }),
    [s.active, s.stretch, s.grid, s.spread, s.order],
  );

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.12);
    run.current = r;
    const { ctx } = r;
    let cycle = 0;
    cancel.current = loop(r, (t) => {
      const p = live.current;
      const ps = orchestrate({ f0: E2, active: p.active, stretch: p.stretch, grid: p.grid, spread: p.spread, order: p.order });
      if (!ps.length) return 0.5;
      const total = ps.reduce((sum, q) => sum + q.a, 0) || 1;
      const rand = rng(1000 + cycle++);
      const w = p.voices === 'inst' ? instrumentWaves(ctx) : null;
      // the model sound first: all partials as sines, exactly together
      let t0 = t;
      if (p.model) {
        for (const q of ps) {
          const osc = ctx.createOscillator();
          osc.frequency.value = q.model;
          const g = ctx.createGain();
          const a = (q.a / total) * 0.5;
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(a, t + 0.015);
          g.gain.setTargetAtTime(a * 0.35, t + 0.05, 0.35);
          g.gain.setTargetAtTime(0, t + MODEL_LEN - 0.3, 0.12);
          osc.connect(g).connect(r.bus);
          osc.start(t);
          osc.stop(t + MODEL_LEN + 0.4);
          osc.onended = () => g.disconnect();
        }
        t0 = t + MODEL_LEN - 0.5; // the ensemble takes over as the model fades
      }
      const jitterMax = p.loose * 0.08;
      const end = t0 + p.spread + jitterMax + HOLD;
      for (const q of ps) {
        const on = t0 + q.entry + rand() * jitterMax;
        const detune = (rand() * 2 - 1) * p.loose * 8;
        const osc = ctx.createOscillator();
        if (w) osc.setPeriodicWave(w[q.family]);
        osc.frequency.value = q.f;
        osc.detune.value = detune;
        const g = ctx.createGain();
        const a = (q.a / total) * 0.5;
        const atk = w ? 0.07 : 0.03;
        g.gain.setValueAtTime(0, on);
        g.gain.linearRampToValueAtTime(a, on + atk);
        g.gain.setValueAtTime(a, end);
        g.gain.linearRampToValueAtTime(0, end + RELEASE);
        if (w && p.loose > 0) {
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 4.5 + rand() * 1.6;
          const depth = ctx.createGain();
          depth.gain.value = p.loose * 18; // cents
          lfo.connect(depth).connect(osc.detune);
          lfo.start(on);
          lfo.stop(end + RELEASE + 0.1);
        }
        osc.connect(g).connect(r.bus);
        osc.start(on);
        osc.stop(end + RELEASE + 0.1);
        osc.onended = () => g.disconnect();
      }
      return end + RELEASE + GAP - t;
    });
    setPlaying(true);
  };

  // ---- readouts ----
  const worst = parts.reduce((m, q) => (Math.abs(q.devHarm) > Math.abs(m.devHarm) ? q : m), parts[0] ?? { n: 0, devHarm: 0 } as any);
  const roundErr = parts.reduce((m, q) => Math.max(m, Math.abs(cents(q.f, q.model))), 0);

  // ---- drawing: a score of the spectrum ----
  const W = 680;
  const H = 300;
  const X0 = 34;
  const X1 = W - 92;
  const Y0 = H - 30;
  const Y1 = 14;
  const preT = s.model ? 1.0 : 0;
  const tMax = Math.max(4, s.spread + s.loose * 0.08 + HOLD + RELEASE);
  const tx = (t: number) => r2(X0 + ((t + preT) / (tMax + preT)) * (X1 - X0));
  const fMin = E2 * 0.85;
  const fMax = partialHz(N_PARTIALS, E2, 1) * 1.08;
  const fy = (f: number) => r2(Y0 - (Math.log(f / fMin) / Math.log(fMax / fMin)) * (Y0 - Y1));
  const showDev = s.grid !== 'exact' || s.stretch !== 0;

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'Orchestrate a spectrum'}
      caption={
        <>
          A score of one sound. Each bar is one partial of a brass-like low E (E2, 82 Hz; a generic brass profile, not
          Grisey&apos;s analysis), drawn at the pitch it is played and starting when it enters; thicker bars are louder.
          Dashed lines mark the true harmonics, so you can see how far rounding or bending moves each partial. Colors show
          which kind of instrument plays it when <em>Instruments</em> is chosen. With everything together, in tune and
          steady, you hear one tone; stagger the entries, round to a tempered grid, and loosen the players, and it turns
          into a chord.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Segmented
          label="Start from"
          value={presetId}
          options={offered.map((p) => ({ value: p.id, label: p.label }))}
          onChange={(id) => {
            const p = SPECTRAL_PRESETS.find((q) => q.id === id)!;
            setPresetId(id);
            setS(p.s);
          }}
        />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Score of the partials: time across, pitch up">
        {s.model && (
          <>
            <rect x={tx(-1)} y={Y1} width={r2(tx(0) - tx(-1))} height={Y0 - Y1} className="sp-model" />
            <text x={tx(-1) + 4} y={Y1 + 12} className="w-tick">
              model
            </text>
          </>
        )}
        {parts.map((q) => (
          <line key={'h' + q.n} x1={X0} x2={X1} y1={fy(q.n * E2)} y2={fy(q.n * E2)} className="stroke-grid dashed" />
        ))}
        {parts.map((q) => {
          const y = fy(q.f);
          const th = r2(2 + q.a * 7);
          return (
            <g key={q.n}>
              <rect
                x={tx(q.entry)}
                y={r2(y - th / 2)}
                width={r2(Math.max(2, tx(tMax - RELEASE) - tx(q.entry)))}
                height={th}
                rx={2}
                className={s.voices === 'inst' ? 'sp-bar is-' + q.family : 'sp-bar'}
              />
              <text x={X0 - 6} y={y + 4} textAnchor="end" className="w-tick">
                {q.n}
              </text>
              <text x={X1 + 6} y={y + 4} className="w-tick">
                {quarterName(q.f)}
                {showDev ? ` ${q.devHarm >= 0 ? '+' : '−'}${Math.abs(Math.round(q.devHarm))}` : ''}
              </text>
            </g>
          );
        })}
        <line x1={tx(0)} x2={tx(0)} y1={Y1} y2={Y0} className="stroke-grid" />
        <text x={X0} y={H - 10} className="w-tick">
          time → ({r2(tMax)} s shown){'   '}left: partial number · right: note played{showDev ? ', cents from the true harmonic' : ''}
        </text>
      </svg>
      {s.voices === 'inst' && (
        <p className="w-note sp-legend">
          <span className="sp-key is-low">■</span> {FAMILY_LABEL.low} <span className="sp-key is-mid">■</span> {FAMILY_LABEL.mid}{' '}
          <span className="sp-key is-high">■</span> {FAMILY_LABEL.high}
        </p>
      )}
      <div className="w-controls">
        <Segmented
          label="Played by"
          value={s.voices}
          options={[
            { value: 'sine', label: 'Sine waves' },
            { value: 'inst', label: 'Instruments' },
          ]}
          onChange={(v) => set({ voices: v })}
        />
        <Segmented
          label="Tuning"
          value={s.grid}
          options={[
            { value: 'exact', label: 'Exact' },
            { value: 'quarter', label: 'Quarter tones' },
            { value: 'semi', label: 'Semitones' },
          ]}
          onChange={(v) => set({ grid: v })}
        />
        <Segmented
          label="Entries"
          value={s.order}
          options={[
            { value: 'up', label: 'Low to high' },
            { value: 'down', label: 'High to low' },
            { value: 'scatter', label: 'Scattered' },
          ]}
          onChange={(v) => set({ order: v })}
        />
        <label className="w-seg">
          <input type="checkbox" checked={s.model} onChange={(e) => set({ model: e.target.checked })} /> Hear the model first
        </label>
      </div>
      <div className="w-controls">
        <Slider label="Spread entries over" min={0} max={8} step={0.25} value={s.spread} onChange={(v) => set({ spread: v })} display={`${s.spread} s`} />
        <Slider
          label="Bend the series"
          min={-1}
          max={1}
          step={0.05}
          value={s.stretch}
          onChange={(v) => set({ stretch: v })}
          display={s.stretch === 0 ? 'harmonic' : s.stretch > 0 ? `stretched ${s.stretch}` : `compressed ${-s.stretch}`}
        />
        <Slider
          label="Looseness"
          min={0}
          max={1}
          step={0.05}
          value={s.loose}
          onChange={(v) => set({ loose: v })}
          display={s.loose === 0 ? 'exact' : `±${Math.round(s.loose * 80)} ms, vib ${s.voices === 'inst' ? Math.round(s.loose * 18) : 0}¢`}
        />
      </div>
      <div className="w-chips" role="group" aria-label="Partials">
        <span className="w-label">Partials</span>
        {s.active.map((on, i) => (
          <button
            type="button"
            key={i}
            className={'w-chip' + (on ? ' is-on' : '')}
            aria-pressed={on}
            onClick={() => set({ active: s.active.map((v, k) => (k === i ? !v : v)) })}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <div className="w-readouts">
        <Readout label="Partials playing">{parts.length}</Readout>
        <Readout label="Furthest from the harmonic series">
          {parts.length ? `${Math.round(Math.abs(worst.devHarm))}¢ (partial ${worst.n})` : '—'}
        </Readout>
        <Readout label="Largest rounding error">{s.grid === 'exact' ? 'none' : `${Math.round(roundErr)}¢`}</Readout>
        <Readout label="Entries spread over">{s.spread ? `${s.spread} s` : 'all together'}</Readout>
      </div>
    </Widget>
  );
}
