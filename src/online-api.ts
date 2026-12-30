import { developerPlayerHeader, type DeveloperPlayer } from './contracts';

export async function request(path: string, body?: unknown, devPlayer?: DeveloperPlayer) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (devPlayer) headers.set(developerPlayerHeader, devPlayer);
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
  }).catch(() => {
    throw new Error('Нет связи с сервером. Проверьте подключение и повторите.');
  });
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(data.error || 'Не удалось подключиться.'), { status: res.status });
  return data;
}

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'Не удалось связаться с сервером.';
