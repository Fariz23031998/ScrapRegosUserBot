import type { Unchecked } from '../types/unchecked';
import type { Db } from '../types/db';
import {
  getTelegramTicketSessionByTicketId,
  getTelegramTicketSessionByChatId,
} from '../db/telegram-ticket-sessions';
import { isChatAudio, isChatImage, isChatVideo } from '../ai/chat-media';

function resolveTelegramTicketSession(db: Db, ticket?: any, chatId?: any) {
  if (!db) return null;
  return (
    getTelegramTicketSessionByTicketId(db, ticket?.id) ||
    getTelegramTicketSessionByChatId(db, chatId || ticket?.chat_id)
  );
}

function fileBuffer(file?: any) {
  if (Buffer.isBuffer(file?.buffer) && file.buffer.length) return file.buffer;
  const data = String(file?.data || '').trim();
  if (!data) return null;
  try {
    const buffer = Buffer.from(data, 'base64');
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

function fileName(file?: any) {
  const name = String(file?.name || '').trim();
  if (name) return name;
  const extension = String(file?.extension || '')
    .trim()
    .replace(/^\./, '');
  return extension ? `file.${extension}` : 'file';
}

function fileContentType(file?: any) {
  const mime = String(file?.mime_type || file?.mime || '')
    .split(';')[0]
    .trim();
  return mime || undefined;
}

async function defaultSendTelegramCustomerFile(
  telegramId?: any,
  file?: any,
  sendOptions: Unchecked = {}
) {
  const { getOutboundBot } = require('./payment-notification') as typeof import('./payment-notification');
  const bot = getOutboundBot();
  if (!bot) throw new Error('no_bot');

  const buffer = fileBuffer(file);
  if (!buffer) throw new Error('empty_file');

  const filename = fileName(file);
  const contentType = fileContentType(file);
  const options: Unchecked = {};
  const captionText = String(sendOptions?.caption || '').trim();
  if (captionText) options.caption = captionText;
  const replyToId = Number(sendOptions?.reply_to_message_id);
  if (Number.isInteger(replyToId) && replyToId > 0) {
    options.reply_to_message_id = replyToId;
  }
  const fileOptions: Unchecked = { filename };
  if (contentType) fileOptions.contentType = contentType;

  if (isChatImage(file)) {
    await bot.sendPhoto(telegramId, buffer as any, options, fileOptions);
    return;
  }
  if (isChatAudio(file)) {
    const ext = String(file?.extension || '')
      .trim()
      .replace(/^\./, '')
      .toLowerCase();
    if (ext === 'ogg' || ext === 'oga' || ext === 'opus') {
      await bot.sendVoice(telegramId, buffer as any, options, fileOptions);
      return;
    }
    await bot.sendAudio(telegramId, buffer as any, options, fileOptions);
    return;
  }
  if (isChatVideo(file)) {
    await bot.sendVideo(telegramId, buffer as any, options, fileOptions);
    return;
  }
  await bot.sendDocument(telegramId, buffer as any, options, fileOptions);
}

/**
 * Best-effort delivery of staff-uploaded chat files to the linked Telegram client.
 */
async function deliverCustomerFilesToTelegram(
  db: Db,
  { ticket, chatId, files, replyToTelegramMessageId, deps = {} }: Unchecked = {}
) {
  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  if (!db || !list.length) return { sent: false, reason: 'no-files', sentCount: 0 };

  const session = resolveTelegramTicketSession(db, ticket, chatId);
  if (!session?.telegramId) return { sent: false, reason: 'no-session', sentCount: 0 };

  const replyToId = Number(replyToTelegramMessageId);
  const sendOptions: Unchecked = {};
  if (Number.isInteger(replyToId) && replyToId > 0) {
    sendOptions.reply_to_message_id = replyToId;
  }

  const send =
    deps.sendTelegramCustomerFile ||
    ((telegramId?: any, file?: any, options?: any) =>
      defaultSendTelegramCustomerFile(telegramId, file, options));

  let sentCount = 0;
  for (const file of list) {
    try {
      await send(session.telegramId, file, sendOptions);
      sentCount += 1;
    } catch (error: any) {
      console.error(
        `[telegram-ticket] failed to send file to Telegram ticket=${ticket?.id} name=${file?.name || '?'}:`,
        error?.message || error
      );
    }
  }

  return {
    sent: sentCount > 0,
    sentCount,
    telegramId: session.telegramId,
    reason: sentCount > 0 ? undefined : 'send-failed',
  };
}

export {
  resolveTelegramTicketSession,
  deliverCustomerFilesToTelegram,
  defaultSendTelegramCustomerFile,
};
