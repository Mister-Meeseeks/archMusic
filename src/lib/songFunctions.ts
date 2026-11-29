// The Natural History of Song "World Music Quiz" (Mehr et al. 2019, Science):
// listeners hear a 14-second excerpt of a song from a small-scale society and
// guess whether it was used for dancing, healing, love, or soothing a baby.
// The data in src/data/nhs-quiz.json are the real quiz results, aggregated per
// song from the Music Lab's public repository (CC BY-NC-SA 4.0). Nothing here
// is modeled or estimated: the "worldwide" numbers are counts of answers.

import raw from '../data/nhs-quiz.json';

export type SongFunction = 'dance' | 'healing' | 'love' | 'lullaby';
export const FUNCTIONS: SongFunction[] = ['dance', 'healing', 'love', 'lullaby'];

export const FUNCTION_LABEL: Record<SongFunction, string> = {
  dance: 'Dance',
  healing: 'Healing',
  love: 'Love',
  lullaby: 'Lullaby',
};

/** Phrasing used in the quiz itself: what was the song used for? */
export const FUNCTION_PROMPT: Record<SongFunction, string> = {
  dance: 'for dancing',
  healing: 'to heal illness',
  love: 'to express love',
  lullaby: 'to soothe a baby',
};

export interface NhsSong {
  n: number; // NHS Discography number (1–118)
  type: SongFunction;
  culture: string;
  region: string;
  area: string;
  place: string | null;
  year: string | null;
  title: string;
  citation: string;
  collector: string | null;
  votes: number; // quiz responses for this song
  answers: number[]; // share of responses: [dance, healing, love, lullaby]
}

interface NhsData {
  participants: number;
  responses: number;
  confusion: Record<SongFunction, number[]>;
  songs: NhsSong[];
}

const data = raw as unknown as NhsData;

/**
 * Songs left out of the quiz: #108 is a recording of women's secret
 * ceremonies (Warlpiri/Walbiri), which shouldn't be served up as a game.
 */
const EXCLUDE = new Set([108]);

export const SONGS: NhsSong[] = data.songs.filter((s) => !EXCLUDE.has(s.n));
export const PARTICIPANTS = data.participants;
export const RESPONSES = data.responses;
/** confusion[actual][i] = share of answers naming FUNCTIONS[i], over all songs of that type. */
export const CONFUSION = data.confusion;

/** Streaming URL of the 14-second excerpt (Zenodo record 7265514). */
export function excerptUrl(n: number): string {
  return `https://zenodo.org/records/7265514/files/NHSDiscography-${String(n).padStart(3, '0')}.mp3`;
}

/** Share of quiz-takers who named this song's real function. */
export function crowdHit(s: NhsSong): number {
  return s.answers[FUNCTIONS.indexOf(s.type)];
}

export type Pool = 'any' | 'clear' | 'hard';

/** Which songs a round may draw from: all, ones most listeners got right, or ones most got wrong. */
export function inPool(s: NhsSong, pool: Pool): boolean {
  if (pool === 'clear') return crowdHit(s) >= 0.5;
  if (pool === 'hard') return crowdHit(s) < 0.3;
  return true;
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A round: `perType` songs of each function (fewer if the pool runs short), shuffled. */
export function makeRound(pool: Pool, perType = 2, rand: () => number = Math.random): NhsSong[] {
  const picks: NhsSong[] = [];
  for (const f of FUNCTIONS) {
    picks.push(...shuffle(SONGS.filter((s) => s.type === f && inPool(s, pool)), rand).slice(0, perType));
  }
  return shuffle(picks, rand);
}

export interface Tally {
  right: number;
  total: number;
  /** What the worldwide quiz-takers would have scored on the same songs (sum of their hit rates). */
  crowdExpected: number;
  /** mine[actual][guess] = count */
  mine: Record<SongFunction, number[]>;
}

export function emptyTally(): Tally {
  const mine = {} as Record<SongFunction, number[]>;
  for (const f of FUNCTIONS) mine[f] = [0, 0, 0, 0];
  return { right: 0, total: 0, crowdExpected: 0, mine };
}

export function addGuess(t: Tally, s: NhsSong, guess: SongFunction): Tally {
  const mine = { ...t.mine, [s.type]: t.mine[s.type].slice() };
  mine[s.type][FUNCTIONS.indexOf(guess)] += 1;
  return {
    right: t.right + (guess === s.type ? 1 : 0),
    total: t.total + 1,
    crowdExpected: t.crowdExpected + crowdHit(s),
    mine,
  };
}

export function describeSong(s: NhsSong): string {
  const where = s.place ? `${s.culture} (${s.place})` : `${s.culture} (${s.region})`;
  return `${where}${s.year ? `, recorded ${s.year}` : ''}`;
}
