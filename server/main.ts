import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Server } from 'socket.io';
import { z } from 'zod';
import {
  codePattern,
  developerPlayerHeader,
  developerPlayers,
  profile,
  symbols,
} from '../src/contracts';
import { legalActions } from '../src/engine/game';
import { advanceMatch, Invalid, newCode, play, seatOf, snapshot, startMatch, type Room } from './rooms';
import { openStore } from './store';
import { notify, pushKey, subscribe } from './push';

const labMode =
  process.argv.includes('--dev') &&
  process.argv.includes('--lab') &&
  process.env.NODE_ENV !== 'production';
if (labMode) {
  process.env.DATA_DIR = process.env.LAB_DATA_DIR || '.data/network-lab';
  delete process.env.DATABASE_URL;
}
function publicInviteOrigin() {
  const value = process.env.PUBLIC_ORIGIN?.trim();
  if (!value) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href !== url.origin + '/'
  ) {
    throw new Error(
      'PUBLIC_ORIGIN должен быть HTTP(S)-адресом без пути, например http://203.0.113.10:3000.',
    );
  }
  return url.origin;
}
const inviteOrigin = labMode ? null : publicInviteOrigin();
const store = await openStore();
const portOption = process.argv.find((arg) => arg.startsWith('--port='))?.slice('--port='.length);
const port = Number(process.env.PORT || portOption || (labMode ? 3100 : 3000));
class GameModule {}
Module({})(GameModule);
const app = await NestFactory.create(GameModule, { logger: ['warn', 'error'], bodyParser: false });
const http = app.getHttpAdapter().getInstance() as express.Express;
const server = app.getHttpServer();
function sameOrigin(origin: string | undefined, host: string | undefined) {
  try {
    return !!origin && new URL(origin).host === host && /^https?:\/\//.test(origin);
  } catch {
    return false;
  }
}
const io = new Server(server, {
  maxHttpBufferSize: 16384,
  transports: ['websocket'],
  allowRequest: (req, cb) => cb(null, sameOrigin(req.headers.origin, req.headers.host)),
});
const queues = new Map<string, Promise<unknown>>();
async function serial<T>(code: string, fn: () => Promise<T>) {
  const job = (queues.get(code) || Promise.resolve()).catch(() => undefined).then(fn);
  queues.set(code, job);
  try {
    return await job;
  } finally {
    if (queues.get(code) === job) queues.delete(code);
  }
}
const rates = new Map<string, { count: number; until: number }>();
function limit(key: string, max: number, period: number) {
  const now = Date.now();
  let bucket = rates.get(key);
  if (!bucket || bucket.until <= now) {
    bucket = { count: 0, until: now + period };
    rates.set(key, bucket);
  }
  if (++bucket.count > max) throw new Invalid('Слишком часто. Попробуйте чуть позже.');
}
function identity(cookie: string | undefined, res?: Response, player?: unknown) {
  const slot = labMode && developerPlayers.find((value) => value === player);
  const cookieName = slot ? `smn_dev_guest_${slot}` : 'smn_guest';
  let secret = cookie?.match(new RegExp(`(?:^|; *)${cookieName}=([\\w-]{43})(?:;|$)`))?.[1];
  if (!secret && res) {
    secret = randomBytes(32).toString('base64url');
    res.cookie(cookieName, secret, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 30 * 86400000,
      path: '/',
    });
  }
  return secret ? createHash('sha256').update(secret).digest('hex') : '';
}
const peers = (code: string) =>
  Array.from(io.sockets.adapter.rooms.get(code) || []).flatMap(
    (id) => io.sockets.sockets.get(id) || [],
  );
const online = (code: string) => new Set<string>(peers(code).map((s) => s.data.key));
const reason = (e: unknown) =>
  e instanceof Invalid
    ? e.message
    : e instanceof z.ZodError
      ? 'Проверьте введённые данные.'
      : 'Сервер временно недоступен.';
async function read(code: string) {
  const room = codePattern.test(code) && (await store.read(code));
  if (!room) throw new Invalid('Комната не найдена.');
  return room;
}
function transferHost(room: Room) {
  const active = online(room.code);
  if (!active.has(room.host))
    room.host = room.members.find((m) => active.has(m.key))?.key || room.members[0]?.key || '';
}
type Timer = {
  tag: string;
  turn: number | null;
  timeout?: NodeJS.Timeout;
  fire?: () => void;
  remaining: number;
  deadline: number;
};
const timers = new Map<string, Timer>();
function syncTimer(room: Room) {
  const game = room.game;
  const turn = game?.hand?.turn ?? null;
  const active = online(room.code);
  const tag = game ? game.id + '/' + game.revision : '';
  const delay =
    game?.phase === 'result'
      ? 4000
      : game?.phase === 'level'
        ? 2000
        : turn !== null && !active.has(room.members[turn].key)
          ? Number(process.env.GRACE_MS || 60000)
          : null;
  const previous = timers.get(room.code);
  if (previous && (previous.tag !== tag || delay === null)) {
    clearTimeout(previous.timeout);
    timers.delete(room.code);
  }
  if (delay === null) return;
  const timer: Timer = timers.get(room.code) ?? { tag, turn, remaining: delay, deadline: Date.now() };
  timers.set(room.code, timer);
  if (!active.size) {
    if (timer.timeout) {
      clearTimeout(timer.timeout);
      timer.timeout = undefined;
      timer.remaining = Math.max(0, timer.deadline - Date.now());
    }
    return;
  }
  if (timer.timeout) return;
  function schedule(ms: number) {
    timer.deadline = Date.now() + ms;
    timer.timeout = setTimeout(fire, ms);
  }
  function fire() {
    void serial(room.code, async () => {
      if (timers.get(room.code) !== timer || !timer.timeout) return;
      const current = await read(room.code);
      const game = current.game;
      const active = online(room.code);
      if (!active.size) {
        syncTimer(current);
        return;
      }
      if (game && tag === game.id + '/' + game.revision) {
        if (turn === null) {
          current.game = advanceMatch(game);
        } else if (!active.has(current.members[turn].key)) {
          const legal = legalActions(game, turn);
          play(current, turn, {
            matchId: game.id,
            handId: game.hand!.id,
            revision: game.revision,
            id: randomUUID(),
            action: legal.actions.includes('check') ? 'check' : 'fold',
          });
        }
      }
      if (current.game !== game) {
        if (current.game?.phase === 'winner') transferHost(current);
        await store.save(current);
      }
      timers.delete(room.code);
      publish(current);
    }).catch(() => {
      if (timers.get(room.code) === timer && timer.timeout) schedule(1000);
    });
  }
  timer.fire = fire;
  schedule(timer.remaining);
}
function publish(room: Room) {
  const active = online(room.code);
  for (const s of peers(room.code))
    if (room.members.some((m) => m.key === s.data.key))
      s.emit('state', snapshot(room, s.data.key, active, pushKey, inviteOrigin));
  syncTimer(room);
}
const expiry = setInterval(() => {
  for (const [k, v] of rates) if (v.until <= Date.now()) rates.delete(k);
  const active = Array.from(io.sockets.sockets.values()).map((s) => String(s.data.code));
  void store.prune(active).catch(() => console.error('Не удалось очистить истёкшие комнаты.'));
  for (const [code, t] of timers)
    if (!active.includes(code) && !t.timeout && Date.now() - t.deadline > 86400000) timers.delete(code);
}, 60000);
expiry.unref();
http.disable('x-powered-by');
http.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && !sameOrigin(req.headers.origin, req.headers.host)) {
      res.sendStatus(403);
      return;
    }
    next();
  },
  express.json({ limit: '12kb' }),
);
http.get('/api/health', async (_req, res) => {
  await store.read('__health__');
  res.json({ ok: true });
});
http.post('/api/rooms', async (req, res) => {
  limit('create/' + req.socket.remoteAddress, 25, 60000);
  const guest = profile.parse(req.body),
    key = identity(req.headers.cookie, res, req.get(developerPlayerHeader)),
    code = newCode();
  await serial(code, async () => {
    if (await store.read(code)) throw new Invalid('Попробуйте создать комнату ещё раз.');
    await store.save({ code, host: key, members: [{ ...guest, key }], game: null });
  });
  res.status(201).json({ code });
});
http.post('/api/rooms/:code/join', async (req, res) => {
  limit('join/' + req.socket.remoteAddress, 60, 60000);
  const code = String(req.params.code),
    guest = profile.parse(req.body),
    key = identity(req.headers.cookie, res, req.get(developerPlayerHeader));
  await serial(code, async () => {
    const room = await read(code);
    if (!room.members.some((m) => m.key === key)) {
      if (room.game || room.lab) throw new Invalid('Новые места в этой комнате недоступны.');
      if (room.members.length >= 4) throw new Invalid('Все четыре места заняты.');
      room.members.push({ ...guest, key });
      if (!room.host) room.host = key;
      await store.save(room);
      publish(room);
    }
  });
  res.json({ code });
});
http.get('/api/rooms/:code', async (req, res) => {
  limit('read/' + req.socket.remoteAddress, 240, 60000);
  const room = await read(String(req.params.code)),
    key = identity(req.headers.cookie, undefined, req.get(developerPlayerHeader));
  if (!room.members.some((m) => m.key === key)) {
    res.status(401).json({ error: 'Займите место в комнате.' });
    return;
  }
  res.json(snapshot(room, key, online(room.code), pushKey, inviteOrigin));
});
const labIdentity = labMode
  ? (await import('./lab')).installLab(
      http,
      (room) =>
        serial(room.code, async () => {
          if (await store.read(room.code)) throw new Invalid('Повторите создание комнаты.');
          await store.save(room);
        }),
      read,
      (code) => {
        const timer = timers.get(code);
        if (!timer?.timeout || !timer.fire || timer.turn === null) return false;
        clearTimeout(timer.timeout);
        timer.fire();
        return true;
      },
      port,
    )
  : null;
io.use(async (s, next) => {
  try {
    limit('connect/' + s.handshake.address, 240, 60000);
    const code = z.string().regex(codePattern).parse(s.handshake.auth.code);
    const room = await read(code),
      key =
        labIdentity?.(room, s.handshake.auth) ||
        identity(s.request.headers.cookie, undefined, s.handshake.auth.devPlayer);
    seatOf(room, key);
    Object.assign(s.data, { code, key });
    next();
  } catch (e) {
    next(new Error(reason(e)));
  }
});
io.on('connection', (s) => {
  const { code, key } = s.data as { code: string; key: string };
  function presence() {
    void serial(code, async () => {
      const room = await read(code),
        old = room.host;
      if (!room.game || room.game.phase === 'winner') transferHost(room);
      if (old !== room.host) await store.save(room);
      publish(room);
    }).catch(() => undefined);
  }
  s.join(code);
  presence();
  s.on('disconnect', presence);
  s.on('visibility', (hidden) => {
    s.data.hidden = hidden === true;
  });
  s.on('command', (data, ack) => {
    if (typeof ack !== 'function') return;
    void serial(code, async () => {
      if (!s.connected || !s.rooms.has(code)) throw new Invalid('Соединение прервано.');
      limit('command/' + key, 100, 10000);
      const room = await read(code),
        seat = seatOf(room, key),
        guest = room.members[seat];
      const { kind, value } = z
        .object({
          kind: z.enum([
            'start',
            'play',
            'rematch',
            'leave',
            'remove-offline',
            'reaction',
            'subscribe',
            'test-push',
            'invite',
          ]),
          value: z.unknown().optional(),
        })
        .strict()
        .parse(data);
      if (kind === 'reaction') {
        limit('reaction/' + key, 1, 1200);
        io.to(code).emit('reaction', { seat, symbol: z.enum(symbols).parse(value) });
        return;
      }
      if (kind === 'start' || kind === 'rematch') {
        if (room.host !== key) throw new Invalid('Это действие доступно хозяину комнаты.');
        if (kind === 'rematch') {
          if (room.game?.phase !== 'winner') throw new Invalid('Сначала завершите партию.');
          room.game = null;
        } else {
          if (
            room.game ||
            room.members.length < 2 ||
            room.members.some((m) => !online(code).has(m.key))
          )
            throw new Invalid('Для старта нужны 2–4 подключённых игрока.');
          startMatch(room);
        }
      } else if (kind === 'remove-offline') {
        const target = room.members[z.number().int().min(0).max(3).parse(value)];
        if (room.game || room.host !== key || !target || online(code).has(target.key))
          throw new Invalid('Можно освободить только отключённое место в лобби.');
        room.members.splice(room.members.indexOf(target), 1);
      } else if (kind === 'play') play(room, seat, value);
      else if (kind === 'leave') {
        if (!room.game) {
          room.members.splice(seat, 1);
          if (room.host === key) room.host = '';
          transferHost(room);
        }
      } else if (kind === 'subscribe') subscribe(guest, value);
      else {
        limit('push/' + key, 3, 60000);
        if (kind === 'invite' && (room.host !== key || room.game))
          throw new Invalid('Приглашения доступны хозяину в лобби.');
        const targets =
          kind === 'test-push' ? [guest] : room.members.filter((m) => !online(code).has(m.key));
        const sent = await notify(
          room,
          targets,
          kind === 'invite' ? 'Вас ждут за столом.' : 'Уведомления включены.',
        );
        await store.save(room);
        publish(room);
        if (!sent) throw new Invalid('Служба push не приняла уведомление.');
        return;
      }
      if (room.game?.phase === 'winner') transferHost(room);
      await store.save(room);
      if (kind === 'leave')
        for (const peer of peers(code).filter((peer) => peer.data.key === key)) {
          peer.emit('left');
          peer.leave(code);
        }
      publish(room);
      if (kind === 'start' && pushKey) {
        const hidden = room.members.filter(
          (m) => m.push && !peers(code).some((sock) => sock.data.key === m.key && !sock.data.hidden),
        );
        if (hidden.length)
          void serial(code, async () => {
            const latest = await read(code);
            await notify(
              latest,
              latest.members.filter((m) => hidden.some((h) => h.key === m.key)),
              'Партия началась.',
            );
            await store.save(latest);
          }).catch(() => undefined);
      }
    })
      .then(() => ack({ ok: true }))
      .catch((e) => ack({ ok: false, error: reason(e) }));
  });
});
http.use('/api', (_req, res) => res.sendStatus(404));
http.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  void next;
  res
    .status(err instanceof Invalid || err instanceof z.ZodError ? 400 : 500)
    .json({ error: reason(err) });
});
if (!labMode) http.use('/developer', (_req, res) => res.sendStatus(404));
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    cacheDir: resolve('node_modules/.cache/secret-my-number-' + port),
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: {
        deny: ['.env', '.env.*', '**/.git/**', '**/.data/**', '**/*.sqlite*', '**/*.pem', '**/*.key'],
      },
    },
    appType: 'spa',
  });
  http.use(vite.middlewares);
} else {
  http.use('/prototype', (_req, res) => res.sendStatus(404));
  http.use(express.static(resolve('dist'), { index: false }));
  http.get(['/', '/r/:code'], (_req, res) => res.sendFile(resolve('dist/index.html')));
}
await app.listen(port, labMode ? '127.0.0.1' : '0.0.0.0');
console.log('Secret My Number · http://localhost:' + port);
if (labMode) console.log('Режим разработчика · http://127.0.0.1:' + port + '/developer');
