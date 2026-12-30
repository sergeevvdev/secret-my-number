import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { io, type Socket } from 'socket.io-client';
import { developerPlayerHeader, type DeveloperPlayer, type Snapshot } from '../src/contracts';

let api: ChildProcess, origin: string, dir: string;
const clients: Socket[] = [];
async function launch(lab = false) {
  api = spawn(
    process.execPath,
    ['--import', 'tsx', 'server/main.ts', ...(lab ? ['--dev', '--lab'] : [])],
    {
      env: {
        ...process.env,
        PORT: new URL(origin).port,
        DATA_DIR: dir,
        DATABASE_URL: '',
        GRACE_MS: lab ? '60000' : '350',
        LAB_TOKEN: 'test-operator',
        LAB_DATA_DIR: join(dir, 'lab'),
      },
      stdio: 'ignore',
    },
  );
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
async function post(path: string, body: unknown, cookie = '', devPlayer?: DeveloperPlayer) {
  const headers = { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' };
  return fetch(origin + path, {
    method: 'POST',
    headers: devPlayer ? { ...headers, [developerPlayerHeader]: devPlayer } : headers,
    body: JSON.stringify(body),
  });
}
async function connect(code: string, cookie: string, ticket?: string, devPlayer?: DeveloperPlayer) {
  const s = io(origin, {
    auth: { code, ticket, devPlayer },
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
  const result = (await state(code, cookies[turn])).game!;
  const earlyAdvance = await send(resumed, 'play', {
    ...cmd,
    id: 'early-next',
    revision: result.revision,
    action: 'next',
  });
  expect(earlyAdvance.ok).toBe(false);
  expect((await state(code, cookies[turn])).game).toEqual(result);

  resumed.disconnect();
  await expect
    .poll(async () => (await state(code, cookies[turn])).players.some((p) => p.online))
    .toBe(false);
  await delay(4100);
  expect((await state(code, cookies[turn])).game).toEqual(result);

  await stop();
  await launch();
  await Promise.all(cookies.map((cookie) => connect(code, cookie)));
  await expect
    .poll(async () => (await state(code, cookies[turn])).game?.hand?.id, { timeout: 8000 })
    .toBe(result.hand!.id + 1);
  const next = (await state(code, cookies[turn])).game!;
  expect(next.revision).toBe(result.revision + 1);
  expect(next.players.map((p) => p.stack)).toEqual(result.players.map((p) => p.stack - next.ante));
  expect((await fetch(origin + '/api/rooms/' + code)).status).toBe(401);
  expect((await fetch(origin + '/api/dev')).status).toBe(404);
}, 45000);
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

it('изолирует лабораторию и ускоряет только таймер выбранной тестовой комнаты', async () => {
  expect((await post('/api/lab', { count: 2 })).status).toBe(404);
  expect((await fetch(origin + '/developer')).status).toBe(404);
  await stop();
  await launch(true);
  expect((await post('/api/lab', { count: 2 })).status).toBe(403);
  const admin = (path: string, body: unknown) =>
    fetch(origin + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: 'Bearer test-operator',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const { code, tickets } = await (await admin('/api/lab', { count: 2 })).json();
  const sockets = [await connect(code, '', tickets[0]), await connect(code, '', tickets[1])];
  function snapshot(s: Socket, matches: (state: Snapshot) => boolean) {
    return new Promise<Snapshot>((resolve) => {
      function receive(state: Snapshot) {
        if (!matches(state)) return;
        s.off('state', receive);
        resolve(state);
      }
      s.on('state', receive);
    });
  }
  const starting = snapshot(sockets[0], (state) => state.game !== null);
  expect((await send(sockets[0], 'start')).ok).toBe(true);
  const started = await starting;
  expect(started.game!.players[0].rank).toBeNull();
  const turn = started.game!.hand!.turn!;
  const remaining = sockets[1 - turn];
  const disconnected = snapshot(remaining, (state) => !state.players[turn].online);
  sockets[turn].disconnect();
  expect((await disconnected).players[turn].online).toBe(false);
  const after = snapshot(remaining, (state) => state.game?.revision === started.game!.revision + 1);
  expect((await admin('/api/lab/' + code + '/advance', {})).ok).toBe(true);
  expect((await after).game!.revision).toBe(started.game!.revision + 1);
}, 30000);

it('различает сеансы разработчика в одном браузере по HTTP и WebSocket', async () => {
  await stop();
  await launch(true);
  const created = await post('/api/rooms', { name: 'Мира', avatar: 0 }, '', '1');
  expect(created.status).toBe(201);
  const { code } = await created.json();
  const first = created.headers.get('set-cookie')!.split(';')[0];
  const joined = await post(`/api/rooms/${code}/join`, { name: 'Лёва', avatar: 1 }, first, '2');
  expect(joined.ok).toBe(true);
  const cookie = first + '; ' + joined.headers.get('set-cookie')!.split(';')[0];
  const room = (player?: DeveloperPlayer) =>
    fetch(origin + '/api/rooms/' + code, {
      headers: player ? { Cookie: cookie, [developerPlayerHeader]: player } : { Cookie: cookie },
    });
  expect((await room()).status).toBe(401);
  expect((await room('3')).status).toBe(401);

  const host = await connect(code, cookie, undefined, '1');
  const guest = await connect(code, cookie, undefined, '2');
  expect((await send(guest, 'start')).ok).toBe(false);
  expect((await send(host, 'start')).ok).toBe(true);
  for (const [seat, slot] of (['1', '2'] as const).entries()) {
    const snapshot: Snapshot = await (await room(slot)).json();
    expect(snapshot.seat).toBe(seat);
    expect(snapshot.game!.players[seat].rank).toBeNull();
    expect(snapshot.game!.players[1 - seat].rank).not.toBeNull();
  }
}, 30000);
