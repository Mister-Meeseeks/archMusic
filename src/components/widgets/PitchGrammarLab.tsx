// Three pitch grammars that are more than scales (chapter 3.10).
//   raga    — two rāgs with the same five notes (Bhupali, Deshkar) and Yaman,
//             each played as characteristic phrases over a tanpura-like drone.
//             The plot draws the phrase's actual pitch path, slides included;
//             the bars show how long each note is dwelt on.
//   maqam   — maqāmāt assembled from ajnās on a cents ruler with the piano's
//             keys behind them. For Rast, a slider moves the neutral third
//             (and seventh) between minor and major.
//   gamelan — a 16-beat gong cycle: an invented balungan, the peking's
//             anticipating doubling, and the colotomic gongs of a lancaran or
//             ketawang, in example slendro or pelog tunings, with optional
//             Balinese-style paired tuning (ombak).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BALUNGAN,
  COLOTOMY,
  COLO_LABEL,
  LARAS_CENTS,
  MAQAMAT,
  MAQAM_PATH,
  RAGAS,
  SVARA_CENTS,
  SVARA_LABEL,
  balCents,
  maqamAjnas,
  maqamById,
  maqamCents,
  offPiano,
  ragNoteCents,
  ragaById,
  spellMaqamNote,
  svaraMark,
  svaraWeights,
  type ColoForm,
  type ColoInst,
  type Laras,
  type RagNote,
} from '../../lib/grammars';
import { harmonicWave, loop, note, startRun, type Run } from '../../lib/sequence';
import { DEFAULT_SYNTH, synthVoice, type SynthParams } from '../../lib/synth';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type LabMode = 'raga' | 'maqam' | 'gamelan';
const LAB_LABELS: Record<LabMode, string> = { raga: 'Rāg', maqam: 'Maqām', gamelan: 'Gamelan' };

const SA = 220; // middle Sa for the rāg melody (A3)
const centsHz = (base: number, c: number) => base * Math.pow(2, c / 1200);

const OUD: SynthParams = { ...DEFAULT_SYNTH, method: 'string', brightness: 0.62, damping: 0.32, attack: 0.001, decay: 2, sustain: 1, release: 0.25 };

// ------------------------------------------------------------ sound helpers

/** A struck, decaying metal tone: partials [ratio, amplitude, decay seconds]. */
function strike(r: Run, t: number, f: number, partials: [number, number, number][], gain: number, dest: AudioNode = r.bus) {
  const { ctx } = r;
  for (const [ratio, amp, dec] of partials) {
    const fq = f * ratio;
    if (fq > 12000) continue;
    const o = ctx.createOscillator();
    o.frequency.value = fq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * amp, t + 0.004);
    g.gain.setTargetAtTime(0, t + 0.004, dec / 4);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dec * 1.6 + 0.1);
    o.onended = () => g.disconnect();
  }
}
const BAR: [number, number, number][] = [[1, 1, 1.6], [2.76, 0.28, 0.6], [5.4, 0.1, 0.25]];
const PEKING: [number, number, number][] = [[1, 1, 0.9], [2.76, 0.22, 0.35]];
const KENONG: [number, number, number][] = [[1, 1, 2.6], [2.02, 0.25, 1.4], [3.1, 0.08, 0.5]];
const KEMPUL: [number, number, number][] = [[1, 1, 3.2], [1.006, 0.6, 3.2], [2.4, 0.15, 1.2]];
const GONG: [number, number, number][] = [[1, 1, 7], [1.012, 0.8, 7], [2.0, 0.35, 4], [2.9, 0.15, 2]];
const KETHUK: [number, number, number][] = [[1, 1, 0.14], [2.6, 0.3, 0.06]];

// ------------------------------------------------------------ the shared cents ruler

type RulerNote = { c: number; label: string; sub?: string; cls: string; active?: boolean; hollow?: boolean };
function Ruler(props: {
  x0: number;
  x1: number;
  y: number;
  notes: RulerNote[];
  brackets?: { from: number; to: number; label: string; cls: string }[];
  keyNames?: string[];
}) {
  const { x0, x1, y } = props;
  const X = (c: number) => r2(x0 + (c / 1200) * (x1 - x0));
  return (
    <g>
      {Array.from({ length: 13 }, (_, i) => (
        <g key={i}>
          <line x1={X(i * 100)} x2={X(i * 100)} y1={y - 8} y2={y + 8} className="pg-key" />
          {props.keyNames && <text x={X(i * 100)} y={y + 22} textAnchor="middle" className="w-tick">{props.keyNames[i % 12]}</text>}
        </g>
      ))}
      <line x1={x0} x2={x1} y1={y} y2={y} className="stroke-ink" />
      {props.brackets?.map((b, i) => (
        <g key={i}>
          <path d={`M${X(b.from)},${y - 40} v-6 H${X(b.to)} v6`} className={b.cls} />
          <text x={r2((X(b.from) + X(b.to)) / 2)} y={y - 52} textAnchor="middle" className="w-tick">{b.label}</text>
        </g>
      ))}
      {props.notes.map((n, i) => (
        <g key={i}>
          <circle cx={X(n.c)} cy={y} r={n.active ? 8 : 6} className={n.cls + (n.hollow ? ' is-hollow' : '') + (n.active ? ' is-now' : '')} />
          <text x={X(n.c)} y={n.hollow ? y + 52 : y - 14} textAnchor="middle" className={n.hollow ? 'w-tick' : 'pg-note-l'}>{n.label}</text>
          {n.sub && <text x={X(n.c)} y={y + 36} textAnchor="middle" className="w-tick">{n.sub}</text>}
        </g>
      ))}
    </g>
  );
}

// ------------------------------------------------------------ the lab

export default function PitchGrammarLab(props: {
  initialMode?: LabMode;
  modes?: LabMode[];
  raga?: string;
  ragas?: string[];
  maqam?: string;
  maqamat?: string[];
  laras?: Laras;
  form?: ColoForm;
  title?: string;
}) {
  const modes = props.modes ?? ['raga', 'maqam', 'gamelan'];
  const [lab, setLab] = useState<LabMode>(props.initialMode && modes.includes(props.initialMode) ? props.initialMode : modes[0]);
  const [playing, setPlaying] = useState(false);
  const run = useRef<Run | null>(null);
  const cancels = useRef<(() => void)[]>([]);
  const timers = useRef<number[]>([]);

  // rāg
  const ragaList = RAGAS.filter((r) => !props.ragas || props.ragas.includes(r.id));
  const [ragaId, setRagaId] = useState(props.raga && ragaList.some((r) => r.id === props.raga) ? props.raga : ragaList[0].id);
  const [glides, setGlides] = useState(true);
  const [drone, setDrone] = useState(true);
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [nowNote, setNowNote] = useState<number | null>(null);

  // maqām
  const maqList = MAQAMAT.filter((m) => !props.maqamat || props.maqamat.includes(m.id));
  const [maqId, setMaqId] = useState(props.maqam && maqList.some((m) => m.id === props.maqam) ? props.maqam : maqList[0].id);
  const [neutral, setNeutral] = useState(350);
  const [nowCents, setNowCents] = useState<number | null>(null);

  // gamelan
  const [laras, setLaras] = useState<Laras>(props.laras ?? 'slendro');
  const [form, setForm] = useState<ColoForm>(props.form ?? 'lancaran');
  const [layers, setLayers] = useState({ balungan: true, peking: true, gongs: true });
  const [ombak, setOmbak] = useState(false);
  const [bpm, setBpm] = useState(84);
  const [beat, setBeat] = useState<number | null>(null);

  const live = useRef({ ragaId, glides, drone, maqId, neutral, laras, form, layers, ombak, bpm });
  live.current = { ragaId, glides, drone, maqId, neutral, laras, form, layers, ombak, bpm };

  const stop = useCallback(() => {
    run.current?.stop(0.25);
    run.current = null;
    cancels.current.forEach((c) => c());
    cancels.current = [];
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setNowNote(null);
    setNowCents(null);
    setBeat(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [lab, stop]);
  useEffect(() => {
    if (playing) stop();
  }, [ragaId, maqId]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (r: Run, t: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, Math.max(0, (t - r.ctx.currentTime) * 1000)));
  };

  // ---------- rāg playback ----------
  const playRaga = () => {
    const r = startRun(0.15);
    run.current = r;
    const { ctx } = r;
    // tanpura: Pa (below Sa), Sa, Sa, low Sa, plucked in a slow cycle
    const tWave = harmonicWave(ctx, 26, 0.75);
    const tan = [SA * 0.75, SA, SA, SA / 2];
    cancels.current.push(
      loop(r, (t, i) => {
        if (live.current.drone) {
          const f = tan[i % 4];
          note(r, { f, t, dur: 0.35, gain: 0.05, attack: 0.006, release: 7, wave: tWave });
          note(r, { f, t, dur: 0.35, gain: 0.025, attack: 0.006, release: 7, wave: tWave, detune: 4 });
        }
        return 0.85;
      }),
    );
    // melody: a sustained voice; slides are pitch ramps from the previous note
    const mWave = harmonicWave(ctx, 14, 1.05);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    lp.connect(r.bus);
    const BEAT = 0.42;
    let p = 0;
    let k = 0;
    let prevF = SA;
    cancels.current.push(
      loop(r, (t) => {
        const raga = ragaById(live.current.ragaId);
        const phrase = raga.phrases[p % raga.phrases.length];
        if (k >= phrase.length) {
          // breath between phrases
          k = 0;
          p++;
          const next = p % raga.phrases.length;
          at(r, t + BEAT * 1.6, () => setPhraseIdx(next));
          return BEAT * 2;
        }
        const x = phrase[k];
        const f = centsHz(SA, ragNoteCents(x));
        const dur = x.d * BEAT;
        const o = ctx.createOscillator();
        o.setPeriodicWave(mWave);
        const slide = live.current.glides && x.glide;
        if (slide) {
          o.frequency.setValueAtTime(prevF, t);
          o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.28, dur * 0.5));
        } else o.frequency.setValueAtTime(f, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.13, t + (slide ? 0.02 : 0.05));
        g.gain.setValueAtTime(0.13, t + dur * 0.9);
        g.gain.linearRampToValueAtTime(0, t + dur + 0.06);
        o.connect(g).connect(lp);
        o.start(t);
        o.stop(t + dur + 0.1);
        o.onended = () => g.disconnect();
        prevF = f;
        const kk = k;
        const pp = p % raga.phrases.length;
        at(r, t, () => {
          setPhraseIdx(pp);
          setNowNote(kk);
        });
        k++;
        return dur;
      }),
    );
    setPhraseIdx(0);
    setPlaying(true);
  };

  // ---------- maqām playback ----------
  const playMaqam = () => {
    const r = startRun(0.15);
    run.current = r;
    const { ctx } = r;
    const m0 = maqamById(live.current.maqId);
    const tonicHz = 261.63 * Math.pow(2, m0.tonic / 12);
    // drone on the tonic, as a listening aid
    const dWave = harmonicWave(ctx, 8, 1.4);
    const dg = ctx.createGain();
    dg.gain.value = 0;
    dg.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.3);
    dg.connect(r.bus);
    const droneOscs = [tonicHz / 2, tonicHz / 4].map((f, i) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(dWave);
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.06 : 0.07;
      o.connect(g).connect(dg);
      o.start();
      return o;
    });
    cancels.current.push(() => droneOscs.forEach((o) => o.stop(ctx.currentTime + 0.4)));
    cancels.current.push(
      loop(r, () => {
        dg.gain.setTargetAtTime(live.current.drone ? 1 : 0, ctx.currentTime, 0.05);
        return 0.2;
      }, 0.05),
    );
    const EIGHTH = 0.2;
    let i = 0;
    let prevDeg = 0;
    cancels.current.push(
      loop(r, (t) => {
        const L = live.current;
        const m = maqamById(L.maqId);
        const [deg, len] = MAQAM_PATH[i % MAQAM_PATH.length];
        i++;
        if (deg < 0) {
          at(r, t, () => setNowCents(null));
          return len * EIGHTH;
        }
        const descending = deg < prevDeg && deg >= 4;
        const cents = maqamCents(m, { descending, neutral: L.neutral })[deg];
        prevDeg = deg;
        synthVoice(ctx, r.bus, OUD, centsHz(tonicHz, cents), t, len * EIGHTH * 0.95);
        at(r, t, () => setNowCents(cents));
        return len * EIGHTH;
      }),
    );
    setPlaying(true);
  };

  // ---------- gamelan playback ----------
  const playGamelan = () => {
    const r = startRun(0.5); // room for the peking's half-beat anticipation of beat 1
    run.current = r;
    const N1 = 280; // note 1 of the saron, Hz (illustrative)
    let i = 0;
    cancels.current.push(
      loop(r, (t) => {
        const L = live.current;
        const b = i % 16; // 0-based; beat number b+1
        const beatNo = b + 1;
        const B = 60 / L.bpm;
        const bal = BALUNGAN[b];
        const f = centsHz(N1, balCents(bal, L.laras));
        const pair = (fn: (fq: number) => void, fq: number) => {
          fn(fq);
          if (L.ombak) fn(fq + 5.5);
        };
        if (L.layers.balungan) pair((fq) => strike(r, t, fq, BAR, 0.11), f);
        if (L.layers.peking) {
          // the peking plays each coming note twice: half a beat early and on the beat
          const pf = centsHz(N1 * 2, balCents({ n: bal.n }, L.laras));
          pair((fq) => strike(r, t - B / 2, fq, PEKING, 0.05), pf);
          pair((fq) => strike(r, t, fq, PEKING, 0.05), pf);
        }
        if (L.layers.gongs) {
          const c = COLOTOMY[L.form];
          if (c.kethuk.includes(beatNo)) strike(r, t, 210, KETHUK, 0.1);
          if (c.kenong.includes(beatNo)) strike(r, t, centsHz(N1, LARAS_CENTS[L.laras][bal.n]), KENONG, 0.09);
          if (c.kempul.includes(beatNo)) strike(r, t, centsHz(N1 / 2, LARAS_CENTS[L.laras][bal.n]), KEMPUL, 0.1);
          if (c.gong.includes(beatNo)) strike(r, t, 58, GONG, 0.2);
        }
        at(r, t, () => setBeat(beatNo));
        i++;
        return B;
      }, 0.7),
    );
    setPlaying(true);
  };

  const onPlay = () => {
    if (playing) return stop();
    if (lab === 'raga') playRaga();
    else if (lab === 'maqam') playMaqam();
    else playGamelan();
  };

  // ------------------------------------------------------------ render: rāg
  const raga = ragaById(ragaId);
  const phrase = raga.phrases[phraseIdx % raga.phrases.length];
  const weights = svaraWeights(raga);
  const usedCents = raga.phrases.flat().map(ragNoteCents);
  const cMin = Math.min(...usedCents) - 60;
  const cMax = Math.max(...usedCents) + 60;
  const RX0 = 52, RX1 = 660, RY0 = 14, RY1 = 196;
  const totalBeats = phrase.reduce((a, x) => a + x.d, 0);
  const rx = (b: number) => r2(RX0 + (b / totalBeats) * (RX1 - RX0));
  const ry = (c: number) => r2(RY1 - ((c - cMin) / (cMax - cMin)) * (RY1 - RY0));
  const gridLines: { c: number; label: string; s: string }[] = [];
  for (const o of [-1, 0, 1] as const)
    for (const s of raga.svaras) {
      const c = SVARA_CENTS[s] + 1200 * o;
      if (c >= cMin && c <= cMax) gridLines.push({ c, label: svaraMark(s, o), s });
    }
  const segs: { x0: number; x1: number; y: number; prevY: number | null; glide: boolean; k: number }[] = [];
  {
    let b = 0;
    let prev: number | null = null;
    phrase.forEach((x: RagNote, k) => {
      const y = ry(ragNoteCents(x));
      segs.push({ x0: rx(b), x1: rx(b + x.d), y, prevY: prev, glide: !!x.glide && glides, k });
      prev = y;
      b += x.d;
    });
  }

  // ------------------------------------------------------------ render: maqām
  const maq = maqamById(maqId);
  const up = maqamCents(maq, { neutral });
  const down = maq.descendUpper ? maqamCents(maq, { descending: true, neutral }) : null;
  const downOnly = down ? down.filter((c) => !up.includes(c)) : [];
  const keyNames = Array.from({ length: 12 }, (_, i) => ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][(maq.tonic + i) % 12]);
  const maqNotes: RulerNote[] = [
    ...up.map((c, d) => ({
      c,
      label: spellMaqamNote(maq.tonic, d, c),
      sub: Math.abs(offPiano(c)) >= 49.5 ? 'halfway' : Math.abs(offPiano(c)) >= 5 ? `${offPiano(c) > 0 ? '+' : '−'}${Math.round(Math.abs(offPiano(c)))}¢` : undefined,
      cls: d < 4 ? 'pg-dot-a' : 'pg-dot-b',
      active: nowCents === c,
    })),
    ...downOnly.map((c) => ({ c, label: `${spellMaqamNote(maq.tonic, 6, c)} (down)`, cls: 'pg-dot-b', hollow: true, active: nowCents === c })),
  ];

  // ------------------------------------------------------------ render: gamelan
  const colo = COLOTOMY[form];
  const CX = 150, CY = 152, CR = 104;
  const pos = (b: number, rad: number) => {
    const a = ((b % 16) / 16) * 2 * Math.PI - Math.PI / 2; // beat 16 at the top
    return { x: r2(CX + rad * Math.cos(a)), y: r2(CY + rad * Math.sin(a)) };
  };
  const instAt = (b: number): ColoInst[] => (['gong', 'kenong', 'kempul', 'kethuk'] as ColoInst[]).filter((k) => colo[k].includes(b));
  const larasNotes: RulerNote[] = ([1, 2, 3, 5, 6] as const).map((nn) => ({
    c: LARAS_CENTS[laras][nn],
    label: String(nn),
    sub: `${Math.round(LARAS_CENTS[laras][nn])}¢`,
    cls: 'pg-dot-a',
    active: beat != null && BALUNGAN[beat - 1].n === nn,
  }));
  const steps = ([1, 2, 3, 5, 6] as const).map((nn, i, arr) => (i < arr.length - 1 ? LARAS_CENTS[laras][arr[i + 1]] : 1200) - LARAS_CENTS[laras][nn]);

  // ------------------------------------------------------------ captions
  const title =
    props.title ??
    (lab === 'raga' ? 'Same notes, different rāg' : lab === 'maqam' ? 'A maqām built from ajnās' : 'One cycle of a gamelan piece');
  const caption =
    lab === 'raga' ? (
      <>
        The plot is the phrase's real pitch path over time; the lines are the rāg's notes, with the <strong>vādī</strong>{' '}
        (most important note) in orange and the <strong>samvādī</strong> dashed in blue. Slanted segments are slides
        (mīnd). Bars: share of the time spent on each note across all four phrases. Bhupali and Deshkar use exactly the same
        five notes. The phrases here are simplified sketches built from commonly cited movements, tuned to just ratios over Sa; a
        real performance is far richer and its intonation varies.
      </>
    ) : lab === 'maqam' ? (
      <>
        Gray ticks are the piano's keys; dots are the maqām's notes, colored by the jins they belong to, with their distance
        from the nearest key. Step sizes follow the twentieth-century 24-per-octave framework; real performers place the neutral
        notes by ear and by region (Turkish Rast's third is noticeably higher). Hollow dots are notes used mainly on the way
        down. The drone is a listening aid, not part of the tradition.
      </>
    ) : (
      <>
        Read the cycle clockwise from the top: each number is a beat of the <strong>balungan</strong> (core melody, in cipher
        notation; a dot below means the lower octave). Around it are the <strong>colotomic</strong> gongs: t = kethuk, N =
        kenong, P = kempul, G = gong, which sounds once per cycle. The balungan is invented for this lab, and the tunings
        are examples: every gamelan has its own. Paired tuning (ombak) is a Balinese practice, shown here for comparison.
      </>
    );

  return (
    <Widget kicker="Lab" title={title} caption={caption}>
      <div className="w-controls">
        <PlayButton playing={playing} onClick={onPlay} />
        {modes.length > 1 && (
          <Segmented label="Tradition" value={lab} options={modes.map((m) => ({ value: m, label: LAB_LABELS[m] }))} onChange={setLab} />
        )}
      </div>

      {lab === 'raga' && (
        <>
          <div className="w-controls">
            {ragaList.length > 1 && (
              <Segmented label="Rāg" value={ragaId} options={ragaList.map((r) => ({ value: r.id, label: r.name }))} onChange={setRagaId} />
            )}
            <button type="button" className={'w-chip' + (glides ? ' is-on' : '')} aria-pressed={glides} onClick={() => setGlides((g) => !g)}>
              Slides
            </button>
            <button type="button" className={'w-chip' + (drone ? ' is-on' : '')} aria-pressed={drone} onClick={() => setDrone((d) => !d)}>
              Drone (Sa and Pa)
            </button>
          </div>
          <svg className="w-plot" viewBox="0 0 680 210" role="img" aria-label={`Pitch path of phrase ${phraseIdx + 1} of rāg ${raga.name}`}>
            {gridLines.map((g) => (
              <g key={g.c}>
                <line
                  x1={RX0}
                  x2={RX1}
                  y1={ry(g.c)}
                  y2={ry(g.c)}
                  className={g.s === raga.vadi ? 'pg-vadi' : g.s === raga.samvadi ? 'pg-samvadi' : 'pg-grid'}
                />
                <text x={RX0 - 8} y={ry(g.c) + 4} textAnchor="end" className="w-tick">{g.label}</text>
              </g>
            ))}
            {segs.map((s) => (
              <g key={s.k}>
                {s.prevY != null && (
                  <line
                    x1={s.x0}
                    x2={s.glide ? r2(s.x0 + Math.min(14, (s.x1 - s.x0) * 0.5)) : s.x0}
                    y1={s.prevY}
                    y2={s.y}
                    className={s.glide ? 'pg-path' : 'pg-path is-jump'}
                  />
                )}
                <line
                  x1={s.glide ? r2(s.x0 + Math.min(14, (s.x1 - s.x0) * 0.5)) : s.x0}
                  x2={s.x1}
                  y1={s.y}
                  y2={s.y}
                  className={'pg-path' + (playing && nowNote === s.k ? ' is-now' : '')}
                />
              </g>
            ))}
            <text x={RX1} y={RY1 + 12} textAnchor="end" className="w-tick">phrase {(phraseIdx % raga.phrases.length) + 1} of {raga.phrases.length} · time →</text>
          </svg>
          <div className="pg-bars">
            {raga.svaras.map((s) => (
              <div key={s} className="pg-bar-row">
                <span className="pg-bar-label">{SVARA_LABEL[s]}</span>
                <span className="pg-bar-track">
                  <span
                    className={'pg-bar-fill' + (s === raga.vadi ? ' is-vadi' : s === raga.samvadi ? ' is-samvadi' : '')}
                    style={{ width: `${Math.round((weights[s] ?? 0) * 250)}%` }}
                  />
                </span>
                <span className="pg-bar-num">{Math.round((weights[s] ?? 0) * 100)}%</span>
              </div>
            ))}
          </div>
          <div className="w-readouts">
            <Readout label="Ascent">{raga.aroha}</Readout>
            <Readout label="Descent">{raga.avaroha}</Readout>
            <Readout label="Vādī / samvādī">
              {SVARA_LABEL[raga.vadi]} / {SVARA_LABEL[raga.samvadi]}
            </Readout>
            <Readout label="Time of day">{raga.time}</Readout>
          </div>
          <p className="w-tblurb">{raga.blurb}</p>
        </>
      )}

      {lab === 'maqam' && (
        <>
          <div className="w-controls">
            {maqList.length > 1 && (
              <Segmented label="Maqām" value={maqId} options={maqList.map((m) => ({ value: m.id, label: m.name }))} onChange={setMaqId} />
            )}
            <button type="button" className={'w-chip' + (drone ? ' is-on' : '')} aria-pressed={drone} onClick={() => setDrone((d) => !d)}>
              Drone on the tonic
            </button>
          </div>
          {maq.id === 'rast' && (
            <div className="w-controls">
              <Slider
                label="Rast's third"
                min={300}
                max={400}
                step={5}
                value={neutral}
                onChange={setNeutral}
                display={neutral <= 305 ? `${neutral}¢ (minor)` : neutral >= 395 ? `${neutral}¢ (major)` : `${neutral}¢`}
              />
            </div>
          )}
          <svg className="w-plot" viewBox="0 0 680 160" role="img" aria-label={`Notes of maqam ${maq.name} on a cents ruler`}>
            <Ruler
              x0={40}
              x1={640}
              y={96}
              keyNames={keyNames}
              notes={maqNotes}
              brackets={maqamAjnas(maq).map((b) => ({
                from: b.from,
                to: b.to,
                label: `${b.name} jins`,
                cls: b.part === 'lower' ? 'pg-br-a' : 'pg-br-b',
              }))}
            />
          </svg>
          <div className="w-readouts">
            <Readout label="Ascending">{up.map((c, d) => spellMaqamNote(maq.tonic, d, c)).join(' ')}</Readout>
            {down && <Readout label="Descending">{[...down].reverse().map((c, i, a) => spellMaqamNote(maq.tonic, a.length - 1 - i, c)).join(' ')}</Readout>}
            {maq.id === 'rast' && <Readout label="Third">{neutral}¢ (piano: 300 or 400)</Readout>}
          </div>
          <p className="w-tblurb">{maq.blurb}</p>
        </>
      )}

      {lab === 'gamelan' && (
        <>
          <div className="w-controls">
            <Segmented
              label="Tuning"
              value={laras}
              options={[
                { value: 'slendro', label: 'Slendro' },
                { value: 'pelog', label: 'Pelog' },
              ]}
              onChange={setLaras}
            />
            <Segmented
              label="Gong pattern"
              value={form}
              options={[
                { value: 'lancaran', label: 'Lancaran' },
                { value: 'ketawang', label: 'Ketawang' },
              ]}
              onChange={setForm}
            />
          </div>
          <div className="w-controls">
            {(['balungan', 'peking', 'gongs'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={'w-chip' + (layers[k] ? ' is-on' : '')}
                aria-pressed={layers[k]}
                onClick={() => setLayers((L) => ({ ...L, [k]: !L[k] }))}
              >
                {k === 'balungan' ? 'Balungan (saron)' : k === 'peking' ? 'Peking (doubling)' : 'Gongs'}
              </button>
            ))}
            <button type="button" className={'w-chip' + (ombak ? ' is-on' : '')} aria-pressed={ombak} onClick={() => setOmbak((o) => !o)}>
              Paired tuning (ombak)
            </button>
            <Slider label="Tempo" min={50} max={120} step={1} value={bpm} onChange={setBpm} display={`${bpm} beats/min`} />
          </div>
          <svg className="w-plot" viewBox="0 0 680 304" role="img" aria-label="The 16-beat gong cycle with the balungan and colotomic instruments, and the tuning on a cents ruler">
            <circle cx={CX} cy={CY} r={CR} className="pg-ring" />
            <circle cx={CX} cy={CY} r={CR + 30} className="pg-ring is-outer" />
            {BALUNGAN.map((bn, i) => {
              const b = i + 1;
              const p = pos(b, CR);
              const q = pos(b, CR + 30);
              const insts = instAt(b);
              return (
                <g key={b}>
                  <circle cx={p.x} cy={p.y} r={beat === b ? 15 : 12} className={'pg-beat' + (beat === b ? ' is-now' : '')} />
                  <text x={p.x} y={p.y + 4.5} textAnchor="middle" className="pg-cipher">{bn.n}</text>
                  {bn.o === -1 && <circle cx={p.x} cy={p.y + 9} r={1.6} className="pg-dotmark" />}
                  {insts.length > 0 && (
                    <text x={q.x} y={q.y + 4} textAnchor="middle" className={'pg-colo' + (insts.includes('gong') ? ' is-gong' : '')}>
                      {insts.map((k) => COLO_LABEL[k].sym).join('')}
                    </text>
                  )}
                </g>
              );
            })}
            <text x={CX} y={CY - 4} textAnchor="middle" className="w-tick">16 beats</text>
            <text x={CX} y={CY + 12} textAnchor="middle" className="w-tick">gong at the top</text>
            <Ruler x0={330} x1={660} y={150} notes={larasNotes} />
            <text x={330} y={96} className="pg-note-l">{laras === 'slendro' ? 'Slendro (example)' : 'Pelog, five of seven notes (example)'}</text>
            <text x={330} y={112} className="w-tick">gray ticks: the piano's 100¢ steps; the octave is 1200¢</text>
            <text x={330} y={216} className="w-tick">steps: {steps.map((s) => Math.round(s)).join(' · ')} ¢</text>
            <text x={330} y={234} className="w-tick">{form === 'lancaran' ? 'Lancaran: dense gongs, a lively short form' : 'Ketawang: sparser gongs, kenong twice per cycle'}</text>
          </svg>
        </>
      )}
    </Widget>
  );
}
