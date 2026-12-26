import type { Unchecked } from '../types/unchecked';
import {
  isTelegramMtprotoOwnerProcess,
  sendTelegramByPhone as sendTelegramByPhoneLocal,
} from './client';

'use strict';

const DEFAULT_OWNER_TIMEOUT_MS = 60000;

function getMtprotoOwnerPort() {
  const raw = Number(process.env.CLICK_SERVER_PORT || 3000);
  return Number.isInteger(raw) && raw > 0 ? raw : 3000;
}

function getMtprotoOwnerBaseUrl() {
  return `http://127.0.0.1:${getMtprotoOwnerPort()}`;
}

function getMtprotoInternalToken() {
  return process.env.TELEGRAM_MTPROTO_INTERNAL_TOKEN?.trim() || '';
}

async function sendTelegramByPhoneViaOwner(
  payload: Unchecked,
  { fetchFn = fetch, timeoutMs = DEFAULT_OWNER_TIMEOUT_MS }: Unchecked = {}
) {
  const token = getMtprotoInternalToken();
  if (!token) {
    throw new Error(
      'TELEGRAM_MTPROTO_INTERNAL_TOKEN is required for MTProto sends outside scrapregos-server'
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(`${getMtprotoOwnerBaseUrl()}/internal/mtproto/send`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        phone: payload.phone,
        text: payload.text,
        withGreeting: Boolean(payload.withGreeting),
        parseMode: payload.parseMode == null ? 'html' : payload.parseMode,
      }),
      signal: controller.signal,
    });

    let body: any = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (!response.ok) {
      throw new Error(body?.message || `MTProto owner send failed (${response.status})`);
    }
    if (!body?.sent) {
      throw new Error(body?.message || 'MTProto owner did not send the message');
    }
    return body;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('MTProto owner send timed out');
    }
    if (err?.cause?.code === 'ECONNREFUSED' || /fetch failed|ECONNREFUSED/i.test(String(err?.message || ''))) {
      throw new Error('MTProto owner is unavailable; start scrapregos-server');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegramPaymentMessage(payload: Unchecked, deps: Unchecked = {}) {
  if (isTelegramMtprotoOwnerProcess()) {
    return sendTelegramByPhoneLocal(payload, deps.localDeps);
  }
  return sendTelegramByPhoneViaOwner(payload, deps);
}

const OWNER_REQUIRED_MESSAGE =
  'scrapregos-server is not running, so telegram:send will not open a second MTProto connection. Start the server, or set TELEGRAM_MTPROTO_ALLOW_DIRECT=1 only when both scrapregos-server and scrapregos-bot are stopped.';

async function sendTelegramFromCli(
  payload: Unchecked,
  {
    ownerReachableFn = isMtprotoOwnerReachable,
    viaOwnerFn = sendTelegramByPhoneViaOwner,
    localSendFn,
    allowDirect = process.env.TELEGRAM_MTPROTO_ALLOW_DIRECT?.trim() === '1',
  }: Unchecked = {}
) {
  if (await ownerReachableFn()) {
    return viaOwnerFn(payload);
  }
  if (!allowDirect) {
    throw new Error(OWNER_REQUIRED_MESSAGE);
  }
  if (typeof localSendFn !== 'function') {
    throw new Error('Direct MTProto send is not available');
  }
  return localSendFn(payload);
}

async function isMtprotoOwnerReachable({ fetchFn = fetch, timeoutMs = 2000 }: Unchecked = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(`${getMtprotoOwnerBaseUrl()}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    return Boolean(response?.ok);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export {
  DEFAULT_OWNER_TIMEOUT_MS,
  getMtprotoOwnerPort,
  getMtprotoOwnerBaseUrl,
  getMtprotoInternalToken,
  sendTelegramByPhoneViaOwner,
  sendTelegramPaymentMessage,
  isMtprotoOwnerReachable,
  sendTelegramFromCli,
  OWNER_REQUIRED_MESSAGE,
};
