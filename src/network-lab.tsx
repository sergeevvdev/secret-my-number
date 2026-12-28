import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io, type Socket } from 'socket.io-client';
import { Table } from './ui/Table';
import type { Snapshot } from './contracts';
import type { Action } from './engine/game';
import './style.css';
import './online.css';

type Lab = { code: string; tickets: string[] };
const storage = 'smn-network-lab';
const access =
  decodeURIComponent(location.hash.slice(1)) || sessionStorage.getItem(storage + '-token') || '';
if (location.hash) {
  sessionStorage.setItem(storage + '-token', access);
  history.replaceState(null, '', '/lab');
}
async function request(path: string, body: unknown) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => ({}))).error ||
        'Запустите npm run dev:network и откройте ссылку из терминала.',
    );
  return response.json();
}
function LabPanel() {
  const [lab, setLab] = useState<Lab | null>(() =>
    JSON.parse(sessionStorage.getItem(storage) || 'null'),
  );
  const [count, setCount] = useState(2),
    [seat, setSeat] = useState(0);
  const [states, setStates] = useState<Record<number, Snapshot>>({});
  const [online, setOnline] = useState<Record<number, boolean>>({});
  const [fault, setFault] = useState(''),
    [log, setLog] = useState<string[]>([]);
  const sockets = useRef<Socket[]>([]);

  const logEvent = (text: string) => setLog((list) => [text, ...list].slice(0, 20));
  useEffect(() => {
    if (!lab) return;
    const peers = lab.tickets.map((ticket, i) => {
      const s = io({ forceNew: true, transports: ['websocket'], auth: { code: lab.code, ticket } });
      s.on('state', (state: Snapshot) => {
        setStates((v) => ({ ...v, [i]: state }));
        setOnline((v) => ({ ...v, [i]: true }));
        logEvent('Место ' + (i + 1) + ' · snapshot · ревизия ' + (state.game?.revision ?? 'лобби'));
      });
      s.on('disconnect', () => setOnline((v) => ({ ...v, [i]: false })));
      s.on('connect_error', (e) => logEvent(e.message));
      return s;
    });
    sockets.current = peers;
    return () => {
      peers.forEach((s) => s.disconnect());
    };
  }, [lab]);
  const state = states[seat],
    s = sockets.current[seat],
    game = state?.game;
  async function create() {
    try {
      const next = await request('/api/lab', { count });
      setStates({});
      setOnline({});
      setSeat(0);
      setLab(next);
      sessionStorage.setItem(storage, JSON.stringify(next));
    } catch (e) {
      logEvent(String(e));
    }
  }
  async function send(kind: string, value?: Record<string, unknown>) {
    if (!s?.connected) return;
    const mode = fault;
    setFault('');
    if (mode === 'error') {
      logEvent('Симуляция временного отказа транспорта. Команда не отправлена.');
      return;
    }
    if (mode === 'stale' && value)
      value = { ...value, revision: Number(value.revision) > 0 ? Number(value.revision) - 1 : 1 };
    if (mode === 'delay') await new Promise((resolve) => setTimeout(resolve, 1500));
    const started = performance.now();
    const cmd = { kind, value };
    try {
      const ack = await s.timeout(5000).emitWithAck('command', cmd);
      if (mode === 'lost') {
        logEvent('Симуляция потери ACK. Переподключение за снимком.');
        s.disconnect().connect();
      } else
        logEvent(
          'ACK · ' +
            Math.round(performance.now() - started) +
            ' мс · ' +
            (ack.ok ? 'принято' : ack.error),
        );
      if (mode === 'duplicate') {
        const repeat = await s.timeout(5000).emitWithAck('command', cmd);
        logEvent('Повтор · ' + (repeat.ok ? 'подтверждён' : repeat.error));
      }
    } catch {
      logEvent('Нет ответа сервера.');
    }
  }
  function play(action: Action, to?: number) {
    if (game)
      void send('play', {
        id: crypto.randomUUID(),
        action,
        to,
        revision: game.revision,
        handId: game.hand?.id ?? null,
        matchId: game.matchId,
      });
  }
  return (
    <main className="shell online-shell">
      <h1>Сетевые тесты</h1>
      <div className="online-controls">
        <label>
          Число игроков{' '}
          <select value={count} onChange={(e) => setCount(+e.target.value)}>
            {[2, 3, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button onClick={() => void create()}>Создать тестовую комнату</button>
      </div>
      {lab && (
        <>
          <div className="online-controls">
            {lab.tickets.map((_, i) => (
              <button key={i} aria-pressed={i === seat} onClick={() => setSeat(i)}>
                Место {i + 1} · {online[i] ? 'в сети' : 'отключено'}
              </button>
            ))}
          </div>
          <div className="online-controls">
            <button onClick={() => (online[seat] ? s.disconnect() : s.connect())}>
              {online[seat] ? 'Отключить место' : 'Вернуть место'}
            </button>
            <button
              onClick={() =>
                void request('/api/lab/' + lab.code + '/advance', {}).catch((e) => logEvent(e.message))
              }
            >
              Завершить grace period
            </button>
            <label>
              Следующая команда{' '}
              <select value={fault} onChange={(e) => setFault(e.target.value)}>
                {Object.entries({
                  '': 'Без помех',
                  stale: 'Старая ревизия',
                  duplicate: 'Дубликат',
                  lost: 'Потеря ACK',
                  delay: 'Задержать на 1,5 с',
                  error: 'Ошибка транспорта',
                }).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {state && !game && state.host === seat && (
            <button className="primary" onClick={() => void send('start')}>
              Начать партию
            </button>
          )}
          {game && (
            <div inert={!online[seat]}>
              <Table
                game={game}
                view={seat}
                pass={null}
                effects={{ sound: false, volume: 0, motion: 'normal', quick: false, reactions: false }}
                reaction=""
                dispatch={play}
                restart={
                  game.phase === 'winner' && state.host === seat
                    ? () => void send('rematch')
                    : undefined
                }
              />
            </div>
          )}
        </>
      )}
      <details open>
        <summary>Сетевые события</summary>
        <ol>
          {log.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ol>
      </details>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<LabPanel />);
