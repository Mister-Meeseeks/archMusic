// A note under the microscope: play a model instrument note, then look at it
// as a spectrogram (time left to right, frequency upward, darkness = energy)
// with its brightness line (spectral centroid) and loudness envelope, or as
// the individual partials' levels over time. Experiments: reverse the note,
// cut off its attack, give every partial one shared envelope (what a basic
// synthesizer does), or splice another instrument's attack onto it.
//
// Everything shown is computed from what plays: the spectrogram, centroid and
// envelope by a short-time Fourier transform of the rendered samples; the
// partial view from the model's own amplitude tracks (src/lib/envelopes.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startRun, type Run } from '../../lib/sequence';
import {
  CENTROID_GATE,
  CUT_AT,
  INSTRUMENTS,
  SPLICE_AT,
  SR,
  attackTime,
  experiment,
  instrument,
  stft,
  type Experiment,
  type InstrumentId,
  type Rendered,
} from '../../lib/envelopes';
import { PlayButton, Readout, Segmented, Widget, useAudioOwner } from './ui';

const W = 680;
const H = 300;
const L = 44; // left margin
const R = 10;
const TOP = 10;
const SPEC_H = 196; // spectrogram height
const ENV_TOP = TOP + SPEC_H + 14;
const ENV_H = 46;
const AXIS_Y = ENV_TOP + ENV_H + 16;
const F_MAX = 6000;
const DB_RANGE = 70;
const ZOOM = 0.3;

const EXP_LABEL: Record<Experiment, string> = {
  normal: 'As played',
  reverse: 'Reversed',
  cut: 'Attack removed',
  freeze: 'One envelope',
  swap: 'Attack swapped',
};
const EXP_BLURB: Record<Experiment, string> = {
  normal: 'The note as the model plays it.',
  reverse: 'The same samples played backward: the same spectrum, overall, but the time course runs the other way.',
  cut: `The first ${Math.round(CUT_AT * 1000)} ms are cut off and the rest faded in over 30 ms, as in the classic attack-removal experiments.`,
  freeze:
    'Every partial now follows one shared loudness curve, with the note’s average spectrum, and the noise is gone: what a simple synthesizer with one oscillator and one envelope does. The overall loudness curve is unchanged.',
  swap: `The first ${Math.round(SPLICE_AT * 1000)} ms come from another instrument (at this note’s pitch), crossfaded into this note’s body.`,
};
const LEVELS = [
  { value: 0.3, label: 'Soft' },
  { value: 0.6, label: 'Medium' },
  { value: 1, label: 'Loud' },
];
const fmtHz = (f: number | null) => (f == null ? '—' : f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${Math.round(f)} Hz`);
const fmtMs = (s: number) => (s < 0.002 ? 'under 2 ms' : `${Math.round(s * 1000)} ms`);

type View = 'spectrogram' | 'partials';

/** Parse '#rrggbb' or '#rgb' into [r,g,b]. */
function rgb(c: string): [number, number, number] {
  const h = c.trim().replace('#', '');
  if (h.length === 3) return [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16)) as [number, number, number];
  if (h.length >= 6) return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  return [128, 128, 128];
}
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function toBuffer(ctx: BaseAudioContext, data: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, Math.max(1, data.length), SR);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}

export default function EnvelopeLab(props: {
  instruments?: InstrumentId[];
  initial?: InstrumentId;
  experiments?: Experiment[];
  initialExperiment?: Experiment;
  view?: View;
  levels?: boolean;
  title?: string;
}) {
  const ids = props.instruments ?? INSTRUMENTS.map((i) => i.id);
  const exps = props.experiments ?? (['normal', 'reverse', 'cut', 'freeze', 'swap'] as Experiment[]);
  const [inst, setInst] = useState<InstrumentId>(props.initial ?? ids[0]);
  const [exp, setExp] = useState<Experiment>(props.initialExperiment ?? exps[0]);
  const [donor, setDonor] = useState<InstrumentId>(inst === 'piano' ? 'bowed' : 'piano');
  const [level, setLevel] = useState(0.6);
  const [view, setView] = useState<View>(props.view ?? 'spectrogram');
  const [zoom, setZoom] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [head, setHead] = useState<number | null>(null); // playhead, seconds into the shown note
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<Run | null>(null);
  const raf = useRef<number | null>(null);
  const [theme, setTheme] = useState(0);

  useEffect(() => setReady(true), []);
  // Redraw when the site theme changes.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const bump = () => setTheme((t) => t + 1);
    mq.addEventListener('change', bump);
    const mo = new MutationObserver(bump);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => {
      mq.removeEventListener('change', bump);
      mo.disconnect();
    };
  }, []);

  const donors = ids.filter((d) => d !== inst);
  const donorNow = donors.includes(donor) ? donor : donors[0] ?? 'piano';

  const original = useMemo<Rendered | null>(() => (ready ? experiment(inst, level, 'normal') : null), [ready, inst, level]);
  const altered = useMemo<Rendered | null>(
    () => (!ready ? null : exp === 'normal' ? original : experiment(inst, level, exp, donorNow)),
    [ready, inst, level, exp, donorNow, original],
  );
  const span = zoom ? ZOOM : altered?.dur ?? 2;
  const spec = useMemo(() => {
    if (!altered) return null;
    const to = Math.min(altered.samples.length, Math.ceil(span * SR));
    return zoom ? stft(altered.samples, 512, 48, 0, to) : stft(altered.samples, 1024, 256, 0, to);
  }, [altered, zoom, span]);
  const att = useMemo(() => (altered ? attackTime(altered.samples) : 0), [altered]);
  const centroidAt = (t: number) => {
    if (!altered) return null;
    const s = stft(altered.samples, 1024, 1024, Math.floor(t * SR), Math.floor(t * SR) + 1);
    return s.centroid[0] ?? null;
  };
  const cEarly = useMemo(() => centroidAt(0.05), [altered]);
  const cLate = useMemo(() => centroidAt(1.0), [altered]);

  // ---------- audio ----------
  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    setPlaying(false);
    setHead(null);
  }, []);
  useAudioOwner(playing, stop);

  const play = (compare: boolean) => {
    if (!altered || !original) return;
    stop();
    const r = startRun(0.05);
    run.current = r;
    setPlaying(true);
    const items = compare && exp !== 'normal' ? [original, altered] : [altered];
    let t = r.t0;
    const starts: { t: number; it: Rendered }[] = [];
    for (const it of items) {
      const node = r.ctx.createBufferSource();
      node.buffer = toBuffer(r.ctx, it.samples);
      node.connect(r.bus);
      node.start(t);
      starts.push({ t, it });
      t += it.samples.length / SR + 0.45;
    }
    const end = t - 0.45;
    const tick = () => {
      if (run.current !== r) return;
      const now = r.ctx.currentTime;
      if (now > end + 0.05) {
        stop();
        return;
      }
      // The playhead follows the note that's on screen (the altered one).
      const cur = starts[starts.length - 1];
      setHead(now >= cur.t ? now - cur.t : null);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  // Restart-free: changing a setting stops playback so sound and picture never disagree.
  useEffect(() => {
    if (run.current) stop();
  }, [inst, level, exp, donorNow, stop]);

  // ---------- drawing ----------
  useEffect(() => {
    const c = canvas.current;
    if (!c || !altered || !spec) return;
    const g = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(c);
    const col = (v: string) => css.getPropertyValue(v).trim() || '#888';
    const bg = rgb(col('--bg'));
    const ta = rgb(col('--tone-a'));
    const tb = rgb(col('--tone-b'));
    const ink = rgb(col('--ink'));
    g.clearRect(0, 0, W, H);
    g.fillStyle = col('--bg');
    g.fillRect(0, 0, W, H);
    const PW = W - L - R;
    const tx = (t: number) => L + (t / span) * PW;
    g.font = '11px Inter, system-ui, sans-serif';

    if (view === 'spectrogram') {
      // the image
      const img = g.createImageData(PW, SPEC_H);
      let top = -200;
      for (const fr of spec.frames) for (const v of fr) top = Math.max(top, v);
      for (let x = 0; x < PW; x++) {
        const t = (x / PW) * span;
        const j = Math.min(spec.frames.length - 1, Math.max(0, Math.round(t / spec.hop)));
        const fr = spec.frames[j];
        for (let y = 0; y < SPEC_H; y++) {
          const f0 = ((SPEC_H - y - 1) / SPEC_H) * F_MAX;
          const f1 = ((SPEC_H - y) / SPEC_H) * F_MAX;
          let db = -200;
          for (let b = Math.floor(f0 / spec.binHz); b <= Math.max(Math.floor(f0 / spec.binHz), Math.floor(f1 / spec.binHz)); b++) db = Math.max(db, fr[b] ?? -200);
          const v = Math.max(0, Math.min(1, (db - top + DB_RANGE) / DB_RANGE));
          const c3 = v < 0.55 ? mix(bg, ta, v / 0.55) : mix(ta, ink, (v - 0.55) / 0.45);
          const k = (y * PW + x) * 4;
          img.data[k] = c3[0];
          img.data[k + 1] = c3[1];
          img.data[k + 2] = c3[2];
          img.data[k + 3] = 255;
        }
      }
      const off = document.createElement('canvas');
      off.width = PW;
      off.height = SPEC_H;
      off.getContext('2d')!.putImageData(img, 0, 0);
      g.drawImage(off, L, TOP);
      // frequency axis
      g.fillStyle = col('--muted');
      g.strokeStyle = col('--grid');
      g.lineWidth = 1;
      for (const f of [0, 1000, 2000, 3000, 4000, 5000, 6000]) {
        const y = TOP + SPEC_H - (f / F_MAX) * SPEC_H;
        g.fillText(f === 0 ? '0' : `${f / 1000}k`, 8, y + 4);
      }
      // centroid (brightness) line
      g.lineWidth = 2.2;
      g.lineJoin = 'round';
      for (const pass of [0, 1]) {
        g.strokeStyle = pass ? col('--rough') : col('--bg');
        g.lineWidth = pass ? 2 : 5;
        g.beginPath();
        let on = false;
        spec.centroid.forEach((cf, j) => {
          const t = spec.times[j];
          if (cf == null || t < 0 || t > span) {
            on = false;
            return;
          }
          const x = tx(t);
          const y = TOP + SPEC_H - Math.min(1, cf / F_MAX) * SPEC_H;
          if (on) g.lineTo(x, y);
          else g.moveTo(x, y);
          on = true;
        });
        g.stroke();
      }
      g.fillStyle = col('--rough');
      g.fillText('brightness (spectral centroid)', W - R - 172, TOP + 14);
      // loudness envelope strip
      g.fillStyle = col('--muted');
      g.fillText('level', 8, ENV_TOP + 12);
      g.fillText('0 dB', 8, ENV_TOP + 24);
      g.fillText('−60', 8, ENV_TOP + ENV_H);
      g.strokeStyle = col('--grid');
      g.strokeRect(L, ENV_TOP, PW, ENV_H);
      g.beginPath();
      g.moveTo(tx(0), ENV_TOP + ENV_H);
      spec.level.forEach((l, j) => {
        const t = Math.max(0, Math.min(span, spec.times[j]));
        g.lineTo(tx(t), ENV_TOP + ENV_H - Math.max(0, (l + 60) / 60) * ENV_H);
      });
      g.lineTo(tx(span), ENV_TOP + ENV_H);
      g.closePath();
      g.fillStyle = `rgba(${ta.join(',')},0.25)`;
      g.fill();
      g.strokeStyle = col('--tone-a');
      g.lineWidth = 1.5;
      g.stroke();
    } else {
      // partials: each partial's level (dB) over time, from the model itself
      const y0 = TOP;
      const PH = ENV_TOP + ENV_H - TOP;
      const dy = (db: number) => y0 + (-db / 60) * PH;
      g.strokeStyle = col('--grid');
      g.fillStyle = col('--muted');
      for (const db of [0, -20, -40, -60]) {
        g.beginPath();
        g.moveTo(L, dy(db));
        g.lineTo(W - R, dy(db));
        g.stroke();
        g.fillText(db === 0 ? '0 dB' : `${db}`, 8, dy(db) + 4);
      }
      let maxA = 1e-9;
      for (const tr of altered.tracks) for (const a of tr.amp) maxA = Math.max(maxA, a);
      const fs = altered.tracks.map((t) => t.f);
      const lo = Math.log(Math.min(...fs));
      const hi = Math.log(Math.max(...fs));
      // draw high partials first, so the low (usually strongest) ones sit on top
      [...altered.tracks]
        .sort((a, b) => b.f - a.f)
        .forEach((tr) => {
          const u = hi > lo ? (Math.log(tr.f) - lo) / (hi - lo) : 0;
          g.strokeStyle = `rgb(${mix(ta, tb, u).join(',')})`;
          g.lineWidth = u < 0.05 ? 2.4 : 1.3;
          g.beginPath();
          let on = false;
          const step = Math.max(1, Math.floor((altered.ctl * span) / PW / 1.5));
          for (let i = 0; i < tr.amp.length; i += step) {
            const t = i / altered.ctl;
            if (t > span) break;
            const db = 20 * Math.log10(tr.amp[i] / maxA + 1e-12);
            if (db < -60) {
              on = false;
              continue;
            }
            if (on) g.lineTo(tx(t), dy(db));
            else g.moveTo(tx(t), dy(db));
            on = true;
          }
          g.stroke();
        });
      g.fillStyle = col('--tone-a');
      g.fillText('low partials', W - R - 150, TOP + 14);
      g.fillStyle = col('--tone-b');
      g.fillText('high partials', W - R - 78, TOP + 14);
    }

    // time axis and markers
    g.fillStyle = col('--muted');
    const stepT = span <= 0.31 ? 0.05 : 0.5;
    for (let t = 0; t <= span + 1e-6; t += stepT) {
      const x = tx(t);
      g.fillText(span <= 0.31 ? `${Math.round(t * 1000)}` : t.toFixed(1), x - 6, AXIS_Y + 10);
    }
    g.fillText(span <= 0.31 ? 'ms' : 's', W - R - 10, AXIS_Y + 10);
    if (altered.mark != null && altered.mark < span) {
      g.strokeStyle = col('--ink');
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(tx(altered.mark), TOP);
      g.lineTo(tx(altered.mark), ENV_TOP + ENV_H);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = col('--ink');
      g.fillText('splice', tx(altered.mark) + 4, ENV_TOP - 4);
    }
  }, [altered, spec, view, span, theme]);

  const meta = instrument(inst);
  const headX = head != null && head <= span ? `${((L + (head / span) * (W - L - R)) / W) * 100}%` : null;

  return (
    <Widget
      kicker="Lab"
      title={props.title ?? 'A note under the microscope'}
      caption={
        <>
          The <b>spectrogram</b> runs time left to right and frequency upward (0–6 kHz, linear); the stronger a
          frequency, the darker it is (lighter in dark mode), over a {DB_RANGE} dB range. The red line is the
          note’s brightness, its spectral centroid, frame by frame (bins more than {CENTROID_GATE} dB below the
          frame’s peak are ignored). The strip below is the overall level: the amplitude envelope. <b>Partials</b>{' '}
          shows each partial’s level over time, straight from the model, low partials blue and high ones orange.
          The instruments are simplified models built from textbook behavior, not recordings.
        </>
      }
    >
      <div className="w-controls">
        {ids.length > 1 && (
          <Segmented label="Instrument" value={inst} options={ids.map((id) => ({ value: id, label: instrument(id).label }))} onChange={setInst} />
        )}
        {props.levels !== false && <Segmented label="Played" value={level} options={LEVELS} onChange={setLevel} />}
      </div>
      {exps.length > 1 && (
        <div className="w-controls">
          <Segmented label="Experiment" value={exp} options={exps.map((e) => ({ value: e, label: EXP_LABEL[e] }))} onChange={setExp} />
          {exp === 'swap' && donors.length > 0 && (
            <Segmented label="Attack from" value={donorNow} options={donors.map((id) => ({ value: id, label: instrument(id).label }))} onChange={setDonor} />
          )}
        </div>
      )}
      <div className="w-controls">
        <PlayButton playing={playing} onClick={() => (playing ? stop() : play(false))} />
        {exp !== 'normal' && (
          <button type="button" className="w-play small" onClick={() => play(true)} disabled={!altered}>
            <span className="w-play-icon" aria-hidden>
              ▶
            </span>
            Original, then {EXP_LABEL[exp].toLowerCase()}
          </button>
        )}
        <Segmented
          label="View"
          value={view}
          options={[
            { value: 'spectrogram', label: 'Spectrogram' },
            { value: 'partials', label: 'Partials' },
          ]}
          onChange={setView}
        />
        <Segmented
          label="Time"
          value={zoom ? 'z' : 'w'}
          options={[
            { value: 'w', label: 'Whole note' },
            { value: 'z', label: 'First 0.3 s' },
          ]}
          onChange={(v) => setZoom(v === 'z')}
        />
      </div>
      <div className="env-stage">
        <canvas ref={canvas} className="w-canvas" style={{ aspectRatio: `${W} / ${H}` }} aria-label={`${meta.label}, ${EXP_LABEL[exp]}: ${view}`} />
        {headX && <div className="env-head" style={{ left: headX, height: `${((ENV_TOP + ENV_H - TOP) / H) * 100}%`, top: `${(TOP / H) * 100}%` }} />}
      </div>
      <div className="w-readouts">
        <Readout label="Attack (10–90%)">{altered ? fmtMs(att) : '—'}</Readout>
        <Readout label="Brightness at 0.05 s">{fmtHz(cEarly)}</Readout>
        <Readout label="at 1 s">{fmtHz(cLate)}</Readout>
      </div>
      <p className="w-note">
        <b>{meta.label}.</b> {meta.blurb} {exp !== 'normal' && <><b>{EXP_LABEL[exp]}:</b> {EXP_BLURB[exp]}</>}
        {zoom && ' Zoomed in, the analysis uses a shorter window (16 ms instead of 32 ms): sharper in time, blurrier in frequency.'}
      </p>
    </Widget>
  );
}
