import { expect, test } from '@playwright/test';

test('установленная оболочка переживает потерю сети и сохраняет только публичные файлы', async ({
  page,
  context,
}) => {
  test.skip(!process.env.TEST_BASE_URL, 'Нужна production-сборка');
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByLabel('Ваше имя').fill('Проверка');
  await page.getByRole('button', { name: 'Создать комнату' }).click();
  await expect(page.getByLabel('Пригласить друзей')).toBeVisible();
  const cached = await page.evaluate(async () => {
    const result: string[] = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys()) result.push(new URL(req.url).pathname);
    return result;
  });
  expect(cached).toContain('/index.html');
  expect(
    cached.every(
      (path) => !path.startsWith('/api/') && !path.startsWith('/r/') && !path.startsWith('/socket.io'),
    ),
  ).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Secret My Number' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByLabel('Пригласить друзей')).toBeVisible();
});
