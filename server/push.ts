import webpush from 'web-push';
import { z } from 'zod';
import { Invalid, type Room, type Guest } from './rooms';
export const pushKey =
  process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT
    ? process.env.VAPID_PUBLIC_KEY || null
    : null;
const subscription = z.object({
  endpoint: z.url().refine((value) => {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(
        u.hostname,
      ) ||
        u.hostname.endsWith('.notify.windows.com'))
    );
  }),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{20,30}$/),
    p256dh: z.string().regex(/^[\w-]{80,100}$/),
  }),
});
export function subscribe(guest: Guest, value: unknown) {
  if (!pushKey) throw new Invalid('Push выключен на сервере.');
  guest.push = value === null ? undefined : subscription.parse(value);
}
export async function notify(room: Room, targets: Guest[], message: string) {
  const subs = targets.filter((m) => m.push);
  if (!pushKey || !subs.length) throw new Invalid('Нет подписанных устройств для доставки.');
  const results = await Promise.all(
    subs.map(async (m) => {
      try {
        await webpush.sendNotification(m.push!, JSON.stringify({ code: room.code, message }), {
          TTL: 180,
          timeout: 5000,
          vapidDetails: {
            subject: process.env.VAPID_SUBJECT!,
            publicKey: pushKey!,
            privateKey: process.env.VAPID_PRIVATE_KEY!,
          },
        });
        return true;
      } catch (e) {
        if (e instanceof webpush.WebPushError && [404, 410].includes(e.statusCode)) delete m.push;
        return false;
      }
    }),
  );
  return results.some(Boolean);
}
