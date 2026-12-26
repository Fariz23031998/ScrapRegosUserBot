import type { Unchecked } from '../types/unchecked';
import { VCR1_BASE_URL } from './regos-auth';
import { getVcr1CsrfToken, readVcr1ApiText, vcr1AjaxHeaders } from './vcr1-http';

const PARTNERS_GET_URL = `${VCR1_BASE_URL}/Partners/Get`;
const PARTNERS_REFERER = `${VCR1_BASE_URL}/Partners/Index`;
const DEFAULT_PAGE_SIZE = 100;
const LIVE_PAGE_SIZE = 50;
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

/** DataTables columns from Billing 1.22 Partners/Index (contacts/legal_status still returned in rows). */
const COLUMNS = ['id', 'name', 'inn', 'phone', 'company', 'balance'];
const ORDERABLE = [true, true, true, false, true, true];

function buildFormData({ draw, start, length, search = '' }: Unchecked) {
  const form: Unchecked = {
    draw: String(draw),
    start: String(start),
    length: String(length),
    'search[value]': String(search || ''),
    'search[regex]': 'false',
    'order[0][column]': '0',
    'order[0][dir]': 'DESC',
    'additionalproperty[0][name]': 'legal_status',
    'additionalproperty[1][name]': 'company',
    'additionalproperty[2][name]': 'archived',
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

function assertPartnersResponse(payload?: any) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('vcr1 Partners/Get returned a non-object response');
  }
  if (!Array.isArray(payload.data)) {
    throw new Error('vcr1 Partners/Get response missing data[]');
  }
  return payload;
}

async function fetchVcr1PartnersPage(
  request: any,
  { start = 0, length = DEFAULT_PAGE_SIZE, draw = 1, search = '', csrfToken }: Unchecked = {}
) {
  const token = csrfToken || (await getVcr1CsrfToken(request, PARTNERS_REFERER));
  const response = await request.post(PARTNERS_GET_URL, {
    form: buildFormData({ draw, start, length, search }),
    headers: vcr1AjaxHeaders(PARTNERS_REFERER, token),
    timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  });

  const text = await readVcr1ApiText(request, response, 'Partners/Get');
  return assertPartnersResponse(JSON.parse(text));
}

async function searchVcr1Partners(request: any, search: any, { pageSize = LIVE_PAGE_SIZE }: Unchecked = {}) {
  const csrfToken = await getVcr1CsrfToken(request, PARTNERS_REFERER);
  const payload = await fetchVcr1PartnersPage(request, {
    start: 0,
    length: pageSize,
    draw: 1,
    search: search || '',
    csrfToken,
  });
  return {
    rows: payload.data ?? [],
    total: payload.recordsFiltered ?? payload.recordsTotal ?? 0,
  };
}

async function fetchAllVcr1Partners(
  request: any,
  { pageSize = DEFAULT_PAGE_SIZE, onPage, search = '' }: Unchecked = {}
) {
  const csrfToken = await getVcr1CsrfToken(request, PARTNERS_REFERER);
  const first = await fetchVcr1PartnersPage(request, {
    start: 0,
    length: pageSize,
    draw: 1,
    search,
    csrfToken,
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
    const next = await fetchVcr1PartnersPage(request, {
      start,
      length: pageSize,
      draw,
      search,
      csrfToken,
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
  COLUMNS,
  buildFormData,
  fetchAllVcr1Partners,
  fetchVcr1PartnersPage,
  searchVcr1Partners,
};
