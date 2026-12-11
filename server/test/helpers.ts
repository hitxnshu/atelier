import { randomBytes, randomInt } from 'node:crypto';
import os from 'node:os';
import type { AuthResponse } from '@atelier/shared';
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { redis } from '../src/lib/redis';
import { User } from '../src/models/User';

export async function start(): Promise<Express> {
  // The driver loads `os` with a dynamic import(), which Jest does not support, so pass it in.
  await Promise.all([
    mongoose.connect(env.MONGO_URI, { runtimeAdapters: { os } }),
    redis.connect(),
  ]);
  await User.init();
  return createApp();
}

export async function stop() {
  // Only ever drop the throwaway database this run created.
  if (mongoose.connection.name.startsWith('atelier_test_'))
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await redis.close();
}

export const PASSWORD = 'correct horse battery';
export const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
export const randomEmail = () => `u${randomBytes(6).toString('hex')}@example.com`;

export async function signup(app: Express, email = randomEmail()) {
  const res = await request(app)
    .post('/api/auth/signup')
    .set('X-Forwarded-For', randomIp())
    .send({ name: 'Test', email, password: PASSWORD })
    .expect(201);
  const body = res.body as AuthResponse;
  return { id: body.user.id, email, token: body.accessToken, cookie: cookieFrom(res) };
}

export function cookieFrom(res: request.Response): string {
  const list = res.get('Set-Cookie') ?? [];
  return (list[0] ?? '').split(';')[0] ?? '';
}
