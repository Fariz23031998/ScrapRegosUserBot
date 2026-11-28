import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openDb } from '../src/db/partners-db';
import {
  createEmployeeUser,
  deleteEmployeeUser,
  restoreEmployeeUser,
  getBotUserById,
  getBotUserByTelegramId,
  listBotUsers,
  findEmployeeByAdminLogin,
  linkEmployeeTelegram,
} from '../src/db/bot-users-db';

function makeTempDbPath() {
  return path.join(
    os.tmpdir(),
    `scrapregos-delete-user-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`
  );
}

function removeDbFiles(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${dbPath}${suffix}`);
    } catch {
      // ignore
    }
  }
}

describe('deleteEmployeeUser soft delete', () => {
  const dbPath = makeTempDbPath();
  const db = openDb(dbPath);

  after(() => {
    db.close();
    removeDbFiles(dbPath);
  });

  it('soft-deletes an employee, keeps related orders/tasks visible, and supports restore', () => {
    const employee = createEmployeeUser(db, {
      phone: '+998901112233',
      displayName: 'With orders',
      adminLogin: 'withorders',
      password: 'secret123',
    });
    linkEmployeeTelegram(db, employee.id, 88001122, { username: 'withorders' });

    db.prepare(
      `INSERT INTO orders (id, telegram_id, client_phone, amount)
       VALUES (?, ?, ?, ?)`
    ).run('ord-keep', 88001122, '+998900000001', 1000);

    db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        manager_user_id INTEGER,
        technician_user_id INTEGER
      );
    `);
    db.prepare(
      `INSERT INTO tasks (title, manager_user_id, technician_user_id) VALUES (?, ?, ?)`
    ).run('Keep task', employee.id, employee.id);

    assert.equal(deleteEmployeeUser(db, employee.id), true);

    const row = getBotUserById(db, employee.id) as any;
    assert.ok(row);
    assert.ok(row.deleted_at);
    assert.equal(row.phone, '+998901112233');
    assert.equal(row.telegram_id, 88001122);
    assert.equal(row.admin_login, 'withorders');

    assert.equal(getBotUserByTelegramId(db, 88001122), null);
    assert.equal(findEmployeeByAdminLogin(db, 'withorders'), null);
    const activeIds = listBotUsers(db, { role: 'employee' }).users.map((u: any) => u.id);
    assert.equal(activeIds.includes(employee.id), false);
    const deletedUsers = listBotUsers(db, { role: 'employee', deleted: 'only' }).users;
    assert.equal(deletedUsers.some((u: any) => u.id === employee.id), true);

    const order = db.prepare('SELECT id, telegram_id FROM orders WHERE id = ?').get('ord-keep') as {
      id: string;
      telegram_id: number;
    };
    assert.equal(order.id, 'ord-keep');
    assert.equal(order.telegram_id, 88001122);

    const orderEmployeeName = db
      .prepare(
        `SELECT COALESCE(NULLIF(TRIM(bu.display_name), ''), bu.username) AS employee_name
         FROM orders o
         LEFT JOIN bot_users bu ON bu.telegram_id = o.telegram_id
         WHERE o.id = ?`
      )
      .get('ord-keep') as { employee_name: string };
    assert.equal(orderEmployeeName.employee_name, 'With orders');

    const taskStaff = db
      .prepare(
        `SELECT
           manager.display_name AS manager_name,
           tech.display_name AS technician_name
         FROM tasks t
         LEFT JOIN bot_users manager ON manager.id = t.manager_user_id
         LEFT JOIN bot_users tech ON tech.id = t.technician_user_id
         WHERE t.title = ?`
      )
      .get('Keep task') as { manager_name: string; technician_name: string };
    assert.equal(taskStaff.manager_name, 'With orders');
    assert.equal(taskStaff.technician_name, 'With orders');

    assert.throws(
      () =>
        createEmployeeUser(db, {
          phone: '+998901112233',
          displayName: 'Duplicate',
        }),
      /PHONE_EXISTS/
    );

    assert.throws(() => deleteEmployeeUser(db, employee.id), /NOT_FOUND/);

    const restored = restoreEmployeeUser(db, employee.id) as any;
    assert.ok(restored);
    assert.equal(restored.deleted_at, null);
    assert.equal(getBotUserByTelegramId(db, 88001122)?.id, employee.id);
    assert.equal(findEmployeeByAdminLogin(db, 'withorders')?.id, employee.id);
    assert.equal(
      listBotUsers(db, { role: 'employee' }).users.some((u: any) => u.id === employee.id),
      true
    );
    assert.equal(
      listBotUsers(db, { role: 'employee', deleted: 'only' }).users.some(
        (u: any) => u.id === employee.id
      ),
      false
    );

    assert.throws(() => restoreEmployeeUser(db, employee.id), /NOT_FOUND/);
  });

  it('rejects a missing user', () => {
    assert.throws(() => deleteEmployeeUser(db, 999999), /NOT_FOUND/);
    assert.throws(() => restoreEmployeeUser(db, 999999), /NOT_FOUND/);
  });
});
