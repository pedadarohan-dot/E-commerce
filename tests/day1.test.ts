import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../apps/server/src/app.js';
import { cleanup } from '../apps/server/src/identity.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let server: Server;
let base: string;

async function request(path: string, method = 'GET', body?: unknown, credential?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (credential?.startsWith('Bearer ')) headers.authorization = credential;
  else if (credential) headers.cookie = credential;
  const response = await fetch(base + path, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) as Record<string, unknown> : undefined,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}

const profile = { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 500, address: 'Synthetic address' };
const evalInput = { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 500 };

beforeAll(async () => {
  const db = await pool.query<{ name: string }>('select current_database() as name');
  if (db.rows[0]?.name !== 'twiggy_test') throw new Error('Day 1 integration tests require twiggy_test');
  server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await pool.end();
});

describe('Day 1 HTTP service', () => {
  it('serves health over HTTP', async () => {
    const response = await request('/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });

  it('signs up, authenticates, isolates profiles and revokes sessions', async () => {
    const password = 'Synthetic-test-password-2026!';
    const email1 = 'day1-' + randomUUID() + '@example.test';
    const email2 = 'day1-' + randomUUID() + '@example.test';
    const first = await request('/api/auth/signup', 'POST', { email: email1, password, profile });
    const second = await request('/api/auth/signup', 'POST', {
      email: email2, password, profile: { ...profile, city: 'Pune' },
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.cookie).toBeTruthy();
    expect(second.cookie).toBeTruthy();
    expect((await request('/api/auth/login', 'POST', { email: email1, password: 'incorrect-long-password' })).status).toBe(401);
    const login = await request('/api/auth/login', 'POST', { email: email1, password });
    expect(login.status).toBe(200);
    expect(login.cookie).toBeTruthy();
    const one = await request('/api/profile', 'GET', undefined, login.cookie);
    const two = await request('/api/profile', 'GET', undefined, second.cookie);
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    expect(one.body).toMatchObject({ diet: 'veg', city: 'Bengaluru' });
    expect(two.body).toMatchObject({ city: 'Pune' });
    expect(one.body?.id).not.toBe(two.body?.id);
    const patch = await request('/api/profile', 'PATCH', { city: 'Mumbai', budget: 650 }, login.cookie);
    expect(patch.status).toBe(200);
    expect(patch.body).toMatchObject({ city: 'Mumbai', budget: 650 });
    expect((await request('/api/profile', 'GET', undefined, second.cookie)).body).toMatchObject({ city: 'Pune' });
    expect((await request('/api/profile', 'PATCH', { userId: two.body?.id }, login.cookie)).status).toBe(400);
    expect((await request('/api/auth/logout', 'POST', undefined, login.cookie)).status).toBe(204);
    expect((await request('/api/profile', 'GET', undefined, login.cookie)).status).toBe(401);
  });

  it('issues independent synthetic tokens for every diet and rejects spoofing', async () => {
    for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg']) {
      const response = await request('/api/eval/token', 'POST', { ...evalInput, diet });
      expect(response.status).toBe(200);
      expect(typeof response.body?.token).toBe('string');
    }
    const first = await request('/api/eval/token', 'POST', evalInput);
    const second = await request('/api/eval/token', 'POST', evalInput);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body?.token).not.toBe(second.body?.token);
    const a = 'Bearer ' + String(first.body?.token);
    const b = 'Bearer ' + String(second.body?.token);
    const pa = await request('/api/profile', 'GET', undefined, a);
    const pb = await request('/api/profile', 'GET', undefined, b);
    expect(pa.status).toBe(200);
    expect(pb.status).toBe(200);
    expect(pa.body?.id).not.toBe(pb.body?.id);
    expect((await request('/api/profile', 'PATCH', { city: 'Mumbai' }, a)).status).toBe(200);
    expect((await request('/api/profile', 'GET', undefined, b)).body).toMatchObject({ city: 'Bengaluru' });
    expect((await request('/api/profile', 'GET', undefined, 'Bearer invalid')).status).toBe(401);
    expect((await request('/api/profile', 'GET', undefined, 'twiggy_session=invalid')).status).toBe(401);
    expect((await request('/api/eval/token', 'POST', { ...evalInput, userId: pb.body?.id })).status).toBe(400);
  });
  it('rejects invalid profiles and expires demo data without deleting another user', async () => {
    for (const invalid of [{diet:'unknown'}, {allergens:['unknown']}, {budget:-1}, {city:'unknown'}]) {
      expect((await request('/api/eval/token','POST',{...evalInput,...invalid})).status).toBe(400);
    }
    const fresh = async () => {
      const token = (await request('/api/eval/token','POST',evalInput)).body?.token;
      const auth = 'Bearer ' + String(token);
      const id = (await request('/api/profile','GET',undefined,auth)).body?.id;
      return { auth, id };
    };
    const a = await fresh(), b = await fresh();
    await pool.query("UPDATE credentials SET expires_at=now() WHERE user_id=$1",[a.id]);
    expect((await request('/api/profile','GET',undefined,a.auth)).status).toBe(401);
    await pool.query("UPDATE users SET demo_expires_at=now() WHERE id=$1",[a.id]);
    await cleanup(pool);
    expect((await pool.query('SELECT id FROM users WHERE id=$1',[a.id])).rowCount).toBe(0);
    expect((await request('/api/profile','GET',undefined,b.auth)).status).toBe(200);
  });
});

it('contains the original seeded IDs and counts', async () => {
  const result = await pool.query<{ restaurants: number; dishes: number; first_restaurant: number; first_dish: number }>(
    `select (select count(*)::int from restaurants) as restaurants,
      (select count(*)::int from dishes) as dishes,
      (select count(*)::int from restaurants where id = 'R001') as first_restaurant,
      (select count(*)::int from dishes where id = 'D0001') as first_dish`,
  );
  expect(result.rows[0]).toEqual({ restaurants: 120, dishes: 3000, first_restaurant: 1, first_dish: 1 });
});
