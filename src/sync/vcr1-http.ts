import type { Unchecked } from '../types/unchecked';
import { VCR1_BASE_URL } from './regos-auth';

const PARTNERS_INDEX_URL = `${VCR1_BASE_URL}/Partners/Index`;
const SESSION_CHECK_TIMEOUT_MS = 15000;

/** Per-request CSRF token cache (Billing 1.22+ requires X-CSRF-TOKEN on /Get). */
const csrfTokenByRequest: WeakMap<any, Map<string, Promise<string>>> = new WeakMap();

function looksLikeVcr1Login(text?: any, url?: any) {
  const body = String(text || '');
  const href = String(url || '');
  if (/\/account\/login/i.test(href) || /auth\.regos\.uz/i.test(href) || /\/signin-regos/i.test(href)) {
    return true;
  }
  // Billing 1.22+ hosted Regos Account login (no «Войти через Regos» link).
  if (/войти через regos/i.test(body)) return true;
  if (/вход в биллинг/i.test(body)) return true;
  if (/единый профиль regos/i.test(body)) return true;
  if (/hosted-account-shell/i.test(body) && /data-login-page\s*=\s*["']true["']/i.test(body)) return true;
  return false;
}

function extractVcr1CsrfToken(html?: any) {
  const text = String(html || '');
  const meta =
    text.match(/<meta[^>]+name=["']request-verification-token["'][^>]*content=["']([^"']+)/i) ||
    text.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']request-verification-token["']/i);
  if (meta?.[1]) return meta[1];
  const input =
    text.match(/name=["']__RequestVerificationToken["'][^>]*value=["']([^"']+)/i) ||
    text.match(/value=["']([^"']+)["'][^>]*name=["']__RequestVerificationToken["']/i);
  return input?.[1] || null;
}

/**
 * Load CSRF token from a vcr1 Index page (same source as billing-csrf.js).
 * Tokens are cached per request facade + index URL for multi-page fetches.
 */
async function getVcr1CsrfToken(
  request: any,
  indexUrl: any,
  { timeout = SESSION_CHECK_TIMEOUT_MS }: Unchecked = {}
) {
  const url = String(indexUrl || PARTNERS_INDEX_URL);
  let byUrl = csrfTokenByRequest.get(request);
  if (!byUrl) {
    byUrl = new Map();
    csrfTokenByRequest.set(request, byUrl);
  }
  const cached = byUrl.get(url);
  if (cached) return cached;

  const pending = (async () => {
    const index = await request.get(url, { timeout });
    const body = await index.text();
    if (looksLikeVcr1Login(body, index.url())) {
      throw new Error('vcr1 returned login/HTML (session expired)');
    }
    const token = extractVcr1CsrfToken(body);
    if (!token) {
      throw new Error(`vcr1 CSRF token not found on ${url}`);
    }
    return token;
  })().catch((err: any) => {
    byUrl!.delete(url);
    throw err;
  });

  byUrl.set(url, pending);
  return pending;
}

function vcr1AjaxHeaders(referer?: any, csrfToken?: any) {
  const headers: Unchecked = {
    Referer: referer,
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (csrfToken) {
    headers['X-CSRF-TOKEN'] = String(csrfToken);
  }
  return headers;
}

/**
 * vcr1 may answer dead sessions with HTTP 401 on /Get (Billing 1.22+),
 * or historically with an empty HTTP 500 instead of login HTML.
 * Probe Partners/Index so callers can refresh the Regos SSO jar when needed.
 */
async function readVcr1ApiText(request: any, response: any, label: any, { timeout = SESSION_CHECK_TIMEOUT_MS }: Unchecked = {}) {
  if (response.ok()) {
    const text = await response.text();
    if (text.trimStart().startsWith('<!')) {
      throw new Error(`vcr1 ${label} returned login/HTML (session expired)`);
    }
    return text;
  }

  const status = Number(response.status?.() ?? response.status ?? 0);
  if (status === 401) {
    throw new Error(`vcr1 ${label} returned login/HTML (session expired)`);
  }

  try {
    const index = await request.get(PARTNERS_INDEX_URL, { timeout });
    const body = await index.text();
    if (looksLikeVcr1Login(body, index.url())) {
      throw new Error(`vcr1 ${label} returned login/HTML (session expired)`);
    }
  } catch (err: any) {
    if (/session expired/i.test(String(err?.message || err))) throw err;
  }

  throw new Error(`vcr1 ${label} failed with status ${status || response.status()}`);
}

export {
  looksLikeVcr1Login,
  extractVcr1CsrfToken,
  getVcr1CsrfToken,
  vcr1AjaxHeaders,
  readVcr1ApiText,
};
