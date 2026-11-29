import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IncomingMessage } from 'node:http';
import { accessCheck } from '../server/access';
import { candidates, connect, parseJson } from '../server/ai';
import { rateLimit } from '../server/rateLimit';

const request = (headers: Record<string, string>, address = '1.2.3.4') => ({ headers, socket: { remoteAddress: address } }) as unknown as IncomingMessage;

test('API access is limited to loopback or listed hosts, same origin only', () => {
  const allowed = accessCheck('app.example.com');
  assert.equal(allowed(request({ host: '127.0.0.1:4176' })), true);
  assert.equal(allowed(request({ host: 'app.example.com', origin: 'https://app.example.com' })), true);
  assert.equal(allowed(request({ host: 'evil.example' })), false);
  assert.equal(allowed(request({ host: 'app.example.com', origin: 'https://evil.example' })), false);
  assert.equal(allowed(request({ host: 'localhost:3000', 'sec-fetch-site': 'cross-site' })), false);
});

test('the AI provider is detected from the key', () => {
  assert.deepEqual(candidates('AIzaExample'), ['google']);
  assert.deepEqual(candidates('sk-ant-example'), ['anthropic']);
  assert.deepEqual(candidates('gsk_example'), ['groq']);
  assert.deepEqual(candidates('sk-or-example'), ['openrouter']);
  assert.deepEqual(candidates('sk-proj-example'), ['openai']);
  assert.ok(candidates('unknown-shape').length > 1);
});

test('custom AI URLs cannot reach private networks', async () => {
  for (const baseUrl of ['https://10.0.0.1/v1', 'https://192.168.1.1/v1', 'https://169.254.169.254/v1', 'https://db.internal/v1', 'http://example.com/v1', 'ftp://example.com']) {
    await assert.rejects(connect({ key: 'test-key-123456', provider: 'custom', baseUrl }), (error: { status?: number }) => error.status === 400, baseUrl);
  }
});

test('model JSON is read with or without code fences', () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Sure: {"a":2}'), { a: 2 });
  assert.throws(() => parseJson('no json here'));
});

test('rate limit counts per address and resets after the window', () => {
  const limit = rateLimit(2, 1000);
  assert.deepEqual([limit(request({}), 0), limit(request({}), 1), limit(request({}), 2)], [true, true, false]);
  assert.equal(limit(request({}, '5.6.7.8'), 3), true);
  assert.equal(limit(request({}), 1500), true);
  // A visitor cannot dodge the limit by sending their own forwarded header.
  const direct = rateLimit(1, 1000);
  direct(request({ 'x-forwarded-for': '9.9.9.9' }), 0);
  assert.equal(direct(request({ 'x-forwarded-for': '8.8.8.8' }), 1), false);
});
