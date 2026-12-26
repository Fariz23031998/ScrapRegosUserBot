import type { Request, Response } from 'express';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import {
  isLoopbackAddress,
  isLoopbackRequest,
  registerMtprotoInternalRoutes,
} from '../src/telegram-mtproto/internal-api';

'use strict';

function request(server: any, { token, body, headers = {} }: any = {}) {
  return new Promise<any>((resolve, reject) => {
    const { port } = server.address();
    const payload = JSON.stringify(body ?? {});
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/internal/mtproto/send',
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Connection: 'close',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            statusCode: res.statusCode,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
          })
        );
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function listen(app: any) {
  const server = http.createServer(app);
  return new Promise<any>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

describe('Telegram MTProto internal API', () => {
  let previousToken: string | undefined;
  let server: any;
  let sendCalls: any[];

  before(() => {
    previousToken = process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN;
  });

  after(() => {
    if (previousToken === undefined) delete process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN;
    else process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN = previousToken;
  });

  beforeEach(() => {
    process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN = 'secret-token';
    sendCalls = [];
  });

  async function startServer() {
    const app = express();
    app.use(express.json());
    registerMtprotoInternalRoutes(app, {
      sendFn: async (payload: any) => {
        sendCalls.push(payload);
        return {
          sent: true,
          recipient: '+998901112233',
          userId: '42',
          method: 'resolve_phone',
        };
      },
    });
    server = await listen(app);
  }

  async function stopServer() {
    if (!server) return;
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }

  it('treats IPv4, IPv6, and mapped loopback addresses as local', () => {
    assert.equal(isLoopbackAddress('127.0.0.1'), true);
    assert.equal(isLoopbackAddress('::1'), true);
    assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackAddress('8.8.8.8'), false);
    assert.equal(isLoopbackRequest({ socket: { remoteAddress: '10.0.0.8' } }), false);
    assert.equal(isLoopbackRequest({ socket: { remoteAddress: '127.0.0.1' } }), true);
  });

  it('rejects a missing token', async () => {
    await startServer();
    try {
      const res = await request(server, {
        body: { phone: '998901112233', text: 'Pay' },
      });
      assert.equal(res.statusCode, 401);
      assert.equal(sendCalls.length, 0);
    } finally {
      await stopServer();
    }
  });

  it('rejects an invalid token', async () => {
    await startServer();
    try {
      const res = await request(server, {
        token: 'wrong',
        body: { phone: '998901112233', text: 'Pay' },
      });
      assert.equal(res.statusCode, 401);
      assert.equal(sendCalls.length, 0);
    } finally {
      await stopServer();
    }
  });

  it('rejects requests when the internal token is not configured', async () => {
    delete process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN;
    await startServer();
    try {
      const res = await request(server, {
        token: 'secret-token',
        body: { phone: '998901112233', text: 'Pay' },
      });
      assert.equal(res.statusCode, 503);
      assert.equal(sendCalls.length, 0);
    } finally {
      await stopServer();
    }
  });

  it('sends through the owner client when the token is valid', async () => {
    await startServer();
    try {
      const res = await request(server, {
        token: 'secret-token',
        body: { phone: '998901112233', text: 'Pay', withGreeting: true },
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.sent, true);
      assert.equal(sendCalls.length, 1);
      assert.equal(sendCalls[0].withGreeting, true);
    } finally {
      await stopServer();
    }
  });

  it('returns 403 for a non-loopback request handler input', async () => {
    const req = {
      socket: { remoteAddress: '203.0.113.10' },
      headers: { authorization: 'Bearer secret-token' },
      body: { phone: '998901112233', text: 'Pay' },
    } as unknown as Request;
    let statusCode = 0;
    let payload: any = null;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: any) {
        payload = body;
        return this;
      },
    } as unknown as Response;

    const app = {
      post(_path: string, handler: any) {
        return handler(req, res);
      },
    };
    await registerMtprotoInternalRoutes(app, {
      sendFn: async () => {
        throw new Error('must not send');
      },
    });
    assert.equal(statusCode, 403);
    assert.match(String(payload?.message || ''), /loopback/i);
  });
});
