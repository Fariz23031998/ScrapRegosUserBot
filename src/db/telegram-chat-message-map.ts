import type { Db } from '../types/db';

function ensureTelegramChatMessageMapTable(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS telegram_chat_message_map (
      regos_message_id TEXT PRIMARY KEY,
      regos_chat_id TEXT NOT NULL,
      ticket_id INTEGER,
      telegram_chat_id INTEGER NOT NULL,
      telegram_message_id INTEGER NOT NULL,
      direction TEXT NOT NULL DEFAULT 'inbound',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_telegram_chat_message_map_chat_id
      ON telegram_chat_message_map(regos_chat_id);
    CREATE INDEX IF NOT EXISTS idx_telegram_chat_message_map_ticket_id
      ON telegram_chat_message_map(ticket_id);
  `);
}

function mapRow(row?: any) {
  if (!row) return null;
  return {
    regosMessageId: String(row.regos_message_id),
    regosChatId: String(row.regos_chat_id),
    ticketId:
      row.ticket_id == null || row.ticket_id === '' ? null : Number(row.ticket_id),
    telegramChatId: Number(row.telegram_chat_id),
    telegramMessageId: Number(row.telegram_message_id),
    direction: String(row.direction || 'inbound'),
    createdAt: row.created_at || null,
  };
}

function upsertTelegramChatMessageMap(db: Db, input: any = {}) {
  ensureTelegramChatMessageMapTable(db);
  const regosMessageId = String(
    input.regosMessageId ?? input.regos_message_id ?? ''
  ).trim();
  const regosChatId = String(input.regosChatId ?? input.regos_chat_id ?? '').trim();
  const telegramChatId = Number(input.telegramChatId ?? input.telegram_chat_id);
  const telegramMessageId = Number(
    input.telegramMessageId ?? input.telegram_message_id
  );
  if (!regosMessageId) throw new Error('INVALID_REGOS_MESSAGE_ID');
  if (!regosChatId) throw new Error('INVALID_REGOS_CHAT_ID');
  if (!Number.isInteger(telegramChatId) || telegramChatId === 0) {
    throw new Error('INVALID_TELEGRAM_CHAT_ID');
  }
  if (!Number.isInteger(telegramMessageId) || telegramMessageId <= 0) {
    throw new Error('INVALID_TELEGRAM_MESSAGE_ID');
  }

  const ticketRaw = input.ticketId ?? input.ticket_id;
  const ticketId =
    ticketRaw == null || ticketRaw === ''
      ? null
      : Number(ticketRaw);
  if (ticketId != null && (!Number.isInteger(ticketId) || ticketId <= 0)) {
    throw new Error('INVALID_TICKET_ID');
  }

  const direction = String(input.direction || 'inbound').trim() || 'inbound';

  db.prepare(
    `INSERT INTO telegram_chat_message_map (
       regos_message_id, regos_chat_id, ticket_id, telegram_chat_id,
       telegram_message_id, direction, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(regos_message_id) DO UPDATE SET
       regos_chat_id = excluded.regos_chat_id,
       ticket_id = excluded.ticket_id,
       telegram_chat_id = excluded.telegram_chat_id,
       telegram_message_id = excluded.telegram_message_id,
       direction = excluded.direction`
  ).run(
    regosMessageId,
    regosChatId,
    ticketId,
    telegramChatId,
    telegramMessageId,
    direction
  );

  return getTelegramChatMessageMapByRegosId(db, regosMessageId);
}

function getTelegramChatMessageMapByRegosId(db: Db, regosMessageId?: any) {
  ensureTelegramChatMessageMapTable(db);
  const id = String(regosMessageId || '').trim();
  if (!id) return null;
  const row = db
    .prepare(
      `SELECT regos_message_id, regos_chat_id, ticket_id, telegram_chat_id,
              telegram_message_id, direction, created_at
       FROM telegram_chat_message_map
       WHERE regos_message_id = ?`
    )
    .get(id);
  return mapRow(row);
}

function listTelegramChatMessageMapsByChatId(db: Db, regosChatId?: any) {
  ensureTelegramChatMessageMapTable(db);
  const chatId = String(regosChatId || '').trim();
  if (!chatId) return [];
  const rows = db
    .prepare(
      `SELECT regos_message_id, regos_chat_id, ticket_id, telegram_chat_id,
              telegram_message_id, direction, created_at
       FROM telegram_chat_message_map
       WHERE regos_chat_id = ?
       ORDER BY created_at ASC`
    )
    .all(chatId);
  return (rows || []).map(mapRow).filter(Boolean);
}

function listInboundTelegramReplyableMessageIds(db: Db, regosChatId?: any) {
  ensureTelegramChatMessageMapTable(db);
  const chatId = String(regosChatId || '').trim();
  if (!chatId) return new Set<string>();
  const rows = db
    .prepare(
      `SELECT regos_message_id
       FROM telegram_chat_message_map
       WHERE regos_chat_id = ? AND direction = 'inbound'`
    )
    .all(chatId);
  return new Set(
    (rows || [])
      .map((row?: any) => String(row?.regos_message_id || '').trim())
      .filter(Boolean)
  );
}

export {
  ensureTelegramChatMessageMapTable,
  upsertTelegramChatMessageMap,
  getTelegramChatMessageMapByRegosId,
  listTelegramChatMessageMapsByChatId,
  listInboundTelegramReplyableMessageIds,
};
