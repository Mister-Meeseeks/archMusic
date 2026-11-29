// Layers and attention: the model behind LayerLab.
//
// Two things live here:
//
// 1. An arrangement of the six loop layers from loops.ts (drums,
//    percussion, bass, chords, lead, pad) across a row of two-bar blocks,
//    plus a "stop" row (stop-time: the band plays only the downbeat of each
//    bar while the lead carries on). On top of it, a deliberately simple
//    attention heuristic, stated in full so the lab can show exactly what it
//    computes:
//
//      salience = role weight + novelty
//      novelty  = an entry boost (bigger for a first entry than a return)
//                 that halves, roughly, with each block the layer stays on
//      share    = salience / total salience of the layers playing
//
//    The layer with the largest share is the predicted focus. This is not a
//    validated model of attention. It encodes three findings the chapter
//    discusses (new events capture attention; attention habituates; a lead
//    voice or melody tends to hold the foreground) and nothing else. It
//    ignores loudness, mix, words and the listener.
//
// 2. Interplay: one short melody shared between two players in three ways
//    (call and response, both at once, hocket), with a streaming estimate
//    for the hocket from van Noorden's boundaries (as used in StreamingLab).

import { LAYERS, STYLES, type LayerId, type StyleId } from './loops';

// ---------- arrangement and attention ----------

export const ROLE: Record<LayerId, number> = {
  lead: 1.0, // the tune: in a song, the voice
  bass: 0.5,
  kit: 0.45,
  chords: 0.35,
  perc: 0.25,
  pad: 0.15,
};
export const ENTRY_FIRST = 1.4;
export const ENTRY_RETURN = 0.8;
export const DECAY = 0.45;
/** In a stop block, the band plays only downbeats: its layers lose weight, and the lead is exposed. */
export const STOP_BAND_FACTOR = 0.5;
export const STOP_LEAD_BONUS = 0.5;

export type LayerPresetId = 'one' | 'all' | 'song' | 'drop' | 'blank';

export type LayerArrangement = {
  id: LayerPresetId;
  label: string;
  style: StyleId;
  blurb: string;
  sections: string[];
  cells: Record<LayerId, boolean[]>;
  stops: boolean[];
};

const row = (s: string) => s.replace(/\s+/g, '').split('').map((c) => c === 'x');

export const LAYER_PRESETS: Record<LayerPresetId, LayerArrangement> = {
  one: {
    id: 'one',
    label: 'One at a time',
    style: 'pop',
    blurb: 'One new layer per block, as in an accumulating intro or Boléro. Each entrance gets the spotlight for a moment, then fades into the ground.',
    sections: ['Chords', '+ bass', '+ drums', '+ perc.', '+ lead', '', '+ pad', '', '', '', '', ''],
    cells: {
      kit: row('..xxxxxxxxxx'),
      perc: row('...xxxxxxxxx'),
      bass: row('.xxxxxxxxxxx'),
      chords: row('xxxxxxxxxxxx'),
      lead: row('....xxxxxxxx'),
      pad: row('......xxxxxx'),
    },
    stops: row('............'),
  },
  all: {
    id: 'all',
    label: 'All at once',
    style: 'pop',
    blurb: 'Every layer from the first bar to the last. Nothing is ever new after the first block, so the model has nothing to point attention at except the lead.',
    sections: ['Start', '', '', '', '', '', '', '', '', '', '', ''],
    cells: {
      kit: row('xxxxxxxxxxxx'),
      perc: row('xxxxxxxxxxxx'),
      bass: row('xxxxxxxxxxxx'),
      chords: row('xxxxxxxxxxxx'),
      lead: row('xxxxxxxxxxxx'),
      pad: row('xxxxxxxxxxxx'),
    },
    stops: row('............'),
  },
  song: {
    id: 'song',
    label: 'Verse and chorus',
    style: 'pop',
    blurb: 'A song-like plan on one chord loop: a thin verse, a fuller chorus, a second verse with the percussion kept, a drop-out to chords and lead, a stop, and a last chorus.',
    sections: ['Intro', 'Verse', '', 'Chorus', '', 'Verse 2', '', 'Chorus', 'Drop', 'Stop', 'Chorus', 'Out'],
    cells: {
      kit: row('.xxxxxxxx.x.'),
      perc: row('...xxxxx..x.'),
      bass: row('.xxxxxxx.xx.'),
      chords: row('xxxxxxxxxxxx'),
      lead: row('.xxxxxxxxxx.'),
      pad: row('...xx..xx.xx'),
    },
    stops: row('.........x..'),
  },
  drop: {
    id: 'drop',
    label: 'Breakdown and drop',
    style: 'techno',
    blurb: 'A club plan: the groove builds, the drums and bass drop out for a breakdown, the lead returns over almost nothing, and everything comes back at once.',
    sections: ['Intro', '', 'Groove', '', 'Full', '', 'Break', '', 'Drop', '', 'Out', ''],
    cells: {
      kit: row('xxxxxx..xxxx'),
      perc: row('.xxxxx..xxx.'),
      bass: row('..xxxx..xxx.'),
      chords: row('...xxx..xx..'),
      lead: row('....xx.xxx..'),
      pad: row('.....xxx.x..'),
    },
    stops: row('............'),
  },
  blank: {
    id: 'blank',
    label: 'Blank',
    style: 'pop',
    blurb: 'An empty arrangement. Click cells to bring layers in and out, and the stop row to add stop-time.',
    sections: Array(12).fill(''),
    cells: {
      kit: row('............'),
      perc: row('............'),
      bass: row('............'),
      chords: row('............'),
      lead: row('............'),
      pad: row('............'),
    },
    stops: row('............'),
  },
};

export type Cells = Record<LayerId, boolean[]>;

export type BlockAnalysis = {
  /** Layers switched on. */
  density: number;
  /** Salience and share of attention per layer (0 when off). */
  salience: Record<LayerId, number>;
  share: Record<LayerId, number>;
  /** The layer with the largest share, or null in silence. */
  focus: LayerId | null;
  entries: LayerId[];
  exits: LayerId[];
  /** Semitones from the lowest to the highest pitched note sounding in the block (pitched layers only). */
  span: number;
  /** A stop-time block. */
  stopped: boolean;
};

export type Flag = { block: number; kind: 'stale' | 'pileup'; text: string };

/** Lowest and highest MIDI note each pitched layer plays in a style. */
export function layerRange(style: StyleId, l: LayerId): [number, number] | null {
  const s = STYLES[style];
  const ms: number[] =
    l === 'bass' ? s.bass.map((n) => n[1]) : l === 'lead' ? s.lead.map((n) => n[1]) : l === 'chords' ? s.chords.flatMap((c) => c[1]) : l === 'pad' ? s.pad.flatMap((c) => c[1]) : [];
  if (!ms.length) return null;
  return [Math.min(...ms), Math.max(...ms)];
}

export function analyze(cells: Cells, stops: boolean[], style: StyleId): BlockAnalysis[] {
  const n = stops.length;
  const since: Record<LayerId, { at: number; first: boolean } | null> = Object.fromEntries(LAYERS.map((l) => [l.id, null])) as never;
  const everOn: Record<LayerId, boolean> = Object.fromEntries(LAYERS.map((l) => [l.id, false])) as never;
  const out: BlockAnalysis[] = [];
  for (let b = 0; b < n; b++) {
    const salience = {} as Record<LayerId, number>;
    const share = {} as Record<LayerId, number>;
    const entries: LayerId[] = [];
    const exits: LayerId[] = [];
    let total = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const { id } of LAYERS) {
      const on = cells[id][b];
      const wasOn = b > 0 && cells[id][b - 1];
      if (on && !wasOn) {
        entries.push(id);
        since[id] = { at: b, first: !everOn[id] };
        everOn[id] = true;
      }
      if (!on && wasOn) exits.push(id);
      if (!on) {
        since[id] = null;
        salience[id] = 0;
        continue;
      }
      const s = since[id]!;
      const boost = s.first ? ENTRY_FIRST : ENTRY_RETURN;
      let v = ROLE[id] + boost * Math.pow(DECAY, b - s.at);
      if (stops[b]) v = id === 'lead' ? v + STOP_LEAD_BONUS : v * STOP_BAND_FACTOR;
      salience[id] = v;
      total += v;
      const rg = layerRange(style, id);
      if (rg) {
        lo = Math.min(lo, rg[0]);
        hi = Math.max(hi, rg[1]);
      }
    }
    let focus: LayerId | null = null;
    for (const { id } of LAYERS) {
      share[id] = total > 0 ? salience[id] / total : 0;
      if (salience[id] > 0 && (focus === null || salience[id] > salience[focus])) focus = id;
    }
    out.push({
      density: LAYERS.filter((l) => cells[l.id][b]).length,
      salience,
      share,
      focus,
      entries,
      exits,
      span: isFinite(lo) ? hi - lo : 0,
      stopped: stops[b],
    });
  }
  return out;
}

/** Things an arranger might want to know: long stretches with nothing new, and several layers arriving at once. */
export function flags(an: BlockAnalysis[], stops: boolean[]): Flag[] {
  const out: Flag[] = [];
  let quiet = 0;
  an.forEach((a, b) => {
    const changed = a.entries.length > 0 || a.exits.length > 0 || stops[b] !== (b > 0 ? stops[b - 1] : false);
    quiet = changed || a.density === 0 ? 0 : quiet + 1;
    if (quiet === 3) out.push({ block: b, kind: 'stale', text: 'Nothing has entered, left or stopped for three blocks.' });
    if (b > 0 && a.entries.length >= 3) out.push({ block: b, kind: 'pileup', text: `${a.entries.length} layers enter together: heard as one event, not ${a.entries.length}.` });
  });
  return out;
}

// ---------- interplay: call and response, both at once, hocket ----------

export type InterplayMode = 'call' | 'stack' | 'hocket';
export type Player = 'A' | 'B';
/** [eighth-note slot, midi] */
export type Ev = { slot: number; midi: number; player: Player };

/** Two one-bar phrases in C major, original: a rising call and a falling answer. Eighth notes; null = rest. */
export const CALL: (number | null)[] = [67, 69, 72, 74, 76, null, 74, null];
export const ANSWER: (number | null)[] = [77, 76, 74, 72, 71, 72, null, null];
/** One continuous line for the hocket (16 eighths). */
export const HOCKET_LINE: number[] = [72, 74, 76, 79, 77, 76, 74, 72, 71, 72, 74, 76, 74, 72, 71, 72];

export const INTERPLAY_SLOTS = 16;

/**
 * The notes of one 2-bar cycle for each way of sharing the material.
 * `apart`: in the hocket, player B plays an octave lower (separate registers).
 */
export function interplay(mode: InterplayMode, apart: boolean): Ev[] {
  const ev: Ev[] = [];
  if (mode === 'call') {
    CALL.forEach((m, i) => m !== null && ev.push({ slot: i, midi: m, player: 'A' }));
    ANSWER.forEach((m, i) => m !== null && ev.push({ slot: 8 + i, midi: m - 12, player: 'B' }));
  } else if (mode === 'stack') {
    for (const off of [0, 8]) {
      CALL.forEach((m, i) => m !== null && ev.push({ slot: off + i, midi: m, player: 'A' }));
      ANSWER.forEach((m, i) => m !== null && ev.push({ slot: off + i, midi: m - 12, player: 'B' }));
    }
  } else {
    HOCKET_LINE.forEach((m, i) => ev.push({ slot: i, midi: i % 2 === 0 ? m : apart ? m - 12 : m, player: i % 2 === 0 ? 'A' : 'B' }));
  }
  return ev.sort((a, b) => a.slot - b.slot || a.midi - b.midi);
}

// van Noorden's boundaries, as redrawn approximately in StreamingLab.
// x: tones per second; y: semitones between successive tones.
const trt = (rate: number) => 1000 / rate;
export const fission = (rate: number) => 1.2 + 0.004 * (trt(rate) - 40);
export const coherence = (rate: number) => 2 + 0.07 * (trt(rate) - 40);

/**
 * Streaming estimate for a hocket: the typical jump between successive notes
 * (which alternate between players) against the note rate. Below the fission
 * boundary the alternating notes hold together as one line; above the
 * coherence boundary they split into two players.
 */
export function hocketPercept(apart: boolean, notesPerSec: number): { gap: number; percept: 'one' | 'either' | 'two' } {
  const ev = interplay('hocket', apart);
  const jumps = ev.slice(1).map((e, i) => Math.abs(e.midi - ev[i].midi));
  const sorted = [...jumps].sort((a, b) => a - b);
  const gap = sorted[Math.floor(sorted.length / 2)];
  const p = gap < fission(notesPerSec) ? 'one' : gap > coherence(notesPerSec) ? 'two' : 'either';
  return { gap, percept: p };
}
