import type { Unchecked } from '../types/unchecked';
const PARTNERS_GET_URL = 'https://sb.regos.uz/Partners/Get';
const PARTNERS_INDEX_URL = 'https://sb.regos.uz/Partners/Index';
const DEFAULT_PAGE_SIZE = 100;
const LIVE_PAGE_SIZE = 50;
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const PARTNERS_REFERER = 'https://sb.regos.uz/Partners/Index';
const SESSION_CHECK_TIMEOUT_MS = 15000;

/** DataTables columns from Billing 1.29 Partners/Index (legacy fields still returned in rows). */
const COLUMNS = ['id', 'name', 'inn', 'phone', 'company', 'balance'];
const ORDERABLE = [true, true, true, false, true, true];

function regosAjaxHeaders(referer?: any) {
  return {
    Referer: referer,
    'X-Requested-With': 'XMLHttpRequest',
  };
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

function buildFormData({ draw, start, length, search = '' }: Unchecked) {
  const form: Unchecked = {
    draw: String(draw),
    start: String(start),
    length: String(length),
    'search[value]': String(search || ''),
    'search[regex]': 'false',
    'order[0][column]': '0',
    'order[0][dir]': 'desc',
    // UI defaults for “all legal statuses” / “all moderation statuses”.
    'additionalproperty[0][name]': 'legal_status',
    'additionalproperty[0][value]': '0',
    'additionalproperty[1][name]': 'status',
    'additionalproperty[1][value]': 'all',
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

/**
 * Dead sb sessions often return empty HTTP 400 instead of login HTML.
 * Probe Partners/Index so callers can refresh the Regos SSO jar.
 */
async function readPartnersApiText(
  request: any,
  response: any,
  { timeout = SESSION_CHECK_TIMEOUT_MS }: Unchecked = {}
) {
  if (response.ok()) {
    const text = await response.text();
    if (text.trimStart().startsWith('<!') || looksLikeSbLogin(text, response.url?.())) {
      throw new Error('Partners/Get returned login/HTML (session expired)');
    }
    return text;
  }

  const status = Number(response.status?.() ?? response.status ?? 0);
  if (status === 401 || status === 400) {
    try {
      const index = await request.get(PARTNERS_INDEX_URL, { timeout });
      const body = await index.text();
      if (looksLikeSbLogin(body, index.url())) {
        throw new Error('Partners/Get returned login/HTML (session expired)');
      }
    } catch (err: any) {
      if (/session expired/i.test(String(err?.message || err))) throw err;
    }
    throw new Error(`Partners/Get failed with status ${status} (session expired)`);
  }

  throw new Error(`Partners/Get failed with status ${status || response.status()}`);
}

async function fetchPartnersPage(
  request: any,
  { start = 0, length = DEFAULT_PAGE_SIZE, draw = 1, search = '' }: Unchecked = {}
) {
  const response = await request.post(PARTNERS_GET_URL, {
    form: buildFormData({ draw, start, length, search }),
    headers: regosAjaxHeaders(PARTNERS_REFERER),
    timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  });

  const text = await readPartnersApiText(request, response);
  return JSON.parse(text);
}

async function searchPartners(request: any, search: any, { pageSize = LIVE_PAGE_SIZE }: Unchecked = {}) {
  const payload = await fetchPartnersPage(request, {
    start: 0,
    length: pageSize,
    draw: 1,
    search: search || '',
  });
  return {
    rows: payload.data ?? [],
    total: payload.recordsFiltered ?? payload.recordsTotal ?? 0,
  };
}

async function fetchAllPartners(request: any, { pageSize = DEFAULT_PAGE_SIZE, onPage, search = '' }: Unchecked = {}) {
  const first = await fetchPartnersPage(request, { start: 0, length: pageSize, draw: 1, search });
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
    const next = await fetchPartnersPage(request, { start, length: pageSize, draw, search });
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
  COLUMNS,
  buildFormData,
  fetchAllPartners,
  fetchPartnersPage,
  searchPartners,
};
