import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { tableView } from '../engine/game';
import { format } from './labels';

type TableView = ReturnType<typeof tableView>;
type Player = TableView['players'][number];
type Origin = 'bank' | `seat-${number}` | `bet-${number}` | `ante-${number}`;
type Flight = {
  from: Origin;
  to: Origin;
  kind: 'wager' | 'collect' | 'award' | 'return';
  amount: number;
  delay: number;
  duration: number;
  first?: boolean;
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

function SeatChips({
  amount,
  label,
  anchor,
  visible,
}: {
  amount: number;
  label: string;
  anchor: Origin;
  visible: boolean;
}) {
  if (!amount) return null;
  const description = `${label}: ${format(amount)}`;
  return (
    <span
      className="seat-chips"
      data-chip-anchor={anchor}
      data-visible={visible}
      role={visible ? 'img' : undefined}
      aria-label={visible ? description : undefined}
      title={visible ? description : undefined}
      aria-hidden={!visible}
    >
      <ChipStack amount={amount} />
      <span className="seat-chip-label">
        <span className="seat-chip-caption">{label} </span>
        <b className="seat-chip-value">{format(amount)}</b>
      </span>
    </span>
  );
}

export function Commitments({ player, visible }: { player: Player; visible: boolean }) {
  return (
    <>
      <SeatChips amount={player.bet} label="Ставка" anchor={`bet-${player.seat}`} visible={visible} />
      <SeatChips amount={player.ante} label="Взнос" anchor={`ante-${player.seat}`} visible={visible} />
    </>
  );
}

export function FeltChips({
  own,
  opponents,
  visible,
}: {
  own: Player;
  opponents: Player[];
  visible: boolean;
}) {
  const positions =
    opponents.length === 1
      ? ['far']
      : opponents.length === 2
        ? ['left', 'right']
        : ['left', 'far', 'right'];
  return (
    <div className="felt-chips">
      {[own, ...opponents].map((player, index) => (
        <div
          key={player.seat}
          className="felt-station"
          data-position={index === 0 ? 'near' : positions[index - 1]}
        >
          <div className="felt-reserve" data-chip-anchor={`seat-${player.seat}`} aria-hidden="true">
            {player.stack > 0 && <ChipStack amount={player.stack} />}
          </div>
          <div className="felt-commitments">
            <Commitments player={player} visible={visible} />
          </div>
        </div>
      ))}
    </div>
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
            first: true,
          });
        }
      }
    }
    return flights;
  }
  if (before?.phase !== 'betting') return flights;
  for (const player of after.players) {
    const previousBet = before.players[player.seat]?.bet ?? 0;
    const added = player.bet - previousBet;
    if (added > 0) {
      flights.push({
        from: `seat-${player.seat}`,
        to: `bet-${player.seat}`,
        kind: 'wager',
        amount: added,
        delay: 0,
        duration: 300,
        first: previousBet === 0,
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

function chipAnchor(layer: HTMLElement, origin: Origin) {
  return layer.parentElement?.querySelector<HTMLElement>(`[data-chip-anchor="${origin}"]`);
}

function chipPoint(anchor: HTMLElement, isometric: boolean) {
  const stack = isometric && anchor.querySelector('.chip-stack');
  const bounds = (stack || anchor).getBoundingClientRect();
  return {
    x: bounds.left + bounds.width / 2,
    y: stack ? bounds.bottom - bounds.height * 0.3 : bounds.top + bounds.height / 2,
  };
}

const roomStagger = 32;
const roomTouchdown = 0.73;
const dropsFor = (flight: Flight, isometric: boolean) => Math.min(isometric ? 4 : 3, flight.amount);
const landingTime = (flight: Flight) =>
  flight.delay + flight.duration * roomTouchdown + (dropsFor(flight, true) - 1) * roomStagger;

function roomFlight(dx: number, dy: number, drift: number): Keyframe[] {
  const lift = Math.min(87, Math.max(19, Math.hypot(dx, dy) * 0.33));
  const at = (progress: number, height: number, offset: number, opacity: number) => ({
    transform: `translate(-50%, -50%) translate(${dx * progress + drift * Math.sin(progress * Math.PI)}px, ${dy * progress - height}px)`,
    offset,
    opacity,
  });
  return [
    at(0, 0, 0, 0),
    at(0.06, lift * 0.35, 0.12, 1),
    at(0.47, lift, 0.38, 1),
    at(0.83, lift * 0.48, 0.58, 1),
    at(1, 0, roomTouchdown, 1),
    at(1, Math.min(10, lift * 0.28), 0.81, 1),
    at(1, 0, 0.92, 0.9),
    at(1, 0, 1, 0),
  ];
}

function landOnFelt(
  layer: HTMLElement,
  target: HTMLElement,
  flight: Flight,
  x: number,
  y: number,
  speed: number,
) {
  const delay = landingTime(flight) * speed;
  const stack = target.querySelector<HTMLElement>('.chip-stack');
  if (stack && target.dataset.visible !== 'false') {
    stack.animate(
      [
        { transform: 'scale(1.13, .8)', opacity: flight.first ? 0 : 1 },
        { transform: 'translateY(-3px) scale(.96, 1.08)', opacity: 1, offset: 0.43 },
        { transform: 'none', opacity: 1 },
      ],
      { delay, duration: 210, easing: 'ease-out', fill: flight.first ? 'backwards' : 'none' },
    );
  }
  if (flight.kind === 'collect') return;
  const impact = document.createElement('span');
  impact.className = 'chip-impact';
  impact.dataset.flight = flight.kind;
  impact.dataset.destination = flight.to;
  impact.style.left = `${x}px`;
  impact.style.top = `${y}px`;
  layer.append(impact);
  impact.animate(
    [
      { transform: 'translate(-50%, -50%) scale(.6)', opacity: 0.85 },
      { transform: 'translate(-50%, -50%) scale(1.55)', opacity: 0 },
    ],
    { delay, duration: 270, easing: 'ease-out' },
  ).onfinish = () => impact.remove();
}

function holdOutgoingPiles(layer: HTMLElement, flights: Flight[], speed: number) {
  const arrivals = new Map(flights.filter((f) => f.first).map((f) => [f.to, landingTime(f)]));
  const departures = new Map(
    flights.filter((f) => f.kind === 'collect' || f.kind === 'return').map((f) => [f.from, f.delay]),
  );
  for (const [origin, departure] of departures) {
    const arrival = Math.min(arrivals.get(origin) ?? 0, departure);
    const wait = (departure - arrival) * speed;
    chipAnchor(layer, origin)?.animate(
      [{ opacity: 1 }, { opacity: 1, offset: wait / (wait + 100) }, { opacity: 0 }],
      { delay: arrival * speed, duration: wait + 100 },
    );
  }
}

function launchFlight(layer: HTMLDivElement, flight: Flight, speed: number, isometric: boolean) {
  const source = chipAnchor(layer, flight.from);
  const target = chipAnchor(layer, flight.to);
  if (!source?.offsetWidth || !target?.offsetWidth) return;
  const from = chipPoint(source, isometric);
  const to = chipPoint(target, isometric);
  const bounds = layer.getBoundingClientRect();
  const x = from.x - bounds.left;
  const y = from.y - bounds.top;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lift = Math.min(42, Math.max(12, Math.hypot(dx, dy) * 0.18));
  const drops = dropsFor(flight, isometric);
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
    const offset = (index - (drops - 1) / 2) * (isometric ? 11 : 6);
    const timing = {
      duration: flight.duration * speed,
      delay: (flight.delay + index * (isometric ? roomStagger : 24)) * speed,
      fill: 'backwards' as const,
    };
    if (isometric) {
      const direction = index % 2 ? -1 : 1;
      token.animate(roomFlight(dx, dy, offset), timing).onfinish = () => token.remove();
      disc.animate(
        [
          { transform: 'scale(.8)' },
          {
            transform: `perspective(65px) rotateX(${direction * 67}deg) rotateZ(${offset}deg) scale(1.06)`,
            offset: 0.31,
          },
          {
            transform: `perspective(65px) rotateX(${-direction * 38}deg) rotateZ(${-offset / 2}deg)`,
            offset: 0.59,
          },
          { transform: 'scale(1.15, .66)', offset: roomTouchdown },
          { transform: 'scale(.98, 1.03)', offset: 0.86 },
          { transform: 'none' },
        ],
        timing,
      );
      continue;
    }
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
          transform: `${start} translate(${dx * 0.5 + offset}px, ${dy * 0.5 - lift}px) rotate(${offset * 2}deg)`,
          offset: 0.52,
        },
        { opacity: 1, transform: `${start} translate(${dx + offset}px, ${dy}px)`, offset: 0.87 },
        { opacity: 0, transform: `${start} translate(${dx + offset}px, ${dy}px) scale(.8)`, offset: 1 },
      ],
      {
        ...timing,
        easing: 'cubic-bezier(0.23, 0.64, 0.35, 1)',
      },
    );
    move.onfinish = () => token.remove();
  }
  if (isometric) landOnFelt(layer, target, flight, x + dx, y + dy, speed);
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
    const speed = duration > 0.5 ? 2 : isometric ? 1.65 : 1;
    const flights = chipMovements(before?.game ?? null, game);
    if (isometric) holdOutgoingPiles(element, flights, speed);
    for (const flight of flights) {
      launchFlight(element, flight, speed, isometric);
    }
  });

  return <div className="chip-flights" ref={layer} aria-hidden="true" />;
}
