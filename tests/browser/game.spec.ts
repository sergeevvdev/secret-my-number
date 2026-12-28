import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { scenarios } from '../../src/engine/scenarios';

async function openDev(page: Page) {
  await page.getByRole('button', { name: 'Dev', exact: true }).click();
}

async function closeDev(page: Page) {
  await page.getByRole('button', { name: 'Закрыть Dev' }).click();
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/practice');
});

for (const seats of [2, 3, 4]) {
  test(`ручная раздача за ${seats} места`, async ({ page }) => {
    await page.getByRole('button', { name: 'Новая партия', exact: true }).first().click();
    await page.getByRole('button', { name: String(seats), exact: true }).click();
    await page.getByRole('button', { name: 'Начать партию' }).click();
    await expect(page.getByLabel('Скрытая карта')).toHaveCount(1);
    await expect(page.locator('.card-face')).toHaveCount(seats - 1);
    await expect(page.getByRole('img', { name: 'Взнос: 1', exact: true })).toHaveCount(seats);
    await expect(page.locator('.bank-value')).toHaveText(`Всего ${seats}`);
    await expect(page.locator('.bank .chip-disc')).toHaveCount(0);
    for (let index = 0; index < seats; index++) {
      await page.getByRole('button', { name: 'Чек', exact: true }).click();
      if (index < seats - 1) {
        await expect(page.locator('.card')).toHaveCount(0);
        await page.getByRole('button', { name: 'Продолжить ход' }).click();
        await expect(page.getByLabel('Скрытая карта')).toHaveCount(1);
        await expect(page.locator('.card-face')).toHaveCount(seats - 1);
      }
    }
    await expect(page.getByText('Вскрытие', { exact: true })).toBeVisible();
    await expect(page.locator('.card-face')).toHaveCount(seats);
    await expect(page.getByRole('button', { name: 'Следующая раздача' })).toBeVisible();
  });
}

test('Dev загружает все сценарии и проходит штатные переходы', async ({ page }) => {
  await openDev(page);
  for (const fixture of scenarios) {
    await page.getByRole('button', { name: fixture.title, exact: false }).click();
    if (fixture.steps.length) {
      await page.getByRole('button', { name: 'Выполнить остаток' }).click();
      await expect(page.locator('.dev-message')).toHaveCount(0);
    }
    if (fixture.title === 'Банки 15 и 20' || fixture.title === 'Олл-ин за весь стол') {
      await closeDev(page);
      if (fixture.title === 'Банки 15 и 20') {
        await expect(page.getByText('Основной банк · Мира +15')).toBeVisible();
        await expect(page.getByText('Банк 2 · Лёва +20')).toBeVisible();
      } else {
        await expect(page.getByRole('heading', { name: 'Лёва побеждает!' })).toBeVisible();
      }
      await openDev(page);
    }
  }
  await page.getByRole('button', { name: 'Одна лишняя карта втроём' }).click();
  for (let step = 0; step < 4; step++) await page.getByRole('button', { name: 'Шаг сценария' }).click();
  await closeDev(page);
  await expect(page.getByRole('heading', { name: 'Уровень 2' })).toBeVisible();
  await expect(page.getByText('Остаток колоды: 4. Новый взнос — 2.')).toBeVisible();
  await expect(page.getByRole('img', { name: /^Карта / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Начать уровень' }).click();
  await expect(page.locator('.table-stats')).toContainText('Уровень 2');
});

test('после вскрытия значения доступны только до перехода к следующей раздаче', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: 'Ничья и нечётная фишка' }).click();
  await page.getByRole('button', { name: 'Выполнить остаток' }).click();
  await closeDev(page);

  await expect(page.getByRole('img', { name: 'Карта 10', exact: true })).toHaveCount(2);
  await expect(page.getByText('Вскрытие', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Следующая раздача' }).click();
  await expect(page.getByRole('img', { name: /^Карта / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Продолжить ход' }).click();
  await expect(page.getByRole('img', { name: 'Скрытая карта', exact: true })).toHaveCount(1);

  await page.getByText('Ход игры', { exact: true }).click();
  await expect(page.getByText('Сыгранные карты', { exact: true })).toHaveCount(0);
  await expect(page.getByText('История вскрытий', { exact: true })).toHaveCount(0);
  await expect(page.getByText('В сбросе', { exact: true })).toHaveCount(0);
  await expect(page.locator('.activity-list')).not.toContainText('Карта 10');
});

test('инспектор, экспорт, валидация и пошаговый replay', async ({ page }) => {
  await page.getByRole('button', { name: 'Чек', exact: true }).click();
  await openDev(page);
  await page.getByRole('button', { name: 'Состояние и события' }).click();
  await page.getByRole('button', { name: 'Повтор actionId' }).click();
  await expect(page.getByText('Этот actionId уже принят.')).toBeVisible();
  await page.getByRole('button', { name: 'Устаревшая ревизия' }).click();
  await expect(page.getByText('Устаревшая ревизия.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Показать скрытое' }).check();
  await expect(page.locator('pre').last()).toContainText('"deck"');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт отладочного replay' }).click();
  const download = await pending;
  const path = await download.path();
  await page.locator('input[type=file]').setInputFiles(path!);
  await page.getByRole('button', { name: 'Шаг replay' }).click();
  await expect(page.getByText('Rev 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Весь replay' }).click();
  await expect(page.getByText('Устаревшая ревизия.').last()).toBeVisible();
  await page.getByLabel('Вставить replay JSON').fill('{"version":2}');
  await page.getByRole('button', { name: 'Импортировать JSON' }).click();
  await expect(page.getByRole('status')).toContainText('версии 1');
});

test('ставка вводится слайдером и числом, действие сохраняет сумму', async ({ page }) => {
  await page.getByRole('button', { name: 'Ставка', exact: true }).click();
  await page.getByLabel('Общая ставка').fill('7');
  await page.getByRole('button', { name: 'Подтвердить' }).click();
  await page.getByRole('button', { name: 'Продолжить ход' }).click();
  await expect(page.getByRole('button', { name: 'Колл 7' })).toBeVisible();
  await expect(
    page.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('7');
  await expect(page.locator('.bank-value')).toHaveText('Всего 11');
  await expect(
    page.locator('.seat[data-seat="0"]').getByRole('img', { name: 'Взнос: 1' }),
  ).toBeVisible();
});

test('320–430 px и широкий стол без горизонтального переполнения', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 375, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: width > 500 ? 940 : 844 });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const own = document.querySelector('.seat-own .card')?.getBoundingClientRect();
          const bank = document.querySelector('.bank-value')?.getBoundingClientRect();
          const board = document.querySelector('.arena')?.getBoundingClientRect();
          return {
            width: document.documentElement.scrollWidth,
            cardBelowBank: !!(own && bank && own.top > bank.bottom),
            cardInsideBoard: !!(own && board && own.bottom < board.bottom),
          };
        }),
      )
      .toEqual({ width, cardBelowBank: true, cardInsideBoard: true });
    const button = await page.getByRole('button', { name: 'Чек', exact: true }).boundingBox();
    expect(button?.height).toBeGreaterThanOrEqual(44);
  }
});

async function openPlayerScreens(page: Page) {
  await openDev(page);
  await page.getByRole('button', { name: /Обычная раздача · 2 места/ }).click();
  await page.getByRole('button', { name: 'Игроки', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть экраны игроков' }).click();
}

test('экраны игроков сохраняют свой ракурс и синхронно показывают ход и банк', async ({ page }) => {
  await openPlayerScreens(page);
  const mira = page.getByRole('region', { name: 'Экран 1 · Мира' });
  const leo = page.getByRole('region', { name: 'Экран 2 · Лёва' });
  await expect(mira.locator('.seat-own')).toContainText('Мира');
  await expect(leo.locator('.seat-own')).toContainText('Лёва');
  await expect(mira.locator('.seat-own').getByRole('img', { name: 'Скрытая карта' })).toBeVisible();
  await expect(leo.locator('.seat-own').getByRole('img', { name: 'Скрытая карта' })).toBeVisible();
  await expect(mira.getByRole('img', { name: 'Карта 8', exact: true })).toBeVisible();
  await expect(leo.getByRole('img', { name: 'Карта 4', exact: true })).toBeVisible();
  await expect(leo.getByRole('button', { name: 'Чек', exact: true })).toHaveCount(0);

  await mira.getByRole('button', { name: 'Ставка', exact: true }).click();
  await mira.getByLabel('Общая ставка').fill('3');
  await mira.getByRole('button', { name: 'Подтвердить' }).click();
  await expect(mira.getByText('Ходит Лёва')).toBeVisible();
  await expect(leo.getByRole('button', { name: 'Колл 3', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить ход' })).toHaveCount(0);
  await expect(page.locator('.bank-value')).toHaveText(['Всего 5', 'Всего 5']);
  await expect(
    page.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText(['3', '3']);
  await expect(mira.locator('.seat-own')).toContainText('Мира');
  await expect(leo.locator('.seat-own')).toContainText('Лёва');

  await leo.getByRole('button', { name: 'Колл 3', exact: true }).click();
  await expect(page.getByText('Вскрытие', { exact: true })).toHaveCount(2);
  await expect(
    mira.locator('.seat-own').getByRole('img', { name: 'Карта 4', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Выйти из эмуляции' }).click();
  await expect(page.getByRole('region', { name: 'Игровой стол' })).toHaveCount(1);
  await expect(page.getByText('Вскрытие', { exact: true })).toBeVisible();
});

test('на телефоне следующий игрок выбирает свой экран, текущий экран сам не меняется', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlayerScreens(page);
  const mira = page.locator('.player-screen').filter({ hasText: 'Экран 1 · Мира' });
  const leo = page.locator('.player-screen').filter({ hasText: 'Экран 2 · Лёва' });
  await expect(mira).toBeVisible();
  await expect(leo).toBeHidden();
  await mira.getByRole('button', { name: 'Чек', exact: true }).click();
  await expect(mira.getByText('Ходит Лёва')).toBeVisible();
  await expect(leo).toBeHidden();
  await page
    .getByRole('group', { name: 'Выбрать экран игрока' })
    .getByRole('button', { name: /Лёва/ })
    .click();
  await expect(leo.locator('.seat-own')).toContainText('Лёва');
  await expect(leo.getByRole('button', { name: 'Чек', exact: true })).toBeVisible();
  await expect(mira).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('ставки остаются у мест, а выплаты летят к победителям разных банков', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: /Банки 15 и 20/ }).click();
  await page.getByRole('button', { name: 'Игроки', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть экраны игроков' }).click();
  const mira = page.getByRole('region', { name: 'Экран 1 · Мира' });
  const leo = page.getByRole('region', { name: 'Экран 2 · Лёва' });
  const sonya = page.getByRole('region', { name: 'Экран 3 · Соня' });

  await mira.getByRole('button', { name: 'Олл-ин', exact: true }).click();
  await expect(
    mira.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('4');
  await expect(
    leo.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('4');
  await leo.getByRole('button', { name: 'Олл-ин', exact: true }).click();
  await expect(
    mira.locator('.seat[data-seat="1"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('14');
  await expect(sonya.locator('.bank-value')).toHaveText('Всего 21');
  await expect(sonya.getByRole('img', { name: 'Взнос: 1' })).toHaveCount(3);
  await sonya.getByRole('button', { name: 'Колл 14', exact: true }).click();
  await expect(mira.locator('[data-flight="collect"][data-origin="ante-0"]').first()).toBeAttached();
  await expect(mira.locator('[data-flight="award"][data-destination="seat-0"] b')).toHaveText('+15');
  await expect(mira.locator('[data-flight="award"][data-destination="seat-1"] b')).toHaveText('+20');
  await expect(mira.getByRole('img', { name: /^Ставка:/ })).toHaveCount(0);
  await expect(mira.getByRole('img', { name: /^Взнос:/ })).toHaveCount(0);
  await expect(mira.locator('.bank-value')).toHaveText('Разыграно 35');
  await expect(mira.getByText('Основной банк · Мира +15')).toBeVisible();
  await expect(mira.getByText('Банк 2 · Лёва +20')).toBeVisible();
});

test('режим уменьшенного движения сохраняет суммы и отключает полёт фишек', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await openPlayerScreens(page);
  const mira = page.getByRole('region', { name: 'Экран 1 · Мира' });
  await mira.getByRole('button', { name: 'Олл-ин', exact: true }).click();
  await expect(
    mira.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('49');
  await expect(page.locator('.chip-flight')).toHaveCount(0);
});

test('неуравнённые фишки возвращаются игроку отдельно от выигрыша', async ({ page }) => {
  await openDev(page);
  await page.getByRole('button', { name: /Два побочных банка и возврат/ }).click();
  await page.getByRole('button', { name: 'Шаг сценария' }).click();
  await page.getByRole('button', { name: 'Шаг сценария' }).click();
  await page.getByRole('button', { name: 'Шаг сценария' }).click();
  await page.getByRole('button', { name: 'Игроки', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть экраны игроков' }).click();
  const mira = page.getByRole('region', { name: 'Экран 1 · Мира' });
  const nika = page.getByRole('region', { name: 'Экран 4 · Ника' });
  await expect(
    mira.locator('.seat[data-seat="0"] [data-chip-anchor^="bet-"] .seat-chip-value'),
  ).toHaveText('19');
  await nika.getByRole('button', { name: 'Колл 14', exact: true }).click();
  await expect(mira.locator('[data-flight="return"][data-destination="seat-0"] b')).toHaveText('+5');
  await expect(mira.locator('[data-flight="award"][data-destination="seat-0"]')).toHaveCount(0);
  await expect(mira.getByText('Возврат · Мира +5')).toBeVisible();
  await expect(mira.locator('.bank-value')).toHaveText('Разыграно 45');
});
