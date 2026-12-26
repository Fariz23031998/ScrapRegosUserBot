import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  OWNER_REQUIRED_MESSAGE,
  sendTelegramFromCli,
  sendTelegramPaymentMessage,
} from '../src/telegram-mtproto/owner';

'use strict';

const ENV_KEYS = [
  'TELEGRAM_MTPROTO_OWNER',
  'TELEGRAM_MTPROTO_INTERNAL_TOKEN',
  'TELEGRAM_MTPROTO_ALLOW_DIRECT',
  'CLICK_SERVER_PORT',
];

describe('Telegram MTProto owner routing', () => {
  let previousEnv: any;

  before(() => {
    previousEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  });

  after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value as string;
    }
  });

  beforeEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
    process.env.CLICK_SERVER_PORT = '3456';
    process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN = 'secret-token';
  });

  it('sends through the owner HTTP API when this process is not the owner', async () => {
    const calls: any[] = [];
    const result = await sendTelegramPaymentMessage(
      { phone: '998901112233', text: 'Pay here', withGreeting: true },
      {
        fetchFn: async (url: string, options: any) => {
          calls.push({ url, options });
          return {
            ok: true,
            status: 200,
            json: async () => ({
              sent: true,
              recipient: '+998901112233',
              userId: '42',
              method: 'resolve_phone',
            }),
          };
        },
      }
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://127.0.0.1:3456/internal/mtproto/send');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer secret-token');
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      phone: '998901112233',
      text: 'Pay here',
      withGreeting: true,
      parseMode: 'html',
    });
    assert.equal(result.sent, true);
    assert.equal(result.userId, '42');
  });

  it('uses the local GramJS sender in the owner process', async () => {
    process.env.TELEGRAM_MTPROTO_OWNER = '1';
    const sent: any[] = [];
    const result = await sendTelegramPaymentMessage(
      { phone: '998901112233', text: 'Pay here' },
      {
        fetchFn: async () => {
          throw new Error('owner process must not call HTTP');
        },
        localDeps: {
          getClientFn: async () => ({
            sendMessage: async (_peer: any, options: any) => {
              sent.push(options);
            },
          }),
          resolveUserByPhoneFn: async () => ({
            user: { id: 7, accessHash: 8 },
            method: 'resolve_phone',
          }),
        },
      }
    );

    assert.equal(result.sent, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].message, 'Pay here');
  });

  it('CLI uses the owner API when the server is reachable', async () => {
    let localCalls = 0;
    const result = await sendTelegramFromCli(
      { phone: '998901112233', text: 'Test' },
      {
        ownerReachableFn: async () => true,
        viaOwnerFn: async (payload: any) => ({
          sent: true,
          recipient: payload.phone,
          userId: '9',
          method: 'owner',
        }),
        localSendFn: async () => {
          localCalls += 1;
          return { sent: true };
        },
      }
    );

    assert.equal(result.userId, '9');
    assert.equal(localCalls, 0);
  });

  it('CLI refuses a direct GramJS connect when the owner is running', async () => {
    let localCalls = 0;
    await sendTelegramFromCli(
      { phone: '998901112233', text: 'Test' },
      {
        ownerReachableFn: async () => true,
        viaOwnerFn: async () => ({ sent: true, recipient: '+998901112233' }),
        localSendFn: async () => {
          localCalls += 1;
        },
        allowDirect: true,
      }
    );
    assert.equal(localCalls, 0);
  });

  it('CLI refuses a direct GramJS connect when the owner is down and direct mode is off', async () => {
    await assert.rejects(
      () =>
        sendTelegramFromCli(
          { phone: '998901112233', text: 'Test' },
          {
            ownerReachableFn: async () => false,
            localSendFn: async () => ({ sent: true }),
            allowDirect: false,
          }
        ),
      (err: any) => err.message === OWNER_REQUIRED_MESSAGE
    );
  });
});
