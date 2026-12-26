import type { Request, Response } from 'express';
import type { Unchecked } from '../types/unchecked';
import { getMtprotoInternalToken } from './owner';
import { sendTelegramByPhone } from './client';

'use strict';

function normalizeRemoteAddress(addr?: any) {
  const raw = String(addr || '').trim().toLowerCase();
  if (raw.startsWith('::ffff:')) return raw.slice(7);
  return raw;
}

function isLoopbackAddress(addr?: any) {
  const ip = normalizeRemoteAddress(addr);
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function isLoopbackRequest(req?: any) {
  return isLoopbackAddress(req?.socket?.remoteAddress || req?.ip);
}

function readBearerToken(req?: any) {
  const header = String(req?.headers?.authorization || '').trim();
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function registerMtprotoInternalRoutes(app?: any, { sendFn = sendTelegramByPhone }: Unchecked = {}) {
  app.post('/internal/mtproto/send', async (req: Request, res: Response) => {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ message: 'MTProto owner accepts loopback requests only.' });
    }

    const expected = getMtprotoInternalToken();
    if (!expected) {
      return res.status(503).json({ message: 'TELEGRAM_MTPROTO_INTERNAL_TOKEN is not configured.' });
    }
    if (readBearerToken(req) !== expected) {
      return res.status(401).json({ message: 'Invalid MTProto internal token.' });
    }

    const phone = req.body?.phone;
    const text = req.body?.text;
    const withGreeting = Boolean(req.body?.withGreeting);
    const parseMode = req.body?.parseMode;

    try {
      const result = await sendFn({ phone, text, withGreeting, parseMode });
      return res.json(result);
    } catch (err: any) {
      console.error('[MTProto] Internal send failed:', err.message);
      return res.status(502).json({ message: err.message || 'MTProto send failed' });
    }
  });
}

export {
  normalizeRemoteAddress,
  isLoopbackAddress,
  isLoopbackRequest,
  readBearerToken,
  registerMtprotoInternalRoutes,
};
