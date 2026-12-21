import { REACTION_EMOJIS } from '../../shared/types';
import { useSession } from '../session';

const LABELS: Record<(typeof REACTION_EMOJIS)[number], string> = {
  '🔥': 'fire',
  '😂': 'laugh',
  '🤯': 'mind',
  '❤️': 'heart',
  '👏': 'applause',
};

export function Reactions() {
  const session = useSession();
  return (
    <div className="reactions">
      <div className="reaction-bar" role="group" aria-label="Reactions">
        {REACTION_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="reaction-btn"
            data-testid={`react-${LABELS[emoji]}`}
            aria-label={`React with ${LABELS[emoji]}`}
            onClick={() => session.react(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="reaction-stage" aria-live="polite">
        {session.reactions.map((reaction, index) => (
          <span
            key={reaction.id}
            className="reaction-float"
            style={{ left: `${12 + ((index * 17) % 70)}%`, ['--react' as string]: reaction.color }}
          >
            <b>{reaction.emoji}</b>
            <small>{reaction.name}</small>
          </span>
        ))}
      </div>
    </div>
  );
}
