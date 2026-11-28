import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openDb } from '../src/db/partners-db';
import { upsertTelegramTicketSession } from '../src/db/telegram-ticket-sessions';
import { deliverCustomerFilesToTelegram } from '../src/bot/telegram-ticket-outbound';

let db: any = null;
let dbPath: any = null;

function removeDbFiles(filePath?: any) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${filePath}${suffix}`);
    } catch {
      // ignore
    }
  }
}

afterEach(() => {
  db?.close();
  db = null;
  if (dbPath) removeDbFiles(dbPath);
  dbPath = null;
});

describe('deliverCustomerFilesToTelegram', () => {
  it('sends each uploaded file to the linked Telegram session', async () => {
    dbPath = path.join(
      os.tmpdir(),
      `scrapregos-tg-outbound-${process.pid}-${Date.now()}.db`
    );
    db = openDb(dbPath);
    upsertTelegramTicketSession(db, {
      telegramId: 4242,
      ticketId: 99,
      chatId: 'chat-99',
      clientId: 1,
    });

    const sent: any[] = [];
    const result = await deliverCustomerFilesToTelegram(db, {
      ticket: { id: 99, chat_id: 'chat-99' },
      chatId: 'chat-99',
      files: [
        {
          name: 'photo.png',
          extension: 'png',
          mime_type: 'image/png',
          data: Buffer.from('img').toString('base64'),
        },
        {
          name: 'note.pdf',
          extension: 'pdf',
          mime_type: 'application/pdf',
          data: Buffer.from('pdf').toString('base64'),
        },
      ],
      deps: {
        sendTelegramCustomerFile: async (telegramId?: any, file?: any) => {
          sent.push({ telegramId, name: file.name });
        },
      },
    });

    assert.equal(result.sent, true);
    assert.equal(result.sentCount, 2);
    assert.deepEqual(sent, [
      { telegramId: 4242, name: 'photo.png' },
      { telegramId: 4242, name: 'note.pdf' },
    ]);
  });

  it('returns no-session when the ticket is not linked to Telegram', async () => {
    dbPath = path.join(
      os.tmpdir(),
      `scrapregos-tg-outbound-${process.pid}-${Date.now()}.db`
    );
    db = openDb(dbPath);
    const sent: any[] = [];
    const result = await deliverCustomerFilesToTelegram(db, {
      ticket: { id: 1, chat_id: 'chat-1' },
      files: [{ name: 'a.png', extension: 'png', data: Buffer.from('x').toString('base64') }],
      deps: {
        sendTelegramCustomerFile: async (...args: any[]) => {
          sent.push(args);
        },
      },
    });
    assert.equal(result.sent, false);
    assert.equal(result.reason, 'no-session');
    assert.deepEqual(sent, []);
  });

  it('passes reply_to_message_id when replying to a telegram client message', async () => {
    dbPath = path.join(
      os.tmpdir(),
      `scrapregos-tg-outbound-reply-${process.pid}-${Date.now()}.db`
    );
    db = openDb(dbPath);
    upsertTelegramTicketSession(db, {
      telegramId: 4242,
      ticketId: 99,
      chatId: 'chat-99',
      clientId: 1,
    });

    const sent: any[] = [];
    const result = await deliverCustomerFilesToTelegram(db, {
      ticket: { id: 99, chat_id: 'chat-99' },
      chatId: 'chat-99',
      replyToTelegramMessageId: 321,
      files: [
        {
          name: 'photo.png',
          extension: 'png',
          mime_type: 'image/png',
          data: Buffer.from('img').toString('base64'),
        },
      ],
      deps: {
        sendTelegramCustomerFile: async (telegramId?: any, file?: any, options?: any) => {
          sent.push({ telegramId, name: file.name, options });
        },
      },
    });

    assert.equal(result.sent, true);
    assert.deepEqual(sent, [
      {
        telegramId: 4242,
        name: 'photo.png',
        options: { reply_to_message_id: 321 },
      },
    ]);
  });
});
