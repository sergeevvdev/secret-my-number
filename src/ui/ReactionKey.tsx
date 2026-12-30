import type { ReactionSymbol } from '../contracts';
import './reactions.css';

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
    </span>
  );
}
