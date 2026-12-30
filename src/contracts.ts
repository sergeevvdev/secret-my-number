import { z } from 'zod';
import type { tableView } from './engine/game';
export const codePattern = /^[A-HJ-NP-Z2-9]{8}$/;
export const developerPlayers = ['1', '2', '3', '4'] as const;
export type DeveloperPlayer = (typeof developerPlayers)[number];
export const developerPlayerHeader = 'X-SMN-Dev-Player';
export const symbols = ['👏', '😮', '🤔', '🔥'] as const;
export type ReactionSymbol = (typeof symbols)[number];
export const guestAvatars = [
  'Лиса',
  'Лягушка',
  'Кот',
  'Медведь',
  'Ворон',
  'Волк',
  'Аксолотль',
  'Сова',
] as const;
export const profile = z
  .object({
    name: z.string().trim().min(1).max(36),
    avatar: z
      .number()
      .int()
      .min(0)
      .max(guestAvatars.length - 1),
  })
  .strict();
export type Profile = z.infer<typeof profile>;
export type Snapshot = {
  code: string;
  inviteOrigin: string | null;
  seat: number;
  host: number;
  players: (Profile & { online: boolean })[];
  game: ReturnType<typeof tableView> | null;
  pushKey: string | null;
  subscribed: boolean;
};
