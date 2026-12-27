import { z } from 'zod';
import { configSchema, defaultConfig } from './config';
import type { Config } from './config';
import { apply, commandSchema, createGame } from './game';
import type { Action, Command, Game } from './game';

export type Step = [Action, number?];
type Scenario = {
  title: string;
  note: string;
  config: Config;
  steps: Step[];
};
function scenario(
  title: string,
  note: string,
  stacks: number[],
  prefix: number[],
  steps: Step[],
  overrides: Partial<Config> = {},
): Scenario {
  return {
    title,
    note,
    steps,
    config: {
      ...defaultConfig(stacks.length, 50, 479),
      first: 0,
      stacks,
      prefix,
      ...overrides,
    },
  };
}

export const scenarios: Scenario[] = [
  ...[2, 3, 4].map((count) =>
    scenario(
      `Обычная раздача · ${count} места`,
      'Пройдите круг чеков и сравните открытые карты.',
      Array(count).fill(50),
      [4, 8, 2, 6].slice(0, count),
      Array.from({ length: count }, (): Step => ['check']),
    ),
  ),
  scenario(
    'Победа после пасов',
    'Мира открывает ставку с картой 1. Оба соперника пасуют.',
    [50, 50, 50],
    [1, 10, 9],
    [['bet', 3], ['fold'], ['fold']],
  ),
  scenario(
    'Ничья и нечётная фишка',
    'Две десятки делят банк 3. Первое место получает 2 фишки.',
    [50, 50, 50],
    [10, 10, 2],
    [['check'], ['check'], ['check']],
  ),
  scenario(
    'Ставка, минимальный рейз и колл',
    'Открытие 5, полноценный рейз до 10 и ответ двух мест.',
    [50, 50, 50],
    [3, 9, 8],
    [['bet', 5], ['raise', 10], ['call'], ['call']],
  ),
  scenario(
    'Короткий олл-ин',
    'После ставки 5 олл-ин до 7 не возвращает Мире право рейза.',
    [50, 8, 50],
    [3, 9, 8],
    [['bet', 5], ['all-in'], ['call'], ['call']],
  ),
  scenario(
    'Два коротких повышения',
    'Олл-ины до 7 и 10 вместе возвращают право рейза после ставки 5.',
    [50, 8, 11, 50],
    [3, 9, 8, 7],
    [['bet', 5], ['all-in'], ['all-in'], ['call'], ['raise', 15], ['call']],
  ),
  scenario(
    'Олл-ин за весь стол',
    'Одинаковые стеки идут в олл-ин. После вскрытия остаётся победитель партии.',
    [5, 5, 5],
    [6, 8, 4],
    [['all-in'], ['call'], ['call']],
  ),
  scenario(
    'Стек меньше взноса',
    'Два места в олл-ине сразу. Третье не может открывать ставку.',
    [1, 2, 25],
    [9, 8, 5],
    [],
    { level: 3, ante: 3 },
  ),
  scenario(
    'Последний ответ на олл-ин',
    'У Сони остаются фишки, но повысить ставку некому.',
    [5, 5, 30],
    [9, 8, 7],
    [['all-in'], ['call'], ['call']],
  ),
  scenario(
    'Банки 15 и 20',
    'Вклады 5 / 15 / 15. Мира выигрывает основной банк, Лёва — побочный.',
    [5, 15, 20],
    [10, 7, 3],
    [['all-in'], ['all-in'], ['call']],
  ),
  scenario(
    'Два побочных банка и возврат',
    'Вклады 20 / 5 / 10 / 15. Три банка и возврат 5 фишек Мире.',
    [20, 5, 10, 15],
    [4, 10, 8, 6],
    [['all-in'], ['call'], ['call'], ['call']],
    { ante: 1 },
  ),
  scenario(
    'Вклад спасовавшего и возврат',
    'Соня пасует после колла. Неуравнённая часть ставки возвращается Мире.',
    [30, 12, 30, 30],
    [9, 6, 10, 3],
    [['bet', 4], ['call'], ['call'], ['raise', 9], ['raise', 14], ['call'], ['fold'], ['fold']],
  ),
  scenario(
    'Колода заканчивается ровно',
    'Одна последняя полная раздача. После неё подтвердите смену уровня.',
    [50, 50],
    [1, 4],
    [['check'], ['check'], ['next'], ['next']],
    { ranks: 4, copies: 1, discard: [2, 3] },
  ),
  scenario(
    'Одна лишняя карта втроём',
    'После раздачи останется одна карта. Она раскроется на экране смены уровня.',
    [50, 50, 50],
    [1, 2, 3],
    [['check'], ['check'], ['check'], ['next'], ['next']],
    { ranks: 4, copies: 1 },
  ),
  scenario(
    'Выбывание перед новой раздачей',
    'Соня выбывает. Двум оставшимся хватает двух карт без смены уровня.',
    [12, 12, 1],
    [1, 5, 2, 3, 4],
    [['check'], ['check'], ['next']],
    { ranks: 5, copies: 1 },
  ),
  scenario(
    'Ротация и победитель партии',
    'Первый ход меняется после раздачи. Проведите оставшиеся олл-ины.',
    [3, 3],
    [4, 5, 1, 8],
    [['check'], ['check'], ['next'], ['all-in'], ['call']],
  ),
  scenario(
    'Длинные имена и большие стеки',
    'Четыре места, крупный банк, пустая история и длинные подписи.',
    [999999, 999999, 999999, 999999],
    [4, 8, 2, 6],
    [],
    {
      names: [
        'Мира Александра Цветкова',
        'Лёва Константинович',
        'Соня Валентиновна',
        'Ника Анастасия Петрова',
      ],
      ante: 150_000,
    },
  ),
];

export type LogRow = {
  command: Command;
  before: number;
  after: number;
  hand: number;
  error?: string;
  events: string[];
};
export type Session = { game: Game; log: LogRow[]; steps: Step[]; step: number; replay?: Command[] };

export function start(config: Config, steps: Step[] = []): Session {
  return { game: createGame(config), log: [], steps, step: 0 };
}

export function record(session: Session, command: Command): Session {
  const result = apply(session.game, command);
  return {
    ...session,
    game: result.game,
    log: [
      ...session.log,
      {
        command,
        before: session.game.revision,
        after: result.game.revision,
        hand: session.game.hand?.id ?? 0,
        error: result.error,
        events: result.events,
      },
    ],
  };
}

export function makeCommand(session: Session, action: Action, to?: number): Command {
  return {
    id: `action-${session.log.length + 1}`,
    revision: session.game.revision,
    seat: session.game.hand?.turn ?? 0,
    action,
    to,
  };
}

export function runStep(session: Session): Session {
  const step = session.steps[session.step];
  if (!step) return session;
  const next = record(session, makeCommand(session, ...step));
  return { ...next, step: session.step + 1 };
}

const replaySchema = z.object({
  version: z.literal(1),
  config: configSchema,
  commands: z.array(commandSchema).max(10_000),
});

export function readReplay(json: string): Session {
  if (json.length > 2_000_000) throw new Error('Файл replay превышает допустимый размер.');
  const raw: unknown = JSON.parse(json);
  const result = replaySchema.safeParse(raw);
  if (!result.success) throw new Error('Нужен корректный replay Secret My Number версии 1.');
  const { config, commands } = result.data;
  return { ...start(config), replay: commands };
}

export function replayJson(config: Config, commands: Command[]) {
  return JSON.stringify({ version: 1, config, commands }, null, 2);
}
