import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronUp,
  Coins,
  Flag,
  Layers3,
  RotateCw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';
import type { Action, legalActions, tableView } from '../engine/game';
import { avatars, format } from './labels';
import { ChipFlights, ChipStack } from './Chips';

export type Effects = {
  sound: boolean;
  volume: number;
  motion: 'normal' | 'slow' | 'off';
  quick: boolean;
  reactions: boolean;
};
type TableView = ReturnType<typeof tableView>;
type Seat = TableView['players'][number];

function CardFace({
  rank,
  active,
  duration,
  isometric,
}: {
  rank: number | null;
  active: boolean;
  duration: number;
  isometric: boolean;
}) {
  return (
    <motion.div
      className={`card ${rank == null ? 'card-back' : 'card-face'} ${active ? 'card-active' : ''}`}
      initial={
        duration
          ? {
              opacity: isometric ? 0.5 : 0,
              scale: isometric ? 0.94 : 0.86,
              rotateY: rank == null ? 0 : isometric ? -78 : -55,
            }
          : false
      }
      animate={{ opacity: 1, scale: 1, rotateY: 0 }}
      transition={{ duration }}
      role="img"
      aria-label={rank === null ? 'Скрытая карта' : `Карта ${rank}`}
    >
      <span className="card-corner" aria-hidden="true" />
      <strong>{rank ?? '?'}</strong>
      <span className="card-corner bottom" aria-hidden="true" />
    </motion.div>
  );
}

function SeatChips({
  amount,
  label,
  anchor,
  visible,
}: {
  amount: number;
  label: string;
  anchor: string;
  visible: boolean;
}) {
  if (!amount) return null;
  return (
    <span
      className="seat-chips"
      data-chip-anchor={anchor}
      data-visible={visible}
      role={visible ? 'img' : undefined}
      aria-label={visible ? `${label}: ${format(amount)}` : undefined}
      aria-hidden={!visible}
    >
      <ChipStack amount={amount} />
      <span className="seat-chip-label">
        {label} <b className="seat-chip-value">{format(amount)}</b>
      </span>
    </span>
  );
}

function PlayerSeat({
  player,
  own,
  acting,
  duration,
  showCards,
  showBet,
  paid,
  dealKey,
  badge,
  reaction,
}: {
  player: Seat;
  own: boolean;
  acting: boolean;
  duration: number;
  showCards: boolean;
  showBet: boolean;
  paid: boolean;
  dealKey?: string;
  badge?: ReactNode;
  reaction?: ReactNode;
}) {
  const card = (
    <CardFace
      key={String(player.rank)}
      rank={player.rank}
      duration={duration}
      active={acting}
      isometric={dealKey !== undefined}
    />
  );
  return (
    <div
      className={`seat ${own ? 'seat-own' : ''} ${acting ? 'seat-acting' : ''} ${player.folded || player.out ? 'seat-folded' : ''}`}
      data-seat={player.seat}
      data-paid={paid}
    >
      {player.playing &&
        (showCards ? (
          dealKey ? (
            <div key={dealKey} className="deal-card" data-dealing={showBet && duration > 0}>
              {card}
            </div>
          ) : (
            card
          )
        ) : (
          <div className="seat-card-space" aria-hidden="true" />
        ))}
      <div className="seat-pill">
        <span className="seat-info">
          {reaction && (
            <span className="seat-reaction" role="status">
              {reaction}
            </span>
          )}
          {badge && (
            <span className="seat-avatar" aria-hidden="true">
              {badge}
            </span>
          )}
          <strong title={player.name}>
            {player.name}
            {own && <span className="you">Вы</span>}
          </strong>
          <small data-chip-anchor={`seat-${player.seat}`}>{format(player.stack)}</small>
        </span>
      </div>
      {(player.folded || player.allIn || player.out) && (
        <span className="seat-status">{player.folded ? 'Пас' : player.allIn ? 'Олл-ин' : 'Выбыл'}</span>
      )}
      <div className="seat-commitments">
        <SeatChips amount={player.bet} label="Ставка" anchor={`bet-${player.seat}`} visible={showBet} />
        <SeatChips
          amount={player.ante}
          label="Взнос"
          anchor={`ante-${player.seat}`}
          visible={showBet}
        />
      </div>
    </div>
  );
}

function Result({
  game,
  advance,
  restart,
  duration,
}: {
  game: TableView;
  advance?: () => void;
  restart?: () => void;
  duration: number;
}) {
  const appear = {
    initial: duration ? { opacity: 0, y: 8 } : (false as const),
    animate: { opacity: 1, y: 0 },
    transition: { duration },
  };
  if (game.phase === 'level')
    return (
      <motion.div className="result-content" aria-live="polite" {...appear}>
        <div className="result-label">
          <Layers3 size={15} /> Смена уровня
        </div>
        <h3>Уровень {game.level + 1}</h3>
        <p>
          {game.remaining.length
            ? `Остаток колоды: ${game.remaining.join(', ')}.`
            : 'Колода сыграна полностью.'}{' '}
          Новый взнос — {game.ante + 1}.
        </p>
        {advance ? (
          <button className="primary" onClick={advance}>
            Начать уровень <ArrowRight size={17} />
          </button>
        ) : (
          <small className="muted">Новый уровень начнётся автоматически.</small>
        )}
      </motion.div>
    );
  const awards = game.hand?.pots.flatMap((pot) => pot.awards) ?? [];
  const winners = [...new Set(awards.map((award) => award.seat))];
  const winnerNames = winners.map((seat) => game.players[seat].name).join(' и ');
  return (
    <motion.div className="result-content" aria-live="polite" {...appear}>
      <div className="result-label">
        {game.phase === 'winner' ? <Trophy size={15} /> : <Sparkles size={15} />}{' '}
        {game.phase === 'winner' ? 'Партия завершена' : 'Вскрытие'}
      </div>
      <h3>
        {game.winner !== null
          ? `${game.players[game.winner].name} побеждает!`
          : winners.length === 1
            ? `${winnerNames} выигрывает`
            : winners.length > 1
              ? `Выиграли ${winnerNames}`
              : 'Банк распределён'}
      </h3>
      <div className="payouts">
        {game.hand?.pots.map((pot, index) => (
          <span key={index}>
            {index ? `Банк ${index + 1}` : 'Основной банк'} ·{' '}
            {pot.awards
              .map((award) => `${game.players[award.seat].name} +${format(award.amount)}`)
              .join(', ')}
          </span>
        ))}
        {game.hand?.returns.map((refund) => (
          <span key={refund.seat}>
            Возврат · {game.players[refund.seat].name} +{format(refund.amount)}
          </span>
        ))}
      </div>
      {game.phase === 'result' &&
        (advance ? (
          <button className="primary" onClick={advance}>
            Следующая раздача <ArrowRight size={17} />
          </button>
        ) : (
          <small className="muted">Следующая раздача начнётся автоматически.</small>
        ))}
      {game.phase === 'winner' && restart && (
        <button className="primary" onClick={restart}>
          Новая партия <ArrowRight size={17} />
        </button>
      )}
    </motion.div>
  );
}

function Wager({
  legal,
  rising,
  send,
  close,
}: {
  legal: ReturnType<typeof legalActions>;
  rising: boolean;
  send: (action: Action, to?: number) => void;
  close: () => void;
}) {
  const amountId = useId();
  const [amount, setAmount] = useState(legal.min);
  const valid = Number.isInteger(amount) && amount >= legal.min && amount <= legal.max;
  return (
    <div className="wager">
      <div className="wager-top">
        <label htmlFor={amountId}>Общая ставка</label>
        <input
          id={amountId}
          type="number"
          min={legal.min}
          max={legal.max}
          value={Number.isNaN(amount) ? '' : amount}
          onChange={(event) => setAmount(event.target.valueAsNumber)}
        />
      </div>
      <input
        aria-label="Размер ставки"
        type="range"
        min={legal.min}
        max={legal.max}
        value={valid ? amount : legal.min}
        onChange={(event) => setAmount(event.target.valueAsNumber)}
      />
      <div className="small-buttons">
        <button onClick={() => setAmount(legal.min)}>Мин · {format(legal.min)}</button>
        <button onClick={() => setAmount(Math.min(legal.min * 2, legal.max))}>×2</button>
        <button onClick={() => setAmount(legal.max)}>Макс · {format(legal.max)}</button>
      </div>
      <div className="wager-actions">
        <button onClick={close}>Отмена</button>
        <button
          disabled={!valid}
          className="primary"
          onClick={() => {
            if (amount < legal.max || window.confirm('Поставить весь оставшийся стек?'))
              send(rising ? 'raise' : 'bet', amount);
          }}
        >
          Подтвердить
        </button>
      </div>
    </div>
  );
}

export function Table({
  game,
  view,
  pass,
  effects,
  dispatch,
  advance,
  acceptPass,
  restart,
  reaction,
  reactionSeat,
  badges,
  extras,
  isometric = false,
}: {
  game: TableView;
  view: number | null;
  pass: number | null;
  effects: Effects;
  dispatch: (action: Action, to?: number) => void;
  advance?: () => void;
  acceptPass?: () => void;
  restart?: () => void;
  reaction: ReactNode;
  reactionSeat?: number;
  badges?: ReactNode[];
  extras?: ReactNode;
  isometric?: boolean;
}) {
  const [wager, setWager] = useState<number | null>(null);
  const players = game.players;
  const own = view === null ? null : players[view];
  const opponents = own ? players.slice(own.seat + 1).concat(players.slice(0, own.seat)) : players;
  const turn = game.hand?.turn ?? null;
  const legal = game.legal;
  const duration =
    effects.motion === 'off' || (effects.quick && game.phase !== 'betting')
      ? 0
      : effects.motion === 'slow'
        ? 0.85
        : 0.26;
  const betting = game.phase === 'betting';
  const dealKey = isometric && game.hand ? game.matchId + '/' + game.hand.id : undefined;
  const side = game.hand?.pots ?? [];
  const paidSeats = new Set(side.flatMap((bank) => bank.awards.map(({ seat }) => seat)));
  const pot = game.hand?.pot ?? 0;
  const centerAmount = betting ? pot : side.reduce((total, bank) => total + bank.amount, 0);
  const send = (action: Action, to?: number) => {
    dispatch(action, to);
    setWager(null);
  };
  return (
    <section className="surface game-panel" aria-label="Игровой стол" data-phase={game.phase}>
      <div className="table-bar">
        <div className="table-title">Раздача {game.hand?.id ?? '—'}</div>
        <div className="table-stats">
          <span>
            <Sparkles size={15} /> <span>Уровень</span> <b>{game.level}</b>
          </span>
          <span>
            <Coins size={15} /> <span>Взнос</span> <b>{game.ante}</b>
          </span>
          <span>
            <Layers3 size={15} /> <span>Колода</span>{' '}
            <b>
              {game.deckCount}/{game.deckSize}
            </b>
          </span>
        </div>
      </div>
      <div className="arena" data-handoff={pass !== null}>
        <div className="felt" aria-hidden="true" />
        {game.phase === 'level' ? (
          <div className="level-scene" aria-hidden="true">
            <div className="card card-back">
              <strong>?</strong>
            </div>
          </div>
        ) : (
          <>
            <div className={`opponents opponents-${opponents.length}`}>
              {opponents.map((player) => (
                <PlayerSeat
                  key={player.seat}
                  player={player}
                  badge={badges?.[player.seat]}
                  reaction={reactionSeat === player.seat ? reaction : undefined}
                  own={false}
                  acting={turn === player.seat}
                  duration={duration}
                  showCards={pass === null}
                  showBet={betting}
                  paid={paidSeats.has(player.seat)}
                  dealKey={dealKey}
                />
              ))}
            </div>
            <div className="bank">
              {reaction && reactionSeat === undefined && pass === null && (
                <span className="reaction-pop" role="status">
                  {reaction}
                </span>
              )}
              <span className="bank-anchor" data-chip-anchor="bank" aria-hidden="true" />
              <div className="bank-value">
                <span>{betting ? (isometric ? 'Банк' : 'Всего') : 'Разыграно'}</span>{' '}
                {isometric && duration > 0 ? (
                  <motion.b
                    className="bank-amount"
                    key={centerAmount}
                    initial={{ scale: 0.88, y: 3 }}
                    animate={{ scale: 1, y: 0 }}
                    transition={{ duration: 0.25 }}
                  >
                    {format(centerAmount)}
                  </motion.b>
                ) : (
                  <b className="bank-amount">{format(centerAmount)}</b>
                )}
              </div>
              {!betting && side.length > 1 && (
                <div className="side-summary">
                  {side.map((bank) => format(bank.amount)).join(' + ')} · {side.length} банка
                </div>
              )}
            </div>
            {own && (
              <div className="own-position">
                <PlayerSeat
                  player={own}
                  badge={badges?.[own.seat]}
                  reaction={reactionSeat === own.seat ? reaction : undefined}
                  own
                  acting={turn === own.seat}
                  duration={duration}
                  showCards={pass === null}
                  showBet={betting}
                  paid={paidSeats.has(own.seat)}
                  dealKey={dealKey}
                />
              </div>
            )}
          </>
        )}
        {pass !== null && (
          <div className="handoff">
            <div className="handoff-card">
              <span className={`avatar avatar-${pass}`}>{avatars[pass]}</span>
              <h3>Ход передан</h3>
              <p>Передайте управление игроку {game.players[pass].name}.</p>
              <button className="primary" onClick={acceptPass}>
                Продолжить ход <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}
        <ChipFlights game={game} view={view} duration={duration} isometric={isometric} />
      </div>
      <div className="table-actions">
        {game.phase === 'betting' ? (
          <div className="controls" data-your-turn={turn === view && pass === null}>
            <div className="turn-line" aria-live="polite">
              <div key={isometric ? turn : undefined}>
                <strong>
                  {pass !== null
                    ? 'Передача хода'
                    : turn === view
                      ? `Ваш ход, ${own?.name}`
                      : `Ходит ${turn === null ? '…' : game.players[turn].name}`}
                </strong>
                <small>
                  {pass !== null
                    ? 'Карты скрыты между ходами'
                    : turn === view
                      ? 'Ваша карта скрыта до вскрытия'
                      : acceptPass
                        ? 'Выбран другой ракурс'
                        : 'Ожидайте свой ход'}
                </small>
              </div>
            </div>
            {pass === null &&
              wager === game.revision &&
              legal.actions.some((action) => action === 'bet' || action === 'raise') && (
                <Wager
                  legal={legal}
                  rising={legal.actions.includes('raise')}
                  send={send}
                  close={() => setWager(null)}
                />
              )}
            {pass === null && legal.actions.length > 0 && (
              <div className="action-grid">
                <button
                  title="Отказаться от банка"
                  onClick={() => {
                    if (
                      !legal.actions.includes('check') ||
                      window.confirm('Доступен чек. Вы уверены, что хотите спасовать?')
                    )
                      send('fold');
                  }}
                >
                  <Flag size={16} />
                  Пас
                </button>
                <button
                  className="action-match"
                  onClick={() => send(legal.actions.includes('check') ? 'check' : 'call')}
                >
                  <Check size={18} />
                  {legal.call ? `Колл ${format(legal.call)}` : 'Чек'}
                </button>
                {(legal.actions.includes('bet') || legal.actions.includes('raise')) && (
                  <button
                    className="primary action-raise"
                    onClick={() => setWager(wager === game.revision ? null : game.revision)}
                  >
                    <ChevronUp size={19} />
                    {legal.actions.includes('bet') ? 'Ставка' : 'Рейз'}
                  </button>
                )}
                {legal.actions.includes('all-in') && (
                  <button
                    className="all-in"
                    onClick={() => {
                      if (window.confirm('Поставить весь оставшийся стек?')) send('all-in');
                    }}
                  >
                    <Sparkles size={16} />
                    Олл-ин
                  </button>
                )}
              </div>
            )}
            {pass === null && acceptPass && !legal.actions.length && (
              <button className="full" onClick={acceptPass}>
                К текущему игроку <ArrowDown size={16} />
              </button>
            )}
            {pass === null && legal.reason && legal.actions.length > 0 && (
              <small className="muted">{legal.reason}</small>
            )}
          </div>
        ) : (
          <Result
            key={game.phase}
            game={game}
            advance={advance}
            restart={restart}
            duration={duration}
          />
        )}
        {restart && (
          <div className="table-footer">
            <button className="text-button" onClick={restart}>
              <RotateCw size={13} /> Новая партия
            </button>
          </div>
        )}
        {extras}
      </div>
    </section>
  );
}
