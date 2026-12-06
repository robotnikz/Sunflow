// @vitest-environment node

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The inverter answers with a malformed payload (no Site, no Inverters), like during a firmware update.
vi.mock('axios', () => {
  const get = vi.fn(async (url: string) => {
    if (url.includes('/solar_api/')) return { data: { Head: { Status: { Code: 0 } }, Body: { Data: {} } } };
    throw new Error(`Unexpected axios.get in tests: ${url}`);
  });
  const post = vi.fn(async (url: string) => {
    throw new Error(`Unexpected axios.post in tests: ${url}`);
  });
  return { default: { get, post, create: vi.fn(() => ({ get, post })) } };
});

const cookieFrom = (res: request.Response): string => {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = (raw || []).find((c) => c.startsWith('sunflow_session='));
  return cookie ? cookie.split(';')[0] : '';
};

describe('Backend API (admin password, sessions, CSRF)', () => {
  let dataDir: string;
  let app: any;
  let shutdown: (exitProcess?: boolean) => void | Promise<void>;
  let pollInverterOnce: () => Promise<void>;
  let session = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DISABLE_UPDATE_CHECK = '1';
    process.env.TZ = 'Europe/Berlin';
    delete process.env.SUNFLOW_AUTH_DISABLED;
    process.env.SUNFLOW_ADMIN_TOKEN = 'script-token';

    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sunflow-auth-'));
    process.env.DATA_DIR = dataDir;

    vi.resetModules();
    const mod = (await import('../server.js')) as unknown as {
      app: any;
      shutdown: (exitProcess?: boolean) => void | Promise<void>;
      pollInverterOnce: () => Promise<void>;
    };
    ({ app, shutdown, pollInverterOnce } = mod);
  });

  afterAll(async () => {
    try {
      await Promise.resolve(shutdown?.(false));
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
      delete process.env.SUNFLOW_ADMIN_TOKEN;
      delete process.env.DATA_DIR;
    }
  });

  it('starts unconfigured and rejects changes with AUTH_SETUP_REQUIRED', async () => {
    const status = await request(app).get('/api/auth/status');
    expect(status.body).toEqual({ enabled: true, configured: false, authenticated: false });

    const res = await request(app).post('/api/config').send({ currency: 'CHF' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_SETUP_REQUIRED');
  });

  it('keeps the dashboard readable without login', async () => {
    expect((await request(app).get('/api/config')).status).toBe(200);
    expect((await request(app).get('/api/tariffs')).status).toBe(200);
    expect((await request(app).get('/api/history?range=day')).status).toBe(200);
  });

  it('rejects a short password and sets up the admin password once', async () => {
    const short = await request(app).post('/api/auth/setup').send({ password: 'short' });
    expect(short.status).toBe(400);

    const ok = await request(app).post('/api/auth/setup').send({ password: 'first-password' });
    expect(ok.status).toBe(200);
    expect(ok.body.authenticated).toBe(true);
    session = cookieFrom(ok);
    expect(session).toMatch(/^sunflow_session=.{20,}/);
    const setCookie = String((ok.headers['set-cookie'] as unknown as string[])[0]);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);

    const again = await request(app).post('/api/auth/setup').send({ password: 'another-password' });
    expect(again.status).toBe(409);
  });

  it('stores only a scrypt hash, readable by the owner only', () => {
    const file = path.join(dataDir, 'auth.json');
    const content = fs.readFileSync(file, 'utf8');
    expect(content).not.toContain('first-password');
    expect(content).toMatch(/"passwordHash": "scrypt\$/);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('lets a logged-in session change data and see secrets; viewers get placeholders', async () => {
    const save = await request(app)
      .post('/api/config')
      .set('Cookie', session)
      .send({ inverterIp: '192.168.1.50', solcastApiKey: 'abc123', notifications: { discordWebhook: 'https://discord.com/api/webhooks/1/x' } });
    expect(save.status).toBe(200);

    const admin = await request(app).get('/api/config').set('Cookie', session);
    expect(admin.body.solcastApiKey).toBe('abc123');

    const viewer = await request(app).get('/api/config');
    expect(viewer.body.solcastApiKey).toBe('********');
    expect(viewer.body.notifications.discordWebhook).toBe('********');
    expect(viewer.body.inverterIp).toBe('192.168.1.50');
  });

  it('accepts the script token and rejects a wrong one', async () => {
    const ok = await request(app).post('/api/config').set('Authorization', 'Bearer script-token').send({ currency: 'EUR' });
    expect(ok.status).toBe(200);
    const bad = await request(app).post('/api/config').set('Authorization', 'Bearer wrong').send({ currency: 'EUR' });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('AUTH_REQUIRED');
  });

  it('rejects state changes from other origins (CSRF) but accepts the own origin', async () => {
    const foreign = await request(app)
      .post('/api/expenses')
      .set('Cookie', session)
      .set('Host', '192.168.1.200:3000')
      .set('Origin', 'http://192.168.1.200:8080')
      .send({ name: 'x', amount: 1, date: '2026-01-01' });
    expect(foreign.status).toBe(403);
    expect(foreign.body.code).toBe('ORIGIN_REJECTED');

    const crossSiteForm = await request(app)
      .post('/api/import-csv')
      .set('Cookie', session)
      .set('Sec-Fetch-Site', 'cross-site');
    expect(crossSiteForm.status).toBe(403);

    const own = await request(app)
      .post('/api/config')
      .set('Cookie', session)
      .set('Host', '192.168.1.200:3000')
      .set('Origin', 'http://192.168.1.200:3000')
      .send({ currency: 'EUR' });
    expect(own.status).toBe(200);
  });

  it('logs out, logs in again, and rejects a wrong password', async () => {
    await request(app).post('/api/auth/logout').set('Cookie', session);
    const after = await request(app).post('/api/config').set('Cookie', session).send({ currency: 'EUR' });
    expect(after.status).toBe(401);

    const wrong = await request(app).post('/api/auth/login').send({ password: 'nope-nope' });
    expect(wrong.status).toBe(401);

    const ok = await request(app).post('/api/auth/login').send({ password: 'first-password' });
    expect(ok.status).toBe(200);
    session = cookieFrom(ok);
    expect((await request(app).get('/api/auth/status').set('Cookie', session)).body.authenticated).toBe(true);
  });

  it('changes the password and ends all other sessions', async () => {
    const other = cookieFrom(await request(app).post('/api/auth/login').send({ password: 'first-password' }));

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', session)
      .send({ currentPassword: 'bad', newPassword: 'second-password' });
    expect(wrongCurrent.status).toBe(400);

    const ok = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', session)
      .send({ currentPassword: 'first-password', newPassword: 'second-password' });
    expect(ok.status).toBe(200);
    const fresh = cookieFrom(ok);

    expect((await request(app).get('/api/auth/status').set('Cookie', other)).body.authenticated).toBe(false);
    expect((await request(app).get('/api/auth/status').set('Cookie', fresh)).body.authenticated).toBe(true);
    expect((await request(app).post('/api/auth/login').send({ password: 'first-password' })).status).toBe(401);
  });

  it('survives a malformed inverter answer in the background poll', async () => {
    await expect(pollInverterOnce()).resolves.toBeUndefined();
  });
});
