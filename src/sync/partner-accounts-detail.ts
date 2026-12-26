import type { Unchecked } from '../types/unchecked';
const PARTNER_ACCOUNTS_DETAIL_URL = 'https://sb.regos.uz/PartnerAccounts/Detail';
const PARTNER_ACCOUNTS_REFERER = 'https://sb.regos.uz/PartnerAccounts/Index';
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

function decodeHtmlEntities(value?: any) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_?: any, h?: any) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_?: any, n?: any) => String.fromCharCode(Number(n)))
    .trim();
}

function stripTags(html?: any) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
}

function parseNumberish(value?: any) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '-' || raw === '—') return null;
  const normalized = raw.replace(/\s/g, '').replace(',', '.');
  const match = normalized.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

function looksLikeSbLogin(text?: any, url?: any) {
  const body = String(text || '');
  const href = String(url || '');
  if (/\/account\/login/i.test(href) || /auth\.regos\.uz/i.test(href) || /\/signin-regos/i.test(href)) {
    return true;
  }
  if (/войти через regos/i.test(body)) return true;
  if (/вход в биллинг/i.test(body)) return true;
  if (/единый профиль regos/i.test(body)) return true;
  if (/hosted-account-shell/i.test(body) && /data-login-page\s*=\s*["']true["']/i.test(body)) return true;
  return false;
}

function extractKpi(html?: any, title?: any) {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `account-kpi-title[^>]*>\\s*${escaped}\\s*<\\/span>\\s*<div[^>]*account-kpi-value[^>]*>([\\s\\S]*?)<\\/div>`,
    'i'
  );
  const match = String(html || '').match(re);
  if (!match) return null;
  return stripTags(match[1]) || null;
}

function extractLabeledControl(html?: any, label?: any) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<label>\\s*<strong>\\s*${escaped}\\s*<\\/strong>\\s*<\\/label>\\s*<label[^>]*class="[^"]*form-control[^"]*"[^>]*>([\\s\\S]*?)<\\/label>`,
    'i'
  );
  const match = String(html || '').match(re);
  if (!match) return null;
  return stripTags(match[1]) || null;
}

/** Billing 1.29+: `<dt>Label</dt><dd>value</dd>` inside partner-details. */
function extractDtDd(html?: any, label?: any) {
  const escaped = String(label || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<dt>\\s*${escaped}\\s*<\\/dt>\\s*<dd[^>]*>([\\s\\S]*?)<\\/dd>`,
    'i'
  );
  const match = String(html || '').match(re);
  if (!match) return null;
  return stripTags(match[1]) || null;
}

/** Billing 1.29 summary cards: muted label + partner-metric value. */
function extractPartnerMetric(html?: any, label?: any) {
  const escaped = String(label || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `muted[^>]*>\\s*${escaped}\\s*<\\/[a-z]+>\\s*<strong[^>]*class="[^"]*partner-metric[^"]*"[^>]*>([\\s\\S]*?)<\\/strong>`,
    'i'
  );
  const match = String(html || '').match(re);
  if (!match) return null;
  return stripTags(match[1]) || null;
}

function extractStatusBadge(html?: any) {
  const match = String(html || '').match(
    /partner-heading-meta[\s\S]*?<span[^>]*class="[^"]*badge[^"]*"[^>]*>([\s\S]*?)<\/span>/i
  );
  if (!match) return null;
  return stripTags(match[1]) || null;
}

function classifyLimitKey(name?: any) {
  const text = String(name || '').toLowerCase();
  if (text.includes('предприят')) return 'enterprises';
  if (text.includes('склад')) return 'warehouses';
  if (text.includes('касс')) return 'cashRegisters';
  if (text.includes('пользовател')) return 'users';
  if (text.includes('диске') || text.includes('диск')) return 'diskMb';
  if (text.includes('период') || text.includes('отображен')) return 'dataMonths';
  return null;
}

function parseLimitBlock(blockHtml?: any) {
  const nameMatch = String(blockHtml || '').match(/^\s*([^:<][^:]*?)\s*:?\s*<div/i);
  const name = nameMatch ? stripTags(nameMatch[1]).replace(/:$/, '').trim() : null;
  if (!name) return null;

  const totalMatch = blockHtml.match(/Всего:\s*(?:<b>)?\s*([^<]+)\s*(?:<\/b>)?/i);
  const includedMatch = blockHtml.match(/По тарифу:\s*([^<]+)/i);
  const actualMatch = blockHtml.match(/Фактически:\s*(?:<b>)?\s*([^<]+)\s*(?:<\/b>)?/i);

  const totalRaw = totalMatch ? stripTags(totalMatch[1]) : null;
  const includedRaw = includedMatch ? stripTags(includedMatch[1]) : null;
  const actualRaw = actualMatch ? stripTags(actualMatch[1]) : null;

  return {
    key: classifyLimitKey(name),
    name,
    total: parseNumberish(totalRaw),
    included: parseNumberish(includedRaw),
    actual: parseNumberish(actualRaw),
    remaining: null,
    totalRaw,
    includedRaw,
    actualRaw,
    remainingRaw: null,
  };
}

function extractLimitsSection(html?: any) {
  const marker = String(html || '').search(/Лимиты тарифа/i);
  if (marker < 0) return '';

  const formControl = html.indexOf('class="form-control"', marker);
  if (formControl < 0) return '';

  const openDiv = html.lastIndexOf('<div', formControl);
  if (openDiv < 0) return '';

  let depth = 0;
  let i = openDiv;
  while (i < html.length) {
    const nextOpen = html.indexOf('<div', i);
    const nextClose = html.indexOf('</div>', i);
    if (nextClose < 0) break;

    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + 4;
      continue;
    }

    depth -= 1;
    i = nextClose + 6;
    if (depth === 0) {
      return html.slice(openDiv, i);
    }
  }
  return html.slice(openDiv);
}

function parseLegacyTariffLimits(html?: any) {
  const section = extractLimitsSection(html);
  if (!section) return [];

  const blocks = [...section.matchAll(/<div style="padding-bottom:\s*5px;">([\s\S]*?)<\/div>\s*<\/div>/gi)];
  const limits: any[] = [];
  for (const block of blocks) {
    const parsed = parseLimitBlock(block[1]);
    if (parsed) limits.push(parsed);
  }
  return limits;
}

/**
 * Billing 1.29 limits table:
 * Параметр | Используется | Общий лимит | Осталось
 * Общий лимит may include <small>По тарифу: N · Дополнительно: M</small>
 */
function parseLimitsTable(html?: any) {
  const tableMatch = String(html || '').match(
    /<table[^>]*id=["']account-limits-table["'][^>]*>([\s\S]*?)<\/table>/i
  );
  if (!tableMatch) return [];

  const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const limits: any[] = [];

  for (const row of rows) {
    const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => m[1]);
    if (cells.length < 3) continue;
    const name = stripTags(cells[0]);
    if (!name || /^параметр$/i.test(name)) continue;

    const actualRaw = stripTags(cells[1]) || null;
    const totalCell = cells[2];
    const remainingRaw = cells[3] != null ? stripTags(cells[3]) || null : null;

    const includedMatch = String(totalCell).match(/По тарифу:\s*([^<·\n]+)/i);
    const additionalMatch = String(totalCell).match(/Дополнительно:\s*([^<\n]+)/i);
    const totalRaw = stripTags(String(totalCell).replace(/<small[\s\S]*?<\/small>/gi, ' ')) || null;
    const includedRaw = includedMatch ? stripTags(includedMatch[1]) : null;
    const additionalRaw = additionalMatch ? stripTags(additionalMatch[1]) : null;

    const total = parseNumberish(totalRaw);
    let included = parseNumberish(includedRaw);
    if (included == null && additionalRaw == null && total != null) {
      // No paid extras noted — treat full limit as included in the plan.
      included = total;
    }

    limits.push({
      key: classifyLimitKey(name),
      name,
      total,
      included,
      actual: parseNumberish(actualRaw),
      remaining: parseNumberish(remainingRaw),
      additional: parseNumberish(additionalRaw),
      totalRaw,
      includedRaw: includedRaw ?? (included != null ? String(included) : null),
      actualRaw,
      remainingRaw,
      additionalRaw,
    });
  }

  return limits;
}

function parseTariffLimits(html?: any) {
  const fromTable = parseLimitsTable(html);
  if (fromTable.length) return fromTable;
  return parseLegacyTariffLimits(html);
}

/**
 * Parse PartnerAccounts Detail overview tab fields.
 * Supports legacy KPI cards and Billing 1.29 partner-details / limits table.
 * @param {string} html
 */
function parsePartnerAccountOverview(html?: any) {
  // Portal encodes Cyrillic as numeric entities in many builds.
  const body = decodeHtmlEntities(String(html || ''));

  const status =
    extractKpi(body, 'Статус') ||
    extractStatusBadge(body) ||
    null;

  const usedLimit =
    extractKpi(body, 'Используемый лимит') ||
    extractPartnerMetric(body, 'Средняя нагрузка за период') ||
    null;

  const tariffCost =
    extractKpi(body, 'Стоимость тарифа') ||
    extractDtDd(body, 'Итого за период, сум') ||
    extractPartnerMetric(body, 'Абонентская плата, сум') ||
    extractDtDd(body, 'Тариф за месяц') ||
    null;

  const paidUntil =
    extractKpi(body, 'Оплачено до') ||
    extractPartnerMetric(body, 'Оплачено до') ||
    null;

  const tariff =
    extractLabeledControl(body, 'Тариф') ||
    extractDtDd(body, 'Наименование') ||
    null;

  const monthlyTariff = extractDtDd(body, 'Тариф за месяц');
  const monthlyServices = extractDtDd(body, 'Услуги за месяц');
  const billingPeriod = extractDtDd(body, 'Расчётный период');
  const discount = extractDtDd(body, 'Скидка');

  return {
    status,
    usedLimit,
    tariffCost,
    paidUntil,
    tariff,
    monthlyTariff,
    monthlyServices,
    billingPeriod,
    discount,
    limits: parseTariffLimits(body),
  };
}

async function fetchPartnerAccountDetail(request: any, id: any, { timeout = DEFAULT_REQUEST_TIMEOUT_MS }: Unchecked = {}) {
  const accountId = String(id ?? '').trim();
  if (!accountId) {
    throw new Error('PartnerAccounts/Detail requires id');
  }

  const url = `${PARTNER_ACCOUNTS_DETAIL_URL}/${encodeURIComponent(accountId)}`;
  const response = await request.get(url, {
    headers: {
      Referer: PARTNER_ACCOUNTS_REFERER,
      Accept: 'text/html,application/xhtml+xml',
    },
    timeout,
  });

  if (!response.ok()) {
    const status = Number(response.status?.() ?? response.status ?? 0);
    if (status === 401 || status === 400) {
      throw new Error('PartnerAccounts/Detail returned login/HTML (session expired)');
    }
    throw new Error(`PartnerAccounts/Detail failed with status ${response.status()}`);
  }

  const text = await response.text();
  if (looksLikeSbLogin(text, response.url?.() || url)) {
    throw new Error('PartnerAccounts/Detail returned login/HTML (session expired)');
  }

  return text;
}

export {
  PARTNER_ACCOUNTS_DETAIL_URL,
  decodeHtmlEntities,
  stripTags,
  parseNumberish,
  classifyLimitKey,
  parsePartnerAccountOverview,
  fetchPartnerAccountDetail,
};
