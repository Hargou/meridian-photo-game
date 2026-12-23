import { useEffect, useRef, useState } from 'react';
import { formatWhen } from '../../shared/format';
import type { DraftInput } from '../../shared/types';
import { clampYear } from '../../shared/years';
import { NEUTRAL_WHEN, type WhenValue } from '../lib/images';
import { cx } from '../lib/cx';
import { useSession } from '../session';
import { Avatar, RoundPhoto } from './Bits';
import { Lightbox } from './Lightbox';
import { PlacePicker } from './PlacePicker';
import { TimeControls } from './TimeControls';

type Tab = 'place' | 'when' | 'who';

export function Play() {
  const session = useSession();
  const state = session.state;
  const round = state?.round;
  const [tab, setTab] = useState<Tab>('place');
  const [when, setWhen] = useState(NEUTRAL_WHEN);
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [whereTouched, setWhereTouched] = useState(false);
  const [whenTouched, setWhenTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const roundKey = round ? `${state?.code}-${round.index}-${round.photoUrl}` : '';
  const live = useRef({
    send: session.send,
    payload: null as DraftInput | null,
    armed: false,
    locked: false,
  });

  useEffect(() => {
    if (!round) return;
    const neutral = {
      ...NEUTRAL_WHEN,
      year: clampYear(NEUTRAL_WHEN.year, state?.minYear ?? NEUTRAL_WHEN.year, state?.maxYear ?? NEUTRAL_WHEN.year),
    };
    if (round.yourGuess) {
      const guess = round.yourGuess;
      setWhen(guess.year != null ? whenFrom(guess) : neutral);
      setLat(guess.lat);
      setLng(guess.lng);
      setOwnerId(guess.ownerId);
      setWhereTouched(guess.lat != null && guess.lng != null);
      setWhenTouched(guess.year != null);
    } else if (round.yourDraft && (round.yourDraft.lat != null || round.yourDraft.year != null)) {
      const draft = round.yourDraft;
      setWhen(draft.year != null ? whenFrom(draft) : neutral);
      setLat(draft.lat);
      setLng(draft.lng);
      setOwnerId(draft.ownerId);
      setWhereTouched(draft.lat != null && draft.lng != null);
      setWhenTouched(draft.year != null);
      setPlaceName('');
    } else {
      setWhen(neutral);
      setLat(null);
      setLng(null);
      setPlaceName('');
      setOwnerId(null);
      setWhereTouched(false);
      setWhenTouched(false);
    }
    setPending(false);
    setTab('place');
    setConfirmReveal(false);
  }, [roundKey]);

  const showWho = Boolean(state?.settings.guessOwner && round && round.ownerOptions.length > 0);
  const locked = Boolean(round?.yourGuess);
  const payload: DraftInput = {
    lat: whereTouched ? lat : null,
    lng: whereTouched ? lng : null,
    year: whenTouched ? when.year : null,
    month: whenTouched ? when.month : null,
    day: whenTouched ? when.day : null,
    hour: whenTouched ? when.hour : null,
    minute: whenTouched ? when.minute : null,
    ownerId: showWho ? ownerId : null,
  };
  live.current = {
    send: session.send,
    payload,
    armed: whereTouched || whenTouched,
    locked,
  };

  useEffect(() => {
    const draft = round?.yourDraft;
    if (!draft || lat != null || draft.lat == null || draft.lng == null) return;
    setLat(draft.lat);
    setLng(draft.lng);
    setWhereTouched(true);
  }, [round?.yourDraft, lat]);

  useEffect(() => {
    if (!round?.youShouldGuess || locked) return;
    if (!whereTouched && !whenTouched) return;
    const remain = round.endsAt == null ? Number.POSITIVE_INFINITY : round.endsAt - (Date.now() + session.serverOffset);
    const delay = remain < 800 ? 0 : 250;
    const id = window.setTimeout(() => {
      const current = live.current;
      if (!current.armed || current.locked || !current.payload) return;
      current.send({ type: 'draft', guess: current.payload });
    }, delay);
    return () => window.clearTimeout(id);
  }, [lat, lng, when, whereTouched, whenTouched, ownerId, locked, round?.endsAt, round?.youShouldGuess, session.serverOffset, session.send]);

  useEffect(() => {
    if (!round?.endsAt || !round.youShouldGuess || locked) return;
    const remain = round.endsAt - (Date.now() + session.serverOffset);
    const id = window.setTimeout(() => {
      const current = live.current;
      if (!current.armed || current.locked || !current.payload) return;
      current.send({ type: 'draft', guess: current.payload });
    }, Math.max(0, remain));
    return () => window.clearTimeout(id);
  }, [round?.endsAt, round?.youShouldGuess, locked, session.serverOffset]);

  if (!state || !round) return null;
  const players = new Map(state.players.map((player) => [player.id, player]));
  const guessers = round.guesserIds.map((id) => players.get(id)).filter((player) => player != null);
  const canLock = whereTouched || whenTouched;

  function lock() {
    if (!canLock) return;
    setPending(true);
    session.send({ type: 'guess', guess: live.current.payload });
    window.setTimeout(() => setPending(false), 700);
    if (navigator.vibrate) navigator.vibrate(12);
  }

  function undo() {
    session.send({ type: 'unlock' });
  }

  const summary = [
    whereTouched && lat != null ? placeName || 'Pin dropped' : null,
    whenTouched ? formatWhen(when.year, when.month, when.day, when.hour, when.minute) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="play">
      <header className="play-top">
        <div className="play-row">
          {confirmLeave ? (
            <span className="leave-confirm light">
              Leave?{' '}
              <button type="button" onClick={() => setConfirmLeave(false)}>
                Stay
              </button>
              <button type="button" onClick={session.leave}>
                Leave
              </button>
            </span>
          ) : (
            <button type="button" className="text-btn light" onClick={() => setConfirmLeave(true)}>
              Leave
            </button>
          )}
          <p className="round-label">
            Round {round.index} <span>/ {round.total}</span>
          </p>
          <Timer endsAt={round.endsAt} offset={session.serverOffset} />
        </div>
        <div className="pips" aria-hidden>
          {Array.from({ length: round.total }, (_, index) => (
            <span key={index} className={index < round.index - 1 ? 'on' : index === round.index - 1 ? 'now' : ''} />
          ))}
        </div>
      </header>
      <div className="play-photo">
        <RoundPhoto src={round.photoUrl} alt="Round photograph" onClick={() => setZoom(true)} />
        <button type="button" className="expand" aria-label="View the photo full screen" onClick={() => setZoom(true)}>
          Expand
        </button>
      </div>
      {round.youShouldGuess ? (
        <section className="dock">
          {round.youAreOwner && <p className="solo-note">Solo practice — this one is yours. Guess anyway.</p>}
          {locked ? (
            <div className="locked-note">
              <p className="kicker">Locked in</p>
              <h2>{summary || 'Locked in'}</h2>
              <button type="button" className="btn btn-line" onClick={undo}>
                Undo
              </button>
            </div>
          ) : (
            <>
              <div className="tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === 'place'} onClick={() => setTab('place')}>
                  Place
                </button>
                <button type="button" role="tab" aria-selected={tab === 'when'} onClick={() => setTab('when')}>
                  When
                </button>
                {showWho && (
                  <button type="button" role="tab" aria-selected={tab === 'who'} onClick={() => setTab('who')}>
                    Who
                  </button>
                )}
              </div>
              <div className="dock-body">
                {tab === 'place' && (
                  <PlacePicker
                    key={roundKey}
                    lat={lat}
                    lng={lng}
                    placeName={placeName}
                    color={state.you.color}
                    testId="guess-map"
                    timer={<Timer endsAt={round.endsAt} offset={session.serverOffset} />}
                    action={
                      <button type="button" data-testid="fullscreen-lock" className="btn btn-primary" disabled={pending || !canLock} onClick={lock}>
                        {canLock ? 'Lock in' : 'Place a pin or set a time'}
                      </button>
                    }
                    onChange={(nextLat, nextLng, name) => {
                      setLat(nextLat);
                      setLng(nextLng);
                      setPlaceName(name);
                      setWhereTouched(true);
                    }}
                  />
                )}
                {tab === 'when' && (
                  <TimeControls
                    key={roundKey}
                    value={when}
                    minYear={state.minYear}
                    maxYear={state.maxYear}
                    onChange={(next) => {
                      setWhen(next);
                      setWhenTouched(true);
                    }}
                  />
                )}
                {tab === 'who' && showWho && (
                  <div className="who">
                    <p className="lede">Who took this photo?</p>
                    <div className="pills">
                      {round.ownerOptions
                        .filter((option) => option.id !== state.you.id)
                        .map((option) => (
                          <button key={option.id} type="button" className="pill" aria-pressed={ownerId === option.id} onClick={() => setOwnerId(option.id)}>
                            <Avatar name={option.name} color={option.color} />
                            {option.name}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="dock-action">
                <button type="button" data-testid="lock-guess" className="btn btn-primary" disabled={pending || !canLock} onClick={lock}>
                  {canLock ? 'Lock in' : 'Place a pin or set a time'}
                </button>
              </div>
            </>
          )}
          {state.canControl && (
            <button
              type="button"
              className="text-btn reveal-early"
              onClick={() => {
                if (!confirmReveal) {
                  setConfirmReveal(true);
                  window.setTimeout(() => setConfirmReveal(false), 2800);
                  return;
                }
                session.send({ type: 'reveal' });
              }}
            >
              {confirmReveal ? 'Reveal now — tap again' : 'Reveal early'}
            </button>
          )}
        </section>
      ) : (
        <section className="dock slim">
          <p className="kicker">{round.youAreOwner ? 'Your photo' : 'Watching'}</p>
          <h2 className="title tight">{round.youAreOwner ? 'Watching the table guess.' : 'You’ll play the next game.'}</h2>
          <ul className="watch">
            {guessers.map((player) => (
              <li key={player.id}>
                <span className="presence-wrap">
                  <Avatar name={player.name} color={player.color} />
                  <span className={player.connected ? 'presence on' : 'presence off'} title={player.connected ? 'Online' : 'Offline'} />
                </span>
                <span>
                  {player.name}
                  {!player.connected ? ' · away' : ''}
                </span>
                <em className={round.lockedIds.includes(player.id) ? 'in' : ''}>{round.lockedIds.includes(player.id) ? 'Locked in' : 'Looking'}</em>
              </li>
            ))}
          </ul>
          {state.canControl && (
            <button
              type="button"
              className="btn btn-line"
              onClick={() => {
                if (!confirmReveal) {
                  setConfirmReveal(true);
                  return;
                }
                session.send({ type: 'reveal' });
              }}
            >
              {confirmReveal ? 'Reveal now' : 'Reveal early'}
            </button>
          )}
        </section>
      )}
      {zoom && <Lightbox src={round.photoUrl} alt="Round photograph" onClose={() => setZoom(false)} />}
    </div>
  );
}

function whenFrom(guess: { year: number | null; month: number | null; day: number | null; hour: number | null; minute: number | null }): WhenValue {
  return {
    year: guess.year ?? NEUTRAL_WHEN.year,
    month: guess.month ?? NEUTRAL_WHEN.month,
    day: guess.day ?? NEUTRAL_WHEN.day,
    hour: guess.hour ?? NEUTRAL_WHEN.hour,
    minute: guess.minute ?? NEUTRAL_WHEN.minute,
  };
}

function Timer({ endsAt, offset }: { endsAt: number | null; offset: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [endsAt]);
  if (!endsAt) return <span className="timer">Untimed</span>;
  const remain = Math.max(0, endsAt - (now + offset));
  const seconds = Math.ceil(remain / 1000);
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <span className={cx('timer', seconds <= 10 && 'urgent')} aria-label={`${seconds} seconds remaining`}>
      {label}
    </span>
  );
}
