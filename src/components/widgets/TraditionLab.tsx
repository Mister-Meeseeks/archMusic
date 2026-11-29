// TraditionLab: layered reference patterns from several rhythmic traditions
// (chapter 2.6). One repeating cycle per tradition, drawn either as a circle
// (one ring per part, the reference pattern outermost, beat spokes, the
// cycle's first beat at the top) or as an editable step grid. Parts can be
// muted, soloed, and (for the clave) switched between versions. A counting
// click can mark the felt beat.
//
// The pattern data, timing, and sounds live in src/lib/traditions.ts; this
// file only schedules and draws. Everything drawn comes from the same state
// that schedules the audio.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loop, startRun, type Run } from '../../lib/sequence';
import { swingRatio } from '../../lib/rhythm';
import { TRADITIONS, beatsOf, groupStarts, playCount, playHit, stepDur, stepPos, type Hit, type Part, type Tradition } from '../../lib/traditions';
import { PlayButton, Readout, Segmented, Slider, Widget, r2, useAudioOwner } from './ui';

type View = 'circle' | 'grid';

const COLORS = ['var(--tone-a)', 'var(--tone-b)', 'var(--match)', 'var(--c-check)', 'var(--rough)', 'var(--muted)'];

const clone = (parts: Part[]) => parts.map((p) => ({ ...p, hits: p.hits.map((h) => ({ ...h })) }));

export default function TraditionLab(props: {
  /** Starting tradition id: bell, son, jazz, funk, tintal, tihai, adi, adi3, techno. */
  preset?: string;
  /** Which traditions to offer (default: all). */
  presets?: string[];
  view?: View;
  /** Start with the counting click on. */
  count?: boolean;
  title?: string;
}) {
  const offered = useMemo(() => {
    const ids = props.presets ?? TRADITIONS.map((t) => t.id);
    return ids.map((id) => TRADITIONS.find((t) => t.id === id)).filter((t): t is Tradition => !!t);
  }, [props.presets]);
  const first = offered.find((t) => t.id === props.preset) ?? offered[0];

  const [tradId, setTradId] = useState(first.id);
  const trad = offered.find((t) => t.id === tradId) ?? first;
  const [parts, setParts] = useState<Part[]>(() => clone(first.parts));
  const [muted, setMuted] = useState<Set<string>>(() => new Set(first.parts.filter((p) => p.muted).map((p) => p.id)));
  const [solo, setSolo] = useState<string | null>(null);
  const [alt, setAlt] = useState<Record<string, string>>({});
  const [bpm, setBpm] = useState(first.bpm);
  const [swing, setSwing] = useState(2 / 3);
  const [count, setCount] = useState(!!props.count);
  const [view, setView] = useState<View>(props.view ?? 'circle');
  const [edited, setEdited] = useState(false);

  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<{ step: number; frac: number } | null>(null);

  const audible = (id: string) => (solo ? solo === id : !muted.has(id));

  const live = useRef({ trad, parts, muted, solo, bpm, swing, count });
  live.current = { trad, parts, muted, solo, bpm, swing, count };

  const run = useRef<Run | null>(null);
  const marks = useRef<{ t: number; step: number; dur: number }[]>([]);
  const raf = useRef(0);

  const stop = useCallback(() => {
    run.current?.stop(0.05);
    run.current = null;
    cancelAnimationFrame(raf.current);
    marks.current = [];
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);

  const choose = (id: string) => {
    const t = offered.find((x) => x.id === id);
    if (!t) return;
    setTradId(id);
    setParts(clone(t.parts));
    setMuted(new Set(t.parts.filter((p) => p.muted).map((p) => p.id)));
    setSolo(null);
    setAlt({});
    setBpm(t.bpm);
    setEdited(false);
  };

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.1, 0.8);
    run.current = r;
    marks.current = [];
    loop(r, (t, i) => {
      const p = live.current;
      const N = p.trad.steps;
      const step = i % N;
      const sw = p.trad.swing ? p.swing : undefined;
      const d = stepDur(step, p.trad, p.bpm, sw);
      const on = (id: string) => (p.solo ? p.solo === id : !p.muted.has(id));
      for (const part of p.parts) {
        if (!on(part.id)) continue;
        for (const h of part.hits) if (h.step === step) playHit(r, r.bus, h, t, d * (h.len ?? 1));
      }
      if (p.count && step % p.trad.stepsPerBeat === 0) playCount(r, r.bus, t, step === 0);
      marks.current.push({ t, step, dur: d });
      if (marks.current.length > 400) marks.current.splice(0, 200);
      return d;
    });
    const frame = () => {
      if (!run.current) return;
      const tn = r.ctx.currentTime;
      let cur: { t: number; step: number; dur: number } | null = null;
      for (const m of marks.current) if (m.t <= tn) cur = m;
      if (cur) setNow({ step: cur.step, frac: Math.min(1, (tn - cur.t) / cur.dur) });
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    setPlaying(true);
  };

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const toggleMute = (id: string) =>
    setMuted((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const chooseAlt = (part: Part, altId: string) => {
    const a = part.alts?.find((x) => x.id === altId);
    if (!a) return;
    setAlt((s) => ({ ...s, [part.id]: altId }));
    setParts((ps) => ps.map((p) => (p.id === part.id ? { ...p, hits: a.hits.map((h) => ({ ...h })) } : p)));
  };

  const toggleCell = (partId: string, step: number) => {
    setParts((ps) =>
      ps.map((p) => {
        if (p.id !== partId) return p;
        const has = p.hits.some((h) => h.step === step);
        return { ...p, hits: has ? p.hits.filter((h) => h.step !== step) : [...p.hits, { ...p.add, step }] };
      }),
    );
    setEdited(true);
  };

  const beats = beatsOf(trad);
  const curBeat = now ? Math.floor(now.step / trad.stepsPerBeat) : null;
  const cycleSec = beats * (60 / bpm);
  const marker = curBeat === null ? null : trad.markers?.find((m) => m.beat === curBeat);
  const ref = parts.find((p) => p.reference);

  const caption: ReactNode = (
    <>
      One cycle of the tradition, repeating. {view === 'circle' ? (
        <>
          Time runs clockwise from the top, where the cycle starts ({trad.one}). Each ring is one part; the outer ring
          is the <strong>reference pattern</strong>. Spokes mark the beats, heavier where a bar or a tāla section
          begins; labels outside the circle are the hand gestures of a tāla.
        </>
      ) : (
        <>
          Each row is one part and each column one step of the cycle; shaded columns are beats, and heavier lines start
          a bar or a tāla section. Click cells to add or remove notes.
        </>
      )}{' '}
      Pale, hollow dots are soft (ghost) strokes. The patterns are simplified teaching versions: the reference
      patterns are the standard ones, but the supporting parts are illustrations, and in real performance most of
      them vary.
    </>
  );

  return (
    <Widget kicker="Lab" title={props.title ?? 'Rhythmic traditions'} caption={caption}>
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        {offered.length > 1 && (
          <Segmented label="Tradition" value={tradId} options={offered.map((t) => ({ value: t.id, label: t.label }))} onChange={choose} />
        )}
      </div>
      <p className="w-note">{trad.blurb}</p>

      {view === 'circle' ? (
        <CircleView trad={trad} parts={parts} audible={audible} now={now} swing={trad.swing ? swing : undefined} />
      ) : (
        <GridView trad={trad} parts={parts} audible={audible} now={now} onCell={toggleCell} />
      )}

      <div className="w-controls">
        <div className="w-chips" aria-label="Parts: click to mute or unmute">
          {parts.map((p, k) => (
            <span key={p.id} style={{ display: 'inline-flex', gap: '0.15rem' }}>
              <button
                type="button"
                className={'w-chip' + (audible(p.id) ? ' is-on' : '')}
                aria-pressed={!muted.has(p.id)}
                title={p.role}
                onClick={() => toggleMute(p.id)}
                style={{ borderLeft: `4px solid ${COLORS[k % COLORS.length]}` }}
              >
                {p.label}
              </button>
              <button
                type="button"
                className={'w-chip' + (solo === p.id ? ' is-on' : '')}
                aria-pressed={solo === p.id}
                aria-label={`Solo ${p.label}`}
                onClick={() => setSolo((s) => (s === p.id ? null : p.id))}
              >
                S
              </button>
            </span>
          ))}
        </div>
      </div>
      <ul className="w-note" style={{ margin: 0, paddingLeft: '1.1rem' }}>
        {parts.map((p) => (
          <li key={p.id}>
            <strong>{p.label}</strong>
            {p.reference ? ' (reference)' : ''}: {p.role}
          </li>
        ))}
      </ul>

      {parts
        .filter((p) => p.alts)
        .map((p) => (
          <div className="w-controls" key={`alt-${p.id}`}>
            <Segmented label={p.label} value={alt[p.id] ?? p.alts![0].id} options={p.alts!.map((a) => ({ value: a.id, label: a.label }))} onChange={(v) => chooseAlt(p, v)} />
          </div>
        ))}

      <div className="w-controls">
        <Slider label="Tempo" min={trad.bpmRange[0]} max={trad.bpmRange[1]} step={1} value={bpm} onChange={setBpm} display={`${bpm} beats/min`} />
        {trad.swing && (
          <Slider
            label="Swing"
            min={0.5}
            max={0.8}
            step={0.01}
            value={swing}
            onChange={setSwing}
            display={`${Math.round(swing * 100)}% (${swingRatio(swing).toFixed(1)} : 1)`}
          />
        )}
      </div>
      <div className="w-controls">
        <Segmented
          label="View"
          value={view}
          options={[
            { value: 'circle', label: 'Circle' },
            { value: 'grid', label: 'Grid (editable)' },
          ]}
          onChange={setView}
        />
        <button type="button" className={'w-chip' + (count ? ' is-on' : '')} aria-pressed={count} onClick={() => setCount((c) => !c)}>
          Count the beats
        </button>
        {edited && (
          <button type="button" className="w-chip" onClick={() => choose(tradId)}>
            Reset pattern
          </button>
        )}
      </div>
      <div className="w-readouts">
        <Readout label="Cycle">
          {trad.steps} pulses = {beats} beats ({trad.groups.join(' + ')}), {cycleSec.toFixed(1)} s
        </Readout>
        <Readout label="Reference">
          {ref ? `${ref.label}: ${ref.hits.length} strokes per cycle` : '—'}
        </Readout>
        <Readout label="Now">
          {curBeat === null ? 'press Play' : `beat ${curBeat + 1} of ${beats}${curBeat === 0 ? ` (${trad.one})` : ''}${marker ? ` · ${marker.kind} ${marker.label === marker.kind ? '' : marker.label}`.trimEnd() : ''}`}
        </Readout>
      </div>
    </Widget>
  );
}

// ---------- views ----------

type ViewProps = { trad: Tradition; parts: Part[]; audible: (id: string) => boolean; now: { step: number; frac: number } | null };

function dotR(h: Hit, maxR: number) {
  const v = h.vel ?? 0.8;
  return r2(Math.min(maxR, 2.6 + 3.6 * v));
}

function CircleView({ trad, parts, audible, now, swing }: ViewProps & { swing?: number }) {
  const S = 420;
  const C = S / 2;
  const R0 = 150;
  const n = parts.length;
  const gap = n > 1 ? Math.min(26, 96 / (n - 1)) : 0;
  const radius = (k: number) => R0 - k * gap;
  const N = trad.steps;
  const beats = beatsOf(trad);
  const starts = new Set(groupStarts(trad));
  // Angles follow the actual timing (swing moves the third triplet step).
  const frac = (step: number) => {
    const b = Math.floor(step / trad.stepsPerBeat);
    const k = step % trad.stepsPerBeat;
    return (b + stepPos(k, trad.stepsPerBeat, swing)) / beats;
  };
  const ang = (f: number) => f * 2 * Math.PI - Math.PI / 2;
  const pt = (f: number, r: number) => [r2(C + r * Math.cos(ang(f))), r2(C + r * Math.sin(ang(f)))] as const;
  const inner = radius(n - 1) - 16;
  const head = now ? (now.step + now.frac) / N : null;
  const curBeat = now ? Math.floor(now.step / trad.stepsPerBeat) : null;
  const markerAt = new Map((trad.markers ?? []).map((m) => [m.beat, m]));

  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="w-plot" style={{ maxWidth: 460, margin: '0 auto' }} role="img" aria-label={`${trad.label}: one cycle of ${N} pulses drawn as a circle, one ring per part`}>
      {/* beat spokes and labels */}
      {Array.from({ length: beats }, (_, b) => {
        const f = b / beats;
        const [x0, y0] = pt(f, Math.max(8, inner));
        const [x1, y1] = pt(f, R0 + 12);
        const [tx, ty] = pt(f, R0 + 24);
        const m = markerAt.get(b);
        const [mx, my] = pt(f, R0 + 44);
        const strong = starts.has(b);
        return (
          <g key={b}>
            <line x1={x0} y1={y0} x2={x1} y2={y1} className={strong ? 'stroke-ink' : 'stroke-grid'} opacity={strong ? 0.5 : 1} strokeWidth={b === 0 ? 2.5 : strong ? 1.5 : 1} />
            <text x={tx} y={r2(ty + 4)} textAnchor="middle" className="w-tick" style={curBeat === b ? { fill: 'var(--ink)', fontWeight: 700 } : undefined}>
              {b + 1}
            </text>
            {m && (
              <text x={mx} y={r2(my + 4)} textAnchor="middle" className="w-tick" style={{ fill: 'var(--accent)', fontWeight: 600, fontSize: m.label.length > 2 ? 10 : 12 }}>
                {m.label}
              </text>
            )}
          </g>
        );
      })}
      {/* rings */}
      {parts.map((p, k) => {
        const r = radius(k);
        const color = COLORS[k % COLORS.length];
        const arc = (2 * Math.PI * r) / N;
        const maxR = Math.max(2.2, arc * 0.42);
        const on = audible(p.id);
        return (
          <g key={p.id} opacity={on ? 1 : 0.25}>
            <circle cx={C} cy={C} r={r} fill="none" stroke={color} strokeOpacity={p.reference ? 0.55 : 0.22} strokeWidth={p.reference ? 2 : 1} />
            {Array.from({ length: N }, (_, s) => {
              const [x, y] = pt(frac(s), r);
              return <circle key={s} cx={x} cy={y} r={1.1} className="fill-ink" opacity={0.25} />;
            })}
            {p.hits.map((h, j) => {
              const [x, y] = pt(frac(h.step), r);
              const ghost = (h.vel ?? 0.8) < 0.35;
              const isNow = now !== null && now.step === h.step && on;
              const rr = dotR(h, maxR) * (isNow ? 1.35 : 1);
              return ghost ? (
                <circle key={j} cx={x} cy={y} r={r2(Math.min(rr, maxR))} fill="none" stroke={color} strokeWidth={1.4} />
              ) : (
                <circle key={j} cx={x} cy={y} r={r2(rr)} fill={color} stroke={isNow ? 'var(--ink)' : 'none'} strokeWidth={1.5} />
              );
            })}
          </g>
        );
      })}
      {head !== null && (() => {
        const st = now!.step;
        const next = st + 1 === N ? 1 : frac(st + 1);
        const f = frac(st) + now!.frac * (next - frac(st));
        const [x, y] = pt(f, R0 + 10);
        return <line x1={C} y1={C} x2={x} y2={y} className="stroke-ink" strokeWidth={1.5} opacity={0.7} />;
      })()}
      <circle cx={C} cy={C} r={3} className="fill-ink" />
      <text x={C} y={r2(C - R0 - 52)} textAnchor="middle" className="w-tick" style={{ fill: 'var(--accent)', fontWeight: 600 }}>
        {trad.one}
      </text>
    </svg>
  );
}

function GridView({ trad, parts, audible, now, onCell }: ViewProps & { onCell: (part: string, step: number) => void }) {
  const W = 680;
  const X0 = 118;
  const X1 = 672;
  const N = trad.steps;
  const cw = (X1 - X0) / N;
  const rowH = 32;
  const Y0 = trad.markers ? 44 : 28;
  const H = Y0 + parts.length * rowH + 8;
  const spb = trad.stepsPerBeat;
  const starts = new Set(groupStarts(trad).map((b) => b * spb));
  const showLabels = cw >= 13;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-plot is-clickable" role="img" aria-label={`${trad.label}: step grid, one row per part`}>
      {/* beat shading and numbers */}
      {Array.from({ length: N / spb }, (_, b) => (
        <g key={b}>
          {b % 2 === 0 && <rect x={r2(X0 + b * spb * cw)} y={Y0 - 4} width={r2(spb * cw)} height={parts.length * rowH + 4} className="fill-band" />}
          <text x={r2(X0 + (b * spb + 0.5) * cw)} y={16} textAnchor="middle" className="w-tick" style={{ fontSize: N > 32 ? 9 : 11 }}>
            {b + 1}
          </text>
        </g>
      ))}
      {(trad.markers ?? []).map((m) => (
        <text key={m.beat} x={r2(X0 + (m.beat * spb + 0.5) * cw)} y={34} textAnchor="middle" className="w-tick" style={{ fill: 'var(--accent)', fontWeight: 600, fontSize: m.label.length > 2 ? 9 : 11 }}>
          {m.label}
        </text>
      ))}
      {now && <rect x={r2(X0 + now.step * cw)} y={Y0 - 4} width={r2(cw)} height={parts.length * rowH + 4} className="fill-band" />}
      {Array.from({ length: N + 1 }, (_, s) => (
        <line
          key={s}
          x1={r2(X0 + s * cw)}
          x2={r2(X0 + s * cw)}
          y1={Y0 - 4}
          y2={Y0 + parts.length * rowH}
          className={starts.has(s) || s === N ? 'stroke-ink' : 'stroke-grid'}
          opacity={starts.has(s) || s === N ? 0.5 : 1}
          strokeWidth={s === 0 || s === N ? 2 : starts.has(s) ? 1.5 : 1}
        />
      ))}
      {parts.map((p, k) => {
        const y = Y0 + k * rowH + rowH / 2 - 2;
        const color = COLORS[k % COLORS.length];
        const on = audible(p.id);
        const byStep = new Map(p.hits.map((h) => [h.step, h]));
        return (
          <g key={p.id} opacity={on ? 1 : 0.3}>
            <text x={X0 - 8} y={r2(y + 4)} textAnchor="end" className="poly-label" style={p.reference ? { fontWeight: 700 } : undefined}>
              {p.label.length > 16 ? p.label.slice(0, 15) + '…' : p.label}
            </text>
            {Array.from({ length: N }, (_, s) => {
              const h = byStep.get(s);
              const x = X0 + (s + 0.5) * cw;
              const ghost = h && (h.vel ?? 0.8) < 0.35;
              const isNow = !!h && now?.step === s && on;
              const rr = h ? dotR(h, Math.max(2.4, cw * 0.4)) * (isNow ? 1.25 : 1) : 0;
              return (
                <g key={s} onClick={() => onCell(p.id, s)} style={{ cursor: 'pointer' }}>
                  <rect x={r2(X0 + s * cw)} y={r2(y - rowH / 2 + 2)} width={r2(cw)} height={rowH} fill="transparent" />
                  {h ? (
                    ghost ? (
                      <circle cx={r2(x)} cy={r2(y - 3)} r={r2(rr)} fill="none" stroke={color} strokeWidth={1.4} />
                    ) : (
                      <circle cx={r2(x)} cy={r2(y - 3)} r={r2(rr)} fill={color} stroke={isNow ? 'var(--ink)' : 'none'} strokeWidth={1.5} />
                    )
                  ) : (
                    <circle cx={r2(x)} cy={r2(y - 3)} r={1.2} className="fill-ink" opacity={0.25} />
                  )}
                  {h?.label && showLabels && (
                    <text x={r2(x)} y={r2(y + 11)} textAnchor="middle" className="w-tick" style={{ fontSize: 8.5 }}>
                      {h.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
