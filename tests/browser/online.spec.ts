import { devices, expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import type { Snapshot } from '../../src/contracts';

for (const count of [2, 3, 4]) {
  test('сетевая партия на ' + count + ' устройствах', async ({ browser, baseURL }) => {
    test.setTimeout(90000);
    const contexts: BrowserContext[] = [],
      pages: Page[] = [];
    const names = ['Мира', 'Лёва', 'Соня', 'Ника'];
    try {
      for (let seat = 0; seat < count; seat++) {
        const ctx = await browser.newContext({ ...(seat === 1 ? devices['iPhone 13'] : {}), baseURL });
        contexts.push(ctx);
        const page = await ctx.newPage();
        pages.push(page);
        page.on('dialog', (dialog) => dialog.accept());
        if (seat === 1) {
          const invite = await pages[0].getByLabel('Пригласить друзей').inputValue();
          expect(new URL(invite).origin).toBe(
            process.env.TEST_INVITE_ORIGIN || new URL(baseURL!).origin,
          );
          await page.goto(invite);
        } else {
          await page.goto('/');
        }
        await page.getByLabel('Ваше имя').fill(names[seat]);
        if (seat >= 2) await page.getByLabel('Код приглашения').fill(pages[0].url().split('/').pop()!);
        await page.getByRole('button', { name: seat ? 'Занять место' : 'Создать комнату' }).click();
        await expect(page.getByLabel('Пригласить друзей')).toBeVisible();
      }
      const host = pages[0],
        code = new URL(host.url()).pathname.split('/').pop()!;
      const inspect = async (page: Page): Promise<Snapshot> =>
        (await page.request.get(new URL('/api/rooms/' + code, page.url()).href)).json();
      await host.getByRole('button', { name: 'Начать партию' }).click();
      for (const [seat, page] of pages.entries()) {
        await expect(page.locator('.seat-own')).toContainText(names[seat]);
        await expect(page.locator('.seat-own').getByLabel('Скрытая карта')).toHaveCount(1);
        await expect(page.locator('.card-face')).toHaveCount(count - 1);
        const state = await inspect(page);
        expect(state.game?.players[seat].rank).toBeNull();
        expect(JSON.stringify(state)).not.toMatch(
          /"(seed|config|deck|discard|entries|history|accepted|key|card)"\s*:/,
        );
      }
      const initial = (await inspect(host)).game!;
      const actor = pages[initial.hand!.turn!];
      const beforeReload = await inspect(actor);
      await actor.reload();
      await expect(actor.getByRole('button', { name: 'Чек', exact: true })).toBeEnabled();
      expect((await inspect(actor)).game).toEqual(beforeReload.game);
      for (let i = 0; i < count; i++) {
        const current = (await inspect(host)).game!;
        const active = pages[current.hand!.turn!];
        await active.getByRole('button', { name: 'Чек', exact: true }).click();
        await expect.poll(async () => (await inspect(host)).game!.revision).toBe(current.revision + 1);
      }
      for (const page of pages) await expect(page.getByText('Вскрытие', { exact: true })).toBeVisible();
      await actor.getByRole('button', { name: 'Следующая раздача' }).click();
      await expect(host.locator('.table-title')).toContainText('2');
      if (count === 2) {
        for (let hand = 0; hand < 12; hand++) {
          let state = (await inspect(host)).game!;
          if (state.phase === 'winner') break;
          if (state.phase === 'result') {
            await host.getByRole('button', { name: 'Следующая раздача' }).click();
            await expect.poll(async () => (await inspect(host)).game!.phase).toBe('betting');
          }
          for (let n = 0; n < 2; n++) {
            state = (await inspect(host)).game!;
            if (state.phase !== 'betting') break;
            const active = pages[state.hand!.turn!];
            const action =
              n === 0
                ? active.getByRole('button', { name: 'Олл-ин', exact: true })
                : active.getByRole('button', { name: /^Колл/ });
            await action.click();
            await expect
              .poll(async () => (await inspect(host)).game!.revision)
              .toBe(state.revision + 1);
          }
        }
        await expect(host.getByText('Партия завершена', { exact: true })).toBeVisible();
        await host.getByRole('button', { name: 'Новая партия', exact: true }).first().click();
        await expect(host.getByRole('button', { name: 'Начать партию' })).toBeEnabled();
      }
    } finally {
      await Promise.all(contexts.map((ctx) => ctx.close()));
    }
  });
}
