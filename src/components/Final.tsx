import { formatDistance, formatPoints, formatTimeGap } from '../../shared/format';
import { useSession } from '../session';
import { Avatar, CountUp } from './Bits';

export function Final() {
  const session = useSession();
  const state = session.state;
  const final = state?.final;
  if (!state || !final) return null;
  const top = final.standings.slice(0, 3);
  const visual = top.length >= 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
  const rest = final.standings.slice(3);

  return (
    <div className="screen">
      <header className="mast">
        <p className="brand">Meridian</p>
        <button type="button" className="text-btn" onClick={session.leave}>
          Home
        </button>
      </header>
      <div className="narrow final">
        <p className="kicker">That’s a wrap</p>
        <h1 className="title">{top[0] ? `${top[0].name} takes the table.` : 'No scores this game.'}</h1>
        {visual.length > 0 && (
          <div className={visual.length === 1 ? 'podium single' : visual.length === 2 ? 'podium pair' : 'podium'}>
            {visual.map((row) => (
              <article key={row.id} className={row.rank === 1 ? 'pod first' : 'pod'}>
                <p>{row.rank}</p>
                <Avatar name={row.name} color={row.color} />
                <h2>{row.name}</h2>
                <strong>
                  <CountUp value={row.score} />
                </strong>
              </article>
            ))}
          </div>
        )}
        {rest.length > 0 && (
          <ol className="board">
            {rest.map((row) => (
              <li key={row.id}>
                <span className="rank">{row.rank}</span>
                <Avatar name={row.name} color={row.color} />
                <span className="board-name">{row.name}</span>
                <strong>{formatPoints(row.score)}</strong>
              </li>
            ))}
          </ol>
        )}
        <div className="highlights">
          <article>
            <p className="kicker">Closest place</p>
            {final.closestPlace ? (
              <>
                <h2>{final.closestPlace.name}</h2>
                <p>
                  {formatDistance(final.closestPlace.distanceKm)} off · round {final.closestPlace.roundIndex}
                </p>
              </>
            ) : (
              <p>No pins this game.</p>
            )}
          </article>
          <article>
            <p className="kicker">Closest time</p>
            {final.closestTime ? (
              <>
                <h2>{final.closestTime.name}</h2>
                <p>
                  {formatTimeGap(final.closestTime.yearDiff, final.closestTime.dayDiff, final.closestTime.minuteDiff)} · round {final.closestTime.roundIndex}
                </p>
              </>
            ) : (
              <p>No dates this game.</p>
            )}
          </article>
        </div>
        <div className="stack">
          {state.canControl ? (
            <button
              type="button"
              data-testid="play-again"
              className="btn btn-primary"
              onClick={() => session.send({ type: 'again' })}
            >
              Play again
            </button>
          ) : (
            <p className="waiting">Waiting for the host to play again.</p>
          )}
          <button type="button" className="btn btn-line" onClick={session.leave}>
            Back to the start
          </button>
        </div>
        {final.credits.length > 0 && (
          <details className="credits">
            <summary>Demo photo credits</summary>
            <ul>
              {final.credits.map((credit) => (
                <li key={credit.source}>
                  <a href={credit.source} target="_blank" rel="noreferrer">
                    {credit.title}
                  </a>
                  <span>
                    {credit.author} · {credit.license}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
