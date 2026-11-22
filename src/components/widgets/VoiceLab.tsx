// The voice as a source and a filter (Fant 1960). A glottal pulse train (or,
// for a whisper, breath noise) runs through five vocal-tract resonances in
// series. Three views:
//   vowels:   drag a point on the F1/F2 vowel chart and the vowel changes
//             while the pitch stays put; change the pitch and it doesn't.
//   singer:   a voice against a stand-in orchestra, with and without the
//             singer's formant (F3–F5 clustered near 2.8 kHz).
//   overtone: overtone singing: one formant narrowed and parked on a single
//             harmonic of a drone, so the harmonic is heard as a melody.
// The spectrum plot is computed from the same model that makes the sound
// (src/lib/voice.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loop, noiseSource, startRun, type Run } from '../../lib/sequence';
import { midiName } from '../../lib/tuning';
import {
  ORCH_RATIOS,
  OVERTONE_TUNE,
  PHONATION,
  VOWELS,
  bandEnergy,
  biquadQ,
  dB,
  formantsFor,
  nearestVowel,
  noiseRms,
  orchestraNoteAmps,
  orchestraPartials,
  outputAmps,
  overtoneFormants,
  rmsOf,
  sourceAmps,
  tract,
  type Formants,
  type Phonation,
} from '../../lib/voice';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, scale, useAudioOwner } from './ui';

type Mode = 'vowels' | 'singer' | 'overtone';
const MODE_LABEL: Record<Mode, string> = { vowels: 'Vowels', singer: "Singer's formant", overtone: 'Overtone singing' };

const VOICES = [
  { id: 'man', label: 'Man', f0: 110, size: 1 },
  { id: 'woman', label: 'Woman', f0: 220, size: 1.15 },
  { id: 'child', label: 'Child', f0: 300, size: 1.3 },
  { id: 'sop', label: 'Soprano, high', f0: 880, size: 1.15 },
] as const;

const SINGER_F0 = 262; // a tenor's C4
const SINGER_VOWEL = { f1: 730, f2: 1090 }; // "ah"
const DRONE = 130.8; // C3
const N_WAVE = 80; // harmonics in the oscillator's wave (the browser band-limits it)
const V_TARGET = 0.1;
const MAX_BOOST = 2; // +6 dB: cap on the loudness gained from formant tuning
const SINGER_TARGET = 0.06; // quieter voice in the orchestra view (the orchestra is twice as loud)

const noteOf = (f: number) => midiName(Math.round(69 + 12 * Math.log2(f / 440)));

function wave(ctx: AudioContext, amps: number[]): PeriodicWave {
  const real = new Float32Array(amps.length + 1);
  const imag = new Float32Array(amps.length + 1);
  amps.forEach((a, i) => (imag[i + 1] = a));
  return ctx.createPeriodicWave(real, imag, { disableNormalization: true });
}

type Graph = {
  osc: OscillatorNode;
  srcGain: GainNode;
  noiseGain: GainNode;
  filters: BiquadFilterNode[];
  vGain: GainNode;
  lfo: OscillatorNode;
  depth: GainNode;
  oGain: GainNode;
  orch: OscillatorNode[];
  phonation: Phonation;
};

export default function VoiceLab(props: { initialMode?: Mode; modes?: Mode[]; title?: string }) {
  const modes = props.modes ?? (['vowels', 'singer', 'overtone'] as Mode[]);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const [f1, setF1] = useState(730);
  const [f2, setF2] = useState(1090);
  const [voice, setVoice] = useState<string>('man');
  const [f0, setF0] = useState(110);
  const [size, setSize] = useState(1);
  const [phon, setPhon] = useState<Phonation>('modal');
  const [vib, setVib] = useState(false);
  const [vibRate, setVibRate] = useState(5.5);
  const [vibExt, setVibExt] = useState(50);
  const [tuneF1, setTuneF1] = useState(false);
  const [sf, setSf] = useState(false);
  const [orchOn, setOrchOn] = useState(true);
  const [ot, setOt] = useState(DRONE * 8);
  const [otAuto, setOtAuto] = useState(false);
  const [playing, setPlaying] = useState(false);

  const run = useRef<Run | null>(null);
  const graph = useRef<Graph | null>(null);
  const cancelLoop = useRef<(() => void) | null>(null);

  // ---- the model for the current settings ----
  const m = useMemo(() => {
    if (mode === 'overtone') {
      const fm = overtoneFormants(ot);
      const amps = outputAmps(DRONE, 'pressed', fm);
      const gain = V_TARGET / rmsOf(amps);
      return { f0: DRONE, ph: 'pressed' as Phonation, fm, amps, gain, noise: 0, vibOn: false, orch: false };
    }
    const isSinger = mode === 'singer';
    const pf0 = isSinger ? SINGER_F0 : f0;
    const ph: Phonation = isSinger ? 'modal' : phon;
    const set = isSinger
      ? { ...SINGER_VOWEL, size: 1, f0: pf0, singersFormant: sf, tuneF1: false }
      : { f1, f2, size, f0: pf0, singersFormant: false, tuneF1 };
    const fm = formantsFor(set);
    // Loudness is normalized to the same vowel *without* formant tuning or the
    // singer's formant, so those two are heard as the gain they really give.
    const ref = formantsFor({ ...set, singersFormant: false, tuneF1: false });
    const p = PHONATION[ph];
    const voiced = p.voiced ? 1 : 0;
    const refRms = Math.hypot(voiced * rmsOf(outputAmps(pf0, ph, ref)), p.noise * noiseRms(ref));
    const amps = outputAmps(pf0, ph, fm).map((a) => a * voiced);
    const rms = Math.hypot(rmsOf(amps), p.noise * noiseRms(fm));
    const vt = isSinger ? SINGER_TARGET : V_TARGET;
    const gain = Math.min(vt / refRms, (MAX_BOOST * vt) / rms);
    return { f0: pf0, ph, fm, amps, gain, noise: p.noise, vibOn: isSinger ? true : vib, orch: isSinger && orchOn };
  }, [mode, f0, f1, f2, size, phon, vib, tuneF1, sf, orchOn, ot]);

  // orchestra level: twice the voice's RMS (before any singer's-formant gain)
  const orch = useMemo(() => {
    const parts = orchestraPartials(SINGER_F0);
    const g = (2 * SINGER_TARGET) / rmsOf(parts.map((p) => p.a));
    return { parts, g };
  }, []);

  const stop = useCallback(() => {
    cancelLoop.current?.();
    cancelLoop.current = null;
    run.current?.stop(0.08);
    run.current = null;
    graph.current = null;
    setPlaying(false);
    setOtAuto(false);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [stop]);
  useEffect(() => stop(), [mode, stop]);

  const setFormants = (fm: Formants, at: number, tc = 0.04) => {
    const g = graph.current;
    if (!g) return;
    g.filters.forEach((f, i) => {
      f.frequency.setTargetAtTime(fm.f[i], at, tc);
      f.Q.setTargetAtTime(biquadQ(fm.f[i], fm.b[i]), at, tc);
    });
  };

  // push model changes into the running graph
  useEffect(() => {
    const g = graph.current;
    const r = run.current;
    if (!g || !r) return;
    const now = r.ctx.currentTime;
    g.osc.frequency.setTargetAtTime(m.f0, now, 0.03);
    if (g.phonation !== m.ph) {
      g.osc.setPeriodicWave(wave(r.ctx, srcWave(m.ph)));
      g.phonation = m.ph;
    }
    g.srcGain.gain.setTargetAtTime(PHONATION[m.ph].voiced ? 1 : 0, now, 0.03);
    g.noiseGain.gain.setTargetAtTime(m.noise, now, 0.03);
    if (!otAuto) setFormants(m.fm, now);
    g.vGain.gain.setTargetAtTime(m.gain, now, 0.05);
    g.lfo.frequency.setTargetAtTime(mode === 'singer' ? 5.8 : vibRate, now, 0.03);
    const ext = mode === 'singer' ? 60 : vibExt;
    g.depth.gain.setTargetAtTime(m.vibOn ? m.f0 * (Math.pow(2, ext / 1200) - 1) : 0, now, 0.05);
    g.oGain.gain.setTargetAtTime(m.orch ? orch.g : 0, now, 0.08);
  }, [m, vibRate, vibExt, mode, orch.g, otAuto]);

  const srcWave = (ph: Phonation) => {
    const p = PHONATION[ph];
    return Array.from({ length: N_WAVE }, (_, i) => (i === 0 ? p.h1 : 1) * Math.pow(i + 1, -p.tilt));
  };

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.05);
    run.current = r;
    const { ctx } = r;
    const t = r.t0;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave(ctx, srcWave(m.ph)));
    osc.frequency.value = m.f0;
    const srcGain = ctx.createGain();
    srcGain.gain.value = PHONATION[m.ph].voiced ? 1 : 0;
    const noise = noiseSource(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 400;
    hp.Q.value = 0.707;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = m.noise;
    const filters = m.fm.f.map((F, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = F;
      f.Q.value = biquadQ(F, m.fm.b[i]);
      return f;
    });
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0, ctx.currentTime);
    vGain.gain.linearRampToValueAtTime(m.gain, t + 0.08);
    osc.connect(srcGain).connect(filters[0]);
    noise.connect(hp).connect(noiseGain).connect(filters[0]);
    for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
    filters[filters.length - 1].connect(vGain).connect(r.bus);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = mode === 'singer' ? 5.8 : vibRate;
    const depth = ctx.createGain();
    const ext = mode === 'singer' ? 60 : vibExt;
    depth.gain.value = m.vibOn ? m.f0 * (Math.pow(2, ext / 1200) - 1) : 0;
    lfo.connect(depth).connect(osc.frequency);
    // the orchestra: two slightly detuned copies of each chord note
    const oGain = ctx.createGain();
    oGain.gain.value = m.orch ? orch.g : 0;
    oGain.connect(r.bus);
    const orchOsc: OscillatorNode[] = [];
    if (mode === 'singer') {
      for (const ratio of ORCH_RATIOS) {
        const fr = SINGER_F0 * ratio;
        const w = wave(ctx, orchestraNoteAmps(fr).map((a) => a / Math.SQRT2));
        for (const cents of [-5, 5]) {
          const o = ctx.createOscillator();
          o.setPeriodicWave(w);
          o.frequency.value = fr;
          o.detune.value = cents;
          o.connect(oGain);
          o.start(t);
          orchOsc.push(o);
        }
      }
    }
    [osc, noise, lfo].forEach((n) => n.start(t));
    graph.current = { osc, srcGain, noiseGain, filters, vGain, lfo, depth, oGain, orch: orchOsc, phonation: m.ph };
    setPlaying(true);
  };

  // overtone tune: move the narrow formant from harmonic to harmonic
  const toggleTune = () => {
    if (otAuto) {
      cancelLoop.current?.();
      cancelLoop.current = null;
      setOtAuto(false);
      return;
    }
    if (!playing) play();
    const r = run.current;
    if (!r) return;
    setOtAuto(true);
    cancelLoop.current = loop(r, (t, i) => {
      const k = OVERTONE_TUNE[i % OVERTONE_TUNE.length];
      const target = DRONE * k;
      setFormants(overtoneFormants(target), t, 0.025);
      const delay = Math.max(0, (t - r.ctx.currentTime) * 1000);
      window.setTimeout(() => setOt(target), delay);
      return 0.55;
    });
  };

  // ---- readouts ----
  const near = nearestVowel(f1, f2);
  const spacingWide = mode === 'vowels' && f0 > 350;
  // the acoustic gain from formant tuning (uncapped), and what the lab plays (capped)
  const tunedGain = tuneF1 && mode === 'vowels' ? dB(rmsOf(m.amps) / rmsOf(outputAmps(m.f0, m.ph, formantsFor({ f1, f2, size, f0, tuneF1: false })))) : 0;
  const playedGain = tuneF1 && mode === 'vowels' ? dB((m.gain * rmsOf(m.amps)) / V_TARGET) : 0;
  const voiceParts = m.amps.map((a, i) => ({ f: m.f0 * (i + 1), a: a * m.gain }));
  const orchParts = orch.parts.map((p) => ({ f: p.f, a: p.a * orch.g }));
  const band = (lo: number, hi: number) =>
    dB(Math.sqrt(bandEnergy(voiceParts, lo, hi))) - dB(Math.sqrt(bandEnergy(orchParts, lo, hi)));
  const otK = Math.round(ot / DRONE);

  // ---- spectrum plot ----
  const W = 680;
  const H = 222;
  const FMAX = mode === 'overtone' ? 3000 : 4500;
  const fx = scale(0, FMAX, 36, W - 12);
  const DB_RANGE = 60;
  const yTop = 28;
  const yBot = H - 34;
  const dy = (v: number) => r2(yTop + (Math.min(0, Math.max(-DB_RANGE, v)) / -DB_RANGE) * (yBot - yTop));
  const showOrch = mode === 'singer' && orchOn;
  const ampMax = Math.max(...voiceParts.map((p) => p.a), ...(showOrch ? orchParts.map((p) => p.a) : [0]), 1e-9);
  const curve: string[] = [];
  let cMax = 0;
  const cv: number[] = [];
  for (let k = 0; k <= 300; k++) {
    const f = (k / 300) * FMAX;
    const v = tract(Math.max(f, 1), m.fm);
    cv.push(v);
    cMax = Math.max(cMax, v);
  }
  cv.forEach((v, k) => curve.push(`${k ? 'L' : 'M'}${fx((k / 300) * FMAX)},${dy(dB(v / cMax))}`));
  const src = sourceAmps(m.f0, m.ph);
  const srcMax = Math.max(...src);

  // ---- vowel chart ----
  const CW = 680;
  const CH = 250;
  const cx = scale(2600, 700, 50, CW - 20); // F2: front vowels on the left
  const cy = scale(200, 900, 20, CH - 34); // F1: close vowels at the top
  const chartRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const fromPointer = (e: React.PointerEvent) => {
    const svg = chartRef.current;
    if (!svg) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const nf2 = 2600 + ((p.x - 50) / (CW - 70)) * (700 - 2600);
    const nf1 = 200 + ((p.y - 20) / (CH - 54)) * 700;
    setF2(Math.round(Math.min(2600, Math.max(700, nf2))));
    setF1(Math.round(Math.min(900, Math.max(200, nf1))));
  };

  const caption: Record<Mode, React.ReactNode> = {
    vowels: (
      <>
        Top: the vowel chart, after Peterson &amp; Barney's measurements of men's voices. Across is the second formant
        (F2, mostly the tongue's front-to-back position), down is the first (F1, mostly how open the jaw is). Drag the
        dot. Bottom: the sound's spectrum. Gray dots are the source (the vocal folds' buzz), the line is the vocal
        tract's filter, and the bars are what comes out: the source's harmonics, raised wherever the filter peaks.
        The formants are scaled up for shorter vocal tracts.
      </>
    ),
    singer: (
      <>
        A tenor singing "ah" on C4 against a stand-in orchestra: a sustained chord whose energy, like a real
        orchestra's, is concentrated below about 1 kHz (thin orange lines). The singer's formant pulls the third,
        fourth, and fifth formants together into one strong peak near 2.8 kHz, where the orchestra is weak. The
        readouts compare voice and orchestra in two frequency bands.
      </>
    ),
    overtone: (
      <>
        A pressed drone on C3 (130.8 Hz) with one very narrow formant. Wherever that formant sits, it lifts a single
        harmonic far above its neighbors, and that harmonic is heard as a second, whistling pitch: a melody made only
        of harmonics 6 to 12 of the drone. This is the principle of Tuvan and Mongolian overtone singing.
      </>
    ),
  };

  return (
    <Widget kicker="Lab" title={props.title ?? 'A voice from a buzz and a filter'} caption={caption[mode]}>
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented label="View" value={mode} options={modes.map((v) => ({ value: v, label: MODE_LABEL[v] }))} onChange={setMode} />
        </div>
      )}
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} label={playing ? 'Stop' : 'Sing'} />
        {mode === 'vowels' && (
          <Segmented
            label="Voice"
            value={voice}
            options={VOICES.map((v) => ({ value: v.id, label: v.label }))}
            onChange={(id) => {
              const v = VOICES.find((x) => x.id === id)!;
              setVoice(id);
              setF0(v.f0);
              setSize(v.size);
            }}
          />
        )}
        {mode === 'singer' && (
          <div className="w-chips">
            <button type="button" className={'w-chip' + (orchOn ? ' is-on' : '')} onClick={() => setOrchOn(!orchOn)}>
              Orchestra
            </button>
            <button type="button" className={'w-chip' + (sf ? ' is-on' : '')} onClick={() => setSf(!sf)}>
              Singer's formant
            </button>
          </div>
        )}
        {mode === 'overtone' && (
          <div className="w-chips">
            <button type="button" className={'w-chip' + (otAuto ? ' is-on' : '')} onClick={toggleTune}>
              Play a tune of harmonics
            </button>
          </div>
        )}
      </div>

      {mode === 'vowels' && (
        <svg
          ref={chartRef}
          viewBox={`0 0 ${CW} ${CH}`}
          className="w-plot is-clickable vx-chart"
          role="img"
          aria-label="Vowel chart: first formant against second formant"
          onPointerDown={(e) => {
            dragging.current = true;
            (e.target as Element).setPointerCapture?.(e.pointerId);
            fromPointer(e);
          }}
          onPointerMove={(e) => dragging.current && fromPointer(e)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        >
          {[1000, 1500, 2000, 2500].map((f) => (
            <g key={'x' + f}>
              <line x1={cx(f)} x2={cx(f)} y1={20} y2={CH - 34} className="stroke-grid" />
              <text x={cx(f)} y={CH - 20} textAnchor="middle" className="w-tick">
                {f}
              </text>
            </g>
          ))}
          {[300, 500, 700, 900].map((f) => (
            <g key={'y' + f}>
              <line x1={50} x2={CW - 20} y1={cy(f)} y2={cy(f)} className="stroke-grid" />
              <text x={44} y={cy(f) + 4} textAnchor="end" className="w-tick">
                {f}
              </text>
            </g>
          ))}
          <text x={CW - 20} y={CH - 4} textAnchor="end" className="w-tick">
            ← front of mouth · F2 (Hz) · back of mouth →
          </text>
          <text x={8} y={12} className="w-tick">
            F1 (Hz) ↓ more open
          </text>
          {VOWELS.map((v) => (
            <g
              key={v.id}
              className="vx-vowel"
              onPointerDown={(e) => {
                e.stopPropagation();
                setF1(v.f1);
                setF2(v.f2);
              }}
            >
              <circle cx={cx(v.f2)} cy={cy(v.f1)} r={14} className="vx-ref" />
              <text x={cx(v.f2)} y={cy(v.f1) + 5} textAnchor="middle" className="vx-ipa">
                {v.ipa}
              </text>
              <text x={cx(v.f2)} y={cy(v.f1) + 27} textAnchor="middle" className="w-tick">
                {v.word}
              </text>
            </g>
          ))}
          <circle cx={cx(f2)} cy={cy(f1)} r={9} className="vx-dot" />
        </svg>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label="Spectrum: source harmonics, vocal tract filter, and output">
        {[1000, 2000, 3000, 4000].filter((f) => f < FMAX).map((f) => (
          <g key={f}>
            <line x1={fx(f)} x2={fx(f)} y1={yTop} y2={yBot} className="stroke-grid" />
            <text x={fx(f)} y={yBot + 14} textAnchor="middle" className="w-tick">
              {f / 1000} kHz
            </text>
          </g>
        ))}
        {[-20, -40].map((v) => (
          <g key={v}>
            <line x1={36} x2={W - 12} y1={dy(v)} y2={dy(v)} className="stroke-grid" />
            <text x={32} y={dy(v) + 4} textAnchor="end" className="w-tick">
              {v}
            </text>
          </g>
        ))}
        {mode === 'singer' && <rect x={fx(2000)} y={yTop} width={fx(4000) - fx(2000)} height={yBot - yTop} className="vx-band" />}
        {showOrch &&
          orchParts.map((p, i) =>
            p.f < FMAX ? <line key={'o' + i} x1={fx(p.f)} x2={fx(p.f)} y1={yBot} y2={dy(dB(p.a / ampMax))} className="vx-orch" /> : null,
          )}
        {voiceParts.map((p, i) =>
          p.f < FMAX ? (
            <line
              key={'v' + i}
              x1={fx(p.f)}
              x2={fx(p.f)}
              y1={yBot}
              y2={dy(dB(p.a / ampMax))}
              className={'vx-harm' + (mode === 'overtone' && i + 1 === otK ? ' is-k' : '')}
            />
          ) : null,
        )}
        {PHONATION[m.ph].voiced &&
          src.map((a, i) =>
            m.f0 * (i + 1) < FMAX ? <circle key={'s' + i} cx={fx(m.f0 * (i + 1))} cy={dy(dB(a / srcMax))} r={2.2} className="vx-src" /> : null,
          )}
        <path d={curve.join(' ')} className="vx-curve" />
        {m.fm.f.slice(0, mode === 'overtone' ? 2 : 3).map((F, i, arr) => {
          if (F >= FMAX) return null;
          // stagger a label that would collide with the previous one
          const close = i > 0 && fx(F) - fx(arr[i - 1]) < 26;
          return (
            <text key={'F' + i} x={fx(F) + (close ? 12 : 0)} y={close ? 24 : 13} textAnchor="middle" className="vx-flabel">
              F{i + 1}
            </text>
          );
        })}
        <text x={36} y={H - 4} className="w-tick">
          frequency → (bars: harmonics of {Math.round(m.f0)} Hz; dB relative to the strongest)
        </text>
      </svg>

      {mode === 'vowels' && (
        <>
          <div className="w-controls">
            <Slider
              label="Pitch"
              min={Math.log(80)}
              max={Math.log(1100)}
              step={0.005}
              value={Math.log(f0)}
              onChange={(v) => setF0(Math.round(Math.exp(v)))}
              display={`${f0} Hz (${noteOf(f0)})`}
            />
            <Segmented
              label="Source"
              value={phon}
              options={(['whisper', 'breathy', 'modal', 'pressed'] as Phonation[]).map((p) => ({ value: p, label: PHONATION[p].label }))}
              onChange={setPhon}
            />
          </div>
          <div className="w-controls">
            <div className="w-chips">
              <button type="button" className={'w-chip' + (vib ? ' is-on' : '')} onClick={() => setVib(!vib)}>
                Vibrato
              </button>
              <button type="button" className={'w-chip' + (tuneF1 ? ' is-on' : '')} onClick={() => setTuneF1(!tuneF1)}>
                Tune F1 to the note
              </button>
            </div>
            {vib && (
              <>
                <Slider label="Rate" min={3} max={9} step={0.1} value={vibRate} onChange={setVibRate} display={`${vibRate.toFixed(1)} per second`} />
                <Slider label="Width" min={10} max={150} step={5} value={vibExt} onChange={setVibExt} display={`±${vibExt} cents`} />
              </>
            )}
          </div>
          <div className="w-readouts">
            <Readout label="Nearest vowel">
              {near.dist < 0.3 ? (
                <>
                  {near.vowel.ipa} as in "{near.vowel.word}"
                </>
              ) : (
                <>between vowels (nearest {near.vowel.ipa})</>
              )}
            </Readout>
            <Readout label="Formants">
              {m.fm.f
                .slice(0, 3)
                .map((v) => Math.round(v))
                .join(' · ')}{' '}
              Hz
            </Readout>
            <Readout label="Harmonics every">{Math.round(f0)} Hz</Readout>
            {tuneF1 && (
              <Readout label="Gain from tuning">
                {tunedGain > 0.05
                  ? `+${tunedGain.toFixed(0)} dB` + (playedGain < tunedGain - 0.5 ? ` (played at +${playedGain.toFixed(0)}, to spare your ears)` : '')
                  : 'none (F1 already above the note)'}
              </Readout>
            )}
          </div>
          {spacingWide && (
            <p className="vx-note">
              The harmonics are now {Math.round(f0)} Hz apart, wider than the gaps between vowels' formants. The filter's
              peaks mostly fall between harmonics, so there is little left to tell one vowel from another.
            </p>
          )}
        </>
      )}

      {mode === 'singer' && (
        <div className="w-readouts">
          <Readout label="Voice vs orchestra, below 1 kHz">{`${band(0, 1000) >= 0 ? '+' : ''}${band(0, 1000).toFixed(0)} dB`}</Readout>
          <Readout label="Voice vs orchestra, 2–4 kHz">{`${band(2000, 4000) >= 0 ? '+' : ''}${band(2000, 4000).toFixed(0)} dB`}</Readout>
          <Readout label="Formants">
            {m.fm.f.map((v) => Math.round(v)).join(' · ')} Hz
          </Readout>
        </div>
      )}

      {mode === 'overtone' && (
        <>
          <div className="w-controls">
            <Slider
              label="Narrow formant at"
              min={DRONE * 4}
              max={DRONE * 16}
              step={1}
              value={ot}
              onChange={(v) => {
                if (otAuto) toggleTune();
                setOt(v);
              }}
              display={`${Math.round(ot)} Hz`}
            />
          </div>
          <div className="w-readouts">
            <Readout label="Loudest harmonic">
              {otK} × 130.8 Hz = {Math.round(otK * DRONE)} Hz ({noteOf(otK * DRONE)})
            </Readout>
            <Readout label="Above its neighbors">
              {(() => {
                const a = m.amps[otK - 1] ?? 0;
                const nb = Math.max(m.amps[otK - 2] ?? 0, m.amps[otK] ?? 0);
                return `+${Math.max(0, dB(a / nb)).toFixed(0)} dB`;
              })()}
            </Readout>
            <Readout label="Drone">C3, 130.8 Hz</Readout>
          </div>
        </>
      )}
    </Widget>
  );
}

