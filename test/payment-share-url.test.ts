import type { Unchecked } from '../src/types/unchecked';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { openDb, createOrder, setOrderPaymeReceiptId } from '../src/db/partners-db';
import * as realPaymeApi from '../src/payments/payme-api';
import * as realPaymentNotification from '../src/bot/payment-notification';
// Ensure CommonJS cache entries exist for installMocks.
require('../src/payments/payme-api');
require('../src/bot/payment-notification');
require('../src/payments/payme-receipts');
require('../src/payments/click');
require('../src/payments/payments-api');

const paymeApiPath = require.resolve('../src/payments/payme-api');
const paymeReceiptsPath = require.resolve('../src/payments/payme-receipts');
const paymentNotificationPath = require.resolve('../src/bot/payment-notification');
const paymentsApiPath = require.resolve('../src/payments/payments-api');
const clickPath = require.resolve('../src/payments/click');

function makeTempDbPath() {
  return path.join(
    os.tmpdir(),
    `scrapregos-share-url-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`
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

function installMocks({ createReceipt, checkReceipt }: Unchecked = {}) {
  require!.cache[paymeApiPath]!.exports = {
    ...realPaymeApi,
    checkReceipt:
      checkReceipt ||
      (async () => ({ state: realPaymeApi.RECEIPT_STATE_OPEN })),
    createReceipt:
      createReceipt ||
      (async () => {
        throw new Error('createReceipt not mocked');
      }),
  };
  require!.cache[paymentNotificationPath]!.exports = {
    ...realPaymentNotification,
    notifyCreatorOrderPaid: async () => ({ sent: true }),
  };

  delete require.cache[paymeReceiptsPath];
  delete require.cache[clickPath];
  delete require.cache[paymentsApiPath];

  return require('../src/payments/payments-api') as typeof import('../src/payments/payments-api');
}

function restoreModules() {
  require!.cache[paymeApiPath]!.exports = realPaymeApi;
  require!.cache[paymentNotificationPath]!.exports = realPaymentNotification;
  delete require.cache[paymeReceiptsPath];
  delete require.cache[clickPath];
  delete require.cache[paymentsApiPath];
  require('../src/payments/payments-api');
}

describe('resolvePaymentShareUrl / direct Payme links', () => {
  let dbPath: any;
  let db: any;
  let previousEnv: any;

  before(() => {
    previousEnv = {
      PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
      PAYME_TEST_MODE: process.env.PAYME_TEST_MODE,
      ENABLE_CLICK_PAYMENT: process.env.ENABLE_CLICK_PAYMENT,
      ENABLE_DIRECT_PAYME_LINKS: process.env.ENABLE_DIRECT_PAYME_LINKS,
      CLICK_SERVICE_ID: process.env.CLICK_SERVICE_ID,
      CLICK_MERCHANT_ID: process.env.CLICK_MERCHANT_ID,
      CLICK_MERCHANT_USER_ID: process.env.CLICK_MERCHANT_USER_ID,
    };
  });

  after(() => {
    restoreModules();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value as any;
    }
    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);
  });

  beforeEach(() => {
    process.env.PUBLIC_BASE_URL = 'https://aserver.tech';
    process.env.PAYME_TEST_MODE = '1';
    process.env.ENABLE_CLICK_PAYMENT = '0';
    delete process.env.ENABLE_DIRECT_PAYME_LINKS;
    delete process.env.CLICK_SERVICE_ID;
    delete process.env.CLICK_MERCHANT_ID;
    delete process.env.CLICK_MERCHANT_USER_ID;

    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);
    dbPath = makeTempDbPath();
    db = openDb(dbPath);
  });

  function makeOrder() {
    return createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 777,
      botUserPhone: '+998901000001',
      clientPhone: '+998901112233',
      clientType: 'partner',
      amount: 50000,
      paymentProvider: 'payme',
      metadata: null,
    });
  }

  it('isDirectPaymeLinksEnabled requires flag and disabled Click', () => {
    process.env.ENABLE_DIRECT_PAYME_LINKS = '1';
    process.env.ENABLE_CLICK_PAYMENT = '0';
    let api = installMocks();
    assert.equal(api.isDirectPaymeLinksEnabled(), true);

    process.env.ENABLE_CLICK_PAYMENT = '1';
    process.env.CLICK_SERVICE_ID = '1';
    process.env.CLICK_MERCHANT_ID = '2';
    process.env.CLICK_MERCHANT_USER_ID = '3';
    api = installMocks();
    assert.equal(api.isDirectPaymeLinksEnabled(), false);

    process.env.ENABLE_DIRECT_PAYME_LINKS = '0';
    process.env.ENABLE_CLICK_PAYMENT = '0';
    api = installMocks();
    assert.equal(api.isDirectPaymeLinksEnabled(), false);
  });

  it('returns page URL when direct links are off', async () => {
    const order = makeOrder();
    const api = installMocks({
      createReceipt: async () => {
        throw new Error('createReceipt must not be called');
      },
    });

    const url = await api.resolvePaymentShareUrl(db, order);
    assert.equal(url, `https://aserver.tech/pay?order_id=${order!.id}`);
  });

  it('returns page URL when Click is enabled even if direct flag is on', async () => {
    process.env.ENABLE_DIRECT_PAYME_LINKS = '1';
    process.env.ENABLE_CLICK_PAYMENT = '1';
    process.env.CLICK_SERVICE_ID = '1';
    process.env.CLICK_MERCHANT_ID = '2';
    process.env.CLICK_MERCHANT_USER_ID = '3';

    const order = makeOrder();
    const api = installMocks({
      createReceipt: async () => {
        throw new Error('createReceipt must not be called');
      },
    });

    const url = await api.resolvePaymentShareUrl(db, order);
    assert.equal(url, `https://aserver.tech/pay?order_id=${order!.id}`);
  });

  it('returns Payme checkout URL when direct links are enabled', async () => {
    process.env.ENABLE_DIRECT_PAYME_LINKS = '1';
    const order = makeOrder();
    const receiptId = 'receipt-direct-1';

    const api = installMocks({
      createReceipt: async () => ({ _id: receiptId }),
    });

    const url = await api.resolvePaymentShareUrl(db, order);
    assert.equal(url, `https://test.paycom.uz/${receiptId}`);
    assert.equal(api.paymentShareLinkLabel(url), 'Оплатить');
  });

  it('falls back to page URL when Payme receipt creation fails', async () => {
    process.env.ENABLE_DIRECT_PAYME_LINKS = '1';
    const order = makeOrder();

    const api = installMocks({
      createReceipt: async () => {
        throw new Error('Payme unavailable');
      },
    });

    const url = await api.resolvePaymentShareUrl(db, order);
    assert.equal(url, `https://aserver.tech/pay?order_id=${order!.id}`);
    assert.equal(api.paymentShareLinkLabel(url), 'Страница оплаты');
  });

  it('formatPaymentShareUrl reuses existing receipt without creating', () => {
    process.env.ENABLE_DIRECT_PAYME_LINKS = '1';
    const order = makeOrder();
    const receiptId = 'receipt-existing-1';
    setOrderPaymeReceiptId(db, order!.id, receiptId, Date.now());
    const withReceipt = { ...order, payme_receipt_id: receiptId };

    const api = installMocks({
      createReceipt: async () => {
        throw new Error('createReceipt must not be called');
      },
    });

    assert.equal(api.formatPaymentShareUrl(withReceipt), `https://test.paycom.uz/${receiptId}`);
    assert.equal(
      api.formatPaymentShareUrl(order),
      `https://aserver.tech/pay?order_id=${order!.id}`
    );
  });
});
