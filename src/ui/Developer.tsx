import { useState } from 'react';
import { ArrowRight, Bug, Clipboard, Download, Play, RotateCcw, X } from 'lucide-react';
import type { Config } from '../engine/config';
import { defaultConfig } from '../engine/config';
import { invariants, legalActions, project, splitPots } from '../engine/game';
import {
  makeCommand,
  readReplay,
  record,
  replayJson,
  runStep,
  scenarios,
  start,
} from '../engine/scenarios';
import type { Session } from '../engine/scenarios';
import type { Effects } from './Table';
import { actionLabels, avatars } from './labels';

type Tab = 'scenarios' | 'players' | 'deck' | 'events' | 'interface';
const tabs: [Tab, string][] = [
  ['scenarios', 'Сценарии'],
  ['players', 'Игроки'],
  ['deck', 'Колода и правила'],
  ['events', 'Состояние и события'],
  ['interface', 'Интерфейс'],
];
const proposal = [
  'Ручная игра за 2–4 места с экраном передачи хода.',
  'Неиспользованный остаток колоды открывается, затем взнос растёт на 1.',
  'Первый ход выбирается по seed, далее места меняются по кругу.',
  'Минимальное открытие равно взносу, минимальный рейз — последнему полному повышению.',
  'Короткие олл-ины могут суммарно восстановить право повышения.',
  'Пас при доступном чеке подтверждается. Нечётные фишки идут по кругу от первого хода.',
  'Выбывшие места могут смотреть вскрытие и публичные данные.',
  'Паузы между раздачами и уровнями завершаются вручную. Интерфейс на русском.',
];

function ranks(text: string) {
  return text.trim()
    ? text
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    : [];
}

function Setup({
  config,
  commit,
  advanced,
}: {
  config: Config;
  commit: (config: Config) => void;
  advanced: boolean;
}) {
  const [draft, setDraft] = useState(config);
  const [prefix, setPrefix] = useState(config.prefix.join(', '));
  const [discard, setDiscard] = useState(config.discard.join(', '));
  const numberFields = [
    ['level', 'Уровень'],
    ['ante', 'Взнос'],
    ['ranks', 'Максимальный ранг'],
    ['copies', 'Копий каждого числа'],
    ['seed', 'Seed'],
  ] as const;
  const changeSeats = (count: number) => {
    const defaults = defaultConfig(count);
    setDraft({
      ...draft,
      names: defaults.names.map((name, seat) => draft.names[seat] ?? name),
      stacks: defaults.stacks.map((stack, seat) => draft.stacks[seat] ?? stack),
      first: undefined,
    });
  };
  return (
    <form
      className="dev-form"
      onSubmit={(event) => {
        event.preventDefault();
        commit({ ...draft, prefix: ranks(prefix), discard: ranks(discard) });
      }}
    >
      <label className="field">
        Мест
        <select
          value={draft.names.length}
          onChange={(event) => changeSeats(Number(event.target.value))}
        >
          {[2, 3, 4].map((count) => (
            <option key={count}>{count}</option>
          ))}
        </select>
      </label>
      {draft.names.map((name, seat) => (
        <div className="dev-fields" key={seat}>
          <label className="field">
            Имя места {seat + 1}
            <input
              required
              maxLength={36}
              value={name}
              onChange={(event) => {
                const names = draft.names.slice();
                names[seat] = event.target.value;
                setDraft({ ...draft, names });
              }}
            />
          </label>
          <label className="field">
            Стек
            <input
              required
              type="number"
              min={1}
              max={999999}
              value={draft.stacks[seat] || ''}
              onChange={(event) => {
                const stacks = draft.stacks.slice();
                stacks[seat] = event.target.valueAsNumber;
                setDraft({ ...draft, stacks });
              }}
            />
          </label>
        </div>
      ))}
      <label className="field">
        Первый ход
        <select
          value={draft.first ?? ''}
          onChange={(event) =>
            setDraft({
              ...draft,
              first: event.target.value === '' ? undefined : Number(event.target.value),
            })
          }
        >
          <option value="">По seed</option>
          {draft.names.map((name, seat) => (
            <option key={seat} value={seat}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <details open={advanced}>
        <summary>Уровень и колода</summary>
        <div className="dev-fields">
          {numberFields.map(([key, label]) => (
            <label className="field" key={key}>
              {label}
              <input
                required
                type="number"
                min={key === 'seed' ? 0 : 1}
                value={Number.isNaN(draft[key]) ? '' : draft[key]}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
        <label className="field">
          Порядок карт или карты мест по порядку
          <textarea
            value={prefix}
            onChange={(event) => setPrefix(event.target.value)}
            placeholder="10, 5, 2"
          />
        </label>
        <label className="field">
          Публичный сброс до первой раздачи
          <textarea
            value={discard}
            onChange={(event) => setDiscard(event.target.value)}
            placeholder="1, 2, 3"
          />
        </label>
        <small className="muted">
          Укажите числа через запятую. Первые карты получают места 1, 2, 3, 4. Остаток перемешивается по
          seed.
        </small>
      </details>
      <button className="primary full">Начать тестовую партию</button>
    </form>
  );
}

function saveJson(filename: string, value: string) {
  const url = URL.createObjectURL(new Blob([value], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type Mock = '' | 'loading' | 'error' | 'waiting';

export function Developer({
  session,
  view,
  setView,
  effects,
  setEffects,
  replace,
  close,
  openScreens,
  mock,
  setMock,
}: {
  session: Session;
  view: number | null;
  setView: (seat: number | null) => void;
  effects: Effects;
  setEffects: (value: Effects) => void;
  replace: (value: Session, reset?: boolean) => void;
  close: () => void;
  openScreens: () => void;
  mock: Mock;
  setMock: (value: Mock) => void;
}) {
  const [tab, setTab] = useState<Tab>('scenarios');
  const [hidden, setHidden] = useState(false);
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const [json, setJson] = useState('');
  const [raiseTo, setRaiseTo] = useState<number | null>(null);
  const { game, replay, step, steps, log } = session;
  const legal = legalActions(game, view ?? -1);
  const pending = replay ? replay.length - log.length : steps.length - step;
  const safeLog = log.map((row) => ({
    hand: row.hand,
    seat: row.command.seat,
    action: row.command.action,
    amount: row.command.to,
    before: row.before,
    after: row.after,
    accepted: !row.error,
    reason: row.error,
    events: row.events,
  }));
  const selected = safeLog.filter((row) =>
    JSON.stringify(row).toLowerCase().includes(filter.toLowerCase()),
  );
  function load(create: () => Session) {
    try {
      const next = create();
      if (!window.confirm('Заменить текущую партию?')) return;
      setMessage('');
      setHidden(false);
      replace(next, true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось создать сценарий.');
    }
  }
  function execute(all: boolean) {
    let next = session;
    const count = all ? pending : 1;
    for (let index = 0; index < count; index++) {
      const command = replay?.[next.log.length];
      next = command ? record(next, command) : runStep(next);
      if (!replay && next.log.at(-1)?.error) break;
    }
    replace(next);
    setMessage(next.log.at(-1)?.error ?? '');
  }
  async function copyLog() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(selected, null, 2));
      setMessage('Фрагмент журнала скопирован.');
    } catch {
      setJson(JSON.stringify(selected, null, 2));
      setMessage('Фрагмент журнала доступен в текстовом поле.');
    }
  }

  return (
    <div className="dialog-layer drawer-layer">
      <section className="drawer surface" role="dialog" aria-modal="true" aria-labelledby="dev-title">
        <div className="dialog-head">
          <h2 id="dev-title">
            <Bug size={21} /> Developer Mode
          </h2>
          <button className="icon-btn" onClick={close} aria-label="Закрыть Dev">
            <X size={20} />
          </button>
        </div>
        <div className="dev-tabs" role="group" aria-label="Разделы Developer Mode">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                setTab(key);
                setMessage('');
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="dev-body">
          {message && (
            <div className="dev-message" role="status">
              {message}
            </div>
          )}
          {tab === 'scenarios' && (
            <>
              <div className="dev-toolbar">
                <button disabled={pending <= 0} onClick={() => execute(false)}>
                  <ArrowRight size={16} /> Шаг сценария
                </button>
                <button disabled={pending <= 0} onClick={() => execute(true)}>
                  <Play size={16} /> Выполнить остаток
                </button>
                <button onClick={() => load(() => ({ ...start(game.config, steps), replay }))}>
                  <RotateCcw size={16} /> Сначала
                </button>
                <button
                  disabled={game.phase !== 'result' && game.phase !== 'level'}
                  onClick={() => replace(record(session, makeCommand(session, 'next')))}
                >
                  Следующая фаза
                </button>
              </div>
              {pending > 0 && (
                <p className="muted">
                  Осталось шагов: {pending}. Можно закрыть панель и сыграть вручную.
                </p>
              )}
              <div className="scenario-list">
                {scenarios.map((item) => (
                  <button key={item.title} onClick={() => load(() => start(item.config, item.steps))}>
                    <strong>{item.title}</strong>
                    <small>{item.note}</small>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </div>
              <details>
                <summary>Предлагаемые правила для согласования</summary>
                <ul className="rules">
                  {proposal.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </details>
            </>
          )}
          {(tab === 'players' || tab === 'deck') && (
            <>
              {tab === 'players' && (
                <>
                  <h3>Эмуляция экранов</h3>
                  <button className="primary full" onClick={openScreens}>
                    Открыть экраны игроков
                  </button>
                  <p className="muted">
                    Сыграйте за несколько мест и сравните, что видит каждый участник.
                  </p>
                  <h3>Перспектива игрока</h3>
                  <div className="small-buttons">
                    {game.players.map((player, seat) => (
                      <button key={seat} aria-pressed={view === seat} onClick={() => setView(seat)}>
                        {avatars[seat]} {player.name}
                      </button>
                    ))}
                    <button aria-pressed={view === null} onClick={() => setView(null)}>
                      Наблюдатель
                    </button>
                  </div>
                  <div className="dev-toolbar">
                    {legal.actions.map((action) => (
                      <button
                        key={action}
                        onClick={() => {
                          if (action === 'all-in' && !window.confirm('Поставить весь оставшийся стек?'))
                            return;
                          const to =
                            action === 'raise' || action === 'bet' ? (raiseTo ?? legal.min) : undefined;
                          const next = record(session, makeCommand(session, action, to));
                          setMessage(next.log.at(-1)?.error ?? '');
                          setRaiseTo(null);
                          replace(next);
                        }}
                      >
                        {actionLabels[action]}
                        {action === 'call' ? ` · ${legal.call}` : ''}
                      </button>
                    ))}
                  </div>
                  {legal.actions.some((action) => action === 'bet' || action === 'raise') && (
                    <label className="field">
                      Общая ставка ({legal.min}–{legal.max})
                      <input
                        type="number"
                        min={legal.min}
                        max={legal.max}
                        value={raiseTo ?? legal.min}
                        onChange={(event) => setRaiseTo(Number(event.target.value))}
                      />
                    </label>
                  )}
                  {legal.reason && <small className="muted">{legal.reason}</small>}
                  <pre>{JSON.stringify(project(game, view), null, 2)}</pre>
                </>
              )}
              <h3>Настроить новую партию</h3>
              <Setup
                key={`${game.id}-${tab}`}
                config={game.config}
                advanced={tab === 'deck'}
                commit={(config) => load(() => start(config))}
              />
            </>
          )}
          {tab === 'events' && (
            <>
              <div className="dev-tags">
                <span>{game.id}</span>
                <span>Hand #{game.hand?.id ?? '—'}</span>
                <span>Rev {game.revision}</span>
                <span>{game.phase}</span>
                <span>Уровень {game.level}</span>
                <span>Взнос {game.ante}</span>
                <span>Ход {game.hand?.turn == null ? '—' : game.hand.turn + 1}</span>
              </div>
              <h3>Инварианты</h3>
              <ul className="invariants">
                {Object.entries(invariants(game)).map(([name, ok]) => (
                  <li key={name} className={ok ? 'pass' : 'fail'}>
                    {ok ? '✓' : '✕'} {name}
                  </li>
                ))}
              </ul>
              <h3>Действия и банки</h3>
              <pre>
                {JSON.stringify(
                  {
                    legal: legalActions(game, view ?? -1),
                    stacks: game.players.map((player) => player.stack),
                    contributions: game.hand?.entries.map(({ seat, ante, bet, folded }) => ({
                      seat,
                      ante,
                      bet,
                      folded,
                    })),
                    pots:
                      game.phase === 'betting' ? splitPots(game.hand?.entries ?? []) : game.hand?.pots,
                    cards: {
                      deck: game.deck.length,
                      discard: game.discard.length,
                      active: game.phase === 'betting' ? game.hand?.entries.length : 0,
                    },
                  },
                  null,
                  2,
                )}
              </pre>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={hidden}
                  onChange={(event) => setHidden(event.target.checked)}
                />{' '}
                Показать скрытое в инспекторе наблюдателя
              </label>
              {hidden && (
                <pre>
                  {JSON.stringify(
                    { deck: game.deck, hand: game.hand, discard: game.discard, history: game.history },
                    null,
                    2,
                  )}
                </pre>
              )}
              <h3>Некорректные команды</h3>
              <div className="dev-toolbar">
                <button
                  onClick={() =>
                    replace(
                      record(session, {
                        ...makeCommand(session, 'check'),
                        seat: ((game.hand?.turn ?? 0) + 1) % game.players.length,
                      }),
                    )
                  }
                >
                  Чужой ход
                </button>
                <button
                  onClick={() => replace(record(session, { ...makeCommand(session, 'bet'), to: -1 }))}
                >
                  Неверная сумма
                </button>
                <button
                  onClick={() =>
                    replace(
                      record(session, {
                        ...makeCommand(session, 'check'),
                        revision: game.revision + 1,
                      }),
                    )
                  }
                >
                  Устаревшая ревизия
                </button>
                <button
                  disabled={!log.some((row) => !row.error)}
                  onClick={() => {
                    const last = log.findLast((row) => !row.error);
                    if (last) replace(record(session, last.command));
                  }}
                >
                  Повтор actionId
                </button>
              </div>
              <h3>Журнал команд</h3>
              <label className="field">
                Фильтр по раздаче, месту или событию
                <input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="check, hand, seat…"
                />
              </label>
              <div className="dev-log">
                {selected.length ? (
                  selected.map((row, index) => (
                    <div key={index}>
                      <strong>
                        #{row.hand} · Место {row.seat + 1} · {actionLabels[row.action]}{' '}
                        {row.amount ?? ''}
                      </strong>
                      <small>
                        {row.before} → {row.after} · {row.accepted ? row.events.join(', ') : row.reason}
                      </small>
                    </div>
                  ))
                ) : (
                  <p className="muted">В журнале пока нет подходящих команд.</p>
                )}
              </div>
              <div className="dev-toolbar">
                <button onClick={() => void copyLog()}>
                  <Clipboard size={16} /> Копировать фрагмент
                </button>
                <button
                  onClick={() => saveJson('smn-diagnostics.json', JSON.stringify(safeLog, null, 2))}
                >
                  <Download size={16} /> Диагностика
                </button>
              </div>
              <h3>Replay</h3>
              <p className="muted">Отладочный файл содержит seed и скрытые карты заданного сценария.</p>
              <button
                onClick={() =>
                  saveJson(
                    'smn-private-replay.json',
                    replayJson(game.config, replay ?? log.map((row) => row.command)),
                  )
                }
              >
                <Download size={16} /> Экспорт отладочного replay
              </button>
              <label className="field">
                Вставить replay JSON
                <textarea value={json} onChange={(event) => setJson(event.target.value)} rows={4} />
              </label>
              <div className="dev-toolbar">
                <button onClick={() => load(() => readReplay(json))}>Импортировать JSON</button>
                <label className="file-btn">
                  Открыть файл
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        try {
                          const data = await file.text();
                          load(() => readReplay(data));
                        } catch {
                          setMessage('Не удалось прочитать файл.');
                        }
                      }
                      event.target.value = '';
                    }}
                  />
                </label>
              </div>
              {replay && (
                <div className="dev-toolbar">
                  <button disabled={pending <= 0} onClick={() => execute(false)}>
                    Шаг replay
                  </button>
                  <button disabled={pending <= 0} onClick={() => execute(true)}>
                    Весь replay
                  </button>
                  <button onClick={() => load(() => ({ ...start(game.config), replay }))}>
                    Перезапустить replay
                  </button>
                </div>
              )}
            </>
          )}
          {tab === 'interface' && (
            <>
              <h3>Эффекты</h3>
              <label className="field">
                Скорость анимаций
                <select
                  value={effects.motion}
                  onChange={(event) =>
                    setEffects({ ...effects, motion: event.target.value as Effects['motion'] })
                  }
                >
                  <option value="normal">Обычная</option>
                  <option value="slow">Замедленная</option>
                  <option value="off">Без движения (reduced motion)</option>
                </select>
              </label>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={effects.quick}
                  onChange={(event) => setEffects({ ...effects, quick: event.target.checked })}
                />{' '}
                Быстрое вскрытие
              </label>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={effects.sound}
                  onChange={(event) => setEffects({ ...effects, sound: event.target.checked })}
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
              <label className="switch">
                <input
                  type="checkbox"
                  checked={effects.reactions}
                  onChange={(event) => setEffects({ ...effects, reactions: event.target.checked })}
                />{' '}
                Реакции
              </label>
              <h3>Визуальные моки</h3>
              <label className="field">
                Состояние окна
                <select
                  value={mock}
                  onChange={(event) => {
                    setMock(event.target.value as Mock);
                    close();
                  }}
                >
                  <option value="">Игровое состояние</option>
                  <option value="loading">Загрузка</option>
                  <option value="error">Ошибка</option>
                  <option value="waiting">Ожидание</option>
                </select>
              </label>
              <p className="muted">
                Для настоящего вскрытия, уровня и победы используйте сценарии. Сетевой режим относится к
                MVP.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
