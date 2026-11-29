// "What is this song for?" The Natural History of Song's World Music Quiz:
// hear 14 seconds of a song from somewhere you probably know nothing about,
// guess its use (dance, healing, love, lullaby), then see the real answer and
// how roughly 1,500 other quiz-takers answered the same clip.
// Data and audio: Mehr et al. 2019 (Science); see src/lib/songFunctions.ts.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONFUSION,
  FUNCTIONS,
  FUNCTION_LABEL,
  FUNCTION_PROMPT,
  PARTICIPANTS,
  RESPONSES,
  addGuess,
  crowdHit,
  describeSong,
  emptyTally,
  excerptUrl,
  makeRound,
  type NhsSong,
  type Pool,
  type SongFunction,
  type Tally,
} from '../../lib/songFunctions';
import { Readout, Segmented, Widget, useAudioOwner } from './ui';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmt = (n: number) => n.toLocaleString('en-US');

function Bars(props: { shares: number[]; truth: SongFunction; mine?: SongFunction | null }) {
  return (
    <div className="sf-bars">
      {FUNCTIONS.map((f, i) => (
        <div key={f} className={'sf-bar' + (f === props.truth ? ' is-true' : '')}>
          <span className="sf-bar-label">
            {FUNCTION_LABEL[f]}
            {props.mine === f && <span className="sf-you"> ← you</span>}
          </span>
          <span className="w-bar-track">
            <span className="sf-fill" style={{ width: pct(props.shares[i]) }} />
          </span>
          <span className="sf-bar-value">{pct(props.shares[i])}</span>
        </div>
      ))}
    </div>
  );
}

function Matrix(props: { rows: Record<SongFunction, number[]>; asShare: boolean }) {
  return (
    <table className="sf-matrix">
      <thead>
        <tr>
          <th scope="col">Actually</th>
          {FUNCTIONS.map((f) => (
            <th scope="col" key={f}>
              {FUNCTION_LABEL[f]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {FUNCTIONS.map((actual) => {
          const row = props.rows[actual];
          const sum = row.reduce((a, b) => a + b, 0);
          return (
            <tr key={actual}>
              <th scope="row">{FUNCTION_LABEL[actual]}</th>
              {row.map((v, i) => {
                const share = props.asShare ? v : sum ? v / sum : 0;
                return (
                  <td
                    key={i}
                    className={FUNCTIONS[i] === actual ? 'is-diag' : ''}
                    style={{ ['--sf-a' as string]: String(Math.round(share * 55)) + '%' /* tint strength; capped so text stays legible */ }}
                  >
                    {props.asShare ? pct(v) : sum ? v : '–'}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function SongFunctionQuiz(props: { perType?: number }) {
  const perType = props.perType ?? 2;
  const [pool, setPool] = useState<Pool>('any');
  const [round, setRound] = useState<NhsSong[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [guess, setGuess] = useState<SongFunction | null>(null);
  const [tally, setTally] = useState<Tally>(emptyTally);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    const a = audio.current;
    if (a) {
      a.pause();
      a.currentTime = 0;
    }
    setPlaying(false);
  }, []);
  useAudioOwner(playing, stop);
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );

  const song = round ? round[idx] : null;
  const done = !!round && idx === round.length - 1 && !!guess;

  const play = (s: NhsSong) => {
    setError(null);
    let a = audio.current;
    if (!a) {
      a = new Audio();
      a.preload = 'none';
      a.addEventListener('ended', () => setPlaying(false));
      a.addEventListener('error', () => {
        setPlaying(false);
        setError('Couldn’t load the clip from Zenodo (zenodo.org). Check your connection and try again.');
      });
      audio.current = a;
    }
    const url = excerptUrl(s.n);
    if (a.src !== url) a.src = url;
    a.currentTime = 0;
    a.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  };

  const start = (p: Pool = pool) => {
    stop();
    const r = makeRound(p, perType);
    setRound(r);
    setIdx(0);
    setGuess(null);
    setTally(emptyTally());
    if (r.length) play(r[0]);
  };

  const next = () => {
    if (!round || idx >= round.length - 1) return;
    stop();
    setIdx(idx + 1);
    setGuess(null);
    play(round[idx + 1]);
  };

  const answer = (f: SongFunction) => {
    if (!song || guess) return;
    setGuess(f);
    setTally((t) => addGuess(t, song, f));
  };

  return (
    <Widget
      kicker="Listening experiment"
      title="What is this song for?"
      caption={
        <>
          Real stimuli and real results. Each clip is a 14-second excerpt of a field recording from the{' '}
          <em>Natural History of Song</em> discography: 118 songs from 86 mostly small-scale societies, chosen by
          their ethnographic documentation as dance songs, healing songs, love songs, or lullabies. The bars show how{' '}
          {fmt(RESPONSES)} answers from {fmt(PARTICIPANTS)} people in the Music Lab’s online World Music Quiz split
          for that clip (about 1,500 answers per song); chance is 25%. The table compares your answers with theirs.
          “Clear” clips are ones most quiz-takers got right; “hard” ones, fewer than 30%. Data: Mehr et al. 2019,{' '}
          <em>Science</em>, via The Music Lab (CC BY-NC-SA 4.0); audio streams from Zenodo. One recording of secret
          ceremonies is left out.
        </>
      }
    >
      <div className="w-controls">
        <button type="button" className="w-play" onClick={() => start()}>
          <span className="w-play-icon" aria-hidden>
            ▶
          </span>
          {round ? 'New round' : `Start (${perType * 4} songs)`}
        </button>
        <Segmented
          label="Clips"
          value={pool}
          options={[
            { value: 'any', label: 'Any' },
            { value: 'clear', label: 'Clear' },
            { value: 'hard', label: 'Hard' },
          ]}
          onChange={(p) => {
            setPool(p);
            if (round) start(p);
          }}
        />
      </div>

      {song && round && (
        <>
          <div className="w-controls">
            <span className="w-label">
              Song {idx + 1} of {round.length}
            </span>
            <button
              type="button"
              className={'w-play small' + (playing ? ' is-playing' : '')}
              onClick={() => (playing ? stop() : play(song))}
            >
              {playing ? '■ Stop' : '▶ Play clip'}
            </button>
          </div>
          {error && <p className="w-note w-quiz-no">{error}</p>}
          <p className="w-note">Was this song used…</p>
          <div className="w-quiz-answers">
            {FUNCTIONS.map((f) => (
              <button
                type="button"
                key={f}
                className={
                  'w-quiz-btn' +
                  (guess && f === song.type ? ' is-right' : '') +
                  (guess === f && f !== song.type ? ' is-wrong' : '')
                }
                onClick={() => answer(f)}
                disabled={!!guess}
              >
                <strong>{FUNCTION_LABEL[f]}</strong> <span className="muted">{FUNCTION_PROMPT[f]}</span>
              </button>
            ))}
          </div>

          {guess && (
            <div className="sf-reveal">
              <p className={'w-note ' + (guess === song.type ? 'w-quiz-ok' : 'w-quiz-no')}>
                {guess === song.type ? 'Yes: ' : 'No: '}a {FUNCTION_LABEL[song.type].toLowerCase()} song.{' '}
                <strong>{song.title || 'Untitled'}</strong>, {describeSong(song)}.{' '}
                {pct(crowdHit(song))} of {fmt(song.votes)} quiz-takers got it.
              </p>
              <span className="w-label">How the quiz-takers answered this clip</span>
              <Bars shares={song.answers} truth={song.type} mine={guess} />
              <p className="sf-cite">Source: {song.citation}</p>
              {!done && (
                <button type="button" className="w-play small" onClick={next}>
                  Next song →
                </button>
              )}
            </div>
          )}

          {tally.total > 0 && (
            <div className="w-readouts">
              <Readout label="Your score">
                {tally.right} / {tally.total}
              </Readout>
              <Readout label="Quiz-takers on these clips">
                {tally.crowdExpected.toFixed(1)} / {tally.total}
              </Readout>
              <Readout label="Chance">
                {(tally.total / 4).toFixed(1)} / {tally.total}
              </Readout>
            </div>
          )}

          {done && (
            <div className="sf-matrices">
              <div>
                <span className="w-label">Your answers (count)</span>
                <Matrix rows={tally.mine} asShare={false} />
              </div>
              <div>
                <span className="w-label">All quiz-takers, all songs</span>
                <Matrix rows={CONFUSION} asShare />
              </div>
              <p className="w-note">
                Read across a row: what people answered when the song really was that kind. The diagonal is correct
                answers. Worldwide, dance songs were recognized best and love songs worst; lullabies and healing songs
                were often mistaken for each other.
              </p>
            </div>
          )}
        </>
      )}
    </Widget>
  );
}
