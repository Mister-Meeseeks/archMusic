// Prosody lab: a line of words on a metrical grid.
// Pick a line and a setting (or move syllables yourself); the lab marks where
// a word's stress fights the meter, using the check in src/lib/prosody.ts,
// and plays the tune with a count-in and a click so you can sing along with
// the highlighted syllable. The dots under the grid are the metrical
// hierarchy: more dots, stronger position.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LINES, analyze, durations, effectiveWeights, gridLen, nudge, shiftAll, weightAt } from '../../lib/prosody';
import { harmonicWave, note, startRun, type Run } from '../../lib/sequence';
import { midiToHz } from '../../lib/tuning';
import { PlayButton, Readout, Segmented, Widget, r2, useAudioOwner } from './ui';

const W = 480;
const LEFT = 14;
const RIGHT = 8;

export default function ProsodyLab(props: { line?: string; lines?: string[] }) {
  const list = props.lines ? LINES.filter((l) => props.lines!.includes(l.id)) : LINES;
  const [lineId, setLineId] = useState(props.line ?? list[0].id);
  const line = LINES.find((l) => l.id === lineId) ?? LINES[0];
  const [settingId, setSettingId] = useState<string | null>(line.settings[0].id);
  const [onsets, setOnsets] = useState<number[]>(line.settings[0].onsets);
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const run = useRef<Run | null>(null);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    run.current?.stop(0.08);
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
    setNow(null);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(() => stop, [lineId, onsets, stop]);

  const chooseLine = (id: string) => {
    const l = LINES.find((x) => x.id === id) ?? LINES[0];
    setLineId(id);
    setSettingId(l.settings[0].id);
    setOnsets(l.settings[0].onsets);
    setSel(0);
  };
  const chooseSetting = (id: string) => {
    const s = line.settings.find((x) => x.id === id);
    if (!s) return;
    setSettingId(id);
    setOnsets(s.onsets);
  };
  const edit = (next: number[]) => {
    if (next.join() === onsets.join()) return;
    setOnsets(next);
    const match = line.settings.find((s) => s.onsets.join() === next.join());
    setSettingId(match ? match.id : null);
  };

  const a = useMemo(() => analyze(line, onsets), [line, onsets]);
  const eff = useMemo(() => effectiveWeights(line, onsets), [line, onsets]);
  const durs = durations(line, onsets);
  const setting = line.settings.find((s) => s.id === settingId);
  const hasGloss = line.syllables.some((s) => s.gloss);

  const play = () => {
    if (playing) return stop();
    const r = startRun(0.12);
    run.current = r;
    const wave = harmonicWave(r.ctx, 8, 1.4);
    const step = 60 / line.bpm / line.perBeat;
    const perBar = line.weights.length;
    const countIn = perBar; // one bar of clicks before the line
    const total = countIn + gridLen(line);
    // Click on every beat: higher on downbeats.
    for (let p = 0; p < total; p += line.perBeat) {
      const down = p % perBar === 0;
      note(r, { f: down ? 1760 : 1320, t: r.t0 + p * step, dur: 0.02, gain: down ? 0.09 : 0.05, attack: 0.002, release: 0.05, wave: 'triangle' });
    }
    const lead = (r.t0 - r.ctx.currentTime) * 1000;
    onsets.forEach((o, i) => {
      const t = r.t0 + (countIn + o) * step;
      // A singer leans on strong positions: louder where the meter is stronger.
      note(r, { f: midiToHz(line.syllables[i].midi), t, dur: durs[i] * step * 0.9, gain: 0.13 + 0.035 * eff[i], attack: 0.015, release: 0.1, wave });
      timers.current.push(window.setTimeout(() => setNow(i), lead + (countIn + o) * step * 1000));
    });
    timers.current.push(window.setTimeout(() => stop(), lead + (total + 1) * step * 1000));
    setPlaying(true);
  };

  // Geometry.
  const n = gridLen(line);
  const colW = (W - LEFT - RIGHT) / n;
  const x = (p: number) => r2(LEFT + p * colW);
  const midis = line.syllables.map((s) => s.midi);
  const lo = Math.min(...midis) - 1;
  const hi = Math.max(...midis) + 1;
  const yRoll = (m: number) => r2(14 + ((hi - m) / (hi - lo)) * 52);
  const ySyl = 98;
  const yDots = 116;
  const maxW = Math.max(...line.weights);
  const H = yDots + (maxW + 1) * 7 + 16;
  const fs = Math.min(13, colW * 0.5 + 4);

  return (
    <Widget
      kicker="Lab"
      title="Words on the beat"
      caption={
        <>
          Time runs left to right across {line.bars} bars; each column is one {line.perBeat === 2 ? 'eighth note' : 'beat'}. Bars
          above show each syllable's pitch and length; the dots below show the meter, more dots for a stronger position.
          Stressed syllables are in capitals. <span className="pr-key is-clash">Red</span> marks a stressed syllable on a weaker
          position than an unstressed neighbor, <span className="pr-key is-weak">orange</span> the unstressed syllable that took
          its beat, <span className="pr-key is-pushed">blue</span> a stressed syllable pushed early (a syncopation, which is fine).
          The synth can't sing words: speak or sing along with the highlighted syllable. The check is a simplified version of
          Halle and Lerdahl's text-setting rule.
        </>
      }
    >
      <div className="w-controls">
        <PlayButton playing={playing} onClick={play} />
        <Segmented label="Line" value={lineId} options={list.map((l) => ({ value: l.id, label: l.name }))} onChange={chooseLine} />
      </div>
      <div className="w-controls">
        <span className="w-label">Setting</span>
        <div className="w-chips">
          {line.settings.map((s) => (
            <button key={s.id} type="button" className={'w-chip' + (s.id === settingId ? ' is-on' : '')} onClick={() => chooseSetting(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-plot" role="img" aria-label={`The line "${line.syllables.map((s) => s.text).join(' ')}" on a metrical grid`}>
        {Array.from({ length: n + 1 }, (_, p) => {
          const bar = p % line.weights.length === 0;
          const beat = p % line.perBeat === 0;
          return <line key={p} x1={x(p)} x2={x(p)} y1={8} y2={yDots - 6} className={bar ? 'pr-barline' : beat ? 'stroke-grid' : 'pr-sub'} />;
        })}
        {onsets.map((o, i) => (
          <rect
            key={'n' + i}
            x={r2(x(o) + 1)}
            y={r2(yRoll(line.syllables[i].midi) - 4)}
            width={r2(Math.max(3, durs[i] * colW - 2))}
            height={8}
            rx={2}
            className={'pr-note' + (now === i ? ' is-now' : '') + (a.status[i] !== 'ok' ? ' is-' + a.status[i] : '')}
          />
        ))}
        {onsets.map((o, i) => {
          const s = line.syllables[i];
          const label = s.stress === 2 ? s.text.toUpperCase() : s.stress === 1 && a.focus === i && hasGloss ? s.text.toUpperCase() : s.text;
          return (
            <g key={'s' + i} onClick={() => setSel(i)} className="pr-syl-g">
              <rect x={r2(x(o) - 2)} y={ySyl - 14} width={r2(Math.max(colW, 18))} height={22} rx={4} className={'pr-hit' + (sel === i ? ' is-sel' : '')} />
              <text x={r2(x(o) + 1)} y={ySyl} className={'pr-syl is-' + a.status[i] + (now === i ? ' is-now' : '') + (s.stress === 0 ? ' is-unstressed' : '')} style={{ fontSize: fs }}>
                {label}
              </text>
            </g>
          );
        })}
        {Array.from({ length: n }, (_, p) => {
          const w = weightAt(line, p);
          return Array.from({ length: w + 1 }, (_, k) => (
            <circle key={p + ':' + k} cx={r2(x(p) + colW / 2)} cy={yDots + k * 7} r={2.2} className={onsets.includes(p) ? 'pr-dot is-used' : 'pr-dot'} />
          ));
        })}
        {Array.from({ length: n / line.perBeat }, (_, b) => (
          <text key={'b' + b} x={r2(x(b * line.perBeat) + colW / 2)} y={H - 3} textAnchor="middle" className="w-tick">
            {(b % (line.weights.length / line.perBeat)) + 1}
          </text>
        ))}
      </svg>
      <div className="w-controls">
        <span className="w-label">Move “{line.syllables[sel].text}”</span>
        <button type="button" className="w-chip" onClick={() => edit(nudge(line, onsets, sel, -1))} aria-label="Move the selected syllable earlier">
          ◀ earlier
        </button>
        <button type="button" className="w-chip" onClick={() => edit(nudge(line, onsets, sel, 1))} aria-label="Move the selected syllable later">
          later ▶
        </button>
        <span className="w-label">Whole line</span>
        <button type="button" className="w-chip" onClick={() => edit(shiftAll(line, onsets, -1))} aria-label="Shift the whole line earlier">
          ◀
        </button>
        <button type="button" className="w-chip" onClick={() => edit(shiftAll(line, onsets, 1))} aria-label="Shift the whole line later">
          ▶
        </button>
      </div>
      <div className="w-controls">
        <Readout label="Clashes">{a.clashes}</Readout>
        <Readout label="Stressed syllables on a beat">
          {a.stressedOnStrong} of {a.stressedTotal}
        </Readout>
        {hasGloss && a.focus !== null && (
          <Readout label="Heard emphasis">
            {line.syllables[a.focus].text.toUpperCase()}: {line.syllables[a.focus].gloss}
          </Readout>
        )}
      </div>
      <p className="w-note">{setting ? setting.blurb : 'Your own setting. Tap a syllable to select it, then move it.'}</p>
      <p className="w-note pr-source">Text: {line.source}.</p>
    </Widget>
  );
}

