import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parsePartnerAccountOverview } from '../src/sync/partner-accounts-detail';

const SAMPLE_OVERVIEW_HTML = `
<div class="tab-pane active account-overview">
  <div class="row mb-3">
    <div class="col-md-6 col-xl-3 mb-2">
      <div class="account-kpi">
        <span class="account-kpi-title">&#x421;&#x442;&#x430;&#x442;&#x443;&#x441;</span>
        <div class="account-kpi-value">&#x410;&#x43A;&#x442;&#x438;&#x432;&#x435;&#x43D;</div>
      </div>
    </div>
    <div class="col-md-6 col-xl-3 mb-2">
      <div class="account-kpi">
        <span class="account-kpi-title">&#x418;&#x441;&#x43F;&#x43E;&#x43B;&#x44C;&#x437;&#x443;&#x435;&#x43C;&#x44B;&#x439; &#x43B;&#x438;&#x43C;&#x438;&#x442;</span>
        <div class="account-kpi-value">98.55 / -1</div>
      </div>
    </div>
    <div class="col-md-6 col-xl-3 mb-2">
      <div class="account-kpi">
        <span class="account-kpi-title">&#x421;&#x442;&#x43E;&#x438;&#x43C;&#x43E;&#x441;&#x442;&#x44C; &#x442;&#x430;&#x440;&#x438;&#x444;&#x430;</span>
        <div class="account-kpi-value">149,000 UZS</div>
      </div>
    </div>
  </div>
  <div class="form-group">
    <label><strong>&#x422;&#x430;&#x440;&#x438;&#x444;</strong></label>
    <label class="form-control">Basic</label>
  </div>
  <div class="form-group">
    <label><strong>&#x41B;&#x438;&#x43C;&#x438;&#x442;&#x44B; &#x442;&#x430;&#x440;&#x438;&#x444;&#x430;</strong></label>
    <div class="form-control" style="height:auto; padding: 10px;">
      <div style="padding-bottom: 5px;">
        &#x41A;&#x43E;&#x43B;&#x438;&#x447;&#x435;&#x441;&#x442;&#x432;&#x43E; &#x43F;&#x440;&#x435;&#x434;&#x43F;&#x440;&#x438;&#x44F;&#x442;&#x438;&#x439;:
        <div style="margin-left: 15px; display: flex; gap: 20px;">
          <span> &#x412;&#x441;&#x435;&#x433;&#x43E;: <b>1</b> </span>
          <span class="text-muted"> &#x41F;&#x43E; &#x442;&#x430;&#x440;&#x438;&#x444;&#x443;: 1 </span>
          <span class="text-info"> &#x424;&#x430;&#x43A;&#x442;&#x438;&#x447;&#x435;&#x441;&#x43A;&#x438;: <b>1</b> </span>
        </div>
      </div>
      <div style="padding-bottom: 5px;">
        &#x41A;&#x43E;&#x43B;&#x438;&#x447;&#x435;&#x441;&#x442;&#x432;&#x43E; &#x43A;&#x430;&#x441;&#x441;:
        <div style="margin-left: 15px; display: flex; gap: 20px;">
          <span> &#x412;&#x441;&#x435;&#x433;&#x43E;: <b>2</b> </span>
          <span class="text-muted"> &#x41F;&#x43E; &#x442;&#x430;&#x440;&#x438;&#x444;&#x443;: 1 </span>
          <span class="text-info"> &#x424;&#x430;&#x43A;&#x442;&#x438;&#x447;&#x435;&#x441;&#x43A;&#x438;: <b>1</b> </span>
        </div>
      </div>
      <div style="padding-bottom: 5px;">
        &#x41C;&#x435;&#x441;&#x442;&#x43E; &#x43D;&#x430; &#x434;&#x438;&#x441;&#x43A;&#x435; &#x43F;&#x43E;&#x434; &#x444;&#x430;&#x439;&#x43B;&#x44B;, &#x41C;&#x411;:
        <div style="margin-left: 15px; display: flex; gap: 20px;">
          <span> &#x412;&#x441;&#x435;&#x433;&#x43E;: <b>512</b> </span>
          <span class="text-muted"> &#x41F;&#x43E; &#x442;&#x430;&#x440;&#x438;&#x444;&#x443;: 512 </span>
          <span class="text-info"> &#x424;&#x430;&#x43A;&#x442;&#x438;&#x447;&#x435;&#x441;&#x43A;&#x438;: <b>0</b> </span>
        </div>
      </div>
    </div>
  </div>
</div>
`;

const SAMPLE_BILLING_129_HTML = `
<header class="section-heading partner-heading">
  <div><h1>Аккаунт DB500399-8KUAKP</h1>
    <div class="partner-heading-meta">
      <span class="badge positive">Активен</span>
    </div>
  </div>
</header>
<div class="partner-summary">
  <section class="panel">
    <span class="muted small">Абонентская плата, сум</span>
    <strong class="partner-metric" id="account-subscription-total">209 000,00</strong>
  </section>
  <section class="panel">
    <span class="muted small">Оплачено до</span>
    <strong class="partner-metric">18.12.2026</strong>
    <span class="small muted">Basic</span>
  </section>
  <section class="panel">
    <span class="muted small">Средняя нагрузка за период</span>
    <strong class="partner-metric ">729,37</strong>
  </section>
</div>
<section id="overview" class="tab-pane active">
  <section class="panel" id="account-tariff-details">
    <h2 class="panel-title">Тариф</h2>
    <dl class="partner-details">
      <dt>Наименование</dt><dd>Basic</dd>
      <dt>Расчётный период</dt><dd>1 мес.</dd>
      <dt>Тариф за месяц</dt><dd>149 000,00</dd>
      <dt>Услуги за месяц</dt><dd>60 000,00</dd>
      <dt>Скидка</dt><dd>0 %</dd>
      <dt>Итого за период, сум</dt><dd><strong>209 000,00</strong></dd>
    </dl>
  </section>
  <section class="panel mt-4">
    <h2 class="panel-title">Лимиты тарифа</h2>
    <table id="account-limits-table">
      <thead><tr><th>Параметр</th><th>Используется</th><th>Общий лимит</th><th>Осталось</th></tr></thead>
      <tbody>
        <tr>
          <td>Количество предприятий</td>
          <td>1</td>
          <td>1</td>
          <td>0</td>
        </tr>
        <tr>
          <td>Количество касс</td>
          <td>3</td>
          <td>3<small class="muted">По тарифу: 1<span> · Дополнительно: 2</span></small></td>
          <td>0</td>
        </tr>
        <tr>
          <td>Место на диске под файлы, МБ</td>
          <td>12</td>
          <td>512</td>
          <td>500</td>
        </tr>
      </tbody>
    </table>
  </section>
</section>
`;

describe('parsePartnerAccountOverview', () => {
  it('parses KPIs, tariff name and limits from encoded Detail HTML', () => {
    const overview = parsePartnerAccountOverview(SAMPLE_OVERVIEW_HTML);
    assert.equal(overview.status, 'Активен');
    assert.equal(overview.usedLimit, '98.55 / -1');
    assert.equal(overview.tariffCost, '149,000 UZS');
    assert.equal(overview.tariff, 'Basic');
    assert.equal(overview.limits.length, 3);

    const cash = overview.limits.find((row?: any) => row.key === 'cashRegisters');
    assert.ok(cash);
    assert.equal(cash.total, 2);
    assert.equal(cash.included, 1);
    assert.equal(cash.actual, 1);

    const disk = overview.limits.find((row?: any) => row.key === 'diskMb');
    assert.ok(disk);
    assert.equal(disk.total, 512);
  });

  it('parses Billing 1.29 partner-details and limits table', () => {
    const overview = parsePartnerAccountOverview(SAMPLE_BILLING_129_HTML);
    assert.equal(overview.status, 'Активен');
    assert.equal(overview.tariff, 'Basic');
    assert.equal(overview.paidUntil, '18.12.2026');
    assert.equal(overview.usedLimit, '729,37');
    assert.equal(overview.tariffCost, '209 000,00');
    assert.equal(overview.monthlyTariff, '149 000,00');
    assert.equal(overview.monthlyServices, '60 000,00');
    assert.equal(overview.limits.length, 3);

    const cash = overview.limits.find((row?: any) => row.key === 'cashRegisters');
    assert.ok(cash);
    assert.equal(cash.actual, 3);
    assert.equal(cash.total, 3);
    assert.equal(cash.included, 1);
    assert.equal(cash.additional, 2);
    assert.equal(cash.remaining, 0);

    const disk = overview.limits.find((row?: any) => row.key === 'diskMb');
    assert.ok(disk);
    assert.equal(disk.actual, 12);
    assert.equal(disk.total, 512);
    assert.equal(disk.included, 512);
    assert.equal(disk.remaining, 500);
  });

  it('returns nulls/empty for unrelated HTML', () => {
    const overview = parsePartnerAccountOverview('<html><body>no data</body></html>');
    assert.equal(overview.status, null);
    assert.equal(overview.usedLimit, null);
    assert.equal(overview.tariffCost, null);
    assert.equal(overview.tariff, null);
    assert.deepEqual(overview.limits, []);
  });
});
