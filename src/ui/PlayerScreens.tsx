import { useState, type ReactNode } from 'react';
import { tableView } from '../engine/game';
import type { Action, Game } from '../engine/game';
import { Table } from './Table';
import type { Effects } from './Table';

export function PlayerScreens({
  game,
  effects,
  dispatch,
  restart,
  close,
  reaction,
}: {
  game: Game;
  effects: Effects;
  dispatch: (seat: number, action: Action, to?: number) => void;
  restart: () => void;
  close: () => void;
  reaction: ReactNode;
}) {
  const turn = game.hand?.turn ?? null;
  const [selected, setSelected] = useState(turn ?? 0);
  const visible = selected < game.players.length ? selected : 0;

  return (
    <section className="screen-simulation" aria-labelledby="player-screens-heading">
      <div className="screen-simulation-header">
        <div>
          <h2 id="player-screens-heading">Эмуляция экранов</h2>
          <p>Одна партия, отдельный ракурс для каждого игрока.</p>
        </div>
        <button onClick={close}>Выйти из эмуляции</button>
      </div>
      <div className="screen-selector" role="group" aria-label="Выбрать экран игрока">
        {game.players.map((player, seat) => (
          <button key={seat} aria-pressed={seat === visible} onClick={() => setSelected(seat)}>
            {player.name}
            {turn === seat && <small>Ход</small>}
          </button>
        ))}
      </div>
      <div className="screen-grid">
        {game.players.map((player, seat) => (
          <section
            className="player-screen surface"
            aria-labelledby={`player-screen-${seat}`}
            data-selected={seat === visible}
            key={seat}
          >
            <div className="player-screen-header">
              <h3 id={`player-screen-${seat}`}>
                Экран {seat + 1} · {player.name}
              </h3>
              {turn === seat && <span>Ваш ход</span>}
            </div>
            <Table
              game={tableView(game, seat)}
              view={seat}
              pass={null}
              effects={effects}
              dispatch={(action, to) => dispatch(seat, action, to)}
              advance={() => dispatch(seat, 'next')}
              restart={restart}
              reaction={reaction}
            />
          </section>
        ))}
      </div>
    </section>
  );
}
