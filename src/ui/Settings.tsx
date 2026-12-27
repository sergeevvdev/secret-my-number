import { useState } from 'react';
import { X } from 'lucide-react';
import type { Config } from '../engine/config';
import { chipLimit, defaultConfig, randomSeed } from '../engine/config';

export function Settings({
  config,
  close,
  launch,
  rules,
}: {
  config: Config;
  close: () => void;
  launch: (config: Config) => void;
  rules: boolean;
}) {
  const [seats, setSeats] = useState(config.names.length);
  const [stack, setStack] = useState(config.stacks[0]);
  return (
    <div className="dialog-layer">
      <section
        className="dialog surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-heading"
      >
        <div className="dialog-head">
          <h2 id="modal-heading">{rules ? 'Как играть' : 'Новая партия'}</h2>
          <button className="icon-btn" type="button" onClick={close} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {rules ? (
          <>
            <ol className="rules">
              <li>Вы видите числа соперников, но свою карту узнаёте только при вскрытии.</li>
              <li>
                В начале раздачи каждый вносит обязательный взнос. Чек передаёт ход, колл уравнивает
                ставку, пас выводит из борьбы за банк.
              </li>
              <li>
                Самая высокая карта среди оставшихся выигрывает. При равных картах банк делится. После
                всех пасов оставшийся игрок забирает банк с любой картой.
              </li>
              <li>
                Когда колоды не хватает ещё на одну раздачу, взнос увеличивается. Побеждает тот, кто
                забрал все фишки.
              </li>
            </ol>
            <button className="primary full" type="button" onClick={close}>
              К столу
            </button>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              launch(defaultConfig(seats, stack, randomSeed()));
            }}
          >
            <p className="muted">Управляйте всеми местами по очереди в одном браузере.</p>
            <fieldset>
              <legend>Количество игроков</legend>
              <div className="segmented">
                {[2, 3, 4].map((count) => (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={count === seats}
                    onClick={() => setSeats(count)}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="field">
              Начальный стек
              <input
                type="number"
                required
                min={1}
                max={chipLimit}
                value={stack || ''}
                onChange={(event) => setStack(event.target.valueAsNumber)}
              />
            </label>
            <div className="small-buttons">
              {[10, 25, 50, 100].map((value) => (
                <button type="button" key={value} onClick={() => setStack(value)}>
                  {value}
                </button>
              ))}
            </div>
            <button className="primary full" type="submit">
              Начать партию
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
