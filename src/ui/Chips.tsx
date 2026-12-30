import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { tableView } from '../engine/game';
import { format } from './labels';

type TableView = ReturnType<typeof tableView>;
type Origin = 'bank' | `seat-${number}` | `bet-${number}` | `ante-${number}`;
type Flight = {
  from: Origin;
  to: Origin;
  kind: 'wager' | 'collect' | 'award' | 'return';
  amount: number;
  delay: number;
  duration: number;
};

export function ChipStack({ amount }: { amount: number }) {
  return (
    <span className="chip-stack" aria-hidden="true">
      {Array.from({ length: Math.min(amount, 5) }, (_, index) => (
        <i className="chip-disc" key={index} style={{ '--chip-index': index } as CSSProperties} />
      ))}
    </span>
  );
}

function chipMovements(before: TableView | null, after: TableView): Flight[] {
  const flights: Flight[] = [];
  if (!after.hand) return flights;
  if (before?.hand?.id !== after.hand.id) {
    if (after.phase === 'betting') {
      for (const player of after.players) {
        if (player.ante) {
          flights.push({
            from: `seat-${player.seat}`,
            to: `ante-${player.seat}`,
            kind: 'wager',
            amount: player.ante,
            delay: 0,
            duration: 300,
          });
        }
      }
    }
    return flights;
  }
  if (before?.phase !== 'betting') return flights;
  for (const player of after.players) {
    const added = player.bet - (before.players[player.seat]?.bet ?? 0);
    if (added > 0) {
      flights.push({
        from: `seat-${player.seat}`,
        to: `bet-${player.seat}`,
        kind: 'wager',
        amount: added,
        delay: 0,
        duration: 300,
      });
    }
  }
  if (after.phase === 'betting') return flights;
  const collectDelay = flights.length ? 350 : 0;
  let payoutDelay = collectDelay;
  for (const player of after.players) {
    let refund = after.hand.returns.find((entry) => entry.seat === player.seat)?.amount ?? 0;
    for (const [source, amount] of [
      ['bet', player.bet],
      ['ante', player.ante],
    ] as const) {
      const refunded = Math.min(amount, refund);
      const matched = amount - refunded;
      refund -= refunded;
      const from = `${source}-${player.seat}` as const;
      if (matched) {
        flights.push({
          from,
          to: 'bank',
          kind: 'collect',
          amount: matched,
          delay: collectDelay,
          duration: 300,
        });
        payoutDelay = collectDelay + 350;
      }
      if (refunded) {
        flights.push({
          from,
          to: `seat-${player.seat}`,
          kind: 'return',
          amount: refunded,
          delay: collectDelay,
          duration: 420,
        });
      }
    }
  }
  const awards = new Map<number, number>();
  for (const pot of after.hand.pots) {
    for (const { seat, amount } of pot.awards) awards.set(seat, (awards.get(seat) ?? 0) + amount);
  }
  for (const [seat, amount] of awards) {
    if (amount > 0) {
      flights.push({
        from: 'bank',
        to: `seat-${seat}`,
        kind: 'award',
        amount,
        delay: payoutDelay,
        duration: 480,
      });
    }
  }
  return flights;
}

function launchFlight(layer: HTMLDivElement, flight: Flight, speed: number, isometric: boolean) {
  const arena = layer.parentElement;
  const from = arena?.querySelector(`[data-chip-anchor="${flight.from}"]`)?.getBoundingClientRect();
  const to = arena?.querySelector(`[data-chip-anchor="${flight.to}"]`)?.getBoundingClientRect();
  if (!from?.width || !to?.width) return;
  const bounds = layer.getBoundingClientRect();
  const x = from.left + from.width / 2 - bounds.left;
  const y = from.top + from.height / 2 - bounds.top;
  const dx = to.left + to.width / 2 - bounds.left - x;
  const dy = to.top + to.height / 2 - bounds.top - y;
  const distance = Math.hypot(dx, dy);
  const lift = isometric
    ? Math.min(105, Math.max(28, distance * 0.3))
    : Math.min(42, Math.max(12, distance * 0.18));
  const drops = Math.min(3, flight.amount);
  const label =
    flight.kind === 'award' || flight.kind === 'return' || (isometric && flight.kind === 'wager');

  for (let index = 0; index < drops; index++) {
    const token = document.createElement('span');
    token.className = 'chip-flight';
    token.dataset.flight = flight.kind;
    token.dataset.destination = flight.to;
    token.dataset.origin = flight.from;
    token.style.left = `${x}px`;
    token.style.top = `${y}px`;
    const disc = document.createElement('i');
    disc.className = 'chip-disc';
    token.append(disc);
    if (label && index === drops - 1) {
      const amount = document.createElement('b');
      amount.className = 'chip-flight-amount';
      amount.textContent = `+${format(flight.amount)}`;
      token.append(amount);
    }
    layer.append(token);
    const start = 'translate(-50%, -50%)';
    const offset = (index - (drops - 1) / 2) * (isometric ? 10 : 6);
    const move = token.animate(
      [
        { opacity: 0, transform: `${start} scale(.72)`, offset: 0 },
        {
          opacity: 1,
          transform: `${start} translate(${dx * 0.08}px, ${dy * 0.08 - 5}px)`,
          offset: 0.1,
        },
        {
          opacity: 1,
          transform: `${start} translate(${dx * 0.5 + offset}px, ${dy * 0.5 - lift}px) rotate(${offset * 2}deg) scale(${isometric ? 1.12 : 1})`,
          offset: 0.52,
        },
        { opacity: 1, transform: `${start} translate(${dx + offset}px, ${dy}px)`, offset: 0.87 },
        { opacity: 0, transform: `${start} translate(${dx + offset}px, ${dy}px) scale(.8)`, offset: 1 },
      ],
      {
        duration: flight.duration * speed,
        delay: (flight.delay + index * 24) * speed,
        easing: 'cubic-bezier(0.23, 0.64, 0.35, 1)',
        fill: 'backwards',
      },
    );
    move.onfinish = () => token.remove();
  }
}

export function ChipFlights({
  game,
  view,
  duration,
  isometric,
}: {
  game: TableView;
  view: number | null;
  duration: number;
  isometric: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const previous = useRef<{ game: TableView; view: number | null } | null>(null);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { game, view };
    const element = layer.current;
    if (!element) return;
    if (duration === 0 || (before && (before.view !== view || before.game.matchId !== game.matchId))) {
      element.replaceChildren();
      return;
    }
    if (!before && (!isometric || game.revision !== 0)) return;
    if (game.revision === before?.game.revision) return;
    if (!isometric || (before && game.revision < before.game.revision)) element.replaceChildren();
    if (before && game.revision < before.game.revision) return;
    const speed = duration > 0.5 ? 2 : isometric ? 1.4 : 1;
    for (const flight of chipMovements(before?.game ?? null, game)) {
      launchFlight(element, flight, speed, isometric);
    }
  });

  return <div className="chip-flights" ref={layer} aria-hidden="true" />;
}
