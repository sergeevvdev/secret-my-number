import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { io, type Socket } from 'socket.io-client';
import type { Snapshot } from '../src/contracts';

let api: ChildProcess, origin: string, dir: string;
const clients: Socket[] = [];
async function launch() {
  api = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
    env: {
      ...process.env,
      PORT: new URL(origin).port,
      DATA_DIR: dir,
      DATABASE_URL: '',
      GRACE_MS: '350',
    },
    stdio: 'ignore',
  });
  await vi.waitFor(async () => expect((await fetch(origin + '/api/health')).ok).toBe(true), {
    timeout: 20000,
    interval: 100,
  });
}
async function stop() {
  if (api && api.exitCode == null && api.signalCode == null) {
    const done = once(api, 'exit');
    api.kill();
    await done;
  }
}
beforeAll(async () => {
  const net = createServer();
  net.listen(0, '127.0.0.1');
  await once(net, 'listening');
  const address = net.address();
  if (!address || typeof address === 'string') throw new Error('port');
  origin = 'http://127.0.0.1:' + address.port;
  await new Promise<void>((res) => net.close(() => res()));
  dir = await mkdtemp(join(tmpdir(), 'smn-network-'));
  await launch();
}, 30000);
afterAll(async () => {
  clients.forEach((s) => s.disconnect());
  await stop();
  if (dir) await rm(dir, { recursive: true, force: true });
});
async function post(path: string, body: unknown, cookie = '') {
  return fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
async function connect(code: string, cookie: string) {
  const s = io(origin, {
    auth: { code },
    autoConnect: false,
    transports: ['websocket'],
    extraHeaders: { Cookie: cookie, Origin: origin },
    reconnection: false,
  });
  clients.push(s);
  const ready = new Promise<Snapshot>((res, rej) => {
    s.once('state', res);
    s.once('connect_error', rej);
  });
  s.connect();
  await ready;
  return s;
}
async function state(code: string, cookie: string): Promise<Snapshot> {
  return (await fetch(origin + '/api/rooms/' + code, { headers: { Cookie: cookie } })).json();
}
const send = (s: Socket, kind: string, value?: unknown) =>
  s.timeout(3000).emitWithAck('command', { kind, value });
it('сохраняет место и принятый ход после рестарта, проверяет очередность, устаревшие и повторные команды', async () => {
  const created = await post('/api/rooms', { name: 'А', avatar: 0 });
  expect(created.status).toBe(201);
  const { code } = await created.json(),
    cookieA = created.headers.get('set-cookie')!.split(';')[0];
  const joined = await post('/api/rooms/' + code + '/join', { name: 'Б', avatar: 1 });
  const cookieB = joined.headers.get('set-cookie')!.split(';')[0];
  const cookies = [cookieA, cookieB];
  const sockets = [await connect(code, cookieA), await connect(code, cookieB)];
  expect((await send(sockets[1], 'start')).ok).toBe(false);
  expect((await send(sockets[0], 'start')).ok).toBe(true);
  expect((await post('/api/rooms/' + code + '/join', { name: 'В', avatar: 2 })).ok).toBe(false);
  const first = (await state(code, cookieA)).game!,
    turn = first.hand!.turn!;
  const cmd = {
    id: 'move-one',
    matchId: first.matchId,
    handId: first.hand!.id,
    revision: first.revision,
    action: 'check',
  };
  expect((await send(sockets[1 - turn], 'play', cmd)).ok).toBe(false);
  expect((await send(sockets[1 - turn], 'play', { ...cmd, seat: turn })).ok).toBe(false);
  expect((await send(sockets[turn], 'play', cmd)).ok).toBe(true);
  expect((await send(sockets[turn], 'play', cmd)).ok).toBe(true);
  expect((await send(sockets[1 - turn], 'play', { ...cmd, id: 'stale' })).ok).toBe(false);
  const saved = (await state(code, cookies[turn])).game!;
  expect(saved.revision).toBe(first.revision + 1);
  await stop();
  await launch();
  const resumed = await connect(code, cookies[turn]);
  expect((await state(code, cookies[turn])).game).toEqual(saved);
  expect((await send(resumed, 'play', cmd)).ok).toBe(true);
  // Only the disconnected opponent is due to act. The server checks after the grace period.
  await expect.poll(async () => (await state(code, cookies[turn])).game?.phase).toBe('result');
  expect((await fetch(origin + '/api/rooms/' + code)).status).toBe(401);
  expect((await fetch(origin + '/api/dev')).status).toBe(404);
}, 30000);
it('передаёт лобби и удерживает ход, когда все игроки отключены', async () => {
  const create = await post('/api/rooms', { name: 'А', avatar: 0 });
  const { code } = await create.json(),
    a = create.headers.get('set-cookie')!.split(';')[0];
  const b = (await post('/api/rooms/' + code + '/join', { name: 'Б', avatar: 1 })).headers
    .get('set-cookie')!
    .split(';')[0];
  const host = await connect(code, a),
    guest = await connect(code, b);
  host.disconnect();
  await expect.poll(async () => (await state(code, b)).host).toBe(1);
  const back = await connect(code, a);
  expect((await send(guest, 'start')).ok).toBe(true);
  const before = (await state(code, b)).game!;
  back.disconnect();
  guest.disconnect();
  await delay(600);
  expect((await state(code, b)).game).toEqual(before);
});
