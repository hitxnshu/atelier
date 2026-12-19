import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { PASSWORD, cookieFrom, randomEmail, randomIp, signup, start, stop } from './helpers';

let app: Express;
beforeAll(async () => {
  app = await start();
});
afterAll(stop);

const post = (path: string, ip = randomIp()) =>
  request(app).post(`/api/auth/${path}`).set('X-Forwarded-For', ip);

test('signup returns a user, never the hash, and an httpOnly cookie', async () => {
  const email = randomEmail();
  const res = await post('signup').send({ name: 'A', email, password: PASSWORD }).expect(201);
  expect(res.body.user.email).toBe(email);
  expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  expect(res.get('Set-Cookie')?.[0]).toMatch(/HttpOnly.*SameSite=Lax/);
});

test('duplicate email is rejected, ignoring case', async () => {
  const { email } = await signup(app);
  await post('signup')
    .send({ name: 'B', email: email.toUpperCase(), password: PASSWORD })
    .expect(409);
});

test('bad bodies get 400 with field messages', async () => {
  const res = await post('signup').send({ name: '', email: 'x', password: '1' }).expect(400);
  expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'name', 'password']);
  await post('login').send().expect(400);
  await post('login')
    .send({ email: { $gt: '' }, password: 'x' })
    .expect(400);
  await post('login').set('Content-Type', 'application/json').send('{bad').expect(400);
});

test('wrong password and unknown email look the same', async () => {
  const { email } = await signup(app);
  const a = await post('login').send({ email, password: 'wrong-password' }).expect(401);
  const b = await post('login').send({ email: randomEmail(), password: 'x' }).expect(401);
  expect(a.body).toEqual(b.body);
  await post('login').send({ email, password: PASSWORD }).expect(200);
});

test('refresh rotates; reusing an old token revokes every session', async () => {
  const { cookie } = await signup(app);
  const res = await post('refresh').set('Cookie', cookie).expect(200);
  const next = cookieFrom(res);
  expect(next).not.toBe(cookie);
  await post('refresh').set('Cookie', cookie).expect(401);
  await post('refresh').set('Cookie', next).expect(401);
});

test('one refresh token cannot be used twice at the same time', async () => {
  const { cookie } = await signup(app);
  const all = await Promise.all([1, 2, 3].map(() => post('refresh').set('Cookie', cookie)));
  expect(all.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
});

test('logout ends the session', async () => {
  const { cookie } = await signup(app);
  await post('logout').set('Cookie', cookie).expect(204);
  await post('refresh').set('Cookie', cookie).expect(401);
});

test('/me needs a genuine access token', async () => {
  const { token, cookie, id } = await signup(app);
  const me = (t: string) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`);
  await me(token).expect(200);
  await request(app).get('/api/auth/me').expect(401);
  await me(cookie.split('=')[1] ?? '').expect(401); // a refresh token is not an access token
  await me(jwt.sign({ sub: id }, '', { algorithm: 'none' })).expect(401);
});

test('login is rate limited after 10 tries', async () => {
  const ip = randomIp();
  const body = { email: randomEmail(), password: 'wrong' };
  for (let i = 0; i < 10; i++) await post('login', ip).send(body).expect(401);
  await post('login', ip).send(body).expect(429);
}, 30_000);

test('one IP cannot spray passwords across many accounts', async () => {
  const ip = randomIp();
  // A different email each time, so only the per-IP limit can stop it.
  for (let i = 0; i < 100; i++)
    await post('login', ip).send({ email: randomEmail(), password: 'wrong' }).expect(401);
  await post('login', ip).send({ email: randomEmail(), password: 'wrong' }).expect(429);
}, 120_000);
