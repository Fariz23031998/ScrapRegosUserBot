import type { Unchecked } from '../types/unchecked';
const PARTNER_ACCOUNTS_GET_URL = 'https://sb.regos.uz/PartnerAccounts/Get';
const PARTNER_ACCOUNTS_INDEX_URL = 'https://sb.regos.uz/PartnerAccounts/Index';
const DEFAULT_PAGE_SIZE = 100;
const LIVE_PAGE_SIZE = 50;
const DEFAULT_ACCOUNT_STATUS = 5;
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const PARTNER_ACCOUNTS_REFERER = 'https://sb.regos.uz/PartnerAccounts/Index';
const SESSION_CHECK_TIMEOUT_MS = 15000;

function regosAjaxHeaders(referer?: any) {
  return {
    Referer: referer,
    'X-Requested-With': 'XMLHttpRequest',
  };
}

const COLUMNS = [
  'partner',
  'status',
  'api_server',
  'api_login',
  'tariff',
  'paid_until',
  'dealer_create',
  'date_create',
  'dealer',
  'id',
];
const ORDERABLE = [true, true, true, false, true, false, true, true, false, false];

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

function buildFormData({
  draw,
  start,
  length,
  accountStatus = DEFAULT_ACCOUNT_STATUS,
  search = '',
}: Unchecked) {
  const form: Unchecked = {
    draw: String(draw),
    start: String(start),
    length: String(length),
    'search[value]': String(search || ''),
    'search[regex]': 'false',
    'order[0][column]': '7',
    'order[0][dir]': 'desc',
    // Billing 1.29+ expects indexed additionalproperty (JSON string no longer filters).
    'additionalproperty[0][name]': 'account_status',
    'additionalproperty[0][value]': String(accountStatus),
  };

  COLUMNS.forEach((data?: any, index?: any) => {
    form[`columns[${index}][data]`] = data;
    form[`columns[${index}][name]`] = '';
    form[`columns[${index}][searchable]`] = 'true';
    form[`columns[${index}][orderable]`] = String(ORDERABLE[index]);
    form[`columns[${index}][search][value]`] = '';
    form[`columns[${index}][search][regex]`] = 'false';
  });

  return form;
}

async function readPartnerAccountsApiText(
  request: any,
  response: any,
  label: any,
  { timeout = SESSION_CHECK_TIMEOUT_MS }: Unchecked = {}
) {
  if (response.ok()) {
    const text = await response.text();
    if (text.trimStart().startsWith('<!') || looksLikeSbLogin(text, response.url?.())) {
      throw new Error(`${label} returned login/HTML (session expired)`);
    }
    return text;
  }

  const status = Number(response.status?.() ?? response.status ?? 0);
  if (status === 401 || status === 400) {
    try {
      const index = await request.get(PARTNER_ACCOUNTS_INDEX_URL, { timeout });
      const body = await index.text();
      if (looksLikeSbLogin(body, index.url())) {
        throw new Error(`${label} returned login/HTML (session expired)`);
      }
    } catch (err: any) {
      if (/session expired/i.test(String(err?.message || err))) throw err;
    }
    throw new Error(`${label} failed with status ${status} (session expired)`);
  }

  throw new Error(`${label} failed with status ${status || response.status()}`);
}

async function fetchPartnerAccountsPage(
  request: any,
  {
    start = 0,
    length = DEFAULT_PAGE_SIZE,
    draw = 1,
    accountStatus = DEFAULT_ACCOUNT_STATUS,
    search = '',
  }: Unchecked = {}
) {
  const response = await request.post(PARTNER_ACCOUNTS_GET_URL, {
    form: buildFormData({ draw, start, length, accountStatus, search }),
    headers: regosAjaxHeaders(PARTNER_ACCOUNTS_REFERER),
    timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  });

  const text = await readPartnerAccountsApiText(request, response, 'PartnerAccounts/Get');
  return JSON.parse(text);
}

async function searchPartnerAccounts(
  request: any,
  search: any,
  { pageSize = LIVE_PAGE_SIZE, accountStatus = DEFAULT_ACCOUNT_STATUS }: Unchecked = {}
) {
  const payload = await fetchPartnerAccountsPage(request, {
    start: 0,
    length: pageSize,
    draw: 1,
    accountStatus,
    search: search || '',
  });
  return {
    rows: payload.data ?? [],
    total: payload.recordsFiltered ?? payload.recordsTotal ?? 0,
  };
}

function buildPartnerAccountsByPartnerForm({
  draw,
  start,
  length,
  partnerId,
}: Unchecked) {
  const form: Unchecked = {
    draw: String(draw),
    start: String(start),
    length: String(length),
    'search[value]': '',
    'search[regex]': 'false',
    'order[0][column]': '0',
    'order[0][dir]': 'desc',
    'additionalproperty[0][name]': 'partner',
    'additionalproperty[0][value]': String(partnerId),
  };

  COLUMNS.forEach((data?: any, index?: any) => {
    form[`columns[${index}][data]`] = data;
    form[`columns[${index}][name]`] = '';
    form[`columns[${index}][searchable]`] = 'true';
    form[`columns[${index}][orderable]`] = String(ORDERABLE[index]);
    form[`columns[${index}][search][value]`] = '';
    form[`columns[${index}][search][regex]`] = 'false';
  });

  return form;
}

async function fetchPartnerAccountsByPartnerPage(
  request: any,
  partnerId: any,
  { start = 0, length = LIVE_PAGE_SIZE, draw = 1 }: Unchecked = {}
) {
  const response = await request.post(PARTNER_ACCOUNTS_GET_URL, {
    form: buildPartnerAccountsByPartnerForm({ draw, start, length, partnerId }),
    headers: regosAjaxHeaders(`https://sb.regos.uz/Partners/View/${partnerId}`),
    timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  });

  const text = await readPartnerAccountsApiText(
    request,
    response,
    `PartnerAccounts/Get for partner ${partnerId}`
  );
  return JSON.parse(text);
}

async function searchPartnerAccountsForPartner(
  request: any,
  partnerId: any,
  { pageSize = LIVE_PAGE_SIZE }: Unchecked = {}
) {
  const id = String(partnerId ?? '').trim();
  if (!id) return { rows: [], total: 0 };

  const allRows: any[] = [];
  let start = 0;
  let draw = 1;
  let total = 0;

  while (draw <= 20) {
    const payload = await fetchPartnerAccountsByPartnerPage(request, id, {
      start,
      length: pageSize,
      draw,
    });
    const batch = payload.data ?? [];
    total = payload.recordsFiltered ?? payload.recordsTotal ?? allRows.length + batch.length;
    allRows.push(...batch);
    if (batch.length === 0 || allRows.length >= total) break;
    start += pageSize;
    draw += 1;
  }

  return { rows: allRows, total };
}

async function fetchAllPartnerAccounts(
  request: any,
  {
    pageSize = DEFAULT_PAGE_SIZE,
    accountStatus = DEFAULT_ACCOUNT_STATUS,
    onPage,
    search = '',
  }: Unchecked = {}
) {
  const first = await fetchPartnerAccountsPage(request, {
    start: 0,
    length: pageSize,
    draw: 1,
    accountStatus,
    search,
  });
  const total = first.recordsFiltered ?? first.recordsTotal ?? first.data?.length ?? 0;
  const allRows = [...(first.data ?? [])];

  if (onPage) {
    onPage({ page: 1, fetched: allRows.length, total });
  }

  let start = pageSize;
  let draw = 2;
  let pagesFetched = 1;

  while (start < total) {
    pagesFetched += 1;
    const next = await fetchPartnerAccountsPage(request, {
      start,
      length: pageSize,
      draw,
      accountStatus,
      search,
    });
    const batch = next.data ?? [];
    if (batch.length === 0) break;

    allRows.push(...batch);
    if (onPage) {
      onPage({ page: pagesFetched, fetched: allRows.length, total });
    }

    start += pageSize;
    draw += 1;
  }

  return { rows: allRows, total, pages: pagesFetched };
}

export {
  DEFAULT_PAGE_SIZE,
  LIVE_PAGE_SIZE,
  DEFAULT_ACCOUNT_STATUS,
  COLUMNS,
  buildFormData,
  fetchAllPartnerAccounts,
  fetchPartnerAccountsPage,
  searchPartnerAccounts,
  searchPartnerAccountsForPartner,
};
