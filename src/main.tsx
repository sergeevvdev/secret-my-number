import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bug, CircleHelp, Coins, Volume2, VolumeX } from 'lucide-react';
import { defaultConfig } from './engine/config';
import type { Config } from './engine/config';
import { tableView } from './engine/game';
import type { Action, Game } from './engine/game';
import { makeCommand, record, start } from './engine/scenarios';
import type { Session } from './engine/scenarios';
import { Developer } from './ui/Developer';
import { actionLabels, avatars, format } from './ui/labels';
import { PlayerScreens } from './ui/PlayerScreens';
import { Settings } from './ui/Settings';
import { Table } from './ui/Table';
import type { Effects } from './ui/Table';
import './style.css';

const devEnabled = import.meta.env.DEV || import.meta.env.MODE === 'prototype';
let audio: AudioContext | undefined;
function sound(volume: number, result: boolean) {
  try {
    audio ??= new AudioContext();
    const context = audio;
    void context
      .resume()
      .then(() => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(result ? 440 : 300, context.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(
          result ? 660 : 240,
          context.currentTime + 0.12,
        );
        gain.gain.setValueAtTime(volume * 0.0009, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.17);
      })
      .catch(() => undefined);
  } catch {
    // Sound is optional on browsers without Web Audio.
  }
}

function activityView({ game, log }: Session) {
  return {
    players: game.players.map((player) => player.name),
    hand: game.hand
      ? { id: game.hand.id, ante: game.hand.entries.reduce((total, entry) => total + entry.ante, 0) }
      : null,
    recent: log
      .filter((row) => !row.error && row.command.action !== 'next')
      .slice(-4)
      .reverse(),
  };
}

function TableExtras({
  activity: game,
  react,
  reactions,
}: {
  activity: ReturnType<typeof activityView>;
  react: (value: string) => void;
  reactions: boolean;
}) {
  return (
    <aside className="table-extras">
      <details className="activity">
        <summary>Ход игры</summary>
        <div className="activity-list">
          {game.recent.map((row) => {
            const seat = row.command.seat;
            return (
              <div key={row.after} className="activity-row">
                <span className={`avatar avatar-${seat}`}>{avatars[seat]}</span>
                <div>
                  <strong>{game.players[seat]}</strong>
                  <small>Раздача {row.hand}</small>
                </div>
                <span className="activity-action">
                  {actionLabels[row.command.action]}
                  {row.command.to != null && ` · ${format(row.command.to)}`}
                </span>
              </div>
            );
          })}
          {game.hand && (
            <div className="activity-row">
              <span className="mini-icon">
                <Coins size={16} />
              </span>
              <div>
                <strong>Обязательные взносы</strong>
                <small>Раздача {game.hand.id}</small>
              </div>
              <span className="activity-action">+{format(game.hand.ante)}</span>
            </div>
          )}
        </div>
      </details>
      {reactions && (
        <div className="reactions" role="group" aria-label="Реакции">
          <div className="reaction-buttons">
            {['👏', '😮', '🤔', '🔥'].map((emoji, index) => (
              <button
                key={emoji}
                aria-label={['Аплодисменты', 'Удивление', 'Раздумье', 'Огонь'][index]}
                onClick={() => react(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function perspective(game: Game) {
  return game.hand?.turn ?? game.hand?.first ?? 0;
}

function App() {
  const [session, setSession] = useState(() =>
    start({
      ...defaultConfig(4, 50, 17),
      prefix: [8, 7, 3, 9],
    }),
  );
  const [view, setView] = useState<number | null>(() => perspective(session.game));
  const [pass, setPass] = useState<number | null>(null);
  const [panel, setPanel] = useState<'' | 'dev' | 'rules' | 'new' | 'sound'>('');
  const [testMode, setTestMode] = useState(false);
  const [screens, setScreens] = useState(false);
  const [mock, setMock] = useState<'' | 'loading' | 'error' | 'waiting'>('');
  const [reaction, setReaction] = useState('');
  const [effects, setEffects] = useState<Effects>(() => ({
    sound: false,
    volume: 45,
    motion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'normal',
    quick: false,
    reactions: true,
  }));
  const trigger = useRef<HTMLElement | null>(null);
  const { game } = session;
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const adapt = () => {
      if (preference.matches) setEffects((value) => ({ ...value, motion: 'off' }));
    };
    preference.addEventListener('change', adapt);
    return () => preference.removeEventListener('change', adapt);
  }, []);
  function show(next: typeof panel) {
    trigger.current = document.activeElement as HTMLElement | null;
    setPanel(next);
  }
  useEffect(() => {
    if (!panel) return;
    const modal = document.querySelector<HTMLElement>('[aria-modal="true"]');
    modal?.querySelector<HTMLElement>('button')?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanel('');
      if (event.key === 'Tab' && modal) {
        const items = [
          ...modal.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), textarea, select, summary',
          ),
        ].filter((item) => item.getClientRects().length);
        const first = items[0],
          last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('keydown', keyboard);
      trigger.current?.focus();
    };
  }, [panel]);
  useEffect(() => {
    if (!reaction) return;
    const timer = window.setTimeout(() => setReaction(''), 1200);
    return () => window.clearTimeout(timer);
  }, [reaction]);

  function dispatch(seat: number | null, action: Action, to?: number) {
    const command = makeCommand(session, action, to);
    const next = record(session, { ...command, seat: seat ?? command.seat });
    setSession(next);
    if (next.game === game) return;
    const turn = next.game.hand?.turn ?? null;
    setPass(!screens && next.game.phase === 'betting' && turn !== view ? turn : null);
    if (effects.sound)
      sound(effects.volume, next.game.phase === 'winner' || next.game.phase === 'result');
  }

  function begin(config: Config) {
    const next = start(config);
    setSession(next);
    setView(perspective(next.game));
    setPass(null);
    setTestMode(false);
    setMock('');
    setPanel('');
    if (effects.sound) sound(effects.volume, false);
  }

  return (
    <div className="app" data-motion={effects.motion}>
      <header className="topbar">
        <div className="shell top-inner">
          <h1 className="brand">Secret My Number</h1>
          <div className="top-actions">
            <span className="local-tag">Локальная игра</span>
            <button
              className="icon-btn"
              onClick={() => show('rules')}
              aria-label="Правила игры"
              title="Правила игры"
            >
              <CircleHelp size={20} />
            </button>
            <button
              className="icon-btn"
              onClick={() => show('sound')}
              aria-label="Настройки звука"
              title="Настройки звука"
            >
              {effects.sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
            </button>
            {devEnabled && (
              <button className="dev-button" onClick={() => show('dev')}>
                <span>Dev</span>
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="shell">
        {testMode && (
          <div className="test-banner">
            <Bug size={16} /> Тестовая партия
            <button className="text-button" onClick={() => show('dev')}>
              Developer Mode
            </button>
          </div>
        )}
        <div className="layout">
          {screens && devEnabled ? (
            <PlayerScreens
              game={game}
              effects={effects}
              dispatch={dispatch}
              restart={() => show('new')}
              reaction={reaction}
              close={() => {
                setScreens(false);
                setView(perspective(game));
              }}
            />
          ) : (
            <Table
              game={tableView(game, pass === null ? view : null)}
              view={view}
              pass={pass}
              effects={effects}
              dispatch={(action, to) => dispatch(view, action, to)}
              restart={() => show('new')}
              reaction={reaction}
              acceptPass={() => {
                setView(game.hand?.turn ?? perspective(game));
                setPass(null);
              }}
            />
          )}
          <TableExtras
            activity={activityView(session)}
            reactions={effects.reactions}
            react={(value) => {
              setReaction(value);
              if (effects.sound) sound(effects.volume, false);
            }}
          />
        </div>
      </main>
      {(panel === 'new' || panel === 'rules') && (
        <Settings
          config={game.config}
          close={() => setPanel('')}
          launch={begin}
          rules={panel === 'rules'}
        />
      )}
      {panel === 'sound' && (
        <div className="dialog-layer">
          <section
            className="dialog surface"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sound-heading"
          >
            <div className="dialog-head">
              <h2 id="sound-heading">Настройки звука</h2>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={effects.sound}
                onChange={(event) => {
                  setEffects({ ...effects, sound: event.target.checked });
                  if (event.target.checked) sound(effects.volume, false);
                }}
              />{' '}
              Звуковые эффекты
            </label>
            <label className="field">
              Громкость
              <input
                type="range"
                min={0}
                max={100}
                value={effects.volume}
                onChange={(event) => setEffects({ ...effects, volume: event.target.valueAsNumber })}
              />
            </label>
            <button className="primary full" onClick={() => setPanel('')}>
              Готово
            </button>
          </section>
        </div>
      )}
      {panel === 'dev' && devEnabled && (
        <Developer
          session={session}
          view={view}
          setView={(seat) => {
            setView(seat);
            setPass(null);
          }}
          effects={effects}
          setEffects={setEffects}
          replace={(next, reset) => {
            setSession(next);
            if (reset) setTestMode(true);
            setView(perspective(next.game));
            setPass(null);
          }}
          close={() => setPanel('')}
          openScreens={() => {
            setScreens(true);
            setPass(null);
            setPanel('');
          }}
          mock={mock}
          setMock={setMock}
        />
      )}
      {!!mock && (
        <div className="dialog-layer">
          <section
            className="dialog surface"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mock-heading"
          >
            <span className="result-label">Визуальный мок</span>
            <h2 id="mock-heading">
              {
                {
                  loading: 'Загрузка стола…',
                  waiting: 'Ожидание хода',
                  error: 'Не удалось открыть партию',
                }[mock]
              }
            </h2>
            <button className="primary full" onClick={() => setMock('')}>
              Вернуться к партии
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
