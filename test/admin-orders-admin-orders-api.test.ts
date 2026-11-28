import type { Unchecked } from '../src/types/unchecked';
import type { Response } from 'express';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import crypto from 'crypto';
import {
  openDb,
  createOrder,
  getOrderById,
  listOrders,
  markOrderPaid,
  setOrderPaymeReceiptId,
} from '../src/db/partners-db';
import { createEmployeeUser, linkEmployeeTelegram, getUserRights, migrateBotUsersSchema } from '../src/db/bot-users-db';
import { createBotAdminRouter } from '../src/admin/bot-admin';
import { createDashboardLoginToken } from '../src/admin/dashboard-login-tokens';
import { createAccount, getAccount } from '../src/db/accounts';
import { listAccountPayments } from '../src/db/account-payments';
import { createPaymentType, listPaymentTypes } from '../src/db/payment-types';
import {
  PRODUCT_TYPE,
  activateTechnicalSupportFromOrder,
  getSubscriptionOrderByExternalId,
} from '../src/db/technical-support';

function makeTempDbPath() {
  return path.join(
    os.tmpdir(),
    `scrapregos-admin-orders-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`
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

function request(server: any, method: any, urlPath: any, { headers = {}, body = null }: Unchecked = {}) {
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
          Accept: 'application/json',
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res: any) => {
        const chunks: any[] = [];
        res.on('data', (chunk?: any) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        );
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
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


describe('admin orders API', () => {
  let dbPath: any;
  let db: any;
  let server: any;
  let previousEnv: any;

  let originalFetch: any;

  before(() => {
    previousEnv = {
      BOT_ADMIN_LOGIN: process.env.BOT_ADMIN_LOGIN,
      BOT_ADMIN_PASSWORD: process.env.BOT_ADMIN_PASSWORD,
      PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
      PAYME_MERCHANT_ID: process.env.PAYME_MERCHANT_ID,
      PAYME_SECRET_KEY: process.env.PAYME_SECRET_KEY,
      PAYME_TEST_KEY: process.env.PAYME_TEST_KEY,
      PAYME_TEST_MODE: process.env.PAYME_TEST_MODE,
      ENABLE_DIRECT_PAYME_LINKS: process.env.ENABLE_DIRECT_PAYME_LINKS,
      ENABLE_CLICK_PAYMENT: process.env.ENABLE_CLICK_PAYMENT,
    };
    process.env.BOT_ADMIN_LOGIN = 'admin';
    process.env.BOT_ADMIN_PASSWORD = 'test-password';
    process.env.PUBLIC_BASE_URL = 'http://127.0.0.1';
    process.env.PAYME_MERCHANT_ID = 'test-merchant';
    process.env.PAYME_SECRET_KEY = 'test-secret';
    process.env.PAYME_TEST_KEY = 'test-key';
    process.env.PAYME_TEST_MODE = '1';
    process.env.ENABLE_CLICK_PAYMENT = '0';
    originalFetch = global.fetch;
  });

  after(() => {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value as any;
    }
  });

  beforeEach(async () => {
    global.fetch = originalFetch;
    if (server) {
      await new Promise<any>((resolve?: any) => server.close(resolve));
      server = null;
    }
    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);

    dbPath = makeTempDbPath();
    db = openDb(dbPath);

    const app = express();
    app.use('/bot-admin', createBotAdminRouter(db));
    server = await new Promise<any>((resolve?: any) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
  });

  after(async () => {
    if (server) {
      await new Promise<any>((resolve?: any) => server.close(resolve));
      server = null;
    }
    if (db) {
      db.close();
      db = null;
    }
    if (dbPath) removeDbFiles(dbPath);
  });

  async function loginPassword() {
    const loginRes = await request(server, 'POST', '/bot-admin/api/login', {
      body: { login: 'admin', password: 'test-password' },
    });
    assert.equal(loginRes.statusCode, 200);
    const cookie = cookieFromSetCookie(loginRes.headers['set-cookie']);
    assert.ok(cookie);
    return cookie;
  }

  async function loginEmployee(rights?: any) {
    const telegramId = 700000 + Math.floor(Math.random() * 100000);
    const employee = createEmployeeUser(db, {
      phone: `+99890${String(telegramId).slice(-7)}`,
      displayName: 'Orders Tester',
      rights: { open_admin_dashboard: 1, ...rights },
    });
    linkEmployeeTelegram(db, employee.id, telegramId, {});
    const token = createDashboardLoginToken(db, telegramId).rawToken;
    const auth = await request(
      server,
      'GET',
      `/bot-admin/auth/telegram?token=${encodeURIComponent(token)}`
    );
    assert.equal(auth.statusCode, 302);
    const cookie = cookieFromSetCookie(auth.headers['set-cookie']);
    assert.ok(cookie);
    return { cookie, telegramId, employee };
  }

  it('requires orders_read for the list and each granular right for its action', async () => {
    createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998902222222',
      amount: 15000,
    });

    const readOnly = await loginEmployee({ orders_read: 1 });
    const listOk = await request(server, 'GET', '/bot-admin/api/orders', {
      headers: { Cookie: readOnly.cookie },
    });
    assert.equal(listOk.statusCode, 200);
    const listBody = JSON.parse(listOk.body);
    assert.equal(listBody.total, 1);
    assert.equal(listBody.orders.length, 1);

    const pendingId = listBody.orders[0].id;
    for (const action of ['delete', 'paid-cash', 'renotify', 'delete-cash']) {
      const denied = await request(server, 'POST', `/bot-admin/api/orders/${pendingId}/${action}`, {
        headers: { Cookie: readOnly.cookie },
      });
      assert.equal(denied.statusCode, 403, `${action} should require its action right`);
    }

    const actionRights = {
      delete: 'delete_unpaid_order',
      'paid-cash': 'mark_paid_cash',
      renotify: 'renotify_order',
    };
    for (const [allowedAction, right] of Object.entries(actionRights)) {
      const actor = await loginEmployee({ orders_read: 1, [right]: 1 });
      for (const action of Object.keys(actionRights)) {
        const order = createOrder(db, {
          id: crypto.randomUUID(),
          telegramId: actor.telegramId,
          botUserPhone: '998901111111',
          clientPhone: '998902222222',
          amount: 15000,
        });
        const cashType = listPaymentTypes(db).find((item?: any) => item.code === 'cash');
        const response = await request(
          server,
          'POST',
          `/bot-admin/api/orders/${order!.id}/${action}`,
          {
            headers: { Cookie: actor.cookie },
            ...(action === 'paid-cash' ? { body: { payment_type_id: cashType!.id } } : {}),
          }
        );
        assert.equal(
          response.statusCode,
          action === allowedAction ? 200 : 403,
          `${right} should ${action === allowedAction ? 'allow' : 'deny'} ${action}`
        );
      }
    }

    const cashDeleter = await loginEmployee({ orders_read: 1, delete_cash_order: 1 });
    const cashOrder = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: cashDeleter.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998902222222',
      amount: 16000,
      status: 'paid_cash',
      paymentProvider: 'cash',
    });
    const cashDeleteDenied = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${cashOrder!.id}/delete-cash`,
      { headers: { Cookie: readOnly.cookie } }
    );
    assert.equal(cashDeleteDenied.statusCode, 403);
    const cashDeleteOk = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${cashOrder!.id}/delete-cash`,
      { headers: { Cookie: cashDeleter.cookie } }
    );
    assert.equal(cashDeleteOk.statusCode, 200);
    assert.equal(getOrderById(db, cashOrder!.id)!.status, 'deleted');

    const noAccess = await loginEmployee({ tickets_read: 1 });
    const listDenied = await request(server, 'GET', '/bot-admin/api/orders', {
      headers: { Cookie: noAccess.cookie },
    });
    assert.equal(listDenied.statusCode, 403);
  });

  it('lists seeded orders and filters by status', async () => {
    const pending = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998902222222',
      amount: 10000,
      status: 'pending',
    });
    createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998903333333',
      amount: 20000,
      status: 'paid',
    });

    const cookie = await loginPassword();
    const all = await request(server, 'GET', '/bot-admin/api/orders?limit=50', {
      headers: { Cookie: cookie },
    });
    assert.equal(all.statusCode, 200);
    const allBody = JSON.parse(all.body);
    assert.equal(allBody.total, 2);
    assert.deepEqual(allBody.summary, {
      count: 2,
      pending: 1,
      paid: 1,
      deleted: 0,
      amount: 20000,
    });

    const filtered = await request(server, 'GET', '/bot-admin/api/orders?status=pending', {
      headers: { Cookie: cookie },
    });
    assert.equal(filtered.statusCode, 200);
    const filteredBody = JSON.parse(filtered.body);
    assert.equal(filteredBody.total, 1);
    assert.equal(filteredBody.orders[0].id, pending!.id);
    assert.equal(filteredBody.orders[0].status, 'pending');
    assert.ok(filteredBody.orders[0].status_label);
    assert.equal(filteredBody.orders[0].payment_provider, null);
    assert.equal(filteredBody.orders[0].payment_provider_label, null);

    const byClient = await request(
      server,
      'GET',
      '/bot-admin/api/orders?status=pending&client=998902222222',
      { headers: { Cookie: cookie } }
    );
    assert.equal(byClient.statusCode, 200);
    const byClientBody = JSON.parse(byClient.body);
    assert.equal(byClientBody.total, 1);
    assert.equal(byClientBody.orders[0].id, pending!.id);

    const cash = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998909999999',
      amount: 15000,
      status: 'paid_cash',
      paymentProvider: 'cash',
    });
    const paid = await request(server, 'GET', '/bot-admin/api/orders?status=paid&limit=50', {
      headers: { Cookie: cookie },
    });
    assert.equal(paid.statusCode, 200);
    const paidBody = JSON.parse(paid.body);
    assert.equal(paidBody.total, 2);
    const cashRow = paidBody.orders.find((row?: any) => row.id === cash!.id);
    assert.ok(cashRow);
    assert.equal(cashRow.status, 'paid_cash');
    assert.equal(cashRow.status_label, 'Оплачен');
    assert.equal(cashRow.payment_provider, 'cash');

    const byPayment = await request(server, 'GET', '/bot-admin/api/orders?payment=cash&limit=50', {
      headers: { Cookie: cookie },
    });
    assert.equal(byPayment.statusCode, 200);
    const byPaymentBody = JSON.parse(byPayment.body);
    assert.equal(byPaymentBody.total, 1);
    assert.equal(byPaymentBody.orders[0].id, cash!.id);

    const byClick = await request(server, 'GET', '/bot-admin/api/orders?payment=click&limit=50', {
      headers: { Cookie: cookie },
    });
    assert.equal(byClick.statusCode, 200);
    const byClickBody = JSON.parse(byClick.body);
    assert.equal(byClickBody.total, 1);
    assert.equal(byClickBody.orders[0].status, 'paid');
    assert.equal(byClickBody.orders[0].payment_provider, 'click');
  });

  it('allows delete / paid-cash / renotify only for pending orders', async () => {
    const manager = await loginEmployee({
      orders_read: 1,
      delete_unpaid_order: 1,
      delete_cash_order: 1,
      mark_paid_cash: 1,
      renotify_order: 1,
    });

    const pendingDelete = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998902222222',
      amount: 11000,
    });
    const pendingCash = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998903333333',
      amount: 12000,
    });
    const pendingRenotify = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998904444444',
      amount: 13000,
    });
    const paid = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998905555555',
      amount: 14000,
      status: 'paid',
    });
    const paidCash = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998906666666',
      amount: 15000,
      status: 'paid_cash',
      paymentProvider: 'cash',
    });

    const deleted = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pendingDelete!.id}/delete`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(deleted.statusCode, 200);
    assert.equal(getOrderById(db, pendingDelete!.id)!.status, 'deleted');

    const cashType = listPaymentTypes(db).find((item?: any) => item.code === 'cash');
    assert.ok(cashType);

    const missingType = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pendingCash!.id}/paid-cash`,
      { headers: { Cookie: manager.cookie }, body: {} }
    );
    assert.equal(missingType.statusCode, 400);

    const cash = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pendingCash!.id}/paid-cash`,
      { headers: { Cookie: manager.cookie }, body: { payment_type_id: cashType!.id } }
    );
    assert.equal(cash.statusCode, 200);
    assert.equal(getOrderById(db, pendingCash!.id)!.status, 'paid_cash');
    assert.equal(getOrderById(db, pendingCash!.id)!.payment_provider, 'cash');

    const renotify = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pendingRenotify!.id}/renotify`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(renotify.statusCode, 200);
    const renotifyBody = JSON.parse(renotify.body);
    assert.equal(renotifyBody.ok, true);
    assert.ok(renotifyBody.message);
    assert.equal(getOrderById(db, pendingRenotify!.id)!.status, 'pending');

    for (const action of ['delete', 'paid-cash', 'renotify', 'delete-cash']) {
      const fail = await request(server, 'POST', `/bot-admin/api/orders/${paid!.id}/${action}`, {
        headers: { Cookie: manager.cookie },
        ...(action === 'paid-cash' ? { body: { payment_type_id: cashType!.id } } : {}),
      });
      assert.equal(fail.statusCode, 409, `${action} on paid should be 409`);
    }

    const unpaidDeleteOnCash = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${paidCash!.id}/delete`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(unpaidDeleteOnCash.statusCode, 409);
    assert.equal(getOrderById(db, paidCash!.id)!.status, 'paid_cash');

    const deleteCashOnPending = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pendingRenotify!.id}/delete-cash`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(deleteCashOnPending.statusCode, 409);

    const deletedCash = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${paidCash!.id}/delete-cash`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(deletedCash.statusCode, 200);
    assert.equal(getOrderById(db, paidCash!.id)!.status, 'deleted');

    const deleteCashAgain = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${paidCash!.id}/delete-cash`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(deleteCashAgain.statusCode, 409);
  });

  it('credits UZS payment-type account on paid-cash and reverses on delete-cash', async () => {
    const manager = await loginEmployee({
      orders_read: 1,
      mark_paid_cash: 1,
      delete_cash_order: 1,
    });

    const types = await request(server, 'GET', '/bot-admin/api/orders/payment-types', {
      headers: { Cookie: manager.cookie },
    });
    assert.equal(types.statusCode, 200);
    const typesBody = JSON.parse(types.body);
    assert.ok(Array.isArray(typesBody.payment_types));
    assert.ok(typesBody.payment_types.every((item?: any) => item.currency === 'UZS'));
    assert.ok(
      typesBody.payment_types.every(
        (item?: any) => item.code !== 'payme' && item.code !== 'click'
      )
    );

    const cashType = listPaymentTypes(db).find((item?: any) => item.code === 'cash');
    assert.ok(cashType?.account_id);
    const accountBefore = getAccount(db, cashType!.account_id);
    assert.ok(accountBefore);

    const pending = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: manager.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998907777777',
      amount: 25000,
    });

    const usdAccount = createAccount(db, { name: 'USD касса тест', currency: 'USD' });
    const usdType = createPaymentType(db, { name: 'USD тип тест', account_id: usdAccount!.id });
    const usdRejected = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pending!.id}/paid-cash`,
      { headers: { Cookie: manager.cookie }, body: { payment_type_id: usdType!.id } }
    );
    assert.equal(usdRejected.statusCode, 400);
    assert.equal(getOrderById(db, pending!.id)!.status, 'pending');

    const paid = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pending!.id}/paid-cash`,
      { headers: { Cookie: manager.cookie }, body: { payment_type_id: cashType!.id } }
    );
    assert.equal(paid.statusCode, 200);
    assert.equal(getOrderById(db, pending!.id)!.status, 'paid_cash');

    const accountAfterPay = getAccount(db, cashType!.account_id);
    assert.equal(accountAfterPay!.value, accountBefore!.value + 25000);
    const linked = listAccountPayments(db).filter((item?: any) => item.order_id === pending!.id);
    assert.equal(linked.length, 1);
    assert.equal(linked[0].direction, 'in');
    assert.equal(linked[0].amount, 25000);

    const deleted = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${pending!.id}/delete-cash`,
      { headers: { Cookie: manager.cookie } }
    );
    assert.equal(deleted.statusCode, 200);
    assert.equal(getOrderById(db, pending!.id)!.status, 'deleted');
    assert.equal(listAccountPayments(db).filter((item?: any) => item.order_id === pending!.id).length, 0);
    assert.equal(getAccount(db, cashType!.account_id)!.value, accountBefore!.value);
  });

  it('credits Payme and Click accounts when online orders are paid', () => {
    const paymeType = listPaymentTypes(db).find((item?: any) => item.code === 'payme');
    const clickType = listPaymentTypes(db).find((item?: any) => item.code === 'click');
    assert.ok(paymeType?.account_id);
    assert.ok(clickType?.account_id);

    const paymeBefore = getAccount(db, paymeType!.account_id)!.value;
    const clickBefore = getAccount(db, clickType!.account_id)!.value;

    const paymeOrder = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 9001,
      botUserPhone: '998901111111',
      clientPhone: '998908888888',
      amount: 31000,
      paymentProvider: 'payme',
    });
    const clickOrder = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 9001,
      botUserPhone: '998901111111',
      clientPhone: '998909999999',
      amount: 42000,
      paymentProvider: 'click',
    });

    const paymePaid = markOrderPaid(db, paymeOrder!.id, {
      provider: 'payme',
      transactionId: 'payme-tx-1',
    });
    assert.equal(paymePaid.claimed, true);
    assert.equal(getAccount(db, paymeType!.account_id)!.value, paymeBefore + 31000);
    assert.equal(
      listAccountPayments(db).filter((item?: any) => item.order_id === paymeOrder!.id).length,
      1
    );

    const clickPaid = markOrderPaid(db, clickOrder!.id, {
      provider: 'click',
      clickTransId: 'click-tx-1',
    });
    assert.equal(clickPaid.claimed, true);
    assert.equal(getAccount(db, clickType!.account_id)!.value, clickBefore + 42000);
    assert.equal(
      listAccountPayments(db).filter((item?: any) => item.order_id === clickOrder!.id).length,
      1
    );

    const duplicate = markOrderPaid(db, paymeOrder!.id, {
      provider: 'payme',
      transactionId: 'payme-tx-1',
    });
    assert.equal(duplicate.claimed, false);
    assert.equal(getAccount(db, paymeType!.account_id)!.value, paymeBefore + 31000);
  });

  it('lists payment_page_url and payment_link_expired for pending orders', async () => {
    const pending = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998901234567',
      amount: 12000,
    });
    const cookie = await loginPassword();
    const list = await request(server, 'GET', '/bot-admin/api/orders?status=pending', {
      headers: { Cookie: cookie },
    });
    assert.equal(list.statusCode, 200);
    const body = JSON.parse(list.body);
    const row = body.orders.find((item?: any) => item.id === pending!.id);
    assert.ok(row);
    assert.match(String(row.payment_page_url || ''), /order_id=/);
    assert.equal(row.payment_link_expired, true);
  });

  it('regenerates expired payment links and rejects fresh ones', async () => {
    const actor = await loginEmployee({
      orders_read: 1,
      regenerate_order_payment_link: 1,
    });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234568',
      amount: 13000,
      paymentProvider: 'payme',
    });

    const denied = await loginEmployee({ orders_read: 1 });
    const forbidden = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/regenerate-payment-link`,
      { headers: { Cookie: denied.cookie } }
    );
    assert.equal(forbidden.statusCode, 403);

    // Missing receipt counts as expired; without direct Payme links the share URL is the page URL.
    const regenerated = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/regenerate-payment-link`,
      { headers: { Cookie: actor.cookie } }
    );
    assert.equal(regenerated.statusCode, 200);
    const regenBody = JSON.parse(regenerated.body);
    assert.match(String(regenBody.payment_page_url || ''), new RegExp(order!.id));
    assert.equal(regenBody.payment_link_expired, false);

    setOrderPaymeReceiptId(db, order!.id, 'receipt-fresh-1', Date.now());
    const fresh = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/regenerate-payment-link`,
      { headers: { Cookie: actor.cookie } }
    );
    assert.equal(fresh.statusCode, 409);

    setOrderPaymeReceiptId(db, order!.id, 'receipt-stale-1', Date.now() - 20_000_000);
    const stale = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/regenerate-payment-link`,
      { headers: { Cookie: actor.cookie } }
    );
    assert.equal(stale.statusCode, 200);
    assert.equal(getOrderById(db, order!.id)!.payme_receipt_id, null);
  });

  it('reverses paid and paid_cash orders to pending with ledger and TS undo', async () => {
    const actor = await loginEmployee({
      orders_read: 1,
      reverse_order_payment: 1,
      mark_paid_cash: 1,
    });
    const cashType = listPaymentTypes(db).find((item?: any) => item.code === 'cash');
    assert.ok(cashType?.account_id);
    const cashBefore = getAccount(db, cashType!.account_id)!.value;

    const cashOrder = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234569',
      amount: 18000,
      metadata: JSON.stringify({ product_type: PRODUCT_TYPE, months: 1, amount: 18000 }),
    });
    const paidCash = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${cashOrder!.id}/paid-cash`,
      { headers: { Cookie: actor.cookie }, body: { payment_type_id: cashType!.id } }
    );
    assert.equal(paidCash.statusCode, 200);
    assert.ok(getSubscriptionOrderByExternalId(db, cashOrder!.id));

    const reverseCash = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${cashOrder!.id}/reverse-payment`,
      { headers: { Cookie: actor.cookie } }
    );
    assert.equal(reverseCash.statusCode, 200);
    const cashAfter = getOrderById(db, cashOrder!.id);
    assert.equal(cashAfter!.status, 'pending');
    assert.equal(cashAfter!.paid_at, null);
    assert.equal(cashAfter!.payme_receipt_id, null);
    assert.equal(getAccount(db, cashType!.account_id)!.value, cashBefore);
    assert.equal(
      listAccountPayments(db).filter((item?: any) => item.order_id === cashOrder!.id).length,
      0
    );
    const cashSub = getSubscriptionOrderByExternalId(db, cashOrder!.id);
    assert.ok(cashSub?.cancelled_at);

    const paymeType = listPaymentTypes(db).find((item?: any) => item.code === 'payme');
    assert.ok(paymeType?.account_id);
    const paymeBefore = getAccount(db, paymeType!.account_id)!.value;
    const paymeOrder = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234570',
      amount: 22000,
      paymentProvider: 'payme',
      metadata: JSON.stringify({ product_type: PRODUCT_TYPE, months: 1, amount: 22000 }),
    });
    setOrderPaymeReceiptId(db, paymeOrder!.id, 'receipt-paid-reverse', Date.now());
    markOrderPaid(db, paymeOrder!.id, { provider: 'payme', transactionId: 'payme-reverse-1' });
    activateTechnicalSupportFromOrder(db, getOrderById(db, paymeOrder!.id), {
      paidAt: getOrderById(db, paymeOrder!.id)!.paid_at,
    });
    assert.equal(getAccount(db, paymeType!.account_id)!.value, paymeBefore + 22000);

    const denied = await loginEmployee({ orders_read: 1 });
    const forbidden = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${paymeOrder!.id}/reverse-payment`,
      { headers: { Cookie: denied.cookie } }
    );
    assert.equal(forbidden.statusCode, 403);

    const reversePayme = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${paymeOrder!.id}/reverse-payment`,
      { headers: { Cookie: actor.cookie } }
    );
    assert.equal(reversePayme.statusCode, 200);
    const paymeAfter = getOrderById(db, paymeOrder!.id);
    assert.equal(paymeAfter!.status, 'pending');
    assert.equal(paymeAfter!.payme_receipt_id, null);
    assert.equal(paymeAfter!.payment_transaction_id, null);
    assert.equal(getAccount(db, paymeType!.account_id)!.value, paymeBefore);
    assert.ok(getSubscriptionOrderByExternalId(db, paymeOrder!.id)?.cancelled_at);
  });

  it('changes order employee for any status', async () => {
    const actor = await loginEmployee({
      orders_read: 1,
      change_order_employee: 1,
    });
    const other = await loginEmployee({ orders_read: 1 });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234571',
      amount: 9000,
      status: 'paid',
      paymentProvider: 'payme',
    });

    const denied = await loginEmployee({ orders_read: 1 });
    const forbidden = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/change-employee`,
      { headers: { Cookie: denied.cookie }, body: { telegram_id: other.telegramId } }
    );
    assert.equal(forbidden.statusCode, 403);

    const changed = await request(
      server,
      'POST',
      `/bot-admin/api/orders/${order!.id}/change-employee`,
      { headers: { Cookie: actor.cookie }, body: { telegram_id: other.telegramId } }
    );
    assert.equal(changed.statusCode, 200);
    const body = JSON.parse(changed.body);
    assert.equal(body.order.telegram_id, other.telegramId);
    assert.equal(getOrderById(db, order!.id)!.telegram_id, other.telegramId);
    assert.equal(getOrderById(db, order!.id)!.bot_user_phone, other.employee.phone);
  });

  it('checks Payme receipt status and marks paid when receipt is paid', async () => {
    const actor = await loginEmployee({ orders_read: 1 });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234580',
      amount: 21000,
      paymentProvider: 'payme',
    });
    setOrderPaymeReceiptId(db, order!.id, 'receipt-paid-check', Date.now());

    (global as any).fetch = async () => ({
      ok: true,
      async json() {
        return { result: { state: 4 } };
      },
    });

    const res = await request(server, 'POST', `/bot-admin/api/orders/${order!.id}/check-payme`, {
      headers: { Cookie: actor.cookie },
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.ok, true);
    assert.equal(body.status, 'paid');
    assert.equal(body.message, 'Оплата подтверждена');
    assert.equal(body.order.status, 'paid');
    assert.equal(getOrderById(db, order!.id)!.status, 'paid');
  });

  it('keeps pending when Payme receipt is still open', async () => {
    const actor = await loginEmployee({ orders_read: 1 });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234581',
      amount: 22000,
      paymentProvider: 'payme',
    });
    setOrderPaymeReceiptId(db, order!.id, 'receipt-open-check', Date.now());

    (global as any).fetch = async () => ({
      ok: true,
      async json() {
        return { result: { state: 0 } };
      },
    });

    const res = await request(server, 'POST', `/bot-admin/api/orders/${order!.id}/check-payme`, {
      headers: { Cookie: actor.cookie },
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.status, 'pending');
    assert.equal(body.message, 'Оплата ещё не поступила');
    assert.equal(getOrderById(db, order!.id)!.status, 'pending');
  });

  it('reports missing Payme receipt without calling Payme', async () => {
    const actor = await loginEmployee({ orders_read: 1 });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: actor.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234582',
      amount: 23000,
      paymentProvider: 'payme',
    });

    let fetchCalled = false;
    (global as any).fetch = async () => {
      fetchCalled = true;
      throw new Error('Payme must not be called');
    };

    const res = await request(server, 'POST', `/bot-admin/api/orders/${order!.id}/check-payme`, {
      headers: { Cookie: actor.cookie },
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.status, 'pending');
    assert.equal(body.receiptId, null);
    assert.equal(body.message, 'Нет чека Payme для проверки');
    assert.equal(fetchCalled, false);
    assert.equal(body.order.has_payme_receipt, false);
  });

  it('denies check-payme without orders_read', async () => {
    const denied = await loginEmployee({ open_admin_dashboard: 1 });
    const order = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: denied.telegramId,
      botUserPhone: '998901111111',
      clientPhone: '998901234583',
      amount: 24000,
    });
    setOrderPaymeReceiptId(db, order!.id, 'receipt-forbidden', Date.now());

    const res = await request(server, 'POST', `/bot-admin/api/orders/${order!.id}/check-payme`, {
      headers: { Cookie: denied.cookie },
    });
    assert.equal(res.statusCode, 403);
  });

  it('exposes has_payme_receipt on pending order list rows', async () => {
    const cookie = await loginPassword();
    const withReceipt = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998901234584',
      amount: 25000,
    });
    setOrderPaymeReceiptId(db, withReceipt!.id, 'receipt-list-1', Date.now());
    const withoutReceipt = createOrder(db, {
      id: crypto.randomUUID(),
      telegramId: 1001,
      botUserPhone: '998901111111',
      clientPhone: '998901234585',
      amount: 26000,
    });

    const list = await request(server, 'GET', '/bot-admin/api/orders?status=pending', {
      headers: { Cookie: cookie },
    });
    assert.equal(list.statusCode, 200);
    const body = JSON.parse(list.body);
    const withRow = body.orders.find((item?: any) => item.id === withReceipt!.id);
    const withoutRow = body.orders.find((item?: any) => item.id === withoutReceipt!.id);
    assert.equal(withRow.has_payme_receipt, true);
    assert.equal(withoutRow.has_payme_receipt, false);
  });
});
