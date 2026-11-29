// Improvisation lab (the improvisation chapter, Vol. V). Two views over the
// same referent (a blues, a tune of ii–V–Is, a modal form, or an ālāp over a
// drone), which loops with a rhythm section or a tanpura-like drone:
//
//   listen   a rule-based improviser (src/lib/improv.ts) plays a new chorus
//            every time round. Three dials steer it: how much it draws on a
//            stored vocabulary of licks, how closely it follows the chord of
//            the moment, and how much space it leaves; and whether it plans
//            its phrases around the form's sections
//   play     the reader improvises on an on-screen keyboard (or the computer
//            keyboard) over the same loop. Each key is coloured by its role
//            against the chord sounding right now, so the referent's
//            constraints are visible as they change
//
// The roll shows the referent itself: chord symbols, a guide line at each
// chord tone (resting notes and the rising ceiling in the ālāp), the form's
// sections, and every note coloured by the same classification that the
// readouts count.

import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PARAMS,
  type ImpNote,
  type NoteClass,
  type Params,
  REFERENTS,
  REFERENT_IDS,
  type Referent,
  type ReferentId,
  type Solo,
  YAMAN_REST,
  chordAt,
  classify,
  compVoicing,
  improvise,
  roleLabel,
  sargam,
  stats,
  walkingBass,
} from '../../lib/improv';
import { harmonicWave, loop, note, startRun, type Run } from '../../lib/sequence';
import { playHit } from '../../lib/traditions';
import { midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type Mode = 'listen' | 'play';
const MODE_LABEL: Record<Mode, string> = { listen: 'The improviser', play: 'You improvise' };

const PLO = 55;
const PHI = 84;
const ROW_H = 112;
const TOP = 16;
const KEY_LO = 60; // C4
const KEY_HI = 77; // F5
const KEYMAP = ['a', 'w', 's', 'e', 'd', 'f', 't', 'g', 'y', 'h', 'u', 'j', 'k', 'o', 'l', 'p', ';', "'"];

const pct = (x: number) => `${Math.round(x * 100)}%`;

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 560px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

// ---------- the engine ----------

type Pos = { chorus: number; pos: number };

type Engine = {
  run: Run;
  cancel: () => void;
  /** Audio time at which each chorus started. */
  starts: Map<number, number>;
  where: () => Pos | null;
};

function seedFor(seed: number, chorus: number) {
  return seed * 1009 + chorus * 101 + 17;
}

export default function ImprovLab(props: { referent?: ReferentId; referents?: ReferentId[]; initialMode?: Mode; modes?: Mode[]; title?: string }) {
  const modes = props.modes ?? (['listen', 'play'] as Mode[]);
  const refList = props.referents ?? (props.referent ? [props.referent] : REFERENT_IDS);
  const [mode, setMode] = useState<Mode>(props.initialMode ?? modes[0]);
  const [refId, setRefId] = useState<ReferentId>(props.referent ?? refList[0]);
  const ref = REFERENTS[refId];
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);
  const [seed, setSeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState<Pos | null>(null);
  const [yours, setYours] = useState<{ chorus: number; n: ImpNote }[]>([]);
  const [pressed, setPressed] = useState<number | null>(null);
  const narrow = useNarrow();

  // live values for the scheduler
  const live = useRef({ ref, params, seed, mode });
  live.current = { ref, params, seed, mode };
  const cache = useRef(new Map<string, Solo>());
  const soloFor = useCallback((r: Referent, p: Params, s: number, chorus: number) => {
    const key = `${r.id}|${p.vocab}|${p.adherence}|${p.space}|${p.formPhrasing}|${s}|${chorus}`;
    let solo = cache.current.get(key);
    if (!solo) {
      if (cache.current.size > 200) cache.current.clear();
      solo = improvise(r, p, seedFor(s, chorus));
      cache.current.set(key, solo);
    }
    return solo;
  }, []);

  const engine = useRef<Engine | null>(null);
  const raf = useRef<number | null>(null);
  const padRun = useRef<Run | null>(null);

  const stop = useCallback(() => {
    engine.current?.cancel();
    engine.current?.run.stop(0.15);
    engine.current = null;
    padRun.current?.stop(0.1);
    padRun.current = null;
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setPlaying(false);
    setAt(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [refId, mode, stop]);

  const start = () => {
    const run = startRun(0.15);
    const ctx = run.ctx;
    const lead = harmonicWave(ctx, 7, 1.15);
    const drone = harmonicWave(ctx, 18, 0.85);
    const starts = new Map<number, number>();
    const r0 = live.current.ref;
    let cancel: () => void;
    let where: () => Pos | null;

    if (r0.metered) {
      const total = r0.bars.length * 8;
      const beat = 60 / r0.bpm;
      const slotLen = (pos: number) => beat * (pos % 2 === 0 ? r0.swing : 1 - r0.swing);
      const basses = new Map<number, number[]>();
      cancel = loop(run, (t, i) => {
        const { params: p, seed: s, mode: m } = live.current;
        const chorus = Math.floor(i / total);
        const pos = i % total;
        if (pos === 0) starts.set(chorus, t);
        // rhythm section
        if (pos % 2 === 0) playHit(run, run.bus, { step: 0, voice: 'ride', vel: 0.55 }, t, 0);
        if (pos % 8 === 3 || pos % 8 === 7) playHit(run, run.bus, { step: 0, voice: 'ride', vel: 0.38 }, t, 0);
        if (pos % 8 === 2 || pos % 8 === 6) playHit(run, run.bus, { step: 0, voice: 'hat', vel: 0.35 }, t, 0);
        if (pos % 2 === 0) {
          let b = basses.get(chorus);
          if (!b) basses.set(chorus, (b = walkingBass(r0, seedFor(s, chorus))));
          note(run, { f: midiToHz(b[pos / 2]), t, dur: beat * 0.8, gain: 0.3, attack: 0.008, release: 0.09, wave: harmonicWave(ctx, 6, 1.8) });
        }
        const c = chordAt(r0, pos);
        const compHere = pos === c.start || (c.end - c.start === 8 && pos === c.start + 3 && (chorus + pos) % 3 !== 0);
        if (compHere) playHit(run, run.bus, { step: 0, voice: 'piano', vel: 0.55, midi: compVoicing(c) }, t, beat * 0.5);
        // the improviser
        if (m === 'listen') {
          const solo = soloFor(r0, p, s, chorus);
          for (const n of solo.notes) {
            if (n.t !== pos) continue;
            note(run, { f: midiToHz(n.midi), t, dur: Math.max(0.08, (n.dur * beat) / 2 - 0.04), gain: 0.2, attack: 0.012, release: 0.12, wave: lead });
          }
        }
        return slotLen(pos);
      });
      where = () => {
        const now = ctx.currentTime;
        let best: Pos | null = null;
        for (const [ch, t0] of starts) if (now >= t0 && (!best || ch > best.chorus)) best = { chorus: ch, pos: (now - t0) / (beat / 2) };
        return best;
      };
    } else {
      // ālāp: a tick every 0.1 s; a tanpura-like drone (Pa Ṡ Ṡ S) and the solo
      const TICK = 0.1;
      let chorus = 0;
      let cStart = 0;
      let solo = soloFor(r0, live.current.params, live.current.seed, 0);
      const sa = 60 + r0.key;
      const droneNotes = [sa - 5, sa, sa, sa - 12];
      let nextPluck = 0;
      let k = 0;
      cancel = loop(run, (t, i) => {
        const time = i * TICK;
        if (i === 0) starts.set(0, t);
        if (time - cStart >= solo.length) {
          chorus += 1;
          cStart = time;
          starts.set(chorus, t);
        }
        solo = soloFor(r0, live.current.params, live.current.seed, chorus);
        const local = time - cStart;
        if (time >= nextPluck) {
          const m = droneNotes[k % 4];
          note(run, { f: midiToHz(m), t, dur: 0.05, gain: k % 4 === 3 ? 0.16 : 0.11, attack: 0.01, release: 4.2, wave: drone });
          k += 1;
          nextPluck += k % 4 === 0 ? 1.6 : 1.1;
        }
        if (live.current.mode === 'listen') {
          for (const n of solo.notes) {
            if (n.t >= local && n.t < local + TICK) note(run, { f: midiToHz(n.midi), t: t + (n.t - local), dur: Math.max(0.1, n.dur - 0.06), gain: 0.2, attack: 0.07, release: 0.35, wave: lead });
          }
        }
        return TICK;
      });
      where = () => {
        const now = ctx.currentTime;
        let best: Pos | null = null;
        for (const [ch, t0] of starts) if (now >= t0 && (!best || ch > best.chorus)) best = { chorus: ch, pos: now - t0 };
        return best;
      };
    }
    engine.current = { run, cancel, starts, where };
    const tick = () => {
      const w = engine.current?.where() ?? null;
      setAt(w);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    setPlaying(true);
  };

  // ----- the reader's notes
  const playPad = useCallback(
    (midi: number) => {
      const e = engine.current;
      let run = e?.run ?? padRun.current;
      if (!run || run.stopped()) {
        run = startRun(0.02);
        padRun.current = run;
      }
      const r = live.current.ref;
      note(run, { f: midiToHz(midi), t: run.ctx.currentTime + 0.005, dur: r.metered ? 0.22 : 0.6, gain: 0.22, attack: 0.01, release: r.metered ? 0.15 : 0.4, wave: harmonicWave(run.ctx, 7, 1.15) });
      setPressed(midi);
      window.setTimeout(() => setPressed((p) => (p === midi ? null : p)), 180);
      const w = e?.where();
      if (!w) return;
      const total = r.metered ? r.bars.length * 8 : 0;
      const slot = r.metered ? Math.round(w.pos) % total : 0;
      const n: ImpNote = { t: w.pos, dur: r.metered ? 1 : 0.6, midi, cls: classify(r, midi, slot), strong: r.metered ? slot % 2 === 0 : false };
      setYours((ys) => [...ys.filter((y) => y.chorus >= w.chorus - 1), { chorus: w.chorus, n }]);
    },
    [],
  );

  useEffect(() => {
    if (mode !== 'play') return;
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!engine.current) return;
      const k = KEYMAP.indexOf(ev.key.toLowerCase());
      if (k < 0) return;
      ev.preventDefault();
      playPad(KEY_LO + k);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [mode, playPad]);

  // ----- what to draw
  const chorus = at?.chorus ?? 0;
  const solo = useMemo(() => soloFor(ref, params, seed, chorus), [soloFor, ref, params, seed, chorus]);
  const total = ref.metered ? ref.bars.length * 8 : solo.length;
  const shownNotes: ImpNote[] = mode === 'listen' ? solo.notes : yours.filter((y) => y.chorus === chorus).map((y) => y.n);
  const ghostNotes: ImpNote[] = mode === 'play' ? yours.filter((y) => y.chorus === chorus - 1).map((y) => y.n) : [];
  const allYours = yours.map((y) => y.n);
  const st = stats(ref, mode === 'listen' ? solo.notes : allYours, mode === 'listen' ? solo.phrases : undefined);
  const nowSlot = at && ref.metered ? Math.floor(at.pos) % total : 0;

  const set = (k: keyof Params) => (v: number) => setParams((p) => ({ ...p, [k]: v / 100 }));

  const legend = (
    <div className="w-chips im-legend" aria-hidden>
      <span className="im-key-chip">
        <i className="im-sw im-anchor" />
        {ref.metered ? 'chord tone' : 'resting note (S G P N)'}
      </span>
      <span className="im-key-chip">
        <i className="im-sw im-scale" />
        {ref.metered ? 'scale tone' : 'other rāg note'}
      </span>
      {ref.id === 'blues' && (
        <span className="im-key-chip">
          <i className="im-sw im-blue" />
          blue note
        </span>
      )}
      <span className="im-key-chip">
        <i className="im-sw im-outside" />
        outside
      </span>
      {mode === 'listen' && (
        <span className="im-key-chip">
          <i className="im-sw im-scale is-lick" />
          from the vocabulary
        </span>
      )}
    </div>
  );

  const caption =
    mode === 'listen' ? (
      <>
        A toy improviser, not a model of any real player. Each chorus it plans phrases (the faint bands), then fills each phrase either with a stored figure from a vocabulary of about a dozen licks, transposed to the chord, or note by note: a walk that prefers steps, drifts back toward the middle of its range, and weights each candidate note by its role in the chord sounding at that moment. <strong>Follow</strong> sets how often it consults the chord of the moment rather than the key of the first chord. The guide lines are the current chord's tones; every note is coloured by its role against the chord actually sounding.{' '}
        {!ref.metered && 'In the ālāp, “follow” means the rāg’s grammar (avoiding Sa and Pa on the way up, and the raised Ma) and the dashed line is the register ceiling, which rises phrase by phrase. The lab plays plain tones: the slides and ornaments that are the life of a real ālāp are left out.'}
      </>
    ) : (
      <>
        Press <strong>Play</strong>, then improvise on the keys (tap them, or use the computer keyboard: A W S E D F T G Y H U J K O L P ; ’ from C up to F). Each key is coloured by its role against the chord sounding right now, so the colours shift with the changes. Your notes appear on the roll as you play them; the previous chorus stays faintly visible. The readouts count everything you've played since you last cleared.
      </>
    );

  return (
    <Widget title={props.title ?? 'Improvising over a referent'} kicker="Lab" caption={caption}>
      {modes.length > 1 && <Segmented label="View" value={mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={setMode} />}
      {refList.length > 1 && (
        <Segmented
          label="Referent"
          value={refId}
          options={refList.map((id) => ({ value: id, label: REFERENTS[id].label }))}
          onChange={(v) => {
            setRefId(v);
            setYours([]);
          }}
        />
      )}
      <p className="w-note">{ref.blurb}</p>
      <div className="w-controls">
        <PlayButton playing={playing} onClick={() => (playing ? stop() : start())} />
        {mode === 'listen' && (
          <button type="button" className="w-chip" onClick={() => setSeed((s) => s + 1)}>
            New solo
          </button>
        )}
        {mode === 'play' && (
          <button type="button" className="w-chip" onClick={() => setYours([])}>
            Clear
          </button>
        )}
        <span className="w-label">{playing ? (ref.metered ? `Chorus ${chorus + 1}` : `Ālāp ${chorus + 1}`) : ref.metered ? `${ref.bpm} bpm, swung` : 'unmetered'}</span>
      </div>
      {mode === 'listen' && (
        <div className="w-controls w-stack">
          <Slider label="Vocabulary" min={0} max={100} step={5} value={Math.round(params.vocab * 100)} onChange={set('vocab')} display={params.vocab < 0.05 ? 'none' : params.vocab > 0.95 ? 'whenever it fits' : pct(params.vocab)} />
          <Slider label={ref.metered ? 'Follow changes' : 'Follow the rāg'} min={0} max={100} step={5} value={Math.round(params.adherence * 100)} onChange={set('adherence')} display={pct(params.adherence)} />
          <Slider label="Space" min={0} max={100} step={5} value={Math.round(params.space * 100)} onChange={set('space')} display={pct(params.space)} />
          {ref.metered && (
            <Segmented
              label="Phrasing"
              value={params.formPhrasing ? 'form' : 'free'}
              options={[
                { value: 'form', label: 'With the form' },
                { value: 'free', label: 'Ignoring it' },
              ]}
              onChange={(v) => setParams((p) => ({ ...p, formPhrasing: v === 'form' }))}
            />
          )}
        </div>
      )}
      {legend}
      <Roll refr={ref} solo={solo} notes={shownNotes} ghost={ghostNotes} showPlan={mode === 'listen'} head={at ? at.pos : null} narrow={narrow} />
      {mode === 'play' && <Keys refr={ref} slot={nowSlot} pressed={pressed} onPress={playPad} narrow={narrow} active={playing} />}
      <div className="w-readouts">
        <Readout label="Notes">{st.notes}</Readout>
        {mode === 'listen' && <Readout label="From vocabulary">{pct(st.fromVocab)}</Readout>}
        <Readout label={ref.metered ? 'On-beat chord tones' : 'Phrases ending on a resting note'}>{st.notes ? pct(st.anchored) : '—'}</Readout>
        {ref.id === 'blues' && <Readout label="Blue notes">{st.notes ? pct(st.blue) : '—'}</Readout>}
        <Readout label="Outside">{st.notes ? pct(st.outside) : '—'}</Readout>
        {mode === 'listen' && <Readout label="Licks used">{solo.licks.length ? [...new Set(solo.licks.map((l) => l.name))].join(', ') : 'none'}</Readout>}
      </div>
    </Widget>
  );
}

// ---------- the roll ----------

function Roll(props: { refr: Referent; solo: Solo; notes: ImpNote[]; ghost: ImpNote[]; showPlan: boolean; head: number | null; narrow: boolean }) {
  const { refr: ref, solo } = props;
  const W = props.narrow ? 400 : 640;
  const X0 = ref.metered ? 6 : 26;
  const X1 = W - 6;
  const metered = ref.metered;
  const total = metered ? ref.bars.length * 8 : solo.length;
  const perRow = metered ? 32 : Math.ceil(solo.length / 3);
  const rows = Math.ceil(total / perRow);
  const H = rows * ROW_H + 4;
  const xw = (X1 - X0) / perRow;
  const ph = ROW_H - TOP - 10;
  const rowOf = (t: number) => Math.min(rows - 1, Math.floor(t / perRow));
  const xOf = (t: number) => r2(X0 + (t - rowOf(t) * perRow) * xw);
  const yOf = (row: number, m: number) => r2(row * ROW_H + TOP + ((PHI - m) / (PHI - PLO)) * ph);
  const els: ReactElement[] = [];

  for (let row = 0; row < rows; row++) {
    const y0 = row * ROW_H;
    els.push(<rect key={`bg${row}`} x={X0} y={y0 + TOP - 2} width={r2(X1 - X0)} height={ph + 4} className="im-row" />);
  }

  if (metered) {
    // chord spans, guide lines, bar lines, sections
    let s = 0;
    while (s < total) {
      const c = chordAt(ref, s);
      const row = rowOf(s);
      const xa = xOf(s);
      const xb = r2(xa + (c.end - c.start) * xw);
      for (let m = PLO; m <= PHI; m++) {
        if (!c.tones.includes((((m - c.chord.root) % 12) + 12) % 12)) continue;
        els.push(<line key={`g${s}-${m}`} x1={xa} x2={xb} y1={yOf(row, m)} y2={yOf(row, m)} className={(m - c.chord.root) % 12 === 0 ? 'im-guide is-root' : 'im-guide'} />);
      }
      els.push(
        <text key={`c${s}`} x={r2(xa + 3)} y={row * ROW_H + TOP - 5} className="im-chord">
          {c.chord.sym}
        </text>,
      );
      s = c.end;
    }
    const isSec = (b: number) => b === 0 || b === ref.bars.length || ref.sections.some((sc) => sc.bar === b);
    for (let b = 0; b < ref.bars.length; b++) {
      const row = rowOf(b * 8);
      const x = xOf(b * 8);
      els.push(<line key={`b${b}`} x1={x} x2={x} y1={row * ROW_H + TOP - 2} y2={row * ROW_H + TOP + ph + 2} className={isSec(b) ? 'im-bar is-sec' : 'im-bar'} />);
    }
    for (let row = 0; row < rows; row++) {
      const b = Math.min(ref.bars.length, ((row + 1) * perRow) / 8);
      els.push(<line key={`be${row}`} x1={X1} x2={X1} y1={row * ROW_H + TOP - 2} y2={row * ROW_H + TOP + ph + 2} className={isSec(b) ? 'im-bar is-sec' : 'im-bar'} />);
    }
    for (const sc of ref.sections) {
      const t = sc.bar * 8;
      els.push(
        <text key={`s${sc.bar}`} x={r2(xOf(t) + 3)} y={rowOf(t) * ROW_H + TOP + ph + 9} className="im-sec">
          {sc.label}
        </text>,
      );
    }
  } else {
    // resting notes as guides, labelled in sargam; the ceiling per phrase
    for (let row = 0; row < rows; row++) {
      for (let m = PLO; m <= PHI; m++) {
        const d = (((m - ref.key) % 12) + 12) % 12;
        if (!YAMAN_REST.includes(d) || m < ref.lo || m > ref.hi) continue;
        els.push(<line key={`g${row}-${m}`} x1={X0} x2={X1} y1={yOf(row, m)} y2={yOf(row, m)} className={d === 0 ? 'im-guide is-root' : 'im-guide'} />);
        els.push(
          <text key={`l${row}-${m}`} x={X0 - 4} y={yOf(row, m) + 3} className="im-sec" textAnchor="end">
            {sargam(ref, m)}
          </text>,
        );
      }
    }
    for (const [i, c] of (solo.ceilings ?? []).entries()) {
      if (!props.showPlan) break;
      const ra = rowOf(c.start);
      const rb = rowOf(Math.max(c.start, c.end - 0.01));
      for (let row = ra; row <= rb; row++) {
        const xa = row === ra ? xOf(c.start) : X0;
        const xb = row === rb ? xOf(c.end) : X1;
        els.push(<line key={`ce${i}-${row}`} x1={xa} x2={xb} y1={yOf(row, c.midi) - 3} y2={yOf(row, c.midi) - 3} className="im-ceil" />);
      }
    }
    for (let row = 0; row < rows; row++) {
      const s0 = row * perRow;
      els.push(
        <text key={`ts${row}`} x={X0 + 2} y={row * ROW_H + TOP - 5} className="im-chord">
          {`${Math.round(s0)} s`}
        </text>,
      );
    }
  }

  // phrase plan
  if (props.showPlan) {
    solo.phrases.forEach((p, i) => {
      const ra = rowOf(p.start);
      const rb = rowOf(Math.max(p.start, p.end - 0.01));
      for (let row = ra; row <= rb; row++) {
        const xa = row === ra ? xOf(p.start) : X0;
        const xb = row === rb ? xOf(p.end) : X1;
        els.push(<rect key={`p${i}-${row}`} x={xa} y={row * ROW_H + TOP + ph - 3} width={r2(Math.max(1, xb - xa))} height={4} rx={2} className="im-phrase" />);
      }
    });
  }

  const drawNote = (n: ImpNote, key: string, ghost: boolean) => {
    const row = rowOf(n.t);
    const x = xOf(n.t);
    const w = Math.max(2, Math.min(n.dur * xw, X1 - x) - 1);
    return <rect key={key} x={x} y={yOf(row, n.midi) - 2.5} width={r2(w)} height={5} rx={1.5} className={`im-n im-${n.cls}${n.lick !== undefined && props.showPlan ? ' is-lick' : ''}${ghost ? ' is-ghost' : ''}`} />;
  };
  props.ghost.forEach((n, i) => els.push(drawNote(n, `gh${i}`, true)));
  props.notes.forEach((n, i) => els.push(drawNote(n, `n${i}`, false)));

  // lick brackets
  if (props.showPlan) {
    solo.licks.forEach((l, i) => {
      const row = rowOf(l.start);
      const xa = xOf(l.start);
      const xb = Math.min(X1, r2(xa + (l.end - l.start) * xw - 1));
      const y = yOf(row, l.top) - 6;
      els.push(<path key={`lk${i}`} d={`M${xa},${y + 2} V${y} H${xb} V${y + 2}`} className="im-lick" />);
      if (!props.narrow || xb - xa > 40) {
        els.push(
          <text key={`lt${i}`} x={xa} y={y - 2} className="im-lick-t">
            {l.name}
          </text>,
        );
      }
    });
  }

  if (props.head !== null) {
    const t = metered ? props.head % total : Math.min(props.head, total);
    const row = rowOf(t);
    const x = xOf(t);
    els.push(<line key="head" x1={x} x2={x} y1={row * ROW_H + TOP - 2} y2={row * ROW_H + TOP + ph + 2} className="im-head" />);
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot im-roll" role="img" aria-label={`A roll of the ${ref.label} referent with the improvised notes coloured by their role`}>
      {els}
    </svg>
  );
}

// ---------- the keyboard ----------

const BLACK = new Set([1, 3, 6, 8, 10]);

function Keys(props: { refr: Referent; slot: number; pressed: number | null; onPress: (m: number) => void; narrow: boolean; active: boolean }) {
  const { refr: ref } = props;
  const W = props.narrow ? 400 : 640;
  const whites: number[] = [];
  for (let m = KEY_LO; m <= KEY_HI; m++) if (!BLACK.has(m % 12)) whites.push(m);
  const ww = W / whites.length;
  const H = props.narrow ? 120 : 130;
  const bh = H * 0.6;
  const keyCls = (m: number): NoteClass => classify(ref, m, props.slot);
  const label = (m: number) => roleLabel(ref, m, props.slot);
  const white = whites.map((m, i) => {
    const cls = keyCls(m);
    return (
      <g key={m} onPointerDown={(e) => { e.preventDefault(); props.onPress(m); }} className="im-kg">
        <rect x={r2(i * ww + 1)} y={1} width={r2(ww - 2)} height={H - 2} rx={4} className={`im-k is-white k-${cls}${props.pressed === m ? ' is-down' : ''}`} />
        <text x={r2(i * ww + ww / 2)} y={H - 22} className="im-k-role" textAnchor="middle">{label(m)}</text>
        {!props.narrow && <text x={r2(i * ww + ww / 2)} y={H - 8} className="im-k-key" textAnchor="middle">{KEYMAP[m - KEY_LO].toUpperCase()}</text>}
      </g>
    );
  });
  const black: ReactElement[] = [];
  for (let m = KEY_LO; m <= KEY_HI; m++) {
    if (!BLACK.has(m % 12)) continue;
    const i = whites.filter((w) => w < m).length;
    const x = i * ww - ww * 0.32;
    const cls = keyCls(m);
    black.push(
      <g key={m} onPointerDown={(e) => { e.preventDefault(); props.onPress(m); }} className="im-kg">
        <rect x={r2(x)} y={1} width={r2(ww * 0.64)} height={r2(bh)} rx={3} className={`im-k is-black k-${cls}${props.pressed === m ? ' is-down' : ''}`} />
        <text x={r2(x + ww * 0.32)} y={r2(bh - 8)} className="im-k-role is-on-black" textAnchor="middle">{label(m)}</text>
      </g>,
    );
  }
  return (
    <div className={'im-keys-wrap' + (props.active ? '' : ' is-idle')}>
      <svg viewBox={`0 0 ${W} ${H}`} className="im-keys" role="group" aria-label="Keyboard from C to F: each key coloured by its role against the current chord">
        {white}
        {black}
      </svg>
      {!props.active && <p className="w-note im-hint">Press Play to start the loop, then play along. Keys sound without the loop too, but notes are only recorded while it runs.</p>}
    </div>
  );
}
