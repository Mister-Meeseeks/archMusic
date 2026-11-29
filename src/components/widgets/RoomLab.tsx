// A microphone in a room. Two views:
//
// - Room: a source (a hand clap or a short plucked tune) plays in a shoebox
//   room; a microphone sits some distance in front of it. The mic's signal is
//   the direct sound (delayed r/c, at 1/r, through the mic's proximity
//   effect) plus the room's reflections and reverb tail, convolved from an
//   impulse response computed by src/lib/room.ts (image sources up to third
//   order, then a Sabine-calibrated decaying tail). The floor plan, the
//   echogram, and every readout come from the same model the audio uses.
// - Two mics: the same sound twice, the second copy a little later (a second
//   mic further away, or a reflection off a nearby surface). The plot is the
//   exact frequency response of the sum: a comb filter.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { harmonicWave, loop, noiseSource, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import {
  C,
  PATTERNS,
  ROOMS,
  acoustics,
  arrivals,
  combResponse,
  echogram,
  positions,
  proximityDb,
  reflectionsIR,
  type PatternId,
  type RoomId,
  type RoomState,
} from '../../lib/room';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'room' | 'comb';
type Source = 'clap' | 'tune' | 'noise';
type Listen = 'mic' | 'direct' | 'room';

const ROLLOFF = 40; // Hz: the mic's own low-frequency limit (keeps the proximity boost finite)
const TUNE: [number, number][] = [
  [62, 1], [65, 1], [67, 1], [69, 2], [67, 1], [65, 1], [62, 3], [0, 5],
  [69, 1], [72, 1], [69, 1], [67, 2], [65, 1], [67, 1], [62, 3], [0, 5],
];
const EIGHTH = 0.24;

const fmtM = (m: number) => (m < 1 ? `${Math.round(m * 100)} cm` : `${r2(m < 10 ? m : Math.round(m))} m`);
const fmtS = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${r2(s)} s`);
const fmtHz = (f: number) => (f >= 1000 ? `${r2(f / 1000)} kHz` : `${Math.round(f)} Hz`);
const fmtDb = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} dB`;
const dbToGain = (db: number) => Math.pow(10, db / 20);

// a short, slightly ragged burst of noise, the way a real clap is several tiny slaps
let clapBuf: AudioBuffer | null = null;
function clap(ctx: BaseAudioContext): AudioBuffer {
  if (clapBuf && clapBuf.sampleRate === ctx.sampleRate) return clapBuf;
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.09);
  const b = ctx.createBuffer(1, len, sr);
  const d = b.getChannelData(0);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const bursts = [0, 0.006, 0.011];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let env = 0;
    for (const [k, t0] of bursts.entries()) if (t >= t0) env += Math.exp(-(t - t0) / (k === bursts.length - 1 ? 0.018 : 0.003));
    d[i] = rnd() * env * 0.6;
  }
  return (clapBuf = b);
}

/** First-order low-pass (bilinear), for the proximity effect's tamed integrator. */
function onePole(ctx: AudioContext, fc: number): IIRFilterNode {
  const K = Math.tan((Math.PI * fc) / ctx.sampleRate);
  const b = K / (1 + K);
  return ctx.createIIRFilter([b, b], [1, (K - 1) / (K + 1)]);
}

type RoomNodes = {
  input: GainNode;
  delay: DelayNode;
  pres: GainNode;
  grad: GainNode;
  directOut: GainNode;
  convs: ConvolverNode[];
  convGains: GainNode[];
  active: number;
  roomOut: GainNode;
  out: GainNode;
};
type CombNodes = { input: GainNode; delay: DelayNode; second: GainNode; out: GainNode };

export default function RoomLab(props: {
  modes?: Mode[];
  initialMode?: Mode;
  room?: RoomId;
  distance?: number;
  pattern?: PatternId;
  source?: Source;
  rooms?: RoomId[];
}) {
  const modes = props.modes ?? ['room', 'comb'];
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const roomIds = props.rooms ?? (Object.keys(ROOMS) as RoomId[]);
  const [roomId, setRoomId] = useState<RoomId>(props.room ?? 'studio');
  const [scale, setScale] = useState(1);
  const [alpha, setAlpha] = useState(ROOMS[props.room ?? 'studio'].alpha);
  const [distance, setDistance] = useState(props.distance ?? 1);
  const [pattern, setPattern] = useState<PatternId>(props.pattern ?? 'omni');
  const [source, setSource] = useState<Source>(props.source ?? 'clap');
  const [listen, setListen] = useState<Listen>('mic');
  const [fixedGain, setFixedGain] = useState(false);
  const [zoom, setZoom] = useState<'early' | 'all'>('early');
  // comb view
  const [extra, setExtra] = useState(0.5); // m
  const [secondDb, setSecondDb] = useState(-1);
  const [invert, setInvert] = useState(false);
  const [secondOn, setSecondOn] = useState(true);
  const [combSource, setCombSource] = useState<Source>('noise');
  const [playing, setPlaying] = useState(false);

  const state: RoomState = useMemo(() => ({ room: ROOMS[roomId], scale, alpha, distance, pattern }), [roomId, scale, alpha, distance, pattern]);
  const ac = useMemo(() => acoustics(state), [state]);
  const pos = useMemo(() => positions(state), [state]);
  const arr = useMemo(() => arrivals(state, 3), [state]);
  const ir = useMemo(() => reflectionsIR(state, 48000), [state]);
  const direct = arr[0];

  const run = useRef<Run | null>(null);
  const rn = useRef<RoomNodes | null>(null);
  const cn = useRef<CombNodes | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const noise = useRef<AudioBufferSourceNode | null>(null);
  const live = useRef({ source, combSource, mode, rt60: ac.rt60 });
  live.current = { source, combSource, mode, rt60: ac.rt60 };

  const stop = useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    try {
      noise.current?.stop();
    } catch {}
    noise.current = null;
    run.current?.stop(0.1);
    run.current = null;
    rn.current = null;
    cn.current = null;
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);

  // ---- levels for the room view ----
  const levels = (s: RoomState, listenTo: Listen, fixed: boolean) => {
    const a = acoustics(s);
    const p = PATTERNS[s.pattern];
    const d = positions(s).d;
    const w0 = C / d;
    const e = 2 * Math.PI * ROLLOFF;
    const dirAmp = 1 / d;
    const r = reflectionsIR(s, 48000);
    const total = dirAmp * dirAmp + r.earlyEnergy + r.tailEnergy;
    // automatic: an engineer resets the preamp so the mic's total level stays put;
    // fixed: set once for 1 m, with a +12 dB cap close in to protect ears
    const auto = 1 / Math.sqrt(total);
    const ref = 1 / Math.sqrt(1 + r.earlyEnergy + r.tailEnergy);
    const out = fixed ? Math.min(ref, auto * 4) : auto;
    return {
      out: out * 0.5,
      pres: (p.a + p.b) * dirAmp,
      grad: ((p.b * w0) / e) * dirAmp,
      delay: Math.min(0.19, d / C),
      directOn: listenTo === 'room' ? 0 : 1,
      roomOn: listenTo === 'direct' ? 0 : 1,
      rt60: a.rt60,
    };
  };

  // settings → room graph (IR swaps are debounced and cross-faded)
  useEffect(() => {
    const n = rn.current;
    const r = run.current;
    if (!n || !r || mode !== 'room') return;
    const t = r.ctx.currentTime;
    const L = levels(state, listen, fixedGain);
    n.delay.delayTime.setTargetAtTime(L.delay, t, 0.03);
    n.pres.gain.setTargetAtTime(L.pres, t, 0.03);
    n.grad.gain.setTargetAtTime(L.grad, t, 0.03);
    n.directOut.gain.setTargetAtTime(L.directOn, t, 0.02);
    n.roomOut.gain.setTargetAtTime(L.roomOn, t, 0.02);
    n.out.gain.setTargetAtTime(L.out, t, 0.05);
    const id = window.setTimeout(() => {
      const nn = rn.current;
      const rr = run.current;
      if (!nn || !rr) return;
      const buf = irBuffer(rr.ctx, state);
      const next = 1 - nn.active;
      nn.convs[next].buffer = buf;
      const tt = rr.ctx.currentTime;
      nn.convGains[next].gain.setTargetAtTime(1, tt, 0.04);
      nn.convGains[nn.active].gain.setTargetAtTime(0, tt, 0.04);
      nn.active = next;
    }, 140);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, listen, fixedGain]);

  // settings → comb graph
  useEffect(() => {
    const n = cn.current;
    const r = run.current;
    if (!n || !r || mode !== 'comb') return;
    const t = r.ctx.currentTime;
    const g = secondOn ? dbToGain(secondDb) : 0;
    n.delay.delayTime.setTargetAtTime(extra / C, t, 0.02);
    n.second.gain.setTargetAtTime((invert ? -1 : 1) * g, t, 0.02);
    n.out.gain.setTargetAtTime(0.5 / (1 + dbToGain(secondDb)), t, 0.05);
  }, [extra, secondDb, invert, secondOn, mode]);

  function irBuffer(ctx: AudioContext, s: RoomState): AudioBuffer {
    const { data } = reflectionsIR(s, ctx.sampleRate);
    const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.getChannelData(0).set(data);
    return b;
  }

  const startSource = (r: Run, dest: AudioNode, which: Source) => {
    const { ctx } = r;
    if (which === 'noise') {
      const src = noiseSource(ctx);
      const g = ctx.createGain();
      g.gain.value = 0.18;
      src.connect(g).connect(dest);
      src.start(r.t0);
      noise.current = src;
      return;
    }
    const wave = harmonicWave(ctx, 12, 1.1);
    cancel.current = loop(r, (t, i) => {
      if (which === 'clap') {
        const s = ctx.createBufferSource();
        s.buffer = clap(ctx);
        s.connect(dest);
        s.start(t);
        s.onended = () => s.disconnect();
        // leave room for the tail to be heard, up to a point
        return Math.max(1.2, Math.min(3.2, live.current.rt60 * 0.6 + 0.8));
      }
      const [m, len] = TUNE[i % TUNE.length];
      if (m) note(r, { f: midiToHz(m), t, dur: EIGHTH * len * 0.55, gain: 0.32, attack: 0.004, release: 0.18, wave, dest });
      return EIGHTH * len;
    });
  };

  const play = () => {
    if (playing || run.current) return stop();
    const r = startRun(0.12);
    run.current = r;
    const { ctx } = r;
    if (mode === 'room') {
      const input = ctx.createGain();
      const delay = ctx.createDelay(0.2);
      const pres = ctx.createGain();
      const lp = onePole(ctx, ROLLOFF);
      const grad = ctx.createGain();
      const directOut = ctx.createGain();
      const roomOut = ctx.createGain();
      const out = ctx.createGain();
      input.connect(delay);
      delay.connect(pres).connect(directOut);
      delay.connect(lp).connect(grad).connect(directOut);
      const convs = [0, 1].map(() => {
        const c = ctx.createConvolver();
        c.normalize = false;
        return c;
      });
      const convGains = convs.map((c, k) => {
        const g = ctx.createGain();
        g.gain.value = k === 0 ? 1 : 0;
        input.connect(c).connect(g).connect(roomOut);
        return g;
      });
      convs[0].buffer = irBuffer(ctx, state);
      directOut.connect(out);
      roomOut.connect(out);
      out.connect(r.bus);
      const L = levels(state, listen, fixedGain);
      delay.delayTime.value = L.delay;
      pres.gain.value = L.pres;
      grad.gain.value = L.grad;
      directOut.gain.value = L.directOn;
      roomOut.gain.value = L.roomOn;
      out.gain.value = L.out;
      rn.current = { input, delay, pres, grad, directOut, convs, convGains, active: 0, roomOut, out };
      startSource(r, input, source);
    } else {
      const input = ctx.createGain();
      const delay = ctx.createDelay(0.05);
      const second = ctx.createGain();
      const out = ctx.createGain();
      delay.delayTime.value = extra / C;
      second.gain.value = (invert ? -1 : 1) * (secondOn ? dbToGain(secondDb) : 0);
      out.gain.value = 0.5 / (1 + dbToGain(secondDb));
      input.connect(out);
      input.connect(delay).connect(second).connect(out);
      out.connect(r.bus);
      cn.current = { input, delay, second, out };
      startSource(r, input, combSource);
    }
    setPlaying(true);
  };

  // changing view or source restarts the sound (once the new settings have rendered)
  const pending = useRef(false);
  const restart = (fn: () => void) => {
    pending.current = playing;
    stop();
    fn();
  };
  useEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, source, combSource]);

  return mode === 'room' ? (
    <Widget
      kicker="Lab"
      title="A microphone in a room"
      caption={
        <>
          <strong>Top:</strong> the room seen from above, to scale. The <strong className="key-b">source</strong> and the{' '}
          <strong className="key-a">microphone</strong> are 1.5 m off the floor; the small curve at the mic is its polar
          pattern, aimed at the source (dashed lobe: picks up with inverted polarity). Thin lines are the four side-wall
          reflections; the floor and ceiling bounces are also modeled but can't be drawn from above. The dashed circle is
          the <strong>critical distance</strong>: inside it the direct sound is louder than the reverberation. <strong>Bottom:</strong>{' '}
          what the mic receives after one instant click at the source, as energy per millisecond: the{' '}
          <strong className="key-b">direct sound</strong>, then the <strong className="key-a">reflections and tail</strong>. Early
          reflections are computed from image sources up to third order; the tail is decaying noise whose strength and
          decay come from Sabine's formula (dashed line: 60 dB of decay in RT60). That same impulse response is what you
          hear. Simplifications: one absorption value for every surface, no scattering, and no room modes (they matter
          below the frequency shown under Readouts). Everything is mono, as one microphone is.
        </>
      }
    >
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented label="View" value={mode} onChange={(v) => restart(() => setMode(v as Mode))} options={[{ value: 'room', label: 'One mic in a room' }, { value: 'comb', label: 'Two mics' }]} />
        </div>
      )}
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Segmented label="Source" value={source} onChange={(v) => restart(() => setSource(v as Source))} options={[{ value: 'clap', label: 'Hand clap' }, { value: 'tune', label: 'Plucked tune' }]} />
        <Segmented label="Listen to" value={listen} onChange={(v) => setListen(v as Listen)} options={[{ value: 'mic', label: 'The mic' }, { value: 'direct', label: 'Direct only' }, { value: 'room', label: 'Room only' }]} />
      </div>
      <div className="w-controls">
        <Segmented
          label="Room"
          value={roomId}
          onChange={(v) => {
            setRoomId(v as RoomId);
            setAlpha(ROOMS[v as RoomId].alpha);
            setScale(1);
          }}
          options={roomIds.map((id) => ({ value: id, label: ROOMS[id].label }))}
        />
      </div>

      <FloorPlan state={state} rc={ac.rc} />

      <div className="w-controls">
        <Slider
          label="Mic distance"
          value={Math.log10(Math.min(distance, pos.maxD))}
          min={Math.log10(0.03)}
          max={Math.log10(pos.maxD)}
          step={0.01}
          onChange={(v) => setDistance(Math.pow(10, v))}
          display={fmtM(pos.d)}
        />
        <Segmented label="Mic pattern" value={pattern} onChange={(v) => setPattern(v as PatternId)} options={(Object.keys(PATTERNS) as PatternId[]).map((k) => ({ value: k, label: PATTERNS[k].label }))} />
      </div>
      <div className="w-controls">
        <Slider label="Room size" value={scale} min={0.5} max={2} step={0.05} onChange={setScale} display={`×${scale.toFixed(2)} (${Math.round(ac.V).toLocaleString('en-US')} m³)`} />
        <Slider label="Absorption" value={alpha} min={0.03} max={0.8} step={0.01} onChange={setAlpha} display={`α = ${alpha.toFixed(2)}`} />
      </div>

      <Echogram ir={ir.data} direct={direct} rt60={ac.rt60} tail={ir.tailEnergy} t1={ir.firstReflection} zoom={zoom} />
      <div className="w-controls">
        <Segmented label="Time shown" value={zoom} onChange={(v) => setZoom(v as 'early' | 'all')} options={[{ value: 'early', label: 'First 100 ms' }, { value: 'all', label: 'The whole decay' }]} />
        <button type="button" className={'w-chip' + (fixedGain ? ' is-on' : '')} aria-pressed={fixedGain} onClick={() => setFixedGain((v) => !v)}>
          Fixed preamp gain (no level riding)
        </button>
      </div>

      <div className="w-readouts">
        <Readout label="Reverb time (RT60)">{fmtS(ac.rt60)}</Readout>
        <Readout label="Critical distance">{fmtM(ac.rc)}</Readout>
        <Readout label="Direct-to-reverberant">{fmtDb(ac.drr)}</Readout>
        <Readout label="Direct sound arrives">{fmtS(direct.t)}</Readout>
        <Readout label="Gap to first reflection">{fmtS(ir.firstReflection - direct.t)}</Readout>
        <Readout label="Proximity boost at 100 Hz">{pattern === 'omni' ? 'none (omni)' : fmtDb(proximityDb(pattern, pos.d, 100))}</Readout>
        <Readout label="Room modes dominate below">{fmtHz(ac.schroeder)}</Readout>
      </div>
      <p className="rm-note">{ROOMS[roomId].blurb} {fixedGain ? 'Preamp fixed: moving the mic changes the level, as the inverse-square law says.' : 'Preamp automatic: the level is reset for each mic position, as an engineer would, so you hear the balance change rather than the volume.'}</p>
    </Widget>
  ) : (
    <Widget
      kicker="Lab"
      title="Two microphones, one sound"
      caption={
        <>
          The same sound reaches a second microphone (or arrives again off a nearby surface) a little later, because its
          path is longer. Mixed together, the two copies reinforce at some frequencies and cancel at others. The plot is the
          exact frequency response of that sum: a <strong>comb filter</strong>, with notches evenly spaced in hertz (so they
          bunch up at the right of this logarithmic axis). The level and polarity of the second copy set how deep the
          notches are and where they fall.
        </>
      }
    >
      {modes.length > 1 && (
        <div className="w-controls">
          <Segmented label="View" value={mode} onChange={(v) => restart(() => setMode(v as Mode))} options={[{ value: 'room', label: 'One mic in a room' }, { value: 'comb', label: 'Two mics' }]} />
        </div>
      )}
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Segmented label="Source" value={combSource} onChange={(v) => restart(() => setCombSource(v as Source))} options={[{ value: 'noise', label: 'Noise' }, { value: 'tune', label: 'Plucked tune' }, { value: 'clap', label: 'Hand clap' }]} />
        <button type="button" className={'w-chip' + (secondOn ? ' is-on' : '')} aria-pressed={secondOn} onClick={() => setSecondOn((v) => !v)}>
          Second mic on
        </button>
        <button type="button" className={'w-chip' + (invert ? ' is-on' : '')} aria-pressed={invert} onClick={() => setInvert((v) => !v)}>
          Flip its polarity
        </button>
      </div>
      <CombPlot delay={extra / C} g={secondOn ? dbToGain(secondDb) : 0} invert={invert} />
      <div className="w-controls">
        <Slider label="Extra distance" value={extra} min={0} max={3} step={0.01} onChange={setExtra} display={`${Math.round(extra * 100)} cm`} />
        <Slider label="Second mic level" value={secondDb} min={-20} max={0} step={0.5} onChange={setSecondDb} display={fmtDb(secondDb)} />
      </div>
      <div className="w-readouts">
        <Readout label="Delay">{extra > 0 ? `${r2((extra / C) * 1000)} ms` : '0 ms'}</Readout>
        <Readout label="First notch">{!secondOn ? '—' : invert ? (extra > 0 ? '0 Hz (bass cancels)' : 'everything cancels') : extra > 0 ? fmtHz(C / (2 * extra)) : 'none'}</Readout>
        <Readout label="Notch spacing">{extra > 0 && secondOn ? fmtHz(C / extra) : '—'}</Readout>
        <Readout label="Deepest notch">{secondOn ? fmtDb(Math.max(-60, 20 * Math.log10(Math.max(1e-3, 1 - dbToGain(secondDb))))) : '—'}</Readout>
      </div>
    </Widget>
  );
}

// ---- floor plan ----
function FloorPlan({ state, rc }: { state: RoomState; rc: number }) {
  const { L, W } = { L: state.room.L * state.scale, W: state.room.W * state.scale };
  const { src, mic } = positions(state);
  const VW = 680;
  const VH = 190;
  const m = 16;
  const s = Math.min((VW - 2 * m) / L, (VH - 2 * m) / W);
  const ox = (VW - L * s) / 2;
  const oy = (VH - W * s) / 2;
  const X = (x: number) => r2(ox + x * s);
  const Y = (y: number) => r2(oy + y * s);
  const sx = src[0];
  const sy = src[1];
  const mx = mic[0];
  const my = mic[1];
  // first-order side-wall reflections: the source's image in each wall
  const images: [number, number][] = [
    [-sx, sy],
    [2 * L - sx, sy],
    [sx, -sy],
    [sx, 2 * W - sy],
  ];
  const paths = images.map(([ix, iy]) => {
    // the point where the line from the mic to the image crosses the wall
    let px: number;
    let py: number;
    if (ix !== sx) {
      const wx = ix < 0 ? 0 : L;
      const t = (wx - mx) / (ix - mx);
      px = wx;
      py = my + t * (iy - my);
    } else {
      const wy = iy < 0 ? 0 : W;
      const t = (wy - my) / (iy - my);
      py = wy;
      px = mx + t * (ix - mx);
    }
    return `M${X(sx)},${Y(sy)} L${X(px)},${Y(py)} L${X(mx)},${Y(my)}`;
  });
  // polar glyph, axis pointing at the source (−x)
  const p = PATTERNS[state.pattern];
  const R = 15;
  const front: string[] = [];
  const back: string[] = [];
  for (let k = 0; k <= 72; k++) {
    const th = (k / 72) * 2 * Math.PI;
    const g = p.a + p.b * Math.cos(th);
    const rr = Math.abs(g) * R;
    const pt = `${r2(X(mx) - rr * Math.cos(th))},${r2(Y(my) - rr * Math.sin(th))}`;
    (g >= 0 ? front : back).push(pt);
  }
  const polar = `M${front.join(' L')} Z`;
  const backLobe = back.length > 2 ? `M${back.join(' L')} Z` : null;
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="w-plot" role="img" aria-label={`Floor plan: ${fmtM(L)} by ${fmtM(W)} room, source and microphone ${fmtM(mx - sx)} apart`}>
      <defs>
        <clipPath id={`rm-clip-${Math.round(L * 100)}-${Math.round(W * 100)}`}>
          <rect x={X(0)} y={Y(0)} width={r2(L * s)} height={r2(W * s)} />
        </clipPath>
      </defs>
      <rect x={X(0)} y={Y(0)} width={r2(L * s)} height={r2(W * s)} className="rm-room" />
      <g clipPath={`url(#rm-clip-${Math.round(L * 100)}-${Math.round(W * 100)})`}>
        <circle cx={X(sx)} cy={Y(sy)} r={r2(rc * s)} className="rm-rc" />
      </g>
      {paths.map((d, i) => (
        <path key={i} d={d} className="rm-refl" />
      ))}
      <line x1={X(sx)} y1={Y(sy)} x2={X(mx)} y2={Y(my)} className="rm-direct" />
      <path d={polar} className="rm-polar" />
      {backLobe && <path d={backLobe} className="rm-polar is-back" />}
      <circle cx={X(mx)} cy={Y(my)} r={3.5} className="rm-mic" />
      <circle cx={X(sx)} cy={Y(sy)} r={5} className="rm-src" />
      <text x={X(0) + 4} y={Y(0) - 4} className="w-tick">
        {fmtM(L)} × {fmtM(W)} × {fmtM(Math.max(2.2, state.room.H * state.scale))} high
      </text>
      <text x={r2(X(sx))} y={r2(Y(sy) + 18)} textAnchor="middle" className="w-tick">source</text>
    </svg>
  );
}

// ---- echogram ----
function Echogram(props: { ir: Float32Array; direct: { t: number; amp: number }; rt60: number; tail: number; t1: number; zoom: 'early' | 'all' }) {
  const { ir, direct, rt60, tail, t1, zoom } = props;
  const VW = 680;
  const VH = 220;
  const x0 = 44;
  const x1 = VW - 10;
  const y0 = 12;
  const y1 = VH - 26;
  const TOP = 30;
  const BOT = -70;
  const tMax = zoom === 'early' ? 0.1 : Math.max(0.15, Math.min(12, rt60 * 1.1 + direct.t));
  const bins = zoom === 'early' ? 100 : 240;
  const { db, per } = useMemo(() => echogram(ir, 48000, { t: 0, amp: 0 }, tMax, bins), [ir, tMax, bins]);
  const perMs = per * 1000;
  const X = (t: number) => r2(x0 + (t / tMax) * (x1 - x0));
  const Y = (d: number) => r2(y0 + ((TOP - Math.max(BOT, Math.min(TOP, d))) / (TOP - BOT)) * (y1 - y0));
  const dens = db.map((d) => d - 10 * Math.log10(perMs)); // energy per ms
  const dDirect = 20 * Math.log10(direct.amp);
  // Sabine decay line for the tail's energy per ms
  const startDens = 10 * Math.log10((tail * 13.8) / rt60 / 1000);
  const tEnd = Math.min(tMax, t1 + rt60);
  const yEnd = startDens - (60 * (tEnd - t1)) / rt60;
  const ticksT = zoom === 'early' ? [0, 0.02, 0.04, 0.06, 0.08, 0.1] : niceTicks(tMax);
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="w-plot" role="img" aria-label="Echogram: the energy arriving at the microphone over time after a click">
      {[30, 10, -10, -30, -50, -70].map((d) => (
        <g key={d}>
          <line x1={x0} x2={x1} y1={Y(d)} y2={Y(d)} className="stroke-grid" />
          <text x={x0 - 6} y={Y(d) + 4} textAnchor="end" className="w-tick">{d > 0 ? `+${d}` : d}</text>
        </g>
      ))}
      <line x1={x0} x2={x1} y1={Y(0)} y2={Y(0)} className="stroke-grid" strokeWidth={1.6} />
      {ticksT.map((t) => (
        <text key={t} x={X(t)} y={VH - 8} textAnchor="middle" className="w-tick">{fmtS(t)}</text>
      ))}
      <text x={x0} y={y0 - 2} className="w-tick">dB (energy per ms, re the direct sound at 1 m)</text>
      {dens.map((d, i) =>
        d > BOT ? <line key={i} x1={r2(X((i + 0.5) * per))} x2={r2(X((i + 0.5) * per))} y1={Y(BOT)} y2={Y(d)} className="rm-bin" strokeWidth={zoom === 'early' ? 2.4 : 2} /> : null,
      )}
      {direct.t <= tMax && (
        <>
          <line x1={X(direct.t)} x2={X(direct.t)} y1={Y(BOT)} y2={Y(dDirect)} className="rm-dbin" />
          <circle cx={X(direct.t)} cy={Y(dDirect)} r={3.5} className="rm-src" />
          <text x={X(direct.t) + 6} y={Y(dDirect) + (dDirect > TOP - 4 ? 14 : 4)} className="w-tick">direct</text>
        </>
      )}
      {t1 < tMax && <line x1={X(t1)} x2={X(tEnd)} y1={Y(startDens)} y2={Y(yEnd)} className="rm-decay" />}
    </svg>
  );
}

function niceTicks(tMax: number): number[] {
  const steps = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2];
  const step = steps.find((s) => tMax / s <= 6) ?? 2;
  const out: number[] = [];
  for (let t = 0; t <= tMax + 1e-9; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}

// ---- comb filter plot ----
function CombPlot({ delay, g, invert }: { delay: number; g: number; invert: boolean }) {
  const VW = 680;
  const VH = 200;
  const x0 = 40;
  const x1 = VW - 10;
  const y0 = 12;
  const y1 = VH - 24;
  const fLo = 20;
  const fHi = 20000;
  const TOP = 9;
  const BOT = -30;
  const X = (f: number) => r2(x0 + (Math.log(f / fLo) / Math.log(fHi / fLo)) * (x1 - x0));
  const Y = (d: number) => r2(y0 + ((TOP - Math.max(BOT, Math.min(TOP, d))) / (TOP - BOT)) * (y1 - y0));
  // sample densely in log frequency, plus exactly at every notch so the dips are drawn to depth
  const fs: number[] = [];
  for (let k = 0; k <= 900; k++) fs.push(fLo * Math.pow(fHi / fLo, k / 900));
  if (delay > 0) {
    const first = invert ? 0 : 1 / (2 * delay);
    for (let f = first; f <= fHi; f += 1 / delay) if (f >= fLo) fs.push(f);
  }
  fs.sort((a, b) => a - b);
  const d = fs.map((f, i) => `${i ? 'L' : 'M'}${X(f)},${Y(combResponse(f, delay, g, invert))}`).join(' ');
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="w-plot" role="img" aria-label="Frequency response of a sound mixed with a delayed copy of itself">
      {[6, 0, -10, -20, -30].map((v) => (
        <g key={v}>
          <line x1={x0} x2={x1} y1={Y(v)} y2={Y(v)} className="stroke-grid" />
          <text x={x0 - 6} y={Y(v) + 4} textAnchor="end" className="w-tick">{v > 0 ? `+${v}` : v}</text>
        </g>
      ))}
      {[50, 100, 200, 500, 1000, 2000, 5000, 10000].map((f) => (
        <g key={f}>
          <line x1={X(f)} x2={X(f)} y1={y0} y2={y1} className="stroke-grid" />
          <text x={X(f)} y={VH - 8} textAnchor="middle" className="w-tick">{fmtHz(f)}</text>
        </g>
      ))}
      <text x={x0 + 4} y={y0 + 10} className="w-tick">dB, relative to the first mic alone (two equal copies add up to at most +6)</text>
      <path d={d} className="stroke-a thick" />
    </svg>
  );
}
