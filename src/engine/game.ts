import { z } from 'zod';
import { configSchema, deckFor, freshSeed, takeRanks } from './config';
import type { Card, Config } from './config';

export const actionSchema = z.enum(['check', 'fold', 'bet', 'call', 'raise', 'all-in', 'next']);
export type Action = z.infer<typeof actionSchema>;
export const commandSchema = z.object({
  id: z.string().min(1).max(120),
  revision: z.number().int().nonnegative(),
  seat: z.number().int().min(0).max(3),
  action: actionSchema,
  to: z.number().int().optional(),
});
export type Command = z.infer<typeof commandSchema>;

export type Entry = {
  seat: number;
  card: Card;
  ante: number;
  bet: number;
  folded: boolean;
  actedAt: number | null;
  last?: string;
};
type Player = { name: string; stack: number };
export type Pot = { amount: number; eligible: number[]; awards: { seat: number; amount: number }[] };
type Return = { seat: number; amount: number };
export type Hand = {
  id: number;
  first: number;
  turn: number | null;
  entries: Entry[];
  price: number;
  increment: number;
  pots: Pot[];
  returns: Return[];
};
type Result = { hand: number; level: number; ranks: number[]; pots: Pot[]; returns: Return[] };
export type Game = {
  config: Config;
  id: string;
  revision: number;
  accepted: string[];
  players: Player[];
  deck: Card[];
  discard: Card[];
  level: number;
  ante: number;
  hand: Hand | null;
  lastFirst: number;
  phase: 'betting' | 'result' | 'level' | 'winner';
  history: Result[];
  remaining: Card[];
  winner: number | null;
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const contribution = (entry: Entry) => entry.ante + entry.bet;
export const potTotal = (game: Game) => sum(game.hand?.entries.map(contribution) ?? []);
const distance = (seat: number, first: number, count: number) => (seat - first + count) % count;

export function createGame(input: Config, makeDeck = deckFor): Game {
  const config = configSchema.parse(input);
  const seats = config.names.length;
  if (config.stacks.length !== seats || (config.first !== undefined && config.first >= seats)) {
    throw new Error('Для каждого места нужны имя и стек. Первое место должно участвовать в партии.');
  }
  if (config.ranks * config.copies < seats)
    throw new Error('В полной колоде должно хватать карт на все места.');
  const deck = makeDeck(config, config.level);
  const discard = takeRanks(deck, config.discard);
  const prefix = takeRanks(deck, config.prefix);
  if (prefix.length && prefix.length + deck.length < seats) {
    throw new Error('В заданном остатке колоды не хватает карт для раздачи по порядку.');
  }
  deck.unshift(...prefix);
  const first = config.first ?? Math.floor((freshSeed(config.seed) / 0x100000000) * seats);
  const game: Game = {
    config,
    id: `SMN-${config.seed.toString(36).toUpperCase()}`,
    revision: 0,
    accepted: [],
    players: config.names.map((name, seat) => ({ name, stack: config.stacks[seat] })),
    level: config.level,
    ante: config.ante,
    deck,
    discard,
    hand: null,
    lastFirst: (first + seats - 1) % seats,
    phase: 'result',
    history: [],
    remaining: [],
    winner: null,
  };
  advance(game, makeDeck);
  return game;
}

function advance(game: Game, makeDeck: typeof deckFor) {
  const seats = game.players.flatMap((player, seat) => (player.stack > 0 ? [seat] : []));
  if (game.phase === 'result') {
    if (game.deck.length < seats.length) {
      game.remaining = game.deck.slice();
      game.phase = 'level';
      return;
    }
  } else {
    game.level++;
    game.ante++;
    game.deck = makeDeck(game.config, game.level);
    game.discard = [];
    game.remaining = [];
  }
  const first = seats.find((seat) => seat > game.lastFirst) ?? seats[0];
  const entries = seats.map((seat) => {
    const ante = Math.min(game.players[seat].stack, game.ante);
    game.players[seat].stack -= ante;
    return { seat, ante, card: game.deck.shift()!, bet: 0, folded: false, actedAt: null };
  });
  const ordered = entries
    .slice()
    .sort(
      (a, b) =>
        distance(a.seat, first, game.players.length) - distance(b.seat, first, game.players.length),
    );
  game.hand = {
    id: (game.hand?.id ?? 0) + 1,
    first,
    turn: null,
    entries,
    price: 0,
    increment: game.ante,
    pots: [],
    returns: [],
  };
  game.lastFirst = first;
  game.phase = 'betting';
  continueBetting(game, ordered);
}

export function splitPots(entries: Entry[]): { pots: Pot[]; returns: Return[] } {
  const amounts = [...new Set(entries.map(contribution).filter(Boolean))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  const returns: Return[] = [];
  let previous = 0;
  for (const limit of amounts) {
    const covered = entries.filter((entry) => contribution(entry) >= limit);
    const amount = (limit - previous) * covered.length;
    previous = limit;
    if (covered.length === 1) {
      returns.push({ seat: covered[0].seat, amount });
    } else {
      pots.push({
        amount,
        eligible: covered.filter((entry) => !entry.folded).map((entry) => entry.seat),
        awards: [],
      });
    }
  }
  return { pots, returns };
}

function settle(game: Game) {
  const hand = game.hand!;
  const { pots, returns } = splitPots(hand.entries);
  for (const refund of returns) game.players[refund.seat].stack += refund.amount;
  for (const pot of pots) {
    const eligible = hand.entries.filter((entry) => pot.eligible.includes(entry.seat));
    const strongest = Math.max(...eligible.map((entry) => entry.card.rank));
    const winners = eligible
      .filter((entry) => entry.card.rank === strongest)
      .sort(
        (a, b) =>
          distance(a.seat, hand.first, game.players.length) -
          distance(b.seat, hand.first, game.players.length),
      );
    pot.awards = winners.map((entry, index) => {
      const amount =
        Math.floor(pot.amount / winners.length) + Number(index < pot.amount % winners.length);
      game.players[entry.seat].stack += amount;
      return { seat: entry.seat, amount };
    });
  }
  hand.turn = null;
  hand.pots = pots;
  hand.returns = returns;
  game.discard.push(...hand.entries.map((entry) => entry.card));
  game.history.push({
    hand: hand.id,
    level: game.level,
    ranks: hand.entries.map((entry) => entry.card.rank),
    pots,
    returns,
  });
  const survivors = game.players.flatMap((player, seat) => (player.stack ? [seat] : []));
  game.winner = survivors.length === 1 ? survivors[0] : null;
  game.phase = game.winner === null ? 'result' : 'winner';
}

function continueBetting(game: Game, order: Entry[]) {
  const hand = game.hand!;
  const contenders = hand.entries.filter((entry) => !entry.folded);
  const able = contenders.filter((entry) => game.players[entry.seat].stack);
  if (contenders.length > 1 && able.length) {
    const next = order.find(
      (entry) =>
        able.includes(entry) && (entry.bet < hand.price || (able.length > 1 && entry.actedAt === null)),
    );
    if (next) {
      hand.turn = next.seat;
      return;
    }
  }
  settle(game);
}

export function legalActions(game: Game, seat: number) {
  const hand = game.hand;
  const entry = hand?.entries.find((row) => row.seat === seat);
  if (!hand || game.phase !== 'betting' || seat !== hand.turn || !entry) {
    return {
      actions: [] as Action[],
      call: 0,
      min: 0,
      max: 0,
      reason: 'Сейчас ход другого места или ставки завершены.',
    };
  }
  const stack = game.players[seat].stack;
  const due = hand.price - entry.bet;
  const max = entry.bet + stack;
  const min = hand.price + hand.increment;
  const rival = hand.entries.some(
    (row) => row.seat !== seat && !row.folded && game.players[row.seat].stack > 0,
  );
  // Compare to the price at the player's last action so cumulative short raises can reopen betting.
  const raising = rival && (entry.actedAt === null || hand.price - entry.actedAt >= hand.increment);
  const actions: Action[] = ['fold', due ? 'call' : 'check'];
  if (raising && max >= min) actions.push(hand.price ? 'raise' : 'bet');
  if (max <= hand.price || (raising && max > hand.price)) actions.push('all-in');
  return {
    actions,
    call: Math.min(due, stack),
    min,
    max,
    reason: !rival
      ? 'Соперники уже в олл-ине. Доступны только колл или пас.'
      : !raising
        ? 'Короткое повышение пока не вернуло право рейза.'
        : max < min
          ? 'Стек меньше минимального повышения.'
          : '',
  };
}

export function apply(
  game: Game,
  command: Command,
  makeDeck = deckFor,
): { game: Game; error?: string; events: string[] } {
  const reject = (error: string) => ({ game, error, events: [] });
  if (!commandSchema.safeParse(command).success) return reject('Некорректная команда или сумма.');
  if (game.accepted.includes(command.id)) return reject('Этот actionId уже принят.');
  if (command.revision !== game.revision) return reject('Устаревшая ревизия.');
  const { action, seat, to } = command;
  if (action === 'next') {
    if (game.phase !== 'result' && game.phase !== 'level') return reject('Переход сейчас недоступен.');
  } else {
    const legal = legalActions(game, seat);
    if (!legal.actions.includes(action)) return reject(legal.reason || 'Действие недоступно.');
    if (
      (action === 'bet' || action === 'raise') &&
      (to === undefined || to < legal.min || to > legal.max)
    ) {
      return reject(`Допустимая ставка: ${legal.min}–${legal.max}.`);
    }
  }
  const next = structuredClone(game);
  next.revision++;
  next.accepted.push(command.id);
  if (action === 'next') {
    advance(next, makeDeck);
  } else {
    const hand = next.hand!;
    const index = hand.entries.findIndex((entry) => entry.seat === seat);
    const entry = hand.entries[index];
    let amount = 0;
    if (action === 'call') amount = Math.min(hand.price - entry.bet, next.players[seat].stack);
    if (action === 'bet' || action === 'raise') amount = to! - entry.bet;
    if (action === 'all-in') amount = next.players[seat].stack;
    entry.folded = action === 'fold';
    entry.bet += amount;
    entry.last = amount > 0 ? `${action} · ${amount}` : action;
    next.players[seat].stack -= amount;
    const increase = entry.bet - hand.price;
    if (increase > 0) {
      hand.price = entry.bet;
      if (increase >= hand.increment) hand.increment = increase;
    }
    entry.actedAt = hand.price;
    const order = [...hand.entries.slice(index + 1), ...hand.entries.slice(0, index + 1)];
    continueBetting(next, order);
  }
  const details: string[] = [action];
  if (next.hand?.id !== game.hand?.id) details.push(`deal:${next.hand?.id}`);
  if (next.phase !== game.phase) details.push(next.phase);
  if (next.level !== game.level) details.push(`level:${next.level}`);
  return { game: next, events: details };
}

export function project(game: Game, seat: number | null) {
  const viewing = game.hand?.entries.some((entry) => entry.seat === seat);
  const betting = game.phase === 'betting';
  return game.players.map((player, index) => {
    const entry = game.hand?.entries.find((row) => row.seat === index);
    return {
      ...player,
      seat: index,
      playing: !!entry,
      ante: entry?.ante ?? 0,
      bet: entry?.bet ?? 0,
      folded: !!entry?.folded,
      allIn: !!entry && !player.stack && betting,
      out: !player.stack && (!betting || !entry),
      rank: entry && (!betting || (viewing && index !== seat)) ? entry.card.rank : null,
      last: entry?.last ?? '',
    };
  });
}

export function invariants(game: Game) {
  const betting = game.phase === 'betting';
  const cards = [
    ...game.deck,
    ...game.discard,
    ...(betting ? game.hand!.entries.map((entry) => entry.card) : []),
  ];
  const stacks = game.players.map((player) => player.stack);
  const turn = game.hand?.turn;
  return {
    'Сохранение фишек': sum(stacks) + (betting ? potTotal(game) : 0) === sum(game.config.stacks),
    'Уникальность карт':
      cards.length === game.config.ranks * game.config.copies &&
      new Set(cards.map((card) => card.id)).size === cards.length,
    'Текущий ход': betting ? turn != null && legalActions(game, turn).actions.length > 0 : turn == null,
    'Целые фишки': [
      ...stacks,
      ...(game.hand?.entries.flatMap((entry) => [entry.ante, entry.bet]) ?? []),
    ].every((value) => Number.isInteger(value) && value >= 0),
    'Уровень и взнос':
      game.ante === game.config.ante + game.level - game.config.level &&
      cards.every((card) => card.id.startsWith(`${game.level}:`)),
  };
}

export function tableView(game: Game, seat: number | null) {
  const hand = game.phase === 'level' ? null : game.hand;
  const betting = game.phase === 'betting';
  return {
    matchId: game.id,
    phase: game.phase,
    revision: game.revision,
    level: game.level,
    ante: game.ante,
    winner: game.winner,
    deckCount: game.deck.length,
    deckSize: game.config.ranks * game.config.copies,
    remaining: game.phase === 'level' ? game.remaining.map((card) => card.rank) : [],
    players: project(game, seat).map((player) =>
      game.phase === 'level' ? { ...player, playing: false, rank: null } : player,
    ),
    legal: legalActions(game, seat ?? -1),
    hand: hand
      ? {
          id: hand.id,
          turn: hand.turn,
          pot: potTotal(game),
          price: hand.price,
          pots: betting ? splitPots(hand.entries).pots : hand.pots,
          returns: betting ? [] : hand.returns,
        }
      : null,
  };
}
