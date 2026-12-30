import type { ReactionSymbol } from '../contracts';
import './reactions.css';

export const reactionLifetime = 1560;

const keys = {
  '👏': { kind: 'clap', label: 'Аплодисменты' },
  '😮': { kind: 'surprise', label: 'Удивление' },
  '🤔': { kind: 'think', label: 'Раздумье' },
  '🔥': { kind: 'fire', label: 'Огонь' },
} as const;

export function ReactionKey({ symbol, burst = false }: { symbol: ReactionSymbol; burst?: boolean }) {
  const { kind, label } = keys[symbol];
  return (
    <span
      className="reaction-key"
      data-kind={kind}
      data-burst={burst}
      role="img"
      aria-label={label}
      title={burst ? undefined : label}
    >
      <span className="reaction-key-face" />
      {burst && (
        <span className="reaction-fx" aria-hidden="true">
          <span className="reaction-aura" />
          {Array.from({ length: 6 }, (_, index) => (
            <i key={index} />
          ))}
        </span>
      )}
    </span>
  );
}
