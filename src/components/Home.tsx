import { useState } from 'react';
import type { Settings } from '../../shared/types';
import { ApiError } from '../lib/api';
import { useSession } from '../session';
import { Mast, ScoringModal } from './Bits';
import { TimerField } from './TimerField';

export function Home() {
  const session = useSession();
  const [name, setName] = useState(session.savedName);
  const [code, setCode] = useState(session.initialCode);
  const [joining, setJoining] = useState(Boolean(session.initialCode));
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'create' | 'join' | 'demo' | null>(null);
  const [scoring, setScoring] = useState(false);
  const [timerSec, setTimerSec] = useState(60);

  async function run(kind: 'create' | 'join' | 'demo', action: () => Promise<void>) {
    setError('');
    if (kind !== 'demo' && !name.trim()) {
      setError('Add your name.');
      return;
    }
    if (kind === 'join' && !code.trim()) {
      setError('Enter a room code.');
      return;
    }
    setPending(kind);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the room.');
      setPending(null);
    }
  }

  return (
    <div className="home-wrap">
      <div className="home">
        <Mast right={<span className="issue">№ 01</span>} />
        <p className="kicker">A camera-roll party game</p>
        <h1 className="display">
          When was this taken, <em>and where?</em>
        </h1>
        <ol className="steps">
          <li>
            <span>01</span>Add photos from the roll. The date and place are read on your phone when the camera saved them.
          </li>
          <li>
            <span>02</span>Everyone else drops a pin, a year, and a time of day.
          </li>
          <li>
            <span>03</span>Closest place and closest time take the round.
          </li>
        </ol>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (joining) void run('join', () => session.joinRoom(code, name.trim()));
            else {
              const settings: Settings = { rounds: 5, timerSec, guessOwner: false };
              void run('create', () => session.createRoom(name.trim(), settings));
            }
          }}
        >
          <label className="name-field">
            <span>Your name</span>
            <input
              data-testid="home-name"
              value={name}
              maxLength={18}
              autoComplete="nickname"
              enterKeyHint="done"
              placeholder="Ava"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {joining && (
            <label className="name-field">
              <span>Room code</span>
              <input
                data-testid="room-code-input"
                className="code-input"
                value={code}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="K7MQH"
                onChange={(event) => setCode(event.target.value.toUpperCase())}
              />
            </label>
          )}
          {!joining && <TimerField seconds={timerSec} onChange={setTimerSec} />}
          {error && <p className="form-error">{error}</p>}
          {joining ? (
            <button data-testid="join-room" className="btn btn-primary" disabled={pending !== null}>
              {pending === 'join' ? 'Joining…' : 'Join room'}
            </button>
          ) : (
            <button data-testid="create-room" className="btn btn-primary" disabled={pending !== null}>
              {pending === 'create' ? 'Creating…' : 'Create a room'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-line"
            onClick={() => {
              setJoining((open) => !open);
              setError('');
            }}
          >
            {joining ? 'Create a room instead' : 'Join with a code'}
          </button>
          <button
            type="button"
            data-testid="quick-demo"
            className="btn btn-quiet"
            disabled={pending !== null}
            onClick={() => void run('demo', () => session.startDemo(name.trim() || 'Guest'))}
          >
            {pending === 'demo' ? 'Loading the demo…' : 'Quick demo'}
          </button>
        </form>
        <p className="fine">
          Photos are resized on your phone. Place data is stripped before anyone else sees the picture.{' '}
          <button type="button" className="text-btn" onClick={() => setScoring(true)}>
            How scoring works
          </button>
        </p>
      </div>
      <ScoringModal open={scoring} onClose={() => setScoring(false)} />
    </div>
  );
}
