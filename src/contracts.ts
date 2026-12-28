import { z } from 'zod';
import type { tableView } from './engine/game';
export const codePattern = /^[A-HJ-NP-Z2-9]{8}$/;
export const symbols = ['👏', '😮', '🤔', '🔥'] as const;
export const profile = z
  .object({ name: z.string().trim().min(1).max(36), avatar: z.number().int().min(0).max(3) })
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
