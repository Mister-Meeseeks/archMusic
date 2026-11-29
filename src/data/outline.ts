// The master plan. Chapters listed here show up on the contents page even
// before they're written. Link content to the outline with the `volume` and
// `chapter` frontmatter fields.
//
// Source: the six-volume outline from the initial planning conversation, plus
// an Overture (vol 0) and the Musical Atlas (vol 7). Expect this to evolve.

/**
 * `slug` is a chapter's permanent name. It matches the end of the chapter's file id
 * (v5-06-texture → texture) and is what <ChapterRef to="texture" /> points at, so
 * chapters can be reordered without rewriting cross-references.
 */
export type OutlineChapter = { slug: string; title: string };
export type OutlineVolume = { n: number; title: string; blurb: string; chapters: OutlineChapter[] };

export const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

export const OUTLINE: OutlineVolume[] = [
  {
    n: 0,
    title: 'Overture',
    blurb: 'One song taken apart along every dimension: a preview of what the course teaches you to hear.',
    chapters: [
      { slug: 'overture', title: 'What is a piece of music doing that I don’t yet know how to hear?' },
      { slug: 'toolkit', title: 'The toolkit: notes, intervals, chords, beats, and bars' },
    ],
  },
  {
    n: 1,
    title: 'Sound and Perception',
    blurb: 'The physics of sound, the biology of hearing, and how vibrations become auditory objects.',
    chapters: [
      { slug: 'vibrations', title: 'Vibrations, waves, frequency, amplitude, and phase' },
      { slug: 'harmonics', title: 'Harmonics, spectra, resonance, and the harmonic series' },
      { slug: 'percept', title: 'From ear to percept: pitch, loudness, and timbre' },
      { slug: 'scene-analysis', title: 'Auditory scene analysis: hearing instruments, not a mass of frequencies' },
      { slug: 'consonance', title: 'What makes a chord dissonant? Beating, roughness, and consonance' },
      { slug: 'expectation', title: 'Attention, memory, expectation, and emotional response' },
    ],
  },
  {
    n: 2,
    title: 'Time and Rhythm',
    blurb: 'Pulse, meter, subdivision, syncopation, groove, polyrhythm, and rhythmic expectation.',
    chapters: [
      { slug: 'time', title: 'Musical time: tempo, pulse, events, and meter' },
      { slug: 'beat', title: 'Why we hear beats nobody plays' },
      { slug: 'syncopation', title: 'Subdivision, syncopation, accent, and grouping' },
      { slug: 'polyrhythm', title: 'Polyrhythm, cross-rhythm, polymeter, and phase' },
      { slug: 'groove', title: 'Swing, microtiming, and groove' },
      { slug: 'traditions', title: 'Rhythmic traditions: funk, jazz, Afro-Cuban, West African, tala, techno' },
      { slug: 'body', title: 'Rhythm and the body: entrainment, dance, synchrony' },
    ],
  },
  {
    n: 3,
    title: 'Pitch and Musical Grammar',
    blurb: 'Intervals, tuning, scales, melody, harmony, counterpoint, and other pitch grammars.',
    chapters: [
      { slug: 'intervals', title: 'Pitch, intervals, ratios, and tuning' },
      { slug: 'scales', title: 'Why scales exist: 12-TET and its alternatives' },
      { slug: 'melody', title: 'Melody: contour, motif, phrasing, ornament' },
      { slug: 'tonality', title: 'Tonal centers, modes, and pitch hierarchies' },
      { slug: 'harmony', title: 'Vertical harmony: chords, voice leading, tension' },
      { slug: 'function', title: 'Functional harmony and the Western tonal tradition' },
      { slug: 'extended-harmony', title: 'Jazz, modal, chromatic, and extended harmony' },
      { slug: 'counterpoint', title: 'Counterpoint: independent melodies together' },
      { slug: 'post-tonal', title: 'Post-tonal harmony: atonality and serialism' },
      { slug: 'pitch-grammars', title: 'Other pitch grammars: raga, maqam, gamelan' },
    ],
  },
  {
    n: 4,
    title: 'Timbre and Sound Design',
    blurb: 'Instruments as physical systems, the voice, synthesis, recording, and mixing as composition.',
    chapters: [
      { slug: 'instruments', title: 'Acoustic instruments as physical systems' },
      { slug: 'voice', title: 'The human voice: formants, breath, expression' },
      { slug: 'envelopes', title: 'Envelopes and spectral evolution' },
      { slug: 'orchestration', title: 'Orchestration: how sources combine' },
      { slug: 'synthesis', title: 'Synthesis: additive, subtractive, FM, granular, wavetable, physical modeling' },
      { slug: 'sampling', title: 'Sampling, looping, distortion, filtering, stretching' },
      { slug: 'recording', title: 'Recording, microphones, reverb, and space' },
      { slug: 'mixing', title: 'Mixing and mastering as composition' },
      { slug: 'timbre-composition', title: 'Timbre-driven composition: from spectralism to modern pop' },
    ],
  },
  {
    n: 5,
    title: 'Composition and Musical Architecture',
    blurb: 'Phrases, repetition, development, tension, form, process, texture, and meaning.',
    chapters: [
      { slug: 'phrase', title: 'The phrase and recognizable units' },
      { slug: 'development', title: 'Repetition, variation, transformation, development' },
      { slug: 'tension', title: 'Tension, release, contrast, climax' },
      { slug: 'form', title: 'Form: verse-chorus, blues, sonata, rondo, through-composed' },
      { slug: 'cyclic-forms', title: 'Cyclic and process forms: ostinato, minimalism, loops' },
      { slug: 'texture', title: 'Layering, texture, and attention management' },
      { slug: 'improvisation', title: 'Improvisation and open forms: composing in real time' },
      { slug: 'words', title: 'Words and music: text setting, lyrics, and the singing voice' },
      { slug: 'meaning', title: 'Meaning and emotion: what music says and how it moves us' },
    ],
  },
  {
    n: 6,
    title: 'Music as a Human System',
    blurb: 'Communication, performance, transmission, culture, technology, genre, and economics.',
    chapters: [
      { slug: 'functions', title: 'Music as communication, ritual, entertainment, identity' },
      { slug: 'performance', title: 'Performance and coordination' },
      { slug: 'transmission', title: 'Oral tradition, notation, recording' },
      { slug: 'technology', title: 'How instruments and technology shape composition' },
      { slug: 'cultures', title: 'Musical cultures: how traditions form, meet, and mix' },
      { slug: 'genres', title: 'Genres as evolving ecosystems' },
      { slug: 'economics', title: 'The economics of music' },
    ],
  },
  {
    n: 7,
    title: 'The Musical Atlas',
    blurb: 'Case studies that trace one piece through every layer: acoustics to culture.',
    chapters: [
      { slug: 'i-feel-love', title: 'I Feel Love (1977)' },
    ],
  },
];

/** Chapter id prefix used by concepts.yaml, e.g. chapterKey(1, 5) = 'v1-05'. */
export function chapterKey(volume: number, chapter: number): string {
  return `v${volume}-${String(chapter).padStart(2, '0')}`;
}

/** Human label for a chapter key, e.g. 'v1-05' -> '1.5', 'v0-02' -> 'Overture 2'. */
export function chapterLabel(key: string): string {
  const [, v, c] = key.match(/^v(\d)-(\d+)$/) ?? [];
  if (!v) return key;
  const n = Number(c);
  if (v === '0') return `Overture ch. ${n}`;
  if (v === '7') return `Atlas ${n}`;
  return `${v}.${n}`;
}

export function volumeLabel(n: number): string {
  if (n === 0) return 'Overture';
  if (n === 7) return 'Atlas';
  return `Volume ${ROMAN[n]}`;
}

/** Look up a chapter by its permanent slug. */
export function findChapter(slug: string): { volume: number; chapter: number; title: string; key: string } | undefined {
  for (const vol of OUTLINE) {
    const i = vol.chapters.findIndex((c) => c.slug === slug);
    if (i >= 0) return { volume: vol.n, chapter: i + 1, title: vol.chapters[i].title, key: chapterKey(vol.n, i + 1) };
  }
  return undefined;
}
