import type { Unchecked } from '../src/types/unchecked';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import { openDb } from '../src/db/partners-db';
import { createEmployeeUser, setBotUserRegosLink } from '../src/db/bot-users-db';
import { createBotAdminRouter } from '../src/admin/bot-admin';

function makeTempDbPath() {
  return path.join(
    os.tmpdir(),
    `scrapregos-ticket-auto-assign-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`
  );
}

function removeDbFiles(dbPath?: any) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${dbPath}${suffix}`);
    } catch {
      // ignore
    }
  }
}

describe('PATCH /bot-admin/api/tickets/:id Open → WaitingStaff auto-assign', () => {
  let dbPath: any;
  let db: any;
  let previousEnv: any;
  let originalFetch: any;

  before(() => {
    previousEnv = {
      BOT_ADMIN_LOGIN: process.env.BOT_ADMIN_LOGIN,
      BOT_ADMIN_PASSWORD: process.env.BOT_ADMIN_PASSWORD,
      REGOS_INTEGRATION_TOKEN: process.env.REGOS_INTEGRATION_TOKEN,
      PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
    };
    process.env.BOT_ADMIN_LOGIN = 'admin';
    process.env.BOT_ADMIN_PASSWORD = 'test-password';
    process.env.REGOS_INTEGRATION_TOKEN = 'test-token';
    process.env.PUBLIC_BASE_URL = 'http://localhost:3000';
    originalFetch = global.fetch;
  });

  after(() => {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value as any;
    }
  });

  beforeEach(() => {
    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);
    dbPath = makeTempDbPath();
    db = openDb(dbPath);
  });

  after(() => {
    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);
  });

  function requestJson(server: any, method: any, urlPath: any, { body, headers }: Unchecked = {}) {
    return new Promise<any>((resolve?: any, reject?: any) => {
      const { port } = server.address();
      const payload = body == null ? null : JSON.stringify(body);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: urlPath,
          method,
          headers: {
            ...(payload
              ? {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload),
                }
              : {}),
            ...headers,
          },
        },
        (res: any) => {
          const chunks: any[] = [];
          res.on('data', (chunk?: any) => chunks.push(chunk));
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        }
      );
      req.on('error', reject);
      if (payload) req.end(payload);
      else req.end();
    });
  }

  function cookieFromSetCookie(headerValue?: any) {
    const raw = headerValue;
    const list = Array.isArray(raw) ? raw : String(raw || '').split(/,(?=\s*[^;=]+=)/);
    const match = list
      .map((part?: any) => String(part).trim())
      .find((part?: any) => part.startsWith('bot_admin_session='));
    return match ? match.split(';')[0] : null;
  }

  function mockTicket(ticket?: any) {
    let current = { ...ticket };
    const calls: any[] = [];
    (global as any).fetch = async (url?: any, options?: any) => {
      const endpoint = String(url).split('/v1/')[1] || '';
      const body = options?.body ? JSON.parse(options.body) : {};
      calls.push({ endpoint, body });

      if (endpoint === 'Ticket/Get') {
        const rows = current ? [current] : [];
        return {
          ok: true,
          async json() {
            return {
              ok: true,
              result: rows,
              next_offset: rows.length,
              total: rows.length,
            };
          },
        };
      }

      if (endpoint === 'Ticket/Edit') {
        current = { ...current, ...body, id: current.id };
        return {
          ok: true,
          async json() {
            return { ok: true, result: { row_affected: 1, ids: [current.id] } };
          },
        };
      }

      if (endpoint === 'Ticket/SetStatus') {
        current = { ...current, status: body.status };
        return {
          ok: true,
          async json() {
            return { ok: true, result: { row_affected: 1, ids: [current.id] } };
          },
        };
      }

      if (endpoint === 'Ticket/SetResponsible') {
        current = { ...current, responsible_user_id: body.responsible_user_id };
        return {
          ok: true,
          async json() {
            return { ok: true, result: { row_affected: 1, ids: [current.id] } };
          },
        };
      }

      throw new Error(`Unexpected Regos endpoint: ${endpoint}`);
    };
    return { getCalls: () => calls };
  }

  async function loginEmployee(
    server?: any,
    { rights, regosUserId }: Unchecked = { rights: { tickets_edit: 1 } }
  ) {
    const login = `ticket.autoassign.${Math.floor(Math.random() * 1e6)}`;
    const employee = createEmployeeUser(db, {
      phone: `+99890${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
      displayName: 'Ticket Auto Assign',
      rights: { open_admin_dashboard: 1, ...rights },
      adminLogin: login,
      password: 'panel-secret',
    });
    if (regosUserId != null) {
      setBotUserRegosLink(db, employee.id, {
        regosUserId,
        regosLogin: login,
        regosFullName: 'Ticket Auto Assign',
      });
    }
    const loginRes = await requestJson(server, 'POST', '/bot-admin/api/login', {
      body: { login, password: 'panel-secret' },
    });
    assert.equal(loginRes.statusCode, 200);
    const cookie = cookieFromSetCookie(loginRes.headers['set-cookie']);
    assert.ok(cookie);
    return { cookie, employee, regosUserId };
  }

  async function withServer(run: (server: any) => Promise<void>) {
    const app = express();
    app.use('/bot-admin', createBotAdminRouter(db));
    const server = await new Promise<any>((resolve?: any) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      await run(server);
    } finally {
      await new Promise<any>((resolve?: any) => server.close(resolve));
    }
  }

  it('auto-assigns session REGOS user when Open → WaitingStaff and responsible empty', async () => {
    const mock = mockTicket({
      id: 401,
      subject: 'Open unassigned',
      description: 'Desc',
      direction: 'Inbound',
      status: 'Open',
      responsible_user_id: null,
    });

    await withServer(async (server) => {
      const { cookie } = await loginEmployee(server, {
        rights: { tickets_edit: 1 },
        regosUserId: 55,
      });
      const res = await requestJson(server, 'PATCH', '/bot-admin/api/tickets/401', {
        headers: { Cookie: cookie },
        body: { status: 'WaitingStaff' },
      });
      assert.equal(res.statusCode, 200);
      const ticket = JSON.parse(res.body).ticket;
      assert.equal(ticket.status, 'WaitingStaff');
      assert.equal(ticket.responsible_user_id, 55);

      const setResponsible = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetResponsible');
      const setStatus = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetStatus');
      assert.equal(setResponsible.length, 1);
      assert.equal(setResponsible[0].body.responsible_user_id, 55);
      assert.equal(setStatus.length, 1);
      assert.equal(setStatus[0].body.status, 'WaitingStaff');
    });
  });

  it('does not overwrite an existing responsible on Open → WaitingStaff', async () => {
    const mock = mockTicket({
      id: 402,
      subject: 'Open assigned',
      description: 'Desc',
      direction: 'Inbound',
      status: 'Open',
      responsible_user_id: 12,
    });

    await withServer(async (server) => {
      const { cookie } = await loginEmployee(server, {
        rights: { tickets_edit: 1 },
        regosUserId: 55,
      });
      const res = await requestJson(server, 'PATCH', '/bot-admin/api/tickets/402', {
        headers: { Cookie: cookie },
        body: { status: 'WaitingStaff' },
      });
      assert.equal(res.statusCode, 200);
      const ticket = JSON.parse(res.body).ticket;
      assert.equal(ticket.status, 'WaitingStaff');
      assert.equal(ticket.responsible_user_id, 12);

      const setResponsible = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetResponsible');
      assert.equal(setResponsible.length, 0);
      const setStatus = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetStatus');
      assert.equal(setStatus.length, 1);
    });
  });

  it('uses explicit responsible_user_id from body instead of session user', async () => {
    const mock = mockTicket({
      id: 403,
      subject: 'Open unassigned',
      description: 'Desc',
      direction: 'Inbound',
      status: 'Open',
      responsible_user_id: null,
    });

    await withServer(async (server) => {
      const { cookie } = await loginEmployee(server, {
        rights: { tickets_edit: 1 },
        regosUserId: 55,
      });
      const res = await requestJson(server, 'PATCH', '/bot-admin/api/tickets/403', {
        headers: { Cookie: cookie },
        body: { status: 'WaitingStaff', responsible_user_id: 77 },
      });
      assert.equal(res.statusCode, 200);
      const ticket = JSON.parse(res.body).ticket;
      assert.equal(ticket.status, 'WaitingStaff');
      assert.equal(ticket.responsible_user_id, 77);

      const setResponsible = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetResponsible');
      assert.equal(setResponsible.length, 1);
      assert.equal(setResponsible[0].body.responsible_user_id, 77);
    });
  });

  it('skips auto-assign when session has no REGOS user link', async () => {
    const mock = mockTicket({
      id: 404,
      subject: 'Open unassigned',
      description: 'Desc',
      direction: 'Inbound',
      status: 'Open',
      responsible_user_id: null,
    });

    await withServer(async (server) => {
      const { cookie } = await loginEmployee(server, {
        rights: { tickets_edit: 1 },
        regosUserId: null,
      });
      const res = await requestJson(server, 'PATCH', '/bot-admin/api/tickets/404', {
        headers: { Cookie: cookie },
        body: { status: 'WaitingStaff' },
      });
      assert.equal(res.statusCode, 200);
      const ticket = JSON.parse(res.body).ticket;
      assert.equal(ticket.status, 'WaitingStaff');
      assert.equal(ticket.responsible_user_id, null);

      const setResponsible = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetResponsible');
      assert.equal(setResponsible.length, 0);
      const setStatus = mock.getCalls().filter((c) => c.endpoint === 'Ticket/SetStatus');
      assert.equal(setStatus.length, 1);
    });
  });
});
