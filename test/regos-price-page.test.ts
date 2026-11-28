import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRegosPricePage,
  calculateTariffMonthlyTotal,
  extraUnits,
  pickBillableLimit,
} from '../src/sync/regos-price-page';

const SAMPLE_PRICE_HTML = `
<table class="price-matrix">
  <thead>
    <tr>
      <th></th>
      <th>
        <strong>Start</strong>
        <span class="price-matrix__amount">69 000</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за месяц</span>
      </th>
      <th>
        <strong>Basic</strong>
        <span class="price-matrix__amount">149 000</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за месяц</span>
      </th>
      <th>
        <strong>Plus</strong>
        <span class="price-matrix__amount">254 600</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за год</span>
        <span class="price-matrix__amount">299 000</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за месяц</span>
      </th>
      <th>
        <strong>Pro</strong>
        <span class="price-matrix__amount">687 200</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за год</span>
        <span class="price-matrix__amount">859 000</span>
        <span class="price-matrix__currency">сум/мес</span>
        <span class="price-matrix__note">при оплате за месяц</span>
      </th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th>Количество предприятий</th>
      <td>1</td><td>1</td><td>1</td><td>1</td>
    </tr>
    <tr>
      <th>Количество складов</th>
      <td>1</td><td>1</td><td>1</td><td>5</td>
    </tr>
    <tr>
      <th>Количество касс</th>
      <td>1</td><td>1</td><td>1</td><td>5</td>
    </tr>
    <tr>
      <th>Количество пользователей</th>
      <td>2</td><td>3</td><td>10</td><td>15</td>
    </tr>
    <tr>
      <th>Место на диске под файлы</th>
      <td>50 мб</td><td>512 мб</td><td>1024 мб</td><td>2048 мб</td>
    </tr>
    <tr>
      <th>Период отображения данных</th>
      <td>6 мес</td><td>6 мес</td><td>12 мес</td><td>24 мес</td>
    </tr>
  </tbody>
</table>
<table class="price-table">
  <thead>
    <tr>
      <th class="price-table__name">Наименование</th>
      <th>Стоимость подключения</th>
      <th>Стоимость за период</th>
    </tr>
  </thead>
  <tbody>
    <tr class="price-table__category"><th colspan="3">Тарифные услуги</th></tr>
    <tr>
      <td class="price-table__name">Доп. предприятие</td>
      <td>Бесплатно</td>
      <td>60 000 сум/мес</td>
    </tr>
    <tr>
      <td class="price-table__name">Доп. склад</td>
      <td>Бесплатно</td>
      <td>30 000 сум/мес</td>
    </tr>
    <tr>
      <td class="price-table__name">Доп. касса</td>
      <td>Бесплатно</td>
      <td>30 000 сум/мес</td>
    </tr>
    <tr>
      <td class="price-table__name">Доп. пользователь</td>
      <td>Бесплатно</td>
      <td>25 000 сум/мес</td>
    </tr>
    <tr>
      <td class="price-table__name">Доп. место на диске (+512 Мб)</td>
      <td>Бесплатно</td>
      <td>65 000 сум/мес</td>
    </tr>
    <tr>
      <td class="price-table__name">Доп. период отображения данных (+ 6 мес.)</td>
      <td>Бесплатно</td>
      <td>32 500 сум/мес</td>
    </tr>
  </tbody>
</table>
`;

const SAMPLE_PRICE_HTML_V2 = `
<table class="pricing-comparison">
  <thead>
    <tr>
      <th></th>
      <th scope="col"><strong>Start</strong><span class="pricing-amount">69 000</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за месяц</span></th>
      <th scope="col"><strong>Basic</strong><span class="pricing-amount">149 000</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за месяц</span></th>
      <th scope="col" class="pricing-featured"><strong>Plus</strong><span class="pricing-amount">254 600</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за год</span><span class="pricing-amount">299 000</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за месяц</span></th>
      <th scope="col"><strong>Pro</strong><span class="pricing-amount">687 200</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за год</span><span class="pricing-amount">859 000</span><span class="pricing-currency">сум/мес</span><span class="pricing-note">при оплате за месяц</span></th>
    </tr>
  </thead>
  <tbody>
    <tr><th scope="row">Количество предприятий</th><td>1</td><td>1</td><td class="pricing-featured">1</td><td>1</td></tr>
    <tr><th scope="row">Количество складов</th><td>1</td><td>1</td><td class="pricing-featured">1</td><td>5</td></tr>
    <tr><th scope="row">Количество касс</th><td>1</td><td>1</td><td class="pricing-featured">1</td><td>5</td></tr>
    <tr><th scope="row">Количество пользователей</th><td>2</td><td>3</td><td class="pricing-featured">10</td><td>15</td></tr>
    <tr><th scope="row">Место на диске под файлы</th><td>50 мб</td><td>512 мб</td><td class="pricing-featured">1024 мб</td><td>2048 мб</td></tr>
    <tr><th scope="row">Период отображения данных</th><td>6 мес</td><td>6 мес</td><td class="pricing-featured">12 мес</td><td>24 мес</td></tr>
  </tbody>
</table>
<table class="pricing-service">
  <thead><tr><th scope="col">Наименование</th><th scope="col">Стоимость подключения</th><th scope="col">Стоимость за период</th></tr></thead>
  <tbody>
    <tr class="pricing-category"><th colspan="3">Тарифные услуги</th></tr>
    <tr><td>Доп. предприятие</td><td>Бесплатно</td><td>60 000 сум/мес</td></tr>
    <tr><td>Доп. склад</td><td>Бесплатно</td><td>30 000 сум/мес</td></tr>
    <tr><td>Доп. касса</td><td>Бесплатно</td><td>30 000 сум/мес</td></tr>
    <tr><td>Доп. пользователь</td><td>Бесплатно</td><td>25 000 сум/мес</td></tr>
    <tr><td>Доп. место на диске (+512 Мб)</td><td>Бесплатно</td><td>65 000 сум/мес</td></tr>
    <tr><td>Доп. период отображения данных (+ 6 мес.)</td><td>Бесплатно</td><td>32 500 сум/мес</td></tr>
  </tbody>
</table>
`;

function assertParsedCatalog(catalog: any) {
  assert.equal(catalog.plans.Basic.monthlyPrice, 149000);
  assert.equal(catalog.plans.Plus.monthlyPrice, 299000);
  assert.equal(catalog.plans.Plus.yearlyMonthlyPrice, 254600);
  assert.equal(catalog.plans.Pro.monthlyPrice, 859000);
  assert.equal(catalog.plans.Basic.included.users, 3);
  assert.equal(catalog.plans.Basic.included.diskMb, 512);
  assert.equal(catalog.extras.cashRegisters.periodPrice, 30000);
  assert.equal(catalog.extras.diskMb.unitSize, 512);
}

describe('parseRegosPricePage', () => {
  it('parses monthly plan prices, included limits and extras (legacy markup)', () => {
    assertParsedCatalog(parseRegosPricePage(SAMPLE_PRICE_HTML));
  });

  it('parses monthly plan prices, included limits and extras (pricing-* markup)', () => {
    assertParsedCatalog(parseRegosPricePage(SAMPLE_PRICE_HTML_V2));
  });
});

describe('calculateTariffMonthlyTotal', () => {
  it('adds extra cash register over included Basic limit', () => {
    const catalog = parseRegosPricePage(SAMPLE_PRICE_HTML);
    const calc = calculateTariffMonthlyTotal(
      {
        tariffName: 'Basic',
        limits: [
          { key: 'enterprises', total: 1, included: 1 },
          { key: 'warehouses', total: 1, included: 1 },
          { key: 'cashRegisters', total: 2, included: 1 },
          { key: 'users', total: 3, included: 3 },
          { key: 'diskMb', total: 512, included: 512 },
          { key: 'dataMonths', total: 6, included: 6 },
        ],
      },
      catalog
    );
    assert.equal(calc.ok, true);
    assert.equal(calc.base, 149000);
    assert.equal(calc.extrasTotal, 30000);
    assert.equal(calc.total, 179000);
  });

  it('charges disk extras in 512 MB units', () => {
    assert.equal(extraUnits(1536, 512, 512), 2);
    const catalog = parseRegosPricePage(SAMPLE_PRICE_HTML);
    const calc = calculateTariffMonthlyTotal(
      {
        tariffName: 'Basic',
        limits: [{ key: 'diskMb', total: 1536, included: 512 }],
      },
      catalog
    );
    assert.equal(calc.total, 149000 + 2 * 65000);
  });

  it('uses Фактически when it exceeds Всего (Regos billing under-report)', () => {
    const catalog = parseRegosPricePage(SAMPLE_PRICE_HTML);
    const calc = calculateTariffMonthlyTotal(
      {
        tariffName: 'Basic',
        limits: [{ key: 'cashRegisters', total: 1, included: 1, actual: 2 }],
      },
      catalog
    );
    assert.equal(calc.ok, true);
    assert.equal(calc.extrasTotal, 30000);
    assert.equal(calc.total, 179000);
  });

  it('keeps Всего when it exceeds Фактически (paid unused resources)', () => {
    const catalog = parseRegosPricePage(SAMPLE_PRICE_HTML);
    const calc = calculateTariffMonthlyTotal(
      {
        tariffName: 'Basic',
        limits: [{ key: 'cashRegisters', total: 2, included: 1, actual: 1 }],
      },
      catalog
    );
    assert.equal(calc.ok, true);
    assert.equal(calc.extrasTotal, 30000);
    assert.equal(calc.total, 179000);
  });

  it('falls back to Всего when Фактически is missing', () => {
    const catalog = parseRegosPricePage(SAMPLE_PRICE_HTML);
    const calc = calculateTariffMonthlyTotal(
      {
        tariffName: 'Basic',
        limits: [{ key: 'cashRegisters', total: 2, included: 1 }],
      },
      catalog
    );
    assert.equal(calc.ok, true);
    assert.equal(calc.extrasTotal, 30000);
    assert.equal(calc.total, 179000);
  });
});

describe('pickBillableLimit', () => {
  it('returns max of Всего and Фактически when both are finite', () => {
    assert.equal(pickBillableLimit({ total: 1, actual: 2 }), 2);
    assert.equal(pickBillableLimit({ total: 2, actual: 1 }), 2);
    assert.equal(pickBillableLimit({ total: 2, actual: 2 }), 2);
  });

  it('falls back to the single finite value', () => {
    assert.equal(pickBillableLimit({ total: 3, actual: null }), 3);
    assert.equal(pickBillableLimit({ total: null, actual: 4 }), 4);
    assert.equal(pickBillableLimit({ total: 5 }), 5);
  });

  it('returns null when neither value is finite', () => {
    assert.equal(pickBillableLimit({ total: null, actual: null }), null);
    assert.equal(pickBillableLimit({}), null);
    assert.equal(pickBillableLimit(undefined), null);
  });
});
