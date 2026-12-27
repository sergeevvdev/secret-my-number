import { describe, expect, it } from 'vitest';
import { defaultConfig, freshSeed } from '../src/engine/config';
import { apply, createGame, invariants, legalActions, project } from '../src/engine/game';
import {
  makeCommand,
  readReplay,
  record,
  replayJson,
  runStep,
  scenarios,
  start,
} from '../src/engine/scenarios';

describe('Раздача', () => {
  it.each([2, 3, 4])('сохраняет чипы, уникальность и видимость для %s мест', (seats) => {
    const game = createGame(defaultConfig(seats));
    expect(game.players.map((player) => player.stack)).toEqual(Array(seats).fill(49));
    expect(game.deck).toHaveLength(40 - seats);
    for (let seat = 0; seat < seats; seat++) {
      const row = project(game, seat);
      expect(row[seat].rank).toBeNull();
      expect(row.filter((player) => player.rank !== null)).toHaveLength(seats - 1);
    }
    expect(project(game, null).every((player) => player.rank === null)).toBe(true);
    expect(Object.values(invariants(game))).not.toContain(false);
  });

  for (const fixture of scenarios) {
    it(fixture.title, () => {
      let session = start(fixture.config, fixture.steps);
      expect(Object.values(invariants(session.game))).not.toContain(false);
      for (let index = 0; index < fixture.steps.length; index++) {
        session = runStep(session);
        expect(session.log.at(-1)?.error).toBeUndefined();
        expect(Object.values(invariants(session.game))).not.toContain(false);
      }
    });
  }

  it('распределяет банки 15/20 независимо и исключает выбывших после выплаты', () => {
    const fixture = scenarios.find((row) => row.title === 'Банки 15 и 20')!;
    const session = fixture.steps.reduce(runStep, start(fixture.config, fixture.steps));
    expect(session.game.hand?.pots).toEqual([
      { amount: 15, eligible: [0, 1, 2], awards: [{ seat: 0, amount: 15 }] },
      { amount: 20, eligible: [1, 2], awards: [{ seat: 1, amount: 20 }] },
    ]);
    expect(session.game.players.map((player) => player.stack)).toEqual([15, 20, 5]);
  });

  it('возвращает лишний верхний вклад, удерживая фишки пасующих', () => {
    const fixture = scenarios.find((row) => row.title.startsWith('Вклад спасовавшего'))!;
    const session = fixture.steps.reduce(runStep, start(fixture.config, fixture.steps));
    expect(session.game.hand?.returns).toEqual([{ seat: 0, amount: 3 }]);
    expect(session.game.hand?.pots.map((pot) => pot.eligible)).toEqual([
      [0, 1],
      [0, 1],
      [0, 1],
    ]);
    expect(session.game.discard.map((card) => card.rank)).toContain(10);
  });

  it('выдаёт нечётную фишку от первого хода', () => {
    const fixture = scenarios.find((row) => row.title.startsWith('Ничья'))!;
    const session = fixture.steps.reduce(runStep, start(fixture.config, fixture.steps));
    expect(session.game.hand?.pots[0].awards).toEqual([
      { seat: 0, amount: 2 },
      { seat: 1, amount: 1 },
    ]);
  });

  it.each([false, true])(
    'возвращает право рейза только после достаточного суммарного повышения (%s)',
    (cumulative) => {
      const fixture = scenarios.find(
        (row) => row.title === (cumulative ? 'Два коротких повышения' : 'Короткий олл-ин'),
      )!;
      let session = start(fixture.config, fixture.steps);
      for (let index = 0; index < (cumulative ? 4 : 3); index++) session = runStep(session);
      expect(legalActions(session.game, 0).actions.includes('raise')).toBe(cumulative);
    },
  );

  it('отклоняет чужую, неверную, устаревшую и повторную команду без мутации', () => {
    const session = start({ ...defaultConfig(3), first: 0 });
    const check = makeCommand(session, 'check');
    const invalid = [
      { ...check, seat: 2 },
      { ...check, action: 'bet' as const, to: -1 },
      { ...check, revision: 1 },
    ];
    for (const command of invalid) {
      expect(apply(session.game, command).game).toBe(session.game);
      expect(apply(session.game, command).error).toBeTruthy();
    }
    const next = apply(session.game, check).game;
    expect(apply(next, { ...check, revision: next.revision }).game).toBe(next);
  });

  it('оставляет остаток колоды на экране уровня и увеличивает взнос ровно один раз', () => {
    const fixture = scenarios.find((row) => row.title.startsWith('Одна лишняя'))!;
    let session = start(fixture.config, fixture.steps);
    for (let index = 0; index < 4; index++) session = runStep(session);
    expect(session.game.phase).toBe('level');
    expect(session.game.remaining.map((card) => card.rank)).toEqual([4]);
    session = runStep(session);
    expect(session.game.ante).toBe(2);
    expect(session.game.discard).toHaveLength(0);
    expect(session.game.hand?.first).toBe(1);
  });

  it('перемешивает полностью исчерпанную стартовую колоду при подтверждении уровня', () => {
    const session = start({
      ...defaultConfig(2, 15, 70),
      ranks: 2,
      copies: 1,
      discard: [1, 2],
    });
    expect(session.game.phase).toBe('level');
    const next = record(session, makeCommand(session, 'next')).game;
    expect(next.phase).toBe('betting');
    expect(next.ante).toBe(2);
    expect(next.hand?.entries).toHaveLength(2);
  });

  it('валидирует JSON и воспроизводит команды и отказ с прежним результатом', () => {
    let session = start({ ...defaultConfig(2, 8, 39), first: 0 });
    const command = makeCommand(session, 'all-in');
    session = record(session, command);
    session = record(session, command);
    session = record(session, makeCommand(session, 'call'));
    const imported = readReplay(
      replayJson(
        session.game.config,
        session.log.map((row) => row.command),
      ),
    );
    const replayed = imported.replay!.reduce(record, imported);
    expect(replayed.game).toEqual(session.game);
    expect(replayed.log).toEqual(session.log);
    expect(() => readReplay('{"version":2}')).toThrow('версии 1');
    expect(() => createGame({ ...session.game.config, prefix: [4, 4, 4, 4, 4] })).toThrow(
      'недостаточно',
    );
  });

  it('сохраняет инварианты в 100 детерминированных партиях с разными действиями', () => {
    for (let seed = 0; seed < 100; seed++) {
      let rng = seed + 100;
      let game = createGame(defaultConfig(2 + (seed % 3), 14, seed));
      for (let turn = 0; turn < 750 && game.phase !== 'winner'; turn++) {
        const seat = game.hand?.turn ?? 0;
        const legal = legalActions(game, seat);
        rng = freshSeed(rng);
        const action = game.phase === 'betting' ? legal.actions[rng % legal.actions.length] : 'next';
        const result = apply(game, {
          id: String(turn),
          revision: game.revision,
          seat,
          action,
          to: action === 'raise' || action === 'bet' ? legal.min : undefined,
        });
        expect(result.error).toBeUndefined();
        game = result.game;
        expect(Object.values(invariants(game))).not.toContain(false);
      }
      expect(game.phase).toBe('winner');
      expect(game.players[game.winner!].stack).toBe(game.players.length * 14);
    }
  });
});
