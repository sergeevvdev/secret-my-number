import { z } from 'zod';

export const rankLimit = 20;
export const chipLimit = 999_999;
const count = (max: number) => z.number().int().min(1).max(max);
const rank = count(rankLimit);
export const configSchema = z.object({
  names: z.array(z.string().trim().min(1).max(36)).min(2).max(4),
  stacks: z.array(count(chipLimit)).min(2).max(4),
  level: count(1000),
  ante: count(chipLimit),
  ranks: count(rankLimit),
  copies: count(8),
  seed: z.number().int().min(0).max(0xffffffff),
  first: z.number().int().min(0).max(3).optional(),
  prefix: z.array(rank).max(160).default([]),
  discard: z.array(rank).max(160).default([]),
});
export type Config = z.infer<typeof configSchema>;

export const defaultNames = ['Мира', 'Лёва', 'Соня', 'Ника'];
export function defaultConfig(seats = 4, stack = 50, seed = randomSeed()): Config {
  return {
    names: defaultNames.slice(0, seats),
    stacks: Array(seats).fill(stack),
    level: 1,
    ante: 1,
    ranks: 10,
    copies: 4,
    seed,
    prefix: [],
    discard: [],
  };
}

export function randomSeed() {
  return Math.floor(Math.random() * 0x100000000);
}

export function freshSeed(seed: number) {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0;
}

export type Card = { id: string; rank: number };

export function deckFor(config: Config, level: number) {
  let seed = (config.seed + level * 997) >>> 0;
  const deck: Card[] = [];
  for (let rank = 1; rank <= config.ranks; rank++) {
    for (let copy = 0; copy < config.copies; copy++) {
      deck.push({ id: `${level}:${rank}:${copy}`, rank });
    }
  }
  for (let index = deck.length - 1; index > 0; index--) {
    seed = freshSeed(seed);
    const swap = Math.floor((seed / 0x100000000) * (index + 1));
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return deck;
}

export function takeRanks(deck: Card[], ranks: number[]) {
  return ranks.map((rank) => {
    const index = deck.findIndex((card) => card.rank === rank);
    if (index < 0) throw new Error(`В колоде недостаточно карт со значением ${rank}.`);
    return deck.splice(index, 1)[0];
  });
}
