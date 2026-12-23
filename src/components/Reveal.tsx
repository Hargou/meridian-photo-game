import { useEffect, useMemo, useState } from 'react';
import { formatDistance, formatPoints, formatTimeGap, formatWhen } from '../../shared/format';
import type { GuessView } from '../../shared/types';
import { useSession } from '../session';
import { Avatar, CountUp, RoundPhoto } from './Bits';
import { Lightbox } from './Lightbox';
import { MapFrame, MapView, type MapLine, type MapMarker } from './MapView';
import { Reactions } from './Reactions';

export function Reveal() {
  const session = useSession();
  const state = session.state;
  const reveal = state?.reveal;
  const [zoom, setZoom] = useState(false);
  const [canSkip, setCanSkip] = useState(false);
  const [advancing, setAdvancing] = useState(false);

  useEffect(() => {
    if (!reveal) return;
    const wait = Math.max(0, 12_000 - (Date.now() + session.serverOffset - reveal.revealedAt));
    const timer = window.setTimeout(() => setCanSkip(true), wait);
    return () => window.clearTimeout(timer);
  }, [reveal?.index, reveal?.revealedAt, session.serverOffset]);

  const markers = useMemo<MapMarker[]>(() => {
    if (!reveal) return [];
    const pins: MapMarker[] = [
      {
        id: 'truth',
        lat: reveal.truth.lat,
        lng: reveal.truth.lng,
        color: '#e23b2f',
        kind: 'truth',
        label: reveal.truth.placeName || 'The photo',
      },
    ];
    for (const guess of reveal.guesses) {
      if (guess.lat == null || guess.lng == null) continue;
      pins.push({
        id: guess.playerId,
        lat: guess.lat,
        lng: guess.lng,
        color: guess.color,
        kind: 'guess',
        letter: guess.name.slice(0, 1).toUpperCase(),
        label: guess.name,
      });
    }
    return pins;
  }, [reveal]);

  const lines = useMemo<MapLine[]>(() => {
    if (!reveal) return [];
    return reveal.guesses
      .filter((guess) => guess.lat != null && guess.lng != null)
      .map((guess) => ({
        id: guess.playerId,
        a: [guess.lat!, guess.lng!] as [number, number],
        b: [reveal.truth.lat, reveal.truth.lng] as [number, number],
        color: guess.color,
      }));
  }, [reveal]);

  if (!state || !reveal) return null;
  const advance = () => {
    if (advancing) return;
    setAdvancing(true);
    session.send({ type: 'next' });
    window.setTimeout(() => setAdvancing(false), 800);
  };

  return (
    <div className="screen reveal">
      <header className="mast">
        <p className="brand">Meridian</p>
        <p className="mast-meta">
          Round {reveal.index} / {reveal.total}
        </p>
      </header>
      <div className="reveal-stage">
        <button type="button" className="reveal-photo" aria-label="View the photo full screen" onClick={() => setZoom(true)}>
          <RoundPhoto src={reveal.photoUrl} alt="Round photograph" />
        </button>
        <MapFrame className="reveal-map" testId="reveal-map">
          <MapView markers={markers} lines={lines} fit testId="reveal-map" />
        </MapFrame>
      </div>
      <div className="narrow reveal-copy">
        <p className="kicker">The photo was here</p>
        <h1 className="title">{reveal.truth.placeName || 'Dropped pin'}</h1>
        <p className="truth-when">{formatWhen(reveal.truth.year, reveal.truth.month, reveal.truth.day, reveal.truth.hour, reveal.truth.minute)}</p>
        <p className="owner-line">
          <Avatar name={reveal.truth.ownerName} color={reveal.truth.ownerColor} />
          Taken by {reveal.truth.ownerName}
        </p>
        <div className="scores">
          {reveal.guesses.map((guess) => (
            <article key={guess.playerId} className={guess.playerId === state.you.id ? 'score-card mine' : 'score-card'}>
              <header>
                <Avatar name={guess.name} color={guess.color} />
                <h2>{guess.name}</h2>
                <strong>
                  <CountUp value={guess.total} />
                </strong>
              </header>
              {guess.submitted ? <Breakdown guess={guess} ownerOn={state.settings.guessOwner} /> : <p className="hint">No guess</p>}
            </article>
          ))}
        </div>
        <Reactions />
        <h2 className="section-label">Table</h2>
        <ol className="board">
          {reveal.leaderboard.map((row) => (
            <li key={row.id} className={row.id === state.you.id ? 'mine' : ''}>
              <span className="rank">{row.rank}</span>
                <span className="presence-wrap">
                  <Avatar name={row.name} color={row.color} />
                  <span
                    className={state.players.find((player) => player.id === row.id)?.connected ? 'presence on' : 'presence off'}
                    title={state.players.find((player) => player.id === row.id)?.connected ? 'Online' : 'Offline'}
                  />
                </span>
                <span className="board-name">{row.name}</span>
              <strong>{formatPoints(row.score)}</strong>
            </li>
          ))}
        </ol>
        <div className="startbar flat">
          {state.canControl || canSkip ? (
            <button type="button" data-testid="next-round" className="btn btn-primary" disabled={advancing} onClick={advance}>
              {reveal.lastRound ? 'See results' : 'Next round'}
            </button>
          ) : (
            <p className="waiting">Waiting for the next round.</p>
          )}
        </div>
      </div>
      {zoom && <Lightbox src={reveal.photoUrl} alt="Round photograph" onClose={() => setZoom(false)} />}
    </div>
  );
}

function Breakdown({ guess, ownerOn }: { guess: GuessView; ownerOn: boolean }) {
  return (
    <dl className="breakdown" data-testid="score-breakdown">
      <div>
        <dt>Distance</dt>
        <dd>
          <strong>{formatPoints(guess.locationPoints)}</strong>
          <span>{guess.distanceKm == null ? 'No pin' : formatDistance(guess.distanceKm)}</span>
        </dd>
      </div>
      <div>
        <dt>Time</dt>
        <dd>
          <strong>{formatPoints(guess.timePoints)}</strong>
          <span>
            {guess.year == null
              ? 'No time'
              : `${formatWhen(guess.year, guess.month ?? 1, guess.day ?? 1, guess.hour ?? 0, guess.minute ?? 0)} · ${formatTimeGap(guess.yearDiff ?? 0, guess.dayDiff ?? 0, guess.minuteDiff ?? 0)}`}
          </span>
        </dd>
      </div>
      {ownerOn && (
        <div>
          <dt>Owner</dt>
          <dd>
            <strong>{formatPoints(guess.ownerPoints)}</strong>
            <span>{guess.ownerGuessName ? `Guessed ${guess.ownerGuessName}` : 'No guess'}</span>
          </dd>
        </div>
      )}
      <div className="breakdown-total">
        <dt>Total</dt>
        <dd>
          <strong>{formatPoints(guess.total)}</strong>
        </dd>
      </div>
    </dl>
  );
}
