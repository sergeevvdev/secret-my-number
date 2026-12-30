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
        if (seat === 3) {
          const owl = page.getByRole('button', { name: 'Аватар Сова' });
          await owl.click();
          await expect(owl).toHaveAttribute('aria-pressed', 'true');
          await expect(owl.locator('.guest-portrait')).toHaveCSS('animation-name', 'avatar-select');
        }
        if (seat >= 2) await page.getByLabel('Код приглашения').fill(pages[0].url().split('/').pop()!);
        await page.getByRole('button', { name: seat ? 'Занять место' : 'Создать комнату' }).click();
        await expect(page.getByLabel('Пригласить друзей')).toBeVisible();
        await expect(page.locator('.room-code')).toHaveText(
          new URL(page.url()).pathname.split('/').pop()!,
        );
        await expect(page.locator('.lobby-seat[data-position="0"] .lobby-name')).toHaveText(
          names[seat],
        );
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
        await expect(page.locator('.deal-card[data-dealing="true"]')).toHaveCount(count);
        const felt = page.locator('.felt-chips');
        await expect(felt.locator('.felt-reserve .chip-stack')).toHaveCount(count);
        await expect(felt.getByRole('img', { name: 'Взнос: 1' })).toHaveCount(count);
        const state = await inspect(page);
        expect(state.game?.players[seat].rank).toBeNull();
        expect(JSON.stringify(state)).not.toMatch(
          /"(seed|config|deck|discard|entries|history|accepted|key|card)"\s*:/,
        );
      }
      if (count === 4) {
        const owl = pages[3].locator('.seat-own .guest-portrait');
        await expect(owl).toHaveAttribute('data-avatar', '7');
        await expect(owl).toHaveCSS('animation-name', 'none');
        await pages[1].setViewportSize({ width: 320, height: 720 });
        await pages[1].emulateMedia({ reducedMotion: 'reduce' });
        await pages[1].reload();
        await expect(pages[1].locator('.deal-card[data-dealing="false"]')).toHaveCount(4);
        expect(
          await pages[1].evaluate(() => {
            const own = document.querySelector('.seat-own .card')!.getBoundingClientRect();
            const bank = document.querySelector('.bank-value')!.getBoundingClientRect();
            return {
              width: document.documentElement.scrollWidth,
              cardBelowBank: own.top >= bank.bottom,
            };
          }),
        ).toEqual({ width: 320, cardBelowBank: true });
        await expect(pages[1].getByText('Восстанавливаем соединение…')).toHaveCount(0);
        await host.getByRole('button', { name: 'Огонь' }).click();
        const key = pages[1].locator('.seat-reaction [data-kind="fire"]');
        await expect(key).toBeVisible();
        await expect(key.locator('.reaction-key-face')).toHaveCSS('animation-name', 'none');
        await expect(key.locator('.reaction-fx')).toBeHidden();
        await expect(host.locator('.seat-own .reaction-fx i').first()).toHaveCSS(
          'animation-name',
          'fire-ember',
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
      await expect(host.locator('[data-flight="award"]').first()).toBeAttached();
      for (const page of pages) {
        await expect(page.getByText('Вскрытие', { exact: true })).toBeVisible();
        await expect(page.getByText(/^Основной банк/)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Следующая раздача' })).toHaveCount(0);
      }
      for (const page of pages) {
        await expect(page.locator('.table-title')).toHaveText('Раздача 2', { timeout: 8000 });
        await expect(page.locator('.seat-own').getByLabel('Скрытая карта')).toHaveCount(1);
      }
      if (count === 4) {
        await expect(pages[1].locator('.chip-flight')).toHaveCount(0);
      }
      if (count === 2) {
        for (let hand = 0; hand < 12; hand++) {
          await expect
            .poll(async () => (await inspect(host)).game!.phase, { timeout: 8000 })
            .toMatch(/^(betting|winner)$/);
          if ((await inspect(host)).game!.phase === 'winner') break;
          for (let n = 0; n < 2; n++) {
            const state = (await inspect(host)).game!;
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
