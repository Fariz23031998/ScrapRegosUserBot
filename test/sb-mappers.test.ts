import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { partnerFromApiRow, partnerAccountFromApiRow } from '../src/live/mappers';
import { buildFormData as buildPartnersForm, COLUMNS as PARTNER_COLUMNS } from '../src/sync/partners-api';
import { buildFormData as buildAccountsForm, COLUMNS as ACCOUNT_COLUMNS } from '../src/sync/partner-accounts-api';

describe('sb mappers and form builders (Billing 1.29)', () => {
  it('maps partner rows from Partners/Get including inn/company/is_legal', () => {
    const mapped = partnerFromApiRow({
      id: 5064,
      name: 'Example Partner',
      inn: '303997957',
      company: 'ООО IVO SOFTWARE',
      is_legal: true,
      legal_status: 'Юридическое лицо',
      phone: '998931442812',
      contacts: '',
      description: '',
      status: 'Данные подтверждены',
      balance: '39 866,67',
      create_date: '01.01.2026 12:00:00',
      sale_partner: false,
      sale_partner_accept: false,
      sale_partner_accept_date: null,
      sale_partner_status: null,
      sale_partner_status_until: null,
    });
    assert.equal(mapped.id, 5064);
    assert.equal(mapped.inn, '303997957');
    assert.equal(mapped.company, 'ООО IVO SOFTWARE');
    assert.equal(mapped.is_legal, 1);
    assert.equal(mapped.moderation_status, 'Данные подтверждены');
    assert.equal(mapped.registered_at, '01.01.2026 12:00:00');
  });

  it('maps partner account rows', () => {
    const mapped = partnerAccountFromApiRow({
      id: 2479,
      partner: 'Example',
      status: 'Активен',
      status_id: 5,
      api_server: 'db.example',
      api_login: 'DB800268-KF44Y4',
      tariff: 'Standard',
      paid_until: '01.01.2027',
      dealer_create: null,
      date_create: '01.01.2025',
      dealer: null,
      last_update: null,
      balance: '0',
    });
    assert.equal(mapped.api_login, 'DB800268-KF44Y4');
    assert.equal(mapped.status_id, 5);
  });

  it('builds partners form with Billing 1.29 columns and additionalproperty filters', () => {
    const form = buildPartnersForm({ draw: 1, start: 0, length: 50, search: '998' });
    assert.deepEqual(PARTNER_COLUMNS, ['id', 'name', 'inn', 'phone', 'company', 'balance']);
    assert.equal(form['columns[0][data]'], 'id');
    assert.equal(form['columns[2][data]'], 'inn');
    assert.equal(form['columns[5][data]'], 'balance');
    assert.equal(form['additionalproperty[0][name]'], 'legal_status');
    assert.equal(form['additionalproperty[0][value]'], '0');
    assert.equal(form['additionalproperty[1][name]'], 'status');
    assert.equal(form['additionalproperty[1][value]'], 'all');
    assert.equal(form['search[value]'], '998');
  });

  it('builds partner accounts form with indexed account_status filter', () => {
    const form = buildAccountsForm({ draw: 1, start: 0, length: 50, search: 'DB', accountStatus: 5 });
    assert.deepEqual(ACCOUNT_COLUMNS[3], 'api_login');
    assert.equal(form['additionalproperty[0][name]'], 'account_status');
    assert.equal(form['additionalproperty[0][value]'], '5');
    assert.equal(form.additionalproperty, undefined);
    assert.equal(form['search[value]'], 'DB');
  });
});
