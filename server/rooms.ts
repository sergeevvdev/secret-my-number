import { randomInt, randomUUID } from 'node:crypto';
import type { PushSubscription } from 'web-push';
import { z } from 'zod';
import { defaultConfig, type Card, type Config } from '../src/engine/config';
import {
  apply,
  commandSchema,
  createGame,
  tableView,
  type Command,
  type Game,
} from '../src/engine/game';
import type { Profile, Snapshot } from '../src/contracts';
export class Invalid extends Error {}
export type Guest = Profile & { key: string; push?: PushSubscription };
export type Room = { lab?: boolean; code: string; members: Guest[]; host: string; game: Game | null };
export const newCode = () =>
  Array.from({ length: 8 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');
function shuffled(config: Config, level: number) {
  const cards: Card[] = [];
  for (let rank = 1; rank <= config.ranks; rank++)
    for (let copy = 0; copy < config.copies; copy++)
      cards.push({ rank, id: level + ':' + rank + ':' + copy });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function startMatch(room: Room) {
  const config = defaultConfig(room.members.length, 50, 0);
  config.first = randomInt(room.members.length);
  config.names = room.members.map((m) => m.name);
  room.game = createGame(config, shuffled);
  room.game.id = randomUUID();
}
const move = commandSchema
  .omit({ seat: true })
  .extend({
    id: z.string().min(1).max(80),
    matchId: z.string().max(80),
    handId: z.number().int().nullable(),
  })
  .strict();
export function play(room: Room, seat: number, data: unknown) {
  const cmd = move.parse(data);
  if (cmd.action === 'next') throw new Invalid('Следующую раздачу начинает сервер.');
  const game = room.game;
  if (!game || cmd.matchId !== game.id) throw new Invalid('Эта партия завершена.');
  const id = seat + '/' + cmd.id;
  if (game.accepted.includes(id)) return;
  if (cmd.handId !== (game.phase === 'level' ? null : (game.hand?.id ?? null)))
    throw new Invalid('Раздача уже сменилась.');
  room.game = applyMove(game, { ...cmd, id, seat });
}
export function advanceMatch(game: Game) {
  return applyMove(game, {
    id: 'server/next/' + game.revision,
    action: 'next',
    revision: game.revision,
    seat: 0,
  });
}
function applyMove(game: Game, cmd: Command) {
  const result = apply(game, cmd, shuffled);
  if (result.error) throw new Invalid(result.error);
  return result.game;
}
export function seatOf(room: Room, key: string) {
  const seat = room.members.findIndex((m) => m.key === key);
  if (seat < 0) throw new Invalid('Займите место в комнате.');
  return seat;
}
export function snapshot(
  room: Room,
  key: string,
  online: Set<string>,
  pushKey: string | null,
  inviteOrigin: string | null,
): Snapshot {
  const seat = seatOf(room, key);
  return {
    code: room.code,
    inviteOrigin,
    seat,
    host: room.members.findIndex((m) => m.key === room.host),
    players: room.members.map((m) => ({ name: m.name, avatar: m.avatar, online: online.has(m.key) })),
    game: room.game ? tableView(room.game, seat) : null,
    subscribed: !!room.members[seat].push,
    pushKey,
  };
}
