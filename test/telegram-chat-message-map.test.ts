import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openDb } from '../src/db/partners-db';
import {
  upsertTelegramChatMessageMap,
  getTelegramChatMessageMapByRegosId,
  listTelegramChatMessageMapsByChatId,
  listInboundTelegramReplyableMessageIds,
} from '../src/db/telegram-chat-message-map';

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

describe('telegram_chat_message_map', () => {
  it('upserts and looks up by regos message id', () => {
    dbPath = path.join(
      os.tmpdir(),
      `scrapregos-tg-msg-map-${process.pid}-${Date.now()}.db`
    );
    db = openDb(dbPath);

    const row = upsertTelegramChatMessageMap(db, {
      regosMessageId: 'msg-1',
      regosChatId: 'chat-1',
      ticketId: 10,
      telegramChatId: 555,
      telegramMessageId: 99,
      direction: 'inbound',
    });
    assert.equal(row!.regosMessageId, 'msg-1');
    assert.equal(row!.telegramMessageId, 99);
    assert.equal(row!.telegramChatId, 555);
    assert.equal(row!.ticketId, 10);
    assert.equal(row!.direction, 'inbound');

    assert.equal(getTelegramChatMessageMapByRegosId(db, 'msg-1')!.telegramMessageId, 99);
    assert.equal(getTelegramChatMessageMapByRegosId(db, 'missing'), null);

    upsertTelegramChatMessageMap(db, {
      regosMessageId: 'msg-1',
      regosChatId: 'chat-1',
      ticketId: 10,
      telegramChatId: 555,
      telegramMessageId: 100,
      direction: 'inbound',
    });
    assert.equal(getTelegramChatMessageMapByRegosId(db, 'msg-1')!.telegramMessageId, 100);
  });

  it('lists inbound replyable ids for a chat', () => {
    dbPath = path.join(
      os.tmpdir(),
      `scrapregos-tg-msg-map-list-${process.pid}-${Date.now()}.db`
    );
    db = openDb(dbPath);

    upsertTelegramChatMessageMap(db, {
      regosMessageId: 'in-1',
      regosChatId: 'chat-a',
      telegramChatId: 1,
      telegramMessageId: 11,
      direction: 'inbound',
    });
    upsertTelegramChatMessageMap(db, {
      regosMessageId: 'out-1',
      regosChatId: 'chat-a',
      telegramChatId: 1,
      telegramMessageId: 12,
      direction: 'outbound',
    });
    upsertTelegramChatMessageMap(db, {
      regosMessageId: 'in-other',
      regosChatId: 'chat-b',
      telegramChatId: 2,
      telegramMessageId: 21,
      direction: 'inbound',
    });

    const replyable = listInboundTelegramReplyableMessageIds(db, 'chat-a');
    assert.deepEqual([...replyable].sort(), ['in-1']);
    assert.equal(listTelegramChatMessageMapsByChatId(db, 'chat-a').length, 2);
  });
});
