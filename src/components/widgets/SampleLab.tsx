// A sampler bench: five ways of treating a recorded sound as material.
//
// - "speed": varispeed (tape: pitch and tempo move together) versus granular
//   time-stretch / pitch-shift (independent, with grain artifacts). Shows the
//   original and processed waveforms on one time axis, and their average
//   spectra, so the formants can be seen moving (or not).
// - "chop": the break cut into eight slices, replayed in a new order from an
//   eight-step sequence, at a new tempo, repitched, optionally lo-fi.
// - "loop": a held note with sampler loop points and a crossfade; the seam
//   (the end of the loop joined to its start) is drawn magnified.
// - "distort": a waveshaper's transfer curve, the waveform, and the exact line
//   spectrum of the result, with a roughness estimate (the consonance
//   chapter's model) for power chords versus thirds.
// - "filter": a DJ-style one-knob filter on a loop, with the filter's actual
//   response (getFrequencyResponse) over the live spectrum.
//
// No copyrighted audio: every source is synthesized in src/lib/sampling.ts,
// and every display is drawn from the same arrays the audio plays.

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getAudio } from '../../lib/audio';
import { loop, startRun, type Run } from '../../lib/sequence';
import {
  BREAK_BPM,
  FORMANTS,
  INPUT_PEAK,
  SHAPES,
  SOURCES,
  SR,
  TONES,
  averageSpectrum,
  envelope,
  gcd,
  granular,
  lofi,
  makeLoop,
  matchRms,
  nearestZero,
  renderShaped,
  semis,
  shapeFn,
  shapedSpectrum,
  source,
  varispeed,
  type Shape,
  type SourceId,
  type ToneSet,
} from '../../lib/sampling';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'speed' | 'chop' | 'loop' | 'distort' | 'filter';
const MODE_LABEL: Record<Mode, string> = { speed: 'Speed and pitch', chop: 'Chop', loop: 'Loop points', distort: 'Distortion', filter: 'Filter' };

const W = 640;
const SLICE_COLORS = ['var(--tone-a)', 'var(--tone-b)', 'var(--match)', 'var(--c-check)', 'var(--accent)', 'var(--rough)', 'var(--ink)', 'var(--muted)'];
const fmtHz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`);
const fmtS = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);
const sgn = (v: number, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);

function toBuffer(ctx: BaseAudioContext, data: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, Math.max(1, data.length), SR);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}

/** Min/max waveform as an SVG path (filled band). */
function wavePath(data: Float32Array, x0: number, x1: number, yMid: number, yAmp: number, from = 0, to = data.length): string {
  const cols = Math.max(2, Math.round(x1 - x0));
  const env = envelope(data, cols, from, to);
  const top = env.map((e, c) => `${c ? 'L' : 'M'}${r2(x0 + c)},${r2(yMid - e.hi * yAmp)}`);
  const bot = env.map((e, c) => `L${r2(x0 + (cols - 1 - c))},${r2(yMid - env[cols - 1 - c].lo * yAmp)}`);
  return top.join('') + bot.join('') + 'Z';
}

// ---------- presets ----------

const CHOP_PRESETS: { id: string; label: string; seq: (number | null)[] }[] = [
  { id: 'orig', label: 'In order', seq: [0, 1, 2, 3, 4, 5, 6, 7] },
  { id: 'rev', label: 'Slices reversed', seq: [7, 6, 5, 4, 3, 2, 1, 0] },
  { id: 'flip', label: 'A new beat', seq: [0, 0, 2, 1, 4, 0, 2, 3] },
  { id: 'stutter', label: 'Stutter', seq: [0, 0, 0, 0, 2, 2, 6, 7] },
];

const LOOP_PRESETS: { id: string; label: string; start: number; len: number; xfade: number; snap: boolean }[] = [
  { id: 'raw', label: 'Careless loop', start: 1.2, len: 0.43, xfade: 0, snap: false },
  { id: 'snap', label: 'Zero crossings', start: 1.2, len: 0.43, xfade: 0, snap: true },
  { id: 'good', label: 'Four vibrato cycles, crossfaded', start: 1.0, len: 4 / 5.4, xfade: 60, snap: true },
  { id: 'tiny', label: 'A few waveform cycles', start: 1.5, len: 0.031, xfade: 0, snap: true },
];

// ---------- the component ----------

export default function SampleLab(props: { initialMode?: Mode; modes?: Mode[]; title?: string; source?: SourceId; shape?: Shape; tones?: ToneSet }) {
  const modes = props.modes ?? (['speed', 'chop', 'loop', 'distort', 'filter'] as Mode[]);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false); // sources are synthesized after mount (about half a second of work)

  // speed
  const [src, setSrc] = useState<SourceId>(props.source === 'voice' ? 'voice' : 'break');
  const [method, setMethod] = useState<'vari' | 'stretch'>('vari');
  const [speed, setSpeed] = useState(1);
  const [pitch, setPitch] = useState(0);
  const [grain, setGrain] = useState(60);
  // chop
  const [seq, setSeq] = useState<(number | null)[]>(CHOP_PRESETS[0].seq);
  const [tempo, setTempo] = useState(BREAK_BPM);
  const [chopPitch, setChopPitch] = useState(0);
  const [gate, setGate] = useState(true);
  const [lofiOn, setLofi] = useState(false);
  const [step, setStep] = useState(-1);
  // loop
  const [lp, setLp] = useState(LOOP_PRESETS[0]);
  // distort
  const [tones, setTones] = useState<ToneSet>(props.tones ?? 'fifth');
  const [shape, setShape] = useState<Shape>(props.shape ?? 'soft');
  const [drive, setDrive] = useState(18);
  const [bits, setBits] = useState(4);
  const [rate, setRate] = useState(44100);
  // filter
  const [knob, setKnob] = useState(-0.5);
  const [res, setRes] = useState(6);
  const [sweeping, setSweeping] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      source('break');
      source('voice');
      source('note');
      setReady(true);
    }, 30);
    return () => window.clearTimeout(id);
  }, []);

  // ---- audio plumbing ----
  const run = useRef<Run | null>(null);
  const cur = useRef<{ node: AudioBufferSourceNode; gain: GainNode; t0: number; dur: number } | null>(null);
  const filt = useRef<BiquadFilterNode | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const cancelLoop = useRef<(() => void) | null>(null);
  const timers = useRef<number[]>([]);
  const sweepRaf = useRef(0);

  const stop = useCallback(() => {
    cancelLoop.current?.();
    cancelLoop.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    cancelAnimationFrame(sweepRaf.current);
    run.current?.stop(0.06);
    run.current = null;
    cur.current = null;
    filt.current = null;
    analyser.current = null;
    setPlaying(false);
    setStep(-1);
    setSweeping(false);
  }, []);
  useAudioOwner(playing, stop);

  const begin = (): Run => {
    const r = startRun(0.04);
    run.current = r;
    setPlaying(true);
    return r;
  };

  /** Where sources connect: the run's bus, or the filter chain in filter mode. */
  const input = (r: Run): AudioNode => filt.current ?? r.bus;

  /** Start (or swap to) a looping buffer, keeping the playback position as a fraction. */
  const playBuffer = (data: Float32Array, opts: { loopStart?: number; loopEnd?: number; keepPhase?: boolean; startAt?: number } = {}) => {
    const r = run.current;
    if (!r) return;
    const { ctx } = r;
    const now = ctx.currentTime;
    const old = cur.current;
    let offset = 0;
    if (old && opts.keepPhase) {
      const frac = (((now - old.t0) / old.dur) % 1 + 1) % 1;
      offset = frac * (data.length / SR);
    }
    if (opts.startAt !== undefined) offset = opts.startAt / SR;
    const node = ctx.createBufferSource();
    node.buffer = toBuffer(ctx, data);
    node.loop = true;
    if (opts.loopStart !== undefined) {
      node.loopStart = opts.loopStart / SR;
      node.loopEnd = (opts.loopEnd ?? data.length) / SR;
    }
    const gain = ctx.createGain();
    const t = Math.max(now, r.t0);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + 0.02);
    node.connect(gain).connect(input(r));
    node.start(t, offset);
    if (old) {
      old.gain.gain.setTargetAtTime(0, now, 0.01);
      old.node.stop(now + 0.1);
    }
    cur.current = { node, gain, t0: t - offset, dur: data.length / SR };
  };

  // ---- speed: processing ----
  const dSpeed = useDeferredValue(speed);
  const dPitch = useDeferredValue(pitch);
  const dGrain = useDeferredValue(grain);
  const speedOut = useMemo(() => {
    if (!ready) return null;
    const x = source(src);
    if (method === 'vari') return { out: varispeed(x, dSpeed), hop: 0 };
    return granular(x, SR, dSpeed, Math.pow(2, dPitch / 12), dGrain);
  }, [ready, src, method, dSpeed, dPitch, dGrain]);
  const SPEC_F = useMemo(() => Array.from({ length: 140 }, (_, i) => 60 * Math.pow(8000 / 60, i / 139)), []);
  const specs = useMemo(() => {
    if (!ready || !speedOut || mode !== 'speed') return null;
    return { orig: averageSpectrum(source(src), SR, SPEC_F), out: averageSpectrum(speedOut.out, SR, SPEC_F) };
  }, [ready, speedOut, src, mode, SPEC_F]);

  // ---- chop ----
  const chopData = useMemo(() => (ready ? (lofiOn ? lofi(source('break'), SR) : source('break')) : null), [ready, lofiOn]);
  const chopState = useRef({ seq, tempo, chopPitch, gate, chopData });
  chopState.current = { seq, tempo, chopPitch, gate, chopData };

  const playSlice = (r: Run, data: Float32Array, s: number, t: number, maxDur: number) => {
    const { ctx } = r;
    const len = data.length / 8 / SR;
    const rateV = Math.pow(2, chopState.current.chopPitch / 12);
    const dur = Math.min(len / rateV, maxDur);
    const node = ctx.createBufferSource();
    node.buffer = chopBuf.current && chopBuf.current.data === data ? chopBuf.current.buf : (chopBuf.current = { data, buf: toBuffer(ctx, data) }).buf;
    node.playbackRate.value = rateV;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.002);
    g.gain.setValueAtTime(1, t + Math.max(0.003, dur - 0.004));
    g.gain.linearRampToValueAtTime(0, t + dur);
    node.connect(g).connect(r.bus);
    node.start(t, s * len);
    node.stop(t + dur + 0.01);
    node.onended = () => g.disconnect();
  };
  const chopBuf = useRef<{ data: Float32Array; buf: AudioBuffer } | null>(null);

  const audition = (s: number) => {
    if (!chopData) return;
    let r = run.current;
    if (!r) r = begin();
    playSlice(r, chopData, s, Math.max(r.ctx.currentTime + 0.01, r.t0), 10);
  };

  // ---- loop ----
  const loopObj = useMemo(() => {
    if (!ready) return null;
    const x = source('note');
    let a = Math.round(lp.start * SR);
    let b = Math.round((lp.start + lp.len) * SR);
    if (lp.snap) {
      a = nearestZero(x, a);
      b = nearestZero(x, b);
      if (b <= a) b = nearestZero(x, a + 200);
    }
    return makeLoop(x, a, b, (lp.xfade / 1000) * SR);
  }, [ready, lp]);

  // ---- distortion ----
  const dDrive = useDeferredValue(drive);
  const dBits = useDeferredValue(bits);
  const dRate = useDeferredValue(rate);
  const hold = shape === 'crush' && dRate < 44100 ? Math.round(dRate) : 0;
  const fn = useMemo(() => shapeFn(shape, dDrive, dBits), [shape, dDrive, dBits]);
  const dist = useMemo(() => {
    if (mode !== 'distort') return null;
    const hz = TONES[tones].hz;
    return { spec: shapedSpectrum(hz, fn, hold, 4000), clean: shapedSpectrum(hz, (x) => x, 0, 4000) };
  }, [mode, tones, fn, hold]);
  const distAudio = useMemo(() => (mode === 'distort' ? matchRms(renderShaped(TONES[tones].hz, SR, 1, fn, hold), 0.16) : null), [mode, tones, fn, hold]);

  // ---- filter ----
  const filterSetting = (k: number): { type: BiquadFilterType; f: number } => {
    if (k < -0.02) return { type: 'lowpass', f: 18000 * Math.pow(60 / 18000, (-k - 0.02) / 0.98) };
    if (k > 0.02) return { type: 'highpass', f: 20 * Math.pow(6000 / 20, (k - 0.02) / 0.98) };
    return { type: 'lowpass', f: 20000 };
  };
  const fs = filterSetting(knob);
  const applyFilter = (node: BiquadFilterNode, k: number, q: number, at: number) => {
    const s = filterSetting(k);
    if (node.type !== s.type) node.type = s.type;
    node.frequency.setTargetAtTime(s.f, at, 0.015);
    node.Q.setTargetAtTime(Math.abs(k) <= 0.02 ? 0 : q, at, 0.015);
  };
  useEffect(() => {
    if (filt.current) applyFilter(filt.current, knob, res, filt.current.context.currentTime);
  }, [knob, res]);

  // ---- play / stop per mode ----
  const toggle = () => {
    if (playing) return stop();
    if (!ready) return;
    const r = begin();
    if (mode === 'filter') {
      const f = r.ctx.createBiquadFilter();
      const an = r.ctx.createAnalyser();
      an.fftSize = 4096;
      an.smoothingTimeConstant = 0.7;
      applyFilter(f, knob, res, r.ctx.currentTime);
      f.connect(r.bus);
      f.connect(an);
      filt.current = f;
      analyser.current = an;
      playBuffer(source(src));
    } else if (mode === 'speed' && speedOut) playBuffer(speedOut.out);
    else if (mode === 'loop' && loopObj) playBuffer(loopObj.data, { loopStart: loopObj.loopStart, loopEnd: loopObj.loopEnd });
    else if (mode === 'distort' && distAudio) playBuffer(distAudio);
    else if (mode === 'chop') {
      cancelLoop.current = loop(r, (t, i) => {
        const st = chopState.current;
        const stepDur = 60 / st.tempo / 2;
        const s = st.seq[i % 8];
        if (s !== null && st.chopData) playSlice(r, st.chopData, s, t, st.gate ? stepDur : 10);
        timers.current.push(window.setTimeout(() => setStep(i % 8), Math.max(0, (t - r.ctx.currentTime) * 1000)));
        if (timers.current.length > 64) timers.current.splice(0, 32);
        return stepDur;
      });
    }
  };

  // live updates while playing
  useEffect(() => {
    if (playing && mode === 'speed' && speedOut) playBuffer(speedOut.out, { keepPhase: true });
  }, [speedOut]);
  useEffect(() => {
    if (playing && mode === 'distort' && distAudio) playBuffer(distAudio, { keepPhase: true });
  }, [distAudio]);
  useEffect(() => {
    // while adjusting, resume inside the loop rather than replaying the attack
    if (playing && mode === 'loop' && loopObj) playBuffer(loopObj.data, { loopStart: loopObj.loopStart, loopEnd: loopObj.loopEnd, startAt: loopObj.loopStart });
  }, [loopObj]);
  useEffect(() => {
    if (playing && mode === 'filter') playBuffer(source(src), { keepPhase: true });
  }, [src]);
  useEffect(() => stop(), [mode]);

  const sweep = () => {
    if (sweeping) {
      cancelAnimationFrame(sweepRaf.current);
      setSweeping(false);
      return;
    }
    if (!playing) toggle();
    setSweeping(true);
    const t0 = performance.now();
    const dur = (60 / BREAK_BPM) * 16 * 1000; // four bars of the break
    const tick = () => {
      const a = Math.min(1, (performance.now() - t0) / dur);
      setKnob(-1 + a * 0.99);
      if (a < 1) sweepRaf.current = requestAnimationFrame(tick);
      else setSweeping(false);
    };
    tick();
  };

  // ---- filter display (canvas) ----
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<BiquadFilterNode | null>(null);
  const drawFilter = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = c.clientWidth;
    const ch = c.clientHeight;
    if (!cw) return;
    if (c.width !== Math.round(cw * dpr)) {
      c.width = Math.round(cw * dpr);
      c.height = Math.round(ch * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    const css = getComputedStyle(c);
    const ink = css.getPropertyValue('--tone-a').trim() || '#2f6db5';
    const resp = css.getPropertyValue('--tone-b').trim() || '#d0681c';
    const grid = css.getPropertyValue('--grid').trim() || '#ddd';
    const muted = css.getPropertyValue('--muted').trim() || '#888';
    const fLo = 30;
    const fHi = 16000;
    const x0 = 8;
    const x1 = cw - 8;
    const fx = (f: number) => x0 + (Math.log(f / fLo) / Math.log(fHi / fLo)) * (x1 - x0);
    g.font = '10px system-ui, sans-serif';
    g.strokeStyle = grid;
    g.fillStyle = muted;
    g.lineWidth = 1;
    for (const f of [100, 1000, 10000]) {
      g.beginPath();
      g.moveTo(fx(f), 6);
      g.lineTo(fx(f), ch - 16);
      g.stroke();
      g.fillText(fmtHz(f), fx(f) + 3, ch - 5);
    }
    // live spectrum (dB −100..−10)
    const an = analyser.current;
    if (an) {
      const fd = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(fd);
      const sr = an.context.sampleRate;
      g.strokeStyle = ink;
      g.lineWidth = 1.3;
      g.beginPath();
      let started = false;
      for (let i = 1; i < fd.length; i++) {
        const f = (i * sr) / an.fftSize;
        if (f < fLo || f > fHi) continue;
        const y = ch - 18 - ((Math.max(-100, Math.min(-10, fd[i])) + 100) / 90) * (ch - 30);
        if (started) g.lineTo(fx(f), y);
        else {
          g.moveTo(fx(f), y);
          started = true;
        }
      }
      g.stroke();
    }
    // the filter's own response (dB −36..+24), from a node with the same settings
    let node = filt.current ?? probe.current;
    if (!node) node = probe.current = getAudio().ctx.createBiquadFilter();
    if (node === probe.current) {
      const s = filterSetting(knobRef.current);
      node.type = s.type;
      node.frequency.value = s.f;
      node.Q.value = Math.abs(knobRef.current) <= 0.02 ? 0 : resRef.current;
    }
    const n = 200;
    const freqs = new Float32Array(n);
    for (let i = 0; i < n; i++) freqs[i] = fLo * Math.pow(fHi / fLo, i / (n - 1));
    const mag = new Float32Array(n);
    const ph = new Float32Array(n);
    node.getFrequencyResponse(freqs, mag, ph);
    const ry = (db: number) => 8 + ((24 - Math.max(-36, Math.min(24, db))) / 60) * (ch - 26);
    g.strokeStyle = grid;
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(x0, ry(0));
    g.lineTo(x1, ry(0));
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = resp;
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const y = ry(20 * Math.log10(mag[i] + 1e-9));
      if (i) g.lineTo(fx(freqs[i]), y);
      else g.moveTo(fx(freqs[i]), y);
    }
    g.stroke();
    g.fillStyle = muted;
    g.fillText('filter response (orange; dashed line = unchanged)  ·  sound coming out (blue)', x0 + 2, 12);
  }, []);
  const knobRef = useRef(knob);
  knobRef.current = knob;
  const resRef = useRef(res);
  resRef.current = res;
  useEffect(() => {
    if (mode !== 'filter') return;
    let id = 0;
    const loopDraw = () => {
      drawFilter();
      if (analyser.current) id = requestAnimationFrame(loopDraw);
    };
    loopDraw();
    return () => cancelAnimationFrame(id);
  }, [mode, playing, knob, res, drawFilter]);

  // ---------- render ----------
  const modeSwitch = modes.length > 1 && (
    <div className="w-controls">
      <Segmented label="Lab" value={mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={setMode} />
    </div>
  );

  let body: ReactNode = null;
  let caption: ReactNode = null;
  const loading = !ready && <p className="w-caption">Synthesizing the sounds…</p>;

  if (mode === 'speed') {
    const x = ready ? source(src) : null;
    const out = speedOut?.out;
    const total = x && out ? Math.max(x.length, out.length) : 1;
    const X0 = 70;
    const sx = (i: number) => X0 + (i / total) * (W - X0 - 10);
    const effPitch = method === 'vari' ? semis(speed) : pitch;
    const formantFactor = method === 'vari' ? speed : Math.pow(2, pitch / 12);
    const sp = specs;
    const fx = (f: number) => r2(X0 + (Math.log(f / 60) / Math.log(8000 / 60)) * (W - X0 - 10));
    const dy = (db: number, base: number) => r2(196 + 70 - ((Math.max(base - 60, Math.min(base, db)) - (base - 60)) / 60) * 66);
    const base = sp ? Math.max(...sp.orig, ...sp.out) : 0;
    const specPath = (arr: number[]) => arr.map((v, i) => `${i ? 'L' : 'M'}${fx(SPEC_F[i])},${dy(v, base)}`).join('');
    body = (
      <>
        <div className="w-controls">
          <Segmented label="Sound" value={src} options={(['break', 'voice'] as SourceId[]).map((s) => ({ value: s, label: SOURCES[s].label }))} onChange={setSrc} />
          <Segmented
            label="Method"
            value={method}
            options={[
              { value: 'vari', label: 'Varispeed (tape)' },
              { value: 'stretch', label: 'Time-stretch (grains)' },
            ]}
            onChange={setMethod}
          />
        </div>
        <svg viewBox={`0 0 ${W} 280`} className="w-plot" role="img" aria-label="Original and processed waveforms on one time axis, and their average spectra">
          <text x={8} y={44} className="w-tick">original</text>
          <text x={8} y={124} className="w-tick">result</text>
          {x && <path d={wavePath(x, X0, sx(x.length), 44, 30)} style={{ fill: 'var(--muted)', opacity: 0.55 }} />}
          {out && <path d={wavePath(out, X0, sx(out.length), 124, 30)} style={{ fill: 'var(--tone-a)' }} />}
          {out && speedOut && speedOut.hop > 0 && speedOut.hop / SR >= 0.012 &&
            Array.from({ length: Math.floor(out.length / speedOut.hop / 2) }, (_, k) => (
              <line key={k} x1={r2(sx(k * 2 * speedOut.hop))} x2={r2(sx(k * 2 * speedOut.hop))} y1={160} y2={166} className="stroke-grid" style={{ stroke: 'var(--tone-b)' }} />
            ))}
          {x && out && (
            <text x={X0} y={174} className="w-tick">
              {fmtS(x.length / SR)} → {fmtS(out.length / SR)}
              {speedOut && speedOut.hop > 0 ? '  ·  orange ticks: grain starts (every other grain)' : ''}
            </text>
          )}
          <text x={8} y={226} className="w-tick">spectrum</text>
          {sp && <path d={specPath(sp.orig)} style={{ stroke: 'var(--muted)', strokeWidth: 1.2, fill: 'none' }} />}
          {sp && <path d={specPath(sp.out)} className="stroke-a" style={{ fill: 'none' }} />}
          {src === 'voice' &&
            FORMANTS.slice(0, 2).map(([F], k) => (
              <g key={k}>
                <line x1={fx(F)} x2={fx(F)} y1={194} y2={266} className="stroke-grid" strokeDasharray="3 3" />
                <text x={fx(F) + 3} y={204} className="w-tick">F{k + 1}</text>
              </g>
            ))}
          {[100, 1000].map((f) => (
            <text key={f} x={fx(f)} y={278} className="w-tick">{fmtHz(f)}</text>
          ))}
        </svg>
        {loading}
        <div className="synth-knobs">
          <Slider label="Speed" min={-1} max={1} step={0.01} value={Math.log2(speed)} onChange={(v) => setSpeed(Math.pow(2, v))} display={`× ${speed.toFixed(2)}`} />
          {method === 'stretch' ? (
            <>
              <Slider label="Pitch" min={-12} max={12} step={1} value={pitch} onChange={setPitch} display={`${sgn(pitch, 0)} semitones`} />
              <Slider label="Grain size" min={10} max={200} step={1} value={grain} onChange={setGrain} display={`${grain} ms`} />
            </>
          ) : (
            <Slider label="Pitch (locked to speed)" min={-12} max={12} step={0.1} value={semis(speed)} onChange={(v) => setSpeed(Math.pow(2, v / 12))} display={`${sgn(semis(speed))} semitones`} />
          )}
        </div>
        <div className="w-readouts">
          {src === 'break' && <Readout label="Tempo">{Math.round(BREAK_BPM * speed)} BPM (was {BREAK_BPM})</Readout>}
          <Readout label="Pitch">{sgn(effPitch)} semitones</Readout>
          <Readout label="Formants">{Math.abs(formantFactor - 1) < 0.005 ? 'unchanged' : `moved × ${formantFactor.toFixed(2)}`}</Readout>
        </div>
      </>
    );
    caption = (
      <>
        Top: the original sound and the result on the same time axis. Below: their average spectra (grey, original; blue, result) on a log frequency scale.
        Varispeed reads the recording faster or slower, like a tape or turntable, so everything (tempo, pitch, the voice&rsquo;s formants F1 and F2) moves together.
        Time-stretch rebuilds the sound from short overlapping grains, so speed and pitch are separate; listen to the attacks and the vowel for what that costs.
      </>
    );
  } else if (mode === 'chop') {
    const x = chopData;
    const X0 = 8;
    const sliceW = (W - 16) / 8;
    body = (
      <>
        <div className="w-controls">
          <Segmented label="Pattern" value={CHOP_PRESETS.find((p) => p.seq.join() === seq.join())?.id ?? ''} options={CHOP_PRESETS.map((p) => ({ value: p.id, label: p.label }))} onChange={(id) => setSeq(CHOP_PRESETS.find((p) => p.id === id)!.seq)} />
        </div>
        <svg viewBox={`0 0 ${W} 120`} className="w-plot" role="img" aria-label="The break cut into eight slices; tap a slice to hear it">
          {Array.from({ length: 8 }, (_, s) => (
            <g key={s} onClick={() => audition(s)} style={{ cursor: 'pointer' }}>
              <rect x={r2(X0 + s * sliceW)} y={4} width={r2(sliceW - 2)} height={100} rx={4} style={{ fill: SLICE_COLORS[s], opacity: 0.12 }} />
              <text x={r2(X0 + s * sliceW + 4)} y={16} className="w-tick">{s + 1}</text>
            </g>
          ))}
          {x && <path d={wavePath(x, X0, W - 8, 56, 42)} style={{ fill: 'var(--ink)', opacity: 0.75, pointerEvents: 'none' }} />}
          <text x={X0} y={116} className="w-tick">the source: one bar, cut into eight slices (tap one to hear it)</text>
        </svg>
        {loading}
        <div className="w-grid" style={{ gridTemplateColumns: 'repeat(8, 1fr)' }} role="group" aria-label="Sequence: which slice plays on each eighth note">
          {seq.map((s, i) => (
            <button
              key={i}
              type="button"
              className={'w-cell' + (i === step ? ' is-now' : '') + (i % 2 === 0 ? ' is-beat' : '')}
              style={{ height: '2.2rem', background: s === null ? undefined : `color-mix(in srgb, ${SLICE_COLORS[s]} 30%, transparent)`, font: '600 0.9rem var(--sans)', color: 'var(--ink)' }}
              aria-label={`Step ${i + 1}: ${s === null ? 'rest' : 'slice ' + (s + 1)}`}
              onClick={() => setSeq((q) => q.map((v, j) => (j !== i ? v : v === null ? 0 : v === 7 ? null : v + 1)))}
            >
              {s === null ? '–' : s + 1}
            </button>
          ))}
        </div>
        <div className="synth-knobs">
          <Slider label="Tempo" min={60} max={150} step={1} value={tempo} onChange={setTempo} display={`${tempo} BPM`} />
          <Slider label="Pitch" min={-12} max={12} step={1} value={chopPitch} onChange={setChopPitch} display={`${sgn(chopPitch, 0)} semitones`} />
        </div>
        <div className="w-controls">
          <button type="button" className={'w-chip' + (gate ? ' is-on' : '')} aria-pressed={gate} onClick={() => setGate(!gate)}>
            Cut each slice at the next step
          </button>
          <button type="button" className={'w-chip' + (lofiOn ? ' is-on' : '')} aria-pressed={lofiOn} onClick={() => setLofi(!lofiOn)}>
            Lo-fi (12-bit, 26 kHz)
          </button>
        </div>
      </>
    );
    caption = (
      <>
        A sampler&rsquo;s view of a break: one bar cut into eight slices, one per eighth note. The row of steps says which slice plays when; tap a step to change it (1 to 8, then a rest).
        Because each slice is triggered at its own time, the tempo can change without changing the pitch. Slower leaves gaps; faster cuts slices short.
        The pitch slider changes the playback speed of every slice, as early samplers did. The lo-fi switch rounds the sound to 12 bits at 26 kHz, the often-quoted figures for the E-mu SP-1200.
      </>
    );
  } else if (mode === 'loop') {
    const x = ready ? source('note') : null;
    const L = loopObj;
    const X0 = 8;
    const sx = (i: number) => r2(X0 + (x ? i / x.length : 0) * (W - 16));
    const SEAM = Math.round(0.012 * SR);
    let seamPath = '';
    let jump = 0;
    if (L) {
      const pts: number[] = [];
      for (let i = L.loopEnd - SEAM; i < L.loopEnd; i++) pts.push(L.data[i] ?? 0);
      for (let i = L.loopStart; i < L.loopStart + SEAM; i++) pts.push(L.data[i] ?? 0);
      seamPath = pts.map((v, i) => `${i ? 'L' : 'M'}${r2(X0 + (i / (pts.length - 1)) * (W - 16))},${r2(200 - v * 52)}`).join('');
      jump = Math.abs((L.data[L.loopEnd - 1] ?? 0) - (L.data[L.loopStart] ?? 0)) / 0.8;
    }
    const len = L ? (L.loopEnd - L.loopStart) / SR : lp.len;
    body = (
      <>
        <div className="w-controls">
          <Segmented label="Preset" value={LOOP_PRESETS.find((p) => p === lp)?.id ?? ''} options={LOOP_PRESETS.map((p) => ({ value: p.id, label: p.label }))} onChange={(id) => setLp(LOOP_PRESETS.find((p) => p.id === id)!)} />
        </div>
        <svg viewBox={`0 0 ${W} 262`} className="w-plot" role="img" aria-label="The held note with its loop region, and the seam magnified">
          {x && L && (
            <>
              <rect x={sx(L.loopStart)} y={6} width={r2(Math.max(1.5, sx(L.loopEnd) - sx(L.loopStart)))} height={92} style={{ fill: 'var(--band)', stroke: 'var(--tone-a)', strokeWidth: 1 }} />
              {L.xfade > 0 && <rect x={sx(L.loopEnd - L.xfade)} y={6} width={r2(Math.max(1, sx(L.loopEnd) - sx(L.loopEnd - L.xfade)))} height={92} style={{ fill: 'var(--tone-b)', opacity: 0.25 }} />}
              <path d={wavePath(x, X0, W - 8, 52, 44)} style={{ fill: 'var(--ink)', opacity: 0.7 }} />
              <text x={X0} y={114} className="w-tick">the whole note: the attack plays once, then the shaded loop repeats{L.xfade ? ' (orange: crossfade)' : ''}</text>
            </>
          )}
          <line x1={W / 2} x2={W / 2} y1={136} y2={256} className="stroke-rough" strokeDasharray="4 3" />
          <line x1={X0} x2={W - 8} y1={200} y2={200} className="stroke-grid" />
          {seamPath && <path d={seamPath} className="stroke-a" style={{ fill: 'none' }} />}
          <text x={X0} y={146} className="w-tick">the seam, magnified: last 12 ms of the loop</text>
          <text x={W - 8} y={146} textAnchor="end" className="w-tick">first 12 ms, where it jumps back</text>
        </svg>
        {loading}
        <div className="synth-knobs">
          <Slider label="Loop start" min={0.3} max={2.4} step={0.001} value={lp.start} onChange={(v) => setLp({ ...lp, start: v })} display={`${lp.start.toFixed(3)} s`} />
          <Slider label="Loop length" min={0.005} max={0.9} step={0.001} value={lp.len} onChange={(v) => setLp({ ...lp, len: v })} display={fmtS(lp.len)} />
          <Slider label="Crossfade" min={0} max={150} step={1} value={lp.xfade} onChange={(v) => setLp({ ...lp, xfade: v })} display={lp.xfade ? `${lp.xfade} ms` : 'none'} />
        </div>
        <div className="w-controls">
          <button type="button" className={'w-chip' + (lp.snap ? ' is-on' : '')} aria-pressed={lp.snap} onClick={() => setLp({ ...lp, snap: !lp.snap })}>
            Snap loop points to zero crossings
          </button>
        </div>
        <div className="w-readouts">
          <Readout label="Jump at the seam">{Math.round(jump * 100)}% of the peak</Readout>
          <Readout label="Vibrato cycles in the loop">{(len * 5.4).toFixed(2)}</Readout>
        </div>
      </>
    );
    caption = (
      <>
        A sampler stores a few seconds of a note but has to sustain it for as long as a key is held, so it plays the attack once and then repeats a loop.
        Top: the note, with the loop shaded. Bottom: the join where playback jumps from the loop&rsquo;s end back to its start. A step in that line is a click;
        a loop that holds a fraction of a vibrato cycle makes the pitch lurch on every repeat. Zero crossings remove the step, a crossfade smooths what&rsquo;s left,
        and a loop of whole vibrato cycles hides the repetition.
      </>
    );
  } else if (mode === 'distort') {
    const S = 210;
    const hz = TONES[tones].hz;
    const common = hz.reduce((a, b) => gcd(a, b));
    const markAlias = common >= 20;
    const spec = dist?.spec;
    const clean = dist?.clean;
    // transfer curve
    const tx = (v: number) => r2(14 + ((v + 1) / 2) * (S - 28));
    const ty = (v: number) => r2(S - 14 - ((v + 1) / 2) * (S - 28));
    const curve = Array.from({ length: 241 }, (_, k) => {
      const v = -1 + k / 120;
      return `${k ? 'L' : 'M'}${tx(v)},${ty(Math.max(-1, Math.min(1, fn(v))))}`;
    }).join('');
    // waveform: 20 ms of input and output
    const WX0 = S + 20;
    const WW = W - WX0 - 8;
    const N = 240;
    const inp: number[] = [];
    const outp: number[] = [];
    for (let i = 0; i < N; i++) {
      const tt = (i / N) * 0.02;
      let v = 0;
      for (const f of hz) v += (INPUT_PEAK / hz.length) * Math.sin(2 * Math.PI * f * (hold ? Math.floor(tt * hold) / hold : tt));
      inp.push(v);
      outp.push(fn(v));
    }
    const peakOut = Math.max(1e-6, ...outp.map(Math.abs));
    const wy = (v: number) => r2(S / 2 - v * (S / 2 - 18));
    const inPath = inp.map((v, i) => `${i ? 'L' : 'M'}${r2(WX0 + (i / (N - 1)) * WW)},${wy(v)}`).join('');
    const outPath = outp.map((v, i) => `${i ? 'L' : 'M'}${r2(WX0 + (i / (N - 1)) * WW)},${wy(v / peakOut)}`).join('');
    // spectrum: 0..4 kHz, dB −80..0
    const SY0 = S + 30;
    const SH = 130;
    const lx = (f: number) => r2(8 + (f / 4000) * (W - 16));
    const ly = (a: number) => r2(SY0 + SH - (Math.max(0, 80 + 20 * Math.log10(a + 1e-12)) / 80) * SH);
    const lineColor = (f: number) => (hz.includes(f) ? 'var(--tone-a)' : markAlias && f % common !== 0 ? 'var(--rough)' : 'var(--tone-b)');
    body = (
      <>
        <div className="w-controls">
          <Segmented label="Notes" value={tones} options={(Object.keys(TONES) as ToneSet[]).map((t) => ({ value: t, label: TONES[t].label }))} onChange={setTones} />
        </div>
        <div className="w-controls">
          <Segmented label="Shape" value={shape} options={SHAPES.map((s) => ({ value: s.id, label: s.label }))} onChange={setShape} />
        </div>
        <svg viewBox={`0 0 ${W} ${SY0 + SH + 22}`} className="w-plot" role="img" aria-label="Transfer curve, waveform before and after, and the spectrum of the result">
          <rect x={tx(-INPUT_PEAK)} y={ty(1)} width={r2(tx(INPUT_PEAK) - tx(-INPUT_PEAK))} height={r2(ty(-1) - ty(1))} className="fill-band" />
          <line x1={tx(-1)} x2={tx(1)} y1={ty(0)} y2={ty(0)} className="stroke-grid" />
          <line x1={tx(0)} x2={tx(0)} y1={ty(-1)} y2={ty(1)} className="stroke-grid" />
          <line x1={tx(-1)} x2={tx(1)} y1={ty(-1)} y2={ty(1)} className="stroke-grid" strokeDasharray="3 3" />
          <path d={curve} className="stroke-b" style={{ strokeWidth: 2, fill: 'none' }} />
          <text x={14} y={12} className="w-tick">transfer curve: input → output</text>
          <text x={tx(INPUT_PEAK) + 3} y={S - 4} className="w-tick">input range</text>
          <line x1={WX0} x2={W - 8} y1={S / 2} y2={S / 2} className="stroke-grid" />
          <path d={inPath} style={{ stroke: 'var(--muted)', strokeWidth: 1.2, fill: 'none' }} strokeDasharray="3 2" />
          <path d={outPath} className="stroke-a" style={{ fill: 'none' }} />
          <text x={WX0} y={12} className="w-tick">20 ms: input (dashed), output (blue, level-matched)</text>
          {[0, 1000, 2000, 3000, 4000].map((f) => (
            <g key={f}>
              <line x1={lx(f)} x2={lx(f)} y1={SY0} y2={SY0 + SH} className="stroke-grid" />
              <text x={lx(f) + 2} y={SY0 + SH + 14} className="w-tick">{fmtHz(f)}</text>
            </g>
          ))}
          {spec && [...spec.lines].sort((p, q) => q.a - p.a).slice(0, 1200).map((p) => (
            <line key={p.f} x1={lx(p.f)} x2={lx(p.f)} y1={SY0 + SH} y2={ly(p.a)} style={{ stroke: lineColor(p.f), strokeWidth: 1.4 }} />
          ))}
          <text x={10} y={SY0 + 10} className="w-tick">spectrum of the result (0 to −80 dB): blue = the notes played, orange = added by the shaper{markAlias ? ', red = aliases' : ''}</text>
        </svg>
        <div className="synth-knobs">
          <Slider label="Drive" min={0} max={36} step={0.5} value={drive} onChange={setDrive} display={`+${drive} dB`} />
          {shape === 'crush' && (
            <>
              <Slider label="Bit depth" min={2} max={12} step={1} value={bits} onChange={setBits} display={`${bits} bits (${2 ** bits} levels)`} />
              <Slider label="Sample rate" min={Math.log(1000)} max={Math.log(44100)} step={0.01} value={Math.log(rate)} onChange={(v) => setRate(Math.round(Math.exp(v)))} display={rate >= 44100 ? 'unchanged' : fmtHz(rate)} />
            </>
          )}
        </div>
        <div className="w-readouts">
          <Readout label="Components above −40 dB">
            {spec?.strong ?? '…'} (clean: {clean?.strong ?? '…'})
          </Readout>
          <Readout label="Roughness (model)">{spec && clean ? `× ${(spec.roughness / Math.max(1e-6, clean.roughness)).toFixed(1)} the clean sound` : '…'}</Readout>
        </div>
      </>
    );
    caption = (
      <>
        {SHAPES.find((s) => s.id === shape)!.blurb} The curve maps each input sample to an output sample; the shaded band is the range the input actually covers, so more drive pushes it further into the bend.
        The spectrum is computed exactly from the same curve; the notes are pure sines, so every orange line was made by the distortion.
        Roughness uses the Plomp–Levelt model from the consonance chapter, relative to the same notes undistorted. Playback is level-matched so loudness doesn&rsquo;t sway your ears.
        Frequencies are rounded to whole hertz (within 5 cents of equal temperament).
      </>
    );
  } else {
    body = (
      <>
        <div className="w-controls">
          <Segmented label="Sound" value={src} options={(['break', 'voice'] as SourceId[]).map((s) => ({ value: s, label: SOURCES[s].label }))} onChange={setSrc} />
        </div>
        <canvas ref={canvas} className="w-canvas" style={{ height: 180 }} aria-label="Filter response over the live spectrum" />
        {loading}
        <div className="synth-knobs">
          <Slider
            label="Filter knob"
            min={-1}
            max={1}
            step={0.005}
            value={knob}
            onChange={setKnob}
            display={Math.abs(knob) <= 0.02 ? 'off (centre)' : `${fs.type === 'lowpass' ? 'low-pass' : 'high-pass'} ${fmtHz(fs.f)}`}
          />
          <Slider label="Resonance" min={0} max={18} step={0.5} value={res} onChange={setRes} display={`+${res} dB at the cutoff`} />
        </div>
        <div className="w-controls">
          <button type="button" className={'w-chip' + (sweeping ? ' is-on' : '')} aria-pressed={sweeping} onClick={sweep}>
            {sweeping ? '■ Stop the sweep' : '▶ Sweep open over four bars'}
          </button>
        </div>
      </>
    );
    caption = (
      <>
        A DJ mixer&rsquo;s one-knob filter. Left of centre is a low-pass filter closing down (darker, more muffled); right of centre a high-pass filter climbing (thinner, the bass
        drained away); centre is off. Orange: what the filter does to each frequency, read from the filter itself. Blue: the live spectrum of what comes out.
        Raise the resonance and a peak appears at the cutoff, so a sweep becomes a vocal &ldquo;wow&rdquo;.
      </>
    );
  }

  return (
    <Widget kicker="Lab" title={props.title ?? 'A sampler bench'} caption={caption}>
      {modeSwitch}
      {body}
      <div className="w-controls">
        <PlayButton playing={playing} onClick={toggle} label={playing ? 'Stop' : mode === 'chop' ? 'Play the sequence' : 'Play (loops)'} />
      </div>
    </Widget>
  );
}
