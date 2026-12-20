import { Final } from './components/Final';
import { Home } from './components/Home';
import { Lobby } from './components/Lobby';
import { Play } from './components/Play';
import { Reveal } from './components/Reveal';
import { SessionProvider, useSession } from './session';

export function App() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}

function Shell() {
  const session = useSession();
  return (
    <>
      <div className="toasts" aria-live="polite">
        {session.toasts.map((item) => (
          <p key={item.id} className="toast">
            {item.text}
          </p>
        ))}
      </div>
      {session.status === 'reconnecting' && <p className="reconnect">Reconnecting…</p>}
      {!session.state && session.status === 'connecting' && (
        <div className="loading">
          <p className="brand">Meridian</p>
          <p>Opening the room…</p>
        </div>
      )}
      {!session.state && session.status !== 'connecting' && <Home />}
      {session.state && <Room />}
    </>
  );
}

function Room() {
  const { state } = useSession();
  if (!state) return null;
  if (state.phase === 'lobby') return <Lobby />;
  if (state.phase === 'round') return <Play />;
  if (state.phase === 'reveal') return <Reveal />;
  return <Final />;
}
