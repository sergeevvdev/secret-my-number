import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { newCode, type Room, Invalid } from './rooms';

const digest = (token: string) => createHash('sha256').update(token).digest();
export function installLab(
  http: Express,
  save: (room: Room) => Promise<void>,
  read: (code: string) => Promise<Room>,
  advance: (code: string) => boolean,
  port: number,
) {
  const access = process.env.LAB_TOKEN || randomBytes(24).toString('base64url');
  console.log('Сетевые тесты · http://127.0.0.1:' + port + '/lab#' + encodeURIComponent(access));
  http.use('/api/lab', (req, res, next) => {
    if (!timingSafeEqual(digest(req.get('Authorization') || ''), digest('Bearer ' + access))) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  http.post('/api/lab', async (req, res) => {
    const count = z.number().int().min(2).max(4).parse(req.body?.count);
    const code = newCode();
    const tickets = Array.from({ length: count }, () => randomBytes(32).toString('base64url'));
    const members = tickets.map((token, i) => ({
      name: ['Мира', 'Лёва', 'Соня', 'Ника'][i],
      avatar: i,
      key: digest(token).toString('hex'),
    }));
    const room: Room = { lab: true, code, members, host: members[0].key, game: null };
    await save(room);
    res.json({ code, tickets });
  });
  http.post('/api/lab/:code/advance', async (req, res) => {
    const room = await read(String(req.params.code));
    if (!room.lab || !advance(room.code)) throw new Invalid('Для хода сейчас нет таймера отключения.');
    res.json({ ok: true });
  });
  return (room: Room, auth: { ticket?: unknown }) => {
    if (!room.lab || typeof auth.ticket !== 'string') return '';
    return digest(auth.ticket).toString('hex');
  };
}
