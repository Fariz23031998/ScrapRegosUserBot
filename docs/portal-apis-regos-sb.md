# Regos SubBilling (sb.regos.uz) — reverse-engineered APIs

Base URL: `https://sb.regos.uz`  
Observed portal version: **REGOS Software · 1.29.5.0**

## Authentication (Billing 1.29+)

Shared **Regos ID** SSO via the hosted Regos Account widget (same pattern as vcr1 Billing 1.22+). There is no «Войти через Regos» link on the login page.

1. Open `https://sb.regos.uz/Partners/Index` (or any app page) → redirect to `/Account/Login` when unauthenticated.
2. Widget **Войти**, or navigate directly to:
   - `GET /account/external-login?provider=Regos&returnUrl=…&ui_locales=ru`
3. OAuth authorize on `https://auth.regos.uz` (phone + password on `#PhoneNumber` / `#Password`).
4. Callback: `https://sb.regos.uz/signin-regos`
5. Default authenticated landing: `/Partners/Index` (also `/Billing/Search` in the nav).

Login page markers: «Вход в биллинг», «Единый профиль REGOS», `#hosted-account-shell` with `data-login-page="true"`.

### Cookies (typical)

| Cookie | Domain | Role |
|--------|--------|------|
| `Regos.SubBilling` | `sb.regos.uz` | App session |
| `Regos.SubBilling.External` | `sb.regos.uz` | External/auth bridge |
| `SERVERID` | `sb.regos.uz` | Load balancer |
| `regos.auth.v1` | `auth.regos.uz` | SSO session |
| `Regos.Device` | `.regos.uz` | Device id |
| `.AspNetCore.Antiforgery.*` | sb | CSRF (cookie present; `/Get` posts from the UI do **not** send `X-CSRF-TOKEN`) |

Sessions are stored as Playwright `storageState` JSON under `data/auth/auth-state-<account>.json`. Live queries reuse those cookies over plain HTTP (`fetch`); Playwright is only used to refresh an expired session.

Accounts: `BUKHARA_*` / `SAMARKAND_*` env credentials. Query **both** accounts and dedupe by record `id`.

### Session expiry

Unauthenticated or stale XHR to `/Partners/Get` or `/PartnerAccounts/Get` often returns **HTTP 400** (empty body) rather than login HTML. A dead jar may also redirect Index to `/Account/Login`. The live client treats **400/401** and Billing login HTML as session expiry and renews via hosted external-login.

## Endpoints

### `POST /Partners/Get`

DataTables JSON list of partners.

- **Referer:** `https://sb.regos.uz/Partners/Index`
- **Headers:** `X-Requested-With: XMLHttpRequest`, `Content-Type: application/x-www-form-urlencoded`
- **Body (form):** standard DataTables fields (`draw`, `start`, `length`, `search[value]`, `search[regex]`, `order[0][column]`, `order[0][dir]`, `columns[n][data|name|searchable|orderable|search][value|regex]`)
- **Extra form fields (`additionalproperty`, indexed):**
  - `legal_status` (UI default `0` = all)
  - `status` (UI default `all` = all moderation statuses)

Column `data` keys (order matters for `order[0][column]`):

`id`, `name`, `inn`, `phone`, `company`, `balance`

**Search:** set `search[value]` to phone digits, INN/PINFL, name fragment, or numeric id. Server-side filter updates `recordsFiltered`.

**Response:**

```json
{
  "draw": 1,
  "recordsTotal": 59,
  "recordsFiltered": 1,
  "data": [
    {
      "id": 5064,
      "create_date": "…",
      "name": "…",
      "inn": "303997957",
      "company": "ООО IVO SOFTWARE",
      "is_legal": true,
      "legal_status": "Юридическое лицо",
      "phone": "998931442812",
      "contacts": "",
      "description": "",
      "balance": "39 866,67",
      "status": "Данные подтверждены",
      "sale_partner": false,
      "sale_partner_accept": false,
      "sale_partner_accept_date": null,
      "sale_partner_status": null,
      "sale_partner_status_until": null
    }
  ]
}
```

Mapped fields: `status` → `moderation_status`, `create_date` → `registered_at`; also `inn`, `company`, `is_legal`.

### `POST /PartnerAccounts/Get`

- **Referer:** `https://sb.regos.uz/PartnerAccounts/Index`
- **Extra form fields (indexed, not a JSON string):**
  - Global search: `additionalproperty[0][name]=account_status`, `additionalproperty[0][value]=5` (5 = active)
  - By partner: `additionalproperty[0][name]=partner`, `additionalproperty[0][value]={partnerId}`
- Columns: `partner`, `status`, `api_server`, `api_login`, `tariff`, `paid_until`, `dealer_create`, `date_create`, `dealer`, `id`

**Search:** `search[value]` = exact/partial `api_login` (e.g. `DB800268-KF44Y4`).

### `GET /PartnerAccounts/Detail/{id}`

- **Referer:** `https://sb.regos.uz/PartnerAccounts/Index`
- Full HTML page for one partner account (opened from the Index «view» button).
- Billing **1.29** layout (parsed by `src/sync/partner-accounts-detail.ts` for «О тарифе»):
  - Heading badge → **Статус** (e.g. Активен)
  - Summary cards → **Абонентская плата**, **Оплачено до**, **Средняя нагрузка за период**
  - `#account-tariff-details` dl → **Наименование** (tariff), **Тариф за месяц**, **Услуги за месяц**, **Итого за период, сум**
  - `#account-limits-table` → Параметр / Используется / Общий лимит / Осталось  
    (`По тарифу` / `Дополнительно` may appear inside the limit cell)
- Legacy KPI cards (`account-kpi-title` / `Всего` / `По тарифу` / `Фактически`) are still accepted when present.

Public plan prices for calculated totals come from `https://regos.uz/ru/price` (Redis key `regos:price:ru`, long TTL).

#### Temporary workaround: billable = max(Всего, Фактически)

Regos billing can under-report **Всего** while **Фактически** shows real usage (e.g. cash registers `Всего: 1` / `Фактически: 2`). Using only **Фактически** is also wrong when paid unused resources remain in **Всего**.

Until Regos fixes billing, calculated tariff cost (`calculateTariffMonthlyTotal` in `src/sync/regos-price-page.ts`) uses `pickBillableLimit`: **max(Всего, Фактически)** for each limit, then extras = billable − included. Bot display still shows all three columns unchanged.

**Reversal when billing is fixed:**

1. In `src/sync/regos-price-page.ts`, remove `pickBillableLimit` and restore `const total = Number(limit.total)` (skip when not finite) inside `calculateTariffMonthlyTotal`.
2. Drop `pickBillableLimit` from exports and from `test/regos-price-page.test.ts` (including the max/fallback cases).
3. Remove this workaround subsection from the docs.
4. Restore the JSDoc to say cost uses portal **Всего** only.

## Timeouts

Default HTTP timeout for live search: 30s per request. Prefer `length` 20–50 for interactive queries.
