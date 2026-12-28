import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import type { Room } from './rooms';
export async function openStore() {
  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL })
    : null;
  let sqlite: DatabaseSync | undefined;
  const schema =
    'CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, body TEXT NOT NULL, updated BIGINT NOT NULL)';
  if (pool) {
    const lease = await pool.connect();
    if (!(await lease.query('SELECT pg_try_advisory_lock(93178251) AS ok')).rows[0].ok)
      throw new Error('Эта база уже обслуживается другим игровым сервером.');
    lease.on('error', () => process.exit(1));
    await pool.query(schema);
  } else {
    const path = process.env.DATA_DIR || '.data';
    mkdirSync(path, { recursive: true, mode: 0o700 });
    sqlite = new DatabaseSync(path + '/rooms.sqlite');
    sqlite.exec(schema);
  }
  return {
    async read(code: string): Promise<Room | null> {
      const row = pool
        ? (await pool.query('SELECT body FROM rooms WHERE code=$1', [code])).rows[0]
        : sqlite!.prepare('SELECT body FROM rooms WHERE code=?').get(code);
      return row ? JSON.parse(String(row.body)) : null;
    },
    async save(room: Room) {
      const values = [room.code, JSON.stringify(room), Date.now()];
      const tail = ' ON CONFLICT(code) DO UPDATE SET body=excluded.body, updated=excluded.updated';
      if (pool) await pool.query('INSERT INTO rooms VALUES ($1,$2,$3)' + tail, values);
      else sqlite!.prepare('INSERT INTO rooms VALUES (?,?,?)' + tail).run(...values);
    },
    async prune(active: string[]) {
      const before = Date.now() - 86400000 * Number(process.env.ROOM_TTL_DAYS || 1);
      if (pool)
        await pool.query('DELETE FROM rooms WHERE updated < $1 AND NOT(code = ANY($2::text[]))', [
          before,
          active,
        ]);
      else
        sqlite!
          .prepare(
            'DELETE FROM rooms WHERE updated < ? AND code NOT IN (SELECT value FROM json_each(?))',
          )
          .run(before, JSON.stringify(active));
    },
  };
}
