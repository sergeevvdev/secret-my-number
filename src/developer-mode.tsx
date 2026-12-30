import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { developerPlayers, type DeveloperPlayer } from './contracts';
import { errorText, request } from './online-api';
import './style.css';
import './online.css';
import './developer-mode.css';

const names = ['Мира', 'Лёва', 'Соня', 'Ника'];
type PlayerWindow = {
  slot: DeveloperPlayer;
  destination: string;
  currentPath: string;
  connected: boolean;
  version: number;
};

function playerWindows(count: number, path = '/'): PlayerWindow[] {
  return developerPlayers.slice(0, count).map((slot) => ({
    slot,
    destination: path,
    currentPath: path,
    connected: true,
    version: 0,
  }));
}

function DeveloperMode() {
  const [count, setCount] = useState(2);
  const [players, setPlayers] = useState(() => playerWindows(2));
  const [selected, setSelected] = useState<DeveloperPlayer>('1');
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState(false);

  const active = players.find((player) => player.slot === selected)!;
  const invitation = players.find(
    (player) => player.slot !== selected && player.connected && player.currentPath.startsWith('/r/'),
  )?.currentPath;

  function update(slot: DeveloperPlayer, changes: Partial<PlayerWindow>) {
    setPlayers((list) =>
      list.map((player) => (player.slot === slot ? { ...player, ...changes } : player)),
    );
  }

  function openPlayers(path = '/') {
    setPlayers(playerWindows(count, path));
    setSelected('1');
    setGeneration((v) => v + 1);
    setError('');
  }

  async function createRoom() {
    setBusy(true);
    setError('');
    try {
      const { code } = await request('/api/rooms', { name: names[0], avatar: 0 }, '1');
      for (const [i, slot] of developerPlayers.slice(1, count).entries()) {
        await request(`/api/rooms/${code}/join`, { name: names[i + 1], avatar: i + 1 }, slot);
      }
      openPlayers(`/r/${code}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function navigate(path: string) {
    update(selected, { destination: path, currentPath: path, version: active.version + 1 });
  }

  return (
    <main className="app isometric-room developer-mode">
      <header className="developer-toolbar surface">
        <h1>Режим разработчика</h1>
        <div className="developer-actions">
          <label>
            Игроков в новой комнате
            <select value={count} disabled={busy} onChange={(e) => setCount(Number(e.target.value))}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy} onClick={() => void createRoom()}>
            {busy ? 'Готовим лобби…' : 'Создать комнату с игроками'}
          </button>
          <button disabled={busy} onClick={() => openPlayers()}>
            Открыть главные экраны
          </button>
          <a href="/practice" target="_blank" rel="noreferrer">
            Сценарии движка
          </a>
        </div>
        <div className="developer-actions" role="group" aria-label="Вид от лица игрока">
          {players.map(({ slot, connected }) => (
            <button
              key={slot}
              disabled={busy}
              aria-pressed={slot === selected}
              onClick={() => setSelected(slot)}
            >
              Игрок {slot}
              {!connected && ' · отключён'}
            </button>
          ))}
        </div>
        <div className="developer-actions" role="group" aria-label="Проверки игрока">
          <button
            disabled={busy}
            onClick={() =>
              update(selected, { connected: !active.connected, destination: active.currentPath })
            }
          >
            {active.connected ? 'Отключить игрока' : 'Подключить игрока'}
          </button>
          <button disabled={busy || !active.connected} onClick={() => navigate(active.currentPath)}>
            Перезагрузить игру
          </button>
          {invitation && invitation !== active.currentPath && (
            <button disabled={busy || !active.connected} onClick={() => navigate(invitation)}>
              Открыть приглашение
            </button>
          )}
          <button aria-pressed={phone} onClick={() => setPhone((v) => !v)}>
            Узкий экран
          </button>
        </div>
        {error && (
          <p className="network-error" role="alert">
            {error}
          </p>
        )}
      </header>
      <div className="developer-preview" data-phone={phone} inert={busy}>
        {players.map(({ slot, destination, connected, version }) => (
          <div key={slot} hidden={slot !== selected}>
            {connected ? (
              <iframe
                key={`${generation}-${version}`}
                title={`Игра от лица игрока ${slot}`}
                src={`${destination}?devPlayer=${slot}`}
                onLoad={(e) => {
                  const path = e.currentTarget.contentWindow?.location.pathname;
                  if (path === '/' || path?.startsWith('/r/')) update(slot, { currentPath: path });
                }}
              />
            ) : (
              <p className="developer-offline" role="status">
                Игрок {slot} отключён от сервера.
              </p>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<DeveloperMode />);
