// Rhythmic traditions: the model behind TraditionLab (chapter 2.6).
//
// Each tradition is one repeating cycle of equal pulses ("steps"), grouped
// into beats (stepsPerBeat) and larger groups (bars, or a tala's sections).
// Layered on the cycle are parts, each a list of hits. One part is the
// tradition's reference: the bell, the clave, the ride cymbal, the tabla
// theka, the hand gestures of a tala, the kick. Markers attach the
// hand-gesture notation of Indian tala (clap, wave, finger count) to beats.
//
// The patterns are simplified teaching versions, not transcriptions of any
// recording. Where a tradition has a well-documented fixed pattern (the
// standard bell pattern, son and rumba clave, the tintal theka, the kriya of
// adi tala), that's what is here; where parts are normally varied or
// improvised (support drums, comping, walking bass, funk guitar), the lab has
// one plausible original version, and the chapter says so.
//
// Sounds are synthesized (no samples). Drum-kit voices reuse rhythm.ts;
// pitched parts use the note helpers in sequence.ts.

import { playDrum } from './rhythm';
import { harmonicWave, note, type Run } from './sequence';

export type VoiceId =
  | 'bell' | 'bellLow' | 'clave' | 'rattle' | 'shaker'
  | 'congaOpen' | 'congaSlap' | 'congaTouch'
  | 'drumHi' | 'drumMid'
  | 'kick' | 'snare' | 'hat' | 'openHat' | 'ride' | 'clap'
  | 'tablaDha' | 'tablaDhin' | 'tablaNa' | 'tablaTin' | 'tablaTe'
  | 'handClap' | 'handWave' | 'handFinger' | 'tick'
  | 'bass' | 'piano' | 'guitar' | 'stab';

export type Hit = {
  step: number;
  voice: VoiceId;
  /** 0..1, default 0.8. Below 0.35 is drawn as a ghost note. */
  vel?: number;
  /** MIDI note(s) for pitched voices. */
  midi?: number | number[];
  /** Length in steps for pitched voices (default 1). */
  len?: number;
  /** Syllable shown in the grid (tabla bols, solkattu, conga strokes). */
  label?: string;
};

export type Part = {
  id: string;
  label: string;
  /** One line: what this part does in the ensemble. */
  role: string;
  hits: Hit[];
  /** Voice and pitch for cells the reader adds by clicking. */
  add: Omit<Hit, 'step'>;
  /** Fixed reference pattern of the tradition (drawn in the outer ring). */
  reference?: boolean;
  /** Starts muted. */
  muted?: boolean;
  /** Alternative versions the reader can switch between (e.g. clave direction). */
  alts?: { id: string; label: string; hits: Hit[] }[];
};

export type MarkerKind = 'clap' | 'wave' | 'finger';
export type Marker = { beat: number; kind: MarkerKind; label: string };

export type Tradition = {
  id: string;
  label: string;
  steps: number;
  stepsPerBeat: number;
  /** Beats per group (bars, or a tala's sections), summing to the beat count. */
  groups: number[];
  bpm: number;
  bpmRange: [number, number];
  /** Offer the swing control (triplet grids only: moves each beat's third step). */
  swing?: boolean;
  /** Name for the first beat of the cycle ("sam", "the One", "downbeat"). */
  one: string;
  markers?: Marker[];
  parts: Part[];
  blurb: string;
};

// ---------- helpers ----------

const at = (steps: number[], voice: VoiceId, extra: Partial<Hit> = {}): Hit[] => steps.map((step) => ({ step, voice, ...extra }));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const rotate = (hits: Hit[], by: number, n: number): Hit[] => hits.map((h) => ({ ...h, step: (h.step + by) % n }));

// ---------- West African bell ensemble (12 pulses) ----------

const BELL_STEPS = [0, 2, 4, 5, 7, 9, 11]; // the "standard pattern": x.x.xx.x.x.x

const westAfrica: Tradition = {
  id: 'bell',
  label: 'West African bell',
  steps: 12,
  stepsPerBeat: 3,
  groups: [4],
  bpm: 120,
  bpmRange: [80, 150],
  one: 'beat 1',
  blurb:
    'A 12-pulse cycle in the style of Ewe dance drumming. The bell plays the seven-stroke standard pattern without change; the rattle marks the four beats the dancers step to; two support drums repeat short figures, each fixed against the bell. A lead drum would improvise over all of this.',
  parts: [
    {
      id: 'bell',
      label: 'Bell',
      role: 'The timeline: seven strokes in twelve pulses, never varied.',
      reference: true,
      hits: BELL_STEPS.map((step) => ({ step, voice: step === 0 ? 'bellLow' : 'bell', vel: step === 0 ? 0.9 : 0.8 })),
      add: { voice: 'bell' },
    },
    {
      id: 'rattle',
      label: 'Rattle',
      role: 'The four main beats, the ones the dancers step to.',
      hits: at([0, 3, 6, 9], 'rattle', { vel: 0.8 }).concat(at([1, 2, 4, 5, 7, 8, 10, 11], 'rattle', { vel: 0.25 })),
      add: { voice: 'rattle' },
    },
    {
      id: 'high',
      label: 'High drum',
      role: 'Offbeat pairs: the two pulses after each beat (simplified).',
      hits: at([1, 2, 4, 5, 7, 8, 10, 11], 'drumHi', { vel: 0.6 }),
      add: { voice: 'drumHi', vel: 0.6 },
    },
    {
      id: 'mid',
      label: 'Middle drum',
      role: 'A figure two beats long, so it repeats twice per cycle (simplified).',
      hits: [
        { step: 2, voice: 'drumMid', vel: 0.85, label: 'o' },
        { step: 3, voice: 'drumMid', vel: 0.85, label: 'o' },
        { step: 4, voice: 'drumMid', vel: 0.3, label: 'm' },
        { step: 8, voice: 'drumMid', vel: 0.85, label: 'o' },
        { step: 9, voice: 'drumMid', vel: 0.85, label: 'o' },
        { step: 10, voice: 'drumMid', vel: 0.3, label: 'm' },
      ],
      add: { voice: 'drumMid', vel: 0.85 },
    },
  ],
};

// ---------- Afro-Cuban son (16 pulses = two bars of 4/4 in eighths) ----------

const SON_32 = [0, 3, 6, 10, 12];
const RUMBA_32 = [0, 3, 7, 10, 12];
const claveHits = (steps: number[]) => at(steps, 'clave', { vel: 0.9 });

const son: Tradition = {
  id: 'son',
  label: 'Afro-Cuban son',
  steps: 16,
  stepsPerBeat: 2,
  groups: [4, 4],
  bpm: 100,
  bpmRange: [70, 130],
  one: 'beat 1',
  blurb:
    'Two bars of 4/4, counted in eighth notes. The clave is the two-bar reference; the conga and bass play one-bar tumbaos that repeat twice in each clave cycle. The bass avoids beat 1 altogether: it anticipates, landing on the "and" of 2 and on 4 and holding across the bar line.',
  parts: [
    {
      id: 'clave',
      label: 'Clave',
      role: 'The two-bar timeline: three strokes, then two (or two, then three).',
      reference: true,
      hits: claveHits(SON_32),
      add: { voice: 'clave', vel: 0.9 },
      alts: [
        { id: 'son32', label: 'Son 3-2', hits: claveHits(SON_32) },
        { id: 'son23', label: 'Son 2-3', hits: claveHits(rotate(at(SON_32, 'clave'), 8, 16).map((h) => h.step)) },
        { id: 'rumba32', label: 'Rumba 3-2', hits: claveHits(RUMBA_32) },
        { id: 'rumba23', label: 'Rumba 2-3', hits: claveHits(rotate(at(RUMBA_32, 'clave'), 8, 16).map((h) => h.step)) },
      ],
    },
    {
      id: 'conga',
      label: 'Conga',
      role: 'The tumbao: a slap on 2, two open tones on 4 and its "and", soft touches between.',
      hits: [0, 8].flatMap((b) => [
        { step: b, voice: 'congaTouch' as VoiceId, vel: 0.3, label: 'h' },
        { step: b + 1, voice: 'congaTouch' as VoiceId, vel: 0.25, label: 't' },
        { step: b + 2, voice: 'congaSlap' as VoiceId, vel: 0.85, label: 'S' },
        { step: b + 3, voice: 'congaTouch' as VoiceId, vel: 0.25, label: 't' },
        { step: b + 4, voice: 'congaTouch' as VoiceId, vel: 0.3, label: 'h' },
        { step: b + 5, voice: 'congaTouch' as VoiceId, vel: 0.25, label: 't' },
        { step: b + 6, voice: 'congaOpen' as VoiceId, vel: 0.85, label: 'O' },
        { step: b + 7, voice: 'congaOpen' as VoiceId, vel: 0.8, label: 'O' },
      ]),
      add: { voice: 'congaOpen', vel: 0.8 },
    },
    {
      id: 'bass',
      label: 'Bass',
      role: 'The anticipated bass tumbao: the "and" of 2 and beat 4, never beat 1.',
      // C for a bar, then G7. The note on 4 is the root of the next bar's
      // chord, arriving early and held across the bar line.
      hits: [
        { step: 3, voice: 'bass', midi: 48, len: 3 },
        { step: 6, voice: 'bass', midi: 43, len: 5 },
        { step: 11, voice: 'bass', midi: 50, len: 3 },
        { step: 14, voice: 'bass', midi: 48, len: 5 },
      ],
      add: { voice: 'bass', midi: 43, len: 2 },
    },
    {
      id: 'guiro',
      label: 'Shaker',
      role: 'A steady eighth-note pulse.',
      hits: range(16).map((step) => ({ step, voice: 'shaker' as VoiceId, vel: step % 2 ? 0.3 : 0.55 })),
      add: { voice: 'shaker', vel: 0.5 },
      muted: true,
    },
  ],
};

// ---------- Jazz (four bars of swung 4/4, triplet grid) ----------

// Two-five-one-six in C: Dm7 | G7 | Cmaj7 | A7, walking quarter notes.
const WALK = [50, 48, 45, 41, 43, 47, 50, 53, 52, 50, 48, 47, 45, 49, 52, 51];
const COMP: { step: number; midi: number[] }[] = [
  { step: 5, midi: [53, 57, 60, 64] }, // Dm9 shell, on the "and" of 2
  { step: 11, midi: [53, 59, 64] }, // G13 (rootless), anticipating bar 2
  { step: 20, midi: [53, 59, 64] },
  { step: 24, midi: [52, 55, 59, 62] }, // Cmaj9
  { step: 32, midi: [52, 55, 59, 62] },
  { step: 35, midi: [55, 61, 66] }, // A13 (rootless), anticipating bar 4
  { step: 44, midi: [55, 61, 66] },
];

const jazz: Tradition = {
  id: 'jazz',
  label: 'Jazz swing',
  steps: 48,
  stepsPerBeat: 3,
  groups: [4, 4, 4, 4],
  bpm: 150,
  bpmRange: [80, 260],
  swing: true,
  one: 'bar 1',
  blurb:
    'Four bars of medium swing over a two-five-one-six progression in C. The ride cymbal is the time reference; the hi-hat closes on 2 and 4; the bass walks one note per beat; the piano comps in short, irregular chords. The grid divides each beat in three, and the swing control moves the third step.',
  parts: [
    {
      id: 'ride',
      label: 'Ride',
      role: 'Spang-a-lang: every beat, plus a skip note after 2 and after 4.',
      reference: true,
      hits: [0, 12, 24, 36].flatMap((b) => [
        { step: b, voice: 'ride' as VoiceId, vel: 0.85 },
        { step: b + 3, voice: 'ride' as VoiceId, vel: 0.95 },
        { step: b + 5, voice: 'ride' as VoiceId, vel: 0.6 },
        { step: b + 6, voice: 'ride' as VoiceId, vel: 0.85 },
        { step: b + 9, voice: 'ride' as VoiceId, vel: 0.95 },
        { step: b + 11, voice: 'ride' as VoiceId, vel: 0.6 },
      ]),
      add: { voice: 'ride', vel: 0.7 },
    },
    {
      id: 'hat',
      label: 'Hi-hat (foot)',
      role: 'Closed with the foot on 2 and 4.',
      hits: [0, 12, 24, 36].flatMap((b) => at([b + 3, b + 9], 'hat', { vel: 0.6 })),
      add: { voice: 'hat', vel: 0.6 },
    },
    {
      id: 'bass',
      label: 'Walking bass',
      role: 'One note per beat, outlining the chords and leading into the next one.',
      hits: WALK.map((midi, k) => ({ step: k * 3, voice: 'bass' as VoiceId, midi, len: 3, vel: 0.85 })),
      add: { voice: 'bass', midi: 43, len: 3 },
    },
    {
      id: 'piano',
      label: 'Piano comping',
      role: 'Short chords placed irregularly, often just before a beat.',
      hits: COMP.map((c) => ({ step: c.step, voice: 'piano' as VoiceId, midi: c.midi, len: 2, vel: 0.7 })),
      add: { voice: 'piano', midi: [53, 57, 60, 64], len: 2 },
    },
    {
      id: 'kick',
      label: 'Kick (feathered)',
      role: 'Barely audible quarter notes, felt more than heard.',
      hits: range(16).map((k) => ({ step: k * 3, voice: 'kick' as VoiceId, vel: 0.2 })),
      add: { voice: 'kick', vel: 0.5 },
      muted: true,
    },
  ],
};

// ---------- Funk (one bar of sixteenths) ----------

const E9 = [52, 56, 62, 66];

const funk: Tradition = {
  id: 'funk',
  label: 'Funk',
  steps: 16,
  stepsPerBeat: 4,
  groups: [4],
  bpm: 108,
  bpmRange: [80, 130],
  one: 'the One',
  blurb:
    'One bar of sixteenths in the James Brown manner (an original pattern, not a transcription). The kick and bass hit the One together and hard; after that, every part fills different sixteenths. The guitar scratches a single chord; the snare adds ghost notes between the backbeats.',
  parts: [
    {
      id: 'kick',
      label: 'Kick',
      role: 'The One, hard; then syncopated kicks that push toward beat 3.',
      reference: true,
      hits: [{ step: 0, voice: 'kick', vel: 1 }, { step: 7, voice: 'kick', vel: 0.75 }, { step: 10, voice: 'kick', vel: 0.8 }],
      add: { voice: 'kick', vel: 0.8 },
    },
    {
      id: 'bass',
      label: 'Bass',
      role: 'Lands on the One with the kick, then leaves space.',
      hits: [
        { step: 0, voice: 'bass', midi: 40, len: 2, vel: 1 },
        { step: 3, voice: 'bass', midi: 52, len: 1, vel: 0.7 },
        { step: 6, voice: 'bass', midi: 43, len: 1, vel: 0.75 },
        { step: 7, voice: 'bass', midi: 45, len: 1, vel: 0.75 },
        { step: 10, voice: 'bass', midi: 47, len: 2, vel: 0.8 },
        { step: 14, voice: 'bass', midi: 50, len: 2, vel: 0.75 },
      ],
      add: { voice: 'bass', midi: 40, len: 1 },
    },
    {
      id: 'snare',
      label: 'Snare',
      role: 'Backbeat on 2 and 4, ghost notes between.',
      hits: [
        { step: 4, voice: 'snare', vel: 1 },
        { step: 12, voice: 'snare', vel: 1 },
        ...at([2, 9, 11, 15], 'snare', { vel: 0.22 }),
      ],
      add: { voice: 'snare', vel: 0.8 },
    },
    {
      id: 'hat',
      label: 'Hi-hat',
      role: 'Even sixteenths, accented on the eighths.',
      hits: range(16).map((step) => ({ step, voice: 'hat' as VoiceId, vel: step % 2 ? 0.35 : 0.7 })),
      add: { voice: 'hat', vel: 0.6 },
    },
    {
      id: 'guitar',
      label: 'Guitar',
      role: 'Scratch chords on one chord: accents on offbeat sixteenths.',
      hits: [
        { step: 2, voice: 'guitar', midi: E9, vel: 0.9 },
        { step: 5, voice: 'guitar', midi: E9, vel: 0.5 },
        { step: 6, voice: 'guitar', midi: E9, vel: 0.85 },
        { step: 9, voice: 'guitar', midi: E9, vel: 0.5 },
        { step: 11, voice: 'guitar', midi: E9, vel: 0.85 },
        { step: 13, voice: 'guitar', midi: E9, vel: 0.5 },
        { step: 14, voice: 'guitar', midi: E9, vel: 0.85 },
      ],
      add: { voice: 'guitar', midi: E9, vel: 0.7 },
    },
  ],
};

// ---------- Hindustani tintal (16 beats, two steps per beat) ----------

type Bol = 'Dha' | 'Dhin' | 'Tin' | 'Ta' | 'Na' | 'Ti' | 'Ra' | 'Ki' | 'Ṭa';
const BOL_VOICE: Record<Bol, VoiceId> = { Dha: 'tablaDha', Dhin: 'tablaDhin', Tin: 'tablaTin', Ta: 'tablaNa', Na: 'tablaNa', Ti: 'tablaTe', Ra: 'tablaTe', Ki: 'tablaTe', Ṭa: 'tablaTe' };
const THEKA: Bol[] = ['Dha', 'Dhin', 'Dhin', 'Dha', 'Dha', 'Dhin', 'Dhin', 'Dha', 'Dha', 'Tin', 'Tin', 'Ta', 'Ta', 'Dhin', 'Dhin', 'Dha'];
const bol = (step: number, b: Bol, vel = 0.8): Hit => ({ step, voice: BOL_VOICE[b], label: b, vel });
const thekaHits = (beats: number) => THEKA.slice(0, beats).map((b, k) => bol(k * 2, b, k === 0 ? 1 : 0.8));

// A tihai: a five-pulse phrase (Ti Ra Ki Ṭa Dha) played three times with a
// one-pulse gap: 3 × 5 + 2 × 1 = 17 pulses. Starting at pulse 16 (beat 9),
// its last Dha falls on pulse 32, which is sam of the next cycle.
const TIHAI_PHRASE: Bol[] = ['Ti', 'Ra', 'Ki', 'Ṭa', 'Dha'];
const tihaiHits: Hit[] = [16, 22, 28].flatMap((s) => TIHAI_PHRASE.map((b, k) => bol((s + k) % 32, b, b === 'Dha' ? 1 : 0.55)));

const TINTAL_MARKERS: Marker[] = [
  { beat: 0, kind: 'clap', label: 'X' },
  { beat: 4, kind: 'clap', label: '2' },
  { beat: 8, kind: 'wave', label: '0' },
  { beat: 12, kind: 'clap', label: '3' },
];
const tintalHands: Part = {
  id: 'hands',
  label: 'Hands (tālī, khālī)',
  role: 'Claps on beats 1, 5, and 13; a silent wave on beat 9.',
  hits: [
    { step: 0, voice: 'handClap', vel: 1, label: 'X' },
    { step: 8, voice: 'handClap', vel: 0.8, label: '2' },
    { step: 16, voice: 'handWave', vel: 0.8, label: '0' },
    { step: 24, voice: 'handClap', vel: 0.8, label: '3' },
  ],
  add: { voice: 'handClap' },
  muted: true,
};

const tintal: Tradition = {
  id: 'tintal',
  label: 'Tīntāl',
  steps: 32,
  stepsPerBeat: 2,
  groups: [4, 4, 4, 4],
  bpm: 132,
  bpmRange: [60, 240],
  one: 'sam',
  markers: TINTAL_MARKERS,
  blurb:
    'Tīntāl, sixteen beats in four sections of four. The tabla plays the theka, the cycle\'s spoken-and-drummed identity: Dha Dhin Dhin Dha, twice; then Dha Tin Tin Ta, Ta Dhin Dhin Dha. In the "empty" third section (khālī) the low drum drops out, so you can hear where you are. The hand-gesture row shows the claps (X, 2, 3) and the wave (0).',
  parts: [
    {
      id: 'theka',
      label: 'Tabla theka',
      role: 'The bols of the cycle, one per beat. The low drum is silent on beats 10 to 13.',
      reference: true,
      hits: thekaHits(16),
      add: { voice: 'tablaNa', label: 'Na' },
    },
    tintalHands,
  ],
};

const tihai: Tradition = {
  ...tintal,
  id: 'tihai',
  label: 'Tīntāl with tihai',
  blurb:
    'The same cycle, but from beat 9 the tabla leaves the theka and plays a tihai: one phrase (Ti Ra Ki Ṭa Dha) three times, with a short gap between, calculated so that the last Dha lands exactly on sam. Real players use tihais to end a passage, not every cycle; the lab repeats it so you can learn the arithmetic.',
  parts: [
    {
      id: 'theka',
      label: 'Tabla',
      role: 'Theka for beats 1 to 8, then the tihai, landing on sam.',
      reference: true,
      // Beat 1's Dha is both the theka's first stroke and the tihai's landing.
      hits: thekaHits(8).concat(tihaiHits.filter((h) => h.step !== 0)),
      add: { voice: 'tablaNa', label: 'Na' },
    },
    { ...tintalHands, muted: false },
  ],
};

// ---------- Carnatic adi tala (8 beats: 4 + 2 + 2) ----------

const ADI_MARKERS: Marker[] = [
  { beat: 0, kind: 'clap', label: 'clap' },
  { beat: 1, kind: 'finger', label: '1' },
  { beat: 2, kind: 'finger', label: '2' },
  { beat: 3, kind: 'finger', label: '3' },
  { beat: 4, kind: 'clap', label: 'clap' },
  { beat: 5, kind: 'wave', label: 'wave' },
  { beat: 6, kind: 'clap', label: 'clap' },
  { beat: 7, kind: 'wave', label: 'wave' },
];

function adi(nadai: 3 | 4): Tradition {
  const syl = nadai === 4 ? ['ta', 'ka', 'di', 'mi'] : ['ta', 'ki', 'ṭa'];
  const steps = 8 * nadai;
  const hands: Hit[] = ADI_MARKERS.map((m) => ({
    step: m.beat * nadai,
    voice: m.kind === 'clap' ? 'handClap' : m.kind === 'wave' ? 'handWave' : 'handFinger',
    vel: m.beat === 0 ? 1 : 0.8,
    label: m.label === 'clap' ? 'C' : m.label === 'wave' ? 'W' : m.label,
  }));
  return {
    id: nadai === 4 ? 'adi' : 'adi3',
    label: nadai === 4 ? 'Ādi tāla' : 'Ādi tāla in threes',
    steps,
    stepsPerBeat: nadai,
    groups: [4, 2, 2],
    bpm: nadai === 4 ? 70 : 80,
    bpmRange: [40, 120],
    one: 'samam',
    markers: ADI_MARKERS,
    blurb:
      nadai === 4
        ? 'Ādi tāla, eight beats grouped 4 + 2 + 2, kept with the hand: a clap and three finger counts, then clap-wave, clap-wave. Each beat is divided in four (chatusra naḍai), recited "ta ka di mi". There is no fixed drum pattern: the mridangam player improvises within the cycle.'
        : 'The same eight beats and the same hand gestures, but each beat divided in three (tisra naḍai), recited "ta ki ṭa". The cycle hasn\'t changed; only the pulse inside each beat has.',
    parts: [
      {
        id: 'hands',
        label: 'Hands (kriyā)',
        role: 'Clap, three finger counts, clap, wave, clap, wave.',
        reference: true,
        hits: hands,
        add: { voice: 'handClap' },
      },
      {
        id: 'syllables',
        label: nadai === 4 ? 'Ta ka di mi' : 'Ta ki ṭa',
        role: `The ${nadai} subdivisions of each beat, spoken as rhythm syllables (solkaṭṭu).`,
        hits: range(steps).map((step) => ({ step, voice: 'tick' as VoiceId, vel: step % nadai === 0 ? 0.8 : 0.35, label: syl[step % nadai] })),
        add: { voice: 'tick' },
      },
    ],
  };
}

// ---------- Techno / house (one bar of sixteenths) ----------

const techno: Tradition = {
  id: 'techno',
  label: 'Techno',
  steps: 16,
  stepsPerBeat: 4,
  groups: [4],
  bpm: 128,
  bpmRange: [110, 150],
  one: 'beat 1',
  blurb:
    'One bar on a 16-step grid in the drum-machine manner: kick on every beat, open hi-hat on every offbeat, clap on 2 and 4, a bass note on each offbeat, and a chord stab every three steps, which cuts across the four-beat bar until the pattern restarts.',
  parts: [
    {
      id: 'kick',
      label: 'Kick',
      role: 'Four-on-the-floor: every beat, nothing else.',
      reference: true,
      hits: at([0, 4, 8, 12], 'kick', { vel: 1 }),
      add: { voice: 'kick', vel: 0.9 },
    },
    {
      id: 'openhat',
      label: 'Open hat',
      role: 'The offbeat "tss" between kicks.',
      hits: at([2, 6, 10, 14], 'openHat', { vel: 0.8 }),
      add: { voice: 'openHat', vel: 0.7 },
    },
    {
      id: 'hat',
      label: 'Closed hat',
      role: 'Sixteenths, quiet.',
      hits: range(16).map((step) => ({ step, voice: 'hat' as VoiceId, vel: step % 4 === 2 ? 0 : 0.3 })).filter((h) => h.vel > 0),
      add: { voice: 'hat', vel: 0.4 },
    },
    {
      id: 'clap',
      label: 'Clap',
      role: 'Backbeat on 2 and 4.',
      hits: at([4, 12], 'clap', { vel: 0.8 }),
      add: { voice: 'clap', vel: 0.8 },
    },
    {
      id: 'bass',
      label: 'Bass',
      role: 'Offbeat bass: one note on each "and", answering the kick.',
      hits: at([2, 6, 10, 14], 'bass', { midi: 33, len: 1, vel: 0.9 }),
      add: { voice: 'bass', midi: 33, len: 1 },
    },
    {
      id: 'stab',
      label: 'Stab',
      role: 'A chord every three steps (3 + 3 + 3 + 3 + 4): a cross-rhythm against the four beats.',
      hits: at([0, 3, 6, 9, 12], 'stab', { midi: [57, 60, 64], vel: 0.6 }),
      add: { voice: 'stab', midi: [57, 60, 64], vel: 0.6 },
      muted: true,
    },
  ],
};

export const TRADITIONS: Tradition[] = [westAfrica, son, jazz, funk, tintal, tihai, adi(4), adi(3), techno];
export const TRADITION_IDS = TRADITIONS.map((t) => t.id);

// ---------- timing ----------

/**
 * Start of step i within its beat, as a fraction of the beat. Straight grids
 * divide the beat evenly. With swing on a three-step (triplet) grid, the
 * third step moves to `swing` (2/3 = exact triplet, 0.5 = straight eighth).
 */
export function stepPos(k: number, stepsPerBeat: number, swing?: number): number {
  if (swing === undefined || stepsPerBeat !== 3) return k / stepsPerBeat;
  return k === 0 ? 0 : k === 1 ? Math.min(1 / 3, swing - 0.08) : k === 2 ? swing : 1;
}

/** Duration of step i in seconds. */
export function stepDur(i: number, t: Pick<Tradition, 'stepsPerBeat'>, bpm: number, swing?: number): number {
  const beat = 60 / bpm;
  const k = i % t.stepsPerBeat;
  return beat * (stepPos(k + 1, t.stepsPerBeat, swing) - stepPos(k, t.stepsPerBeat, swing));
}

export function beatsOf(t: Pick<Tradition, 'steps' | 'stepsPerBeat'>) {
  return t.steps / t.stepsPerBeat;
}

/** Beat indices where each group (bar, tala section) starts. */
export function groupStarts(t: Pick<Tradition, 'groups'>): number[] {
  const out: number[] = [];
  let b = 0;
  for (const g of t.groups) {
    out.push(b);
    b += g;
  }
  return out;
}

// ---------- sounds ----------

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function envGain(ctx: BaseAudioContext, t: number, peak: number, decay: number, attack = 0.002) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function tone(run: Run, dest: AudioNode, t: number, f0: number, f1: number, peak: number, decay: number, type: OscillatorType = 'sine', glide = 0.05) {
  const { ctx } = run;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  const g = envGain(ctx, t, peak, decay);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + decay + 0.05);
}

let noiseBuf: AudioBuffer | null = null;
function noiseBurst(run: Run, dest: AudioNode, t: number, peak: number, decay: number, filter: BiquadFilterType, freq: number, q = 0.8, attack = 0.002) {
  const { ctx } = run;
  if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = envGain(ctx, t, peak, decay, attack);
  src.connect(f).connect(g).connect(dest);
  src.start(t);
  src.stop(t + attack + decay + 0.05);
}

/** Tabla right-hand ring (na/tin): a pitched, slightly inharmonic ring. */
function dayan(run: Run, dest: AudioNode, t: number, vel: number, decay: number) {
  const f = 520;
  for (const [r, a] of [[1, 1], [2, 0.5], [3, 0.3], [4.1, 0.12]] as const) tone(run, dest, t, f * r, f * r, 0.32 * a * vel, decay / Math.sqrt(r));
  noiseBurst(run, dest, t, 0.12 * vel, 0.02, 'highpass', 3000);
}
/** Tabla left hand (ge): a low boom that bends upward. */
function bayan(run: Run, dest: AudioNode, t: number, vel: number) {
  const { ctx } = run;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(88, t);
  o.frequency.linearRampToValueAtTime(118, t + 0.25);
  const g = envGain(ctx, t, 0.75 * vel, 0.5, 0.004);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.6);
}

function clapSound(run: Run, dest: AudioNode, t: number, vel: number, centre = 1200) {
  for (const d of [0, 0.011, 0.022]) noiseBurst(run, dest, t + d, 0.6 * vel, 0.012, 'bandpass', centre, 1.2);
  noiseBurst(run, dest, t + 0.03, 0.5 * vel, 0.09, 'bandpass', centre, 1.2);
}

function pitched(run: Run, dest: AudioNode, voice: VoiceId, t: number, vel: number, midi: number[], dur: number) {
  const ctx = run.ctx;
  const n = midi.length;
  for (const m of midi) {
    const f = midiHz(m);
    if (voice === 'bass') {
      note(run, { f, t, dur: Math.max(0.06, dur * 0.85), gain: 0.5 * vel, attack: 0.006, release: 0.08, wave: harmonicWave(ctx, 6, 1.8), dest });
    } else if (voice === 'piano') {
      note(run, { f, t, dur: Math.min(0.18, dur), gain: (0.26 * vel) / Math.sqrt(n), attack: 0.004, release: 0.25, wave: harmonicWave(ctx, 8, 1.5), dest });
    } else if (voice === 'guitar') {
      note(run, { f, t, dur: 0.035, gain: (0.22 * vel) / Math.sqrt(n), attack: 0.002, release: 0.05, wave: harmonicWave(ctx, 12, 0.9), dest });
    } else {
      // stab
      note(run, { f, t, dur: 0.09, gain: (0.2 * vel) / Math.sqrt(n), attack: 0.004, release: 0.12, wave: harmonicWave(ctx, 14, 0.85), dest });
    }
  }
  if (voice === 'guitar') noiseBurst(run, dest, t, 0.18 * vel, 0.03, 'bandpass', 2400, 1.5);
}

/** A counting click on the felt beat (louder on the first beat of the cycle). */
export function playCount(run: Run, dest: AudioNode, t: number, first: boolean) {
  tone(run, dest, t, first ? 2200 : 1700, first ? 2200 : 1700, first ? 0.3 : 0.18, 0.03, 'square');
}

/** Schedule one hit at audio time t. `dur` is the hit's length in seconds (pitched voices). */
export function playHit(run: Run, dest: AudioNode, h: Hit, t: number, dur: number) {
  const vel = h.vel ?? 0.8;
  if (vel <= 0) return;
  switch (h.voice) {
    case 'kick':
    case 'snare':
    case 'hat':
    case 'ride':
      return playDrum(h.voice, t, vel, dest);
    case 'openHat':
      return noiseBurst(run, dest, t, 0.3 * vel, 0.22, 'highpass', 7000);
    case 'clap':
      return clapSound(run, dest, t, vel);
    case 'bell':
    case 'bellLow': {
      const f = h.voice === 'bell' ? 1320 : 990;
      tone(run, dest, t, f, f, 0.26 * vel, 0.32);
      tone(run, dest, t, f * 2.76, f * 2.76, 0.12 * vel, 0.12);
      tone(run, dest, t, f * 5.4, f * 5.4, 0.05 * vel, 0.05);
      return;
    }
    case 'clave':
      tone(run, dest, t, 2500, 2400, 0.5 * vel, 0.06);
      return tone(run, dest, t, 5200, 5200, 0.08 * vel, 0.02);
    case 'rattle':
      return noiseBurst(run, dest, t, 0.35 * vel, 0.06, 'bandpass', 5000, 1.5, 0.006);
    case 'shaker':
      return noiseBurst(run, dest, t, 0.28 * vel, 0.05, 'highpass', 6000, 0.7, 0.01);
    case 'congaOpen':
      return tone(run, dest, t, 360, 330, 0.6 * vel, 0.28);
    case 'congaSlap':
      tone(run, dest, t, 420, 380, 0.4 * vel, 0.06);
      return noiseBurst(run, dest, t, 0.55 * vel, 0.05, 'bandpass', 1800, 1);
    case 'congaTouch':
      return tone(run, dest, t, 240, 220, 0.35 * vel, 0.05);
    case 'drumHi':
      tone(run, dest, t, 620, 560, 0.45 * vel, 0.08);
      return noiseBurst(run, dest, t, 0.15 * vel, 0.02, 'bandpass', 2500, 1);
    case 'drumMid':
      return tone(run, dest, t, 260, 210, 0.6 * vel, vel < 0.4 ? 0.06 : 0.2);
    case 'tablaNa':
      return dayan(run, dest, t, vel, 0.45);
    case 'tablaTin':
      return dayan(run, dest, t, vel * 0.75, 0.25);
    case 'tablaDha':
      dayan(run, dest, t, vel, 0.45);
      return bayan(run, dest, t, vel);
    case 'tablaDhin':
      dayan(run, dest, t, vel * 0.75, 0.25);
      return bayan(run, dest, t, vel);
    case 'tablaTe':
      tone(run, dest, t, 700, 620, 0.25 * vel, 0.035);
      return noiseBurst(run, dest, t, 0.2 * vel, 0.025, 'bandpass', 2200, 1);
    case 'handClap':
      return clapSound(run, dest, t, vel * 0.9, 1000);
    case 'handWave':
      return noiseBurst(run, dest, t, 0.1 * vel, 0.18, 'lowpass', 900, 0.5, 0.06);
    case 'handFinger':
      return noiseBurst(run, dest, t, 0.25 * vel, 0.02, 'bandpass', 1800, 2);
    case 'tick':
      return tone(run, dest, t, vel > 0.5 ? 1600 : 1250, vel > 0.5 ? 1500 : 1180, 0.32 * vel, 0.035, 'triangle');
    case 'bass':
    case 'piano':
    case 'guitar':
    case 'stab': {
      const m = h.midi === undefined ? [48] : Array.isArray(h.midi) ? h.midi : [h.midi];
      return pitched(run, dest, h.voice, t, vel, m, dur);
    }
  }
}
