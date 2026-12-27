import type { Action } from '../engine/game';

export const actionLabels: Record<Action, string> = {
  check: 'Чек',
  fold: 'Пас',
  bet: 'Ставка',
  call: 'Колл',
  raise: 'Рейз',
  'all-in': 'Олл-ин',
  next: 'Дальше',
};

export const avatars = ['🦊', '🐸', '🐱', '🐻'];
export const format = (number: number) => new Intl.NumberFormat('ru-RU').format(number);
