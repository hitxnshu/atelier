// Each test file gets its own database. Fixed secrets are fine: they exist only in tests.
import { randomBytes } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/atelier_test_${randomBytes(4).toString('hex')}`;
process.env.REDIS_URL ??= 'redis://127.0.0.1:6379';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-'.repeat(3);
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-'.repeat(3);
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
// Lets each test pretend to be a different IP, so rate limits from one do not affect another.
process.env.TRUST_PROXY = '1';
// No real AI provider in tests, even if the shell has a key: tests use a fake model only.
delete process.env.ANTHROPIC_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.AI_PROVIDER;
delete process.env.AI_LOCAL_SIGNIN;
