# ScrapRegosUserBot

Telegram bot and HTTP server for looking up Regos clients **live** from billing portals, plus payments (CLICK / Payme), a bot-admin panel, and an SMS gateway.

Partner, license, and RPOS data are **not** stored in SQLite. Each search hits the portal DataTables / Django admin APIs with authenticated cookie sessions. SQLite (`data/regos.db`) holds only app state: bot users, orders, payments, tech-support subscriptions, rights, etc.

## Data sources

| Source | Portal | Queried live for |
|--------|--------|------------------|
| Regos (sb) | `https://sb.regos.uz` | Partners, partner accounts |
| EasyTrade | `https://my.easytrade.uz` | Licenses |
| VCR Billing (vcr1) | `https://vcr1.regos.uz` | Partners, licenses |
| RPOS (Chayxanshik) | Django admin | Clients, accounts (optional per account) |

Authentication uses **Regos ID** SSO for sb / EasyTrade / vcr1, and Django admin login for RPOS. API details: [docs/portal-apis-regos-sb.md](docs/portal-apis-regos-sb.md), [docs/portal-apis-easytrade.md](docs/portal-apis-easytrade.md), [docs/portal-apis-vcr1.md](docs/portal-apis-vcr1.md), [docs/portal-apis-rpos.md](docs/portal-apis-rpos.md).

Support status ("Срок технической поддержки истёк") is derived from a record's registration/creation date using a 90-day rule — never from a license's own `support` field. Paid technical-support subscriptions (linked by customer phone) replace the expired badge with `Есть платные подписки ТП` while active.

## Requirements

- **Node.js 22+** (the project uses the built-in `node:sqlite` module — no native build step)
- **ffmpeg / ffprobe** on `PATH` (ticket video timelines: unique screenshots + timed speech for AI agents)
- **Playwright Chromium** (used only to warm / refresh portal login cookies; not on the search hot path)
- **Windows** for the bundled service scripts (the app itself is cross-platform; see [docs/server-deploy-linux.md](docs/server-deploy-linux.md) for Linux)
- Optional: **Redis** if you enable the Android SMS gateway (GETSMS HTTP does not require it)

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Install the Playwright browser (for session warm-up)
npx playwright install chromium

# 3. Create your environment file
copy .env.example .env    # Windows
# cp .env.example .env    # Linux/macOS

# 4. Warm portal sessions (recommended once after setup)
npm run login:sessions
```

Then edit `.env` and fill in the values (see [Configuration](#configuration)).

## Configuration

Environment variables live in `.env` at the project root. Key groups:

### Regos accounts (required for live search)

Two accounts are configured by default, `BUKHARA` and `SAMARKAND`. Each needs a Regos ID phone and password:

```
BUKHARA_REGOS_AUTH_PHONE=+998000000001
BUKHARA_REGOS_AUTH_PASSWORD=your_password
SAMARKAND_REGOS_AUTH_PHONE=+998000000002
SAMARKAND_REGOS_AUTH_PASSWORD=your_password
```

### Telegram bot (required to run the bot)

```
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_BOT_USERNAME=@YourBot
```

### Other integrations (optional)

- **Bot admin panel**: `BOT_ADMIN_LOGIN`, `BOT_ADMIN_PASSWORD` (enables `/bot-admin/`). Production UI is the React app in `bot-admin-ui/` — run `npm run bot-admin-ui:build` before (or after) deploying the server so `bot-admin-ui/dist` exists. Password login remains available. Employees with the `open_admin_dashboard` right can also use `/open_dashboard` in Telegram to receive an HTTPS login link built from `PUBLIC_BASE_URL` (first open within about 5 minutes; the same link can reopen the panel while the session is active). Configure technical-support prices and view subscription history under **Техподдержка**.
- **CLICK payments (optional)**: `ENABLE_CLICK_PAYMENT=1` plus `CLICK_MERCHANT_ID`, `CLICK_SERVICE_ID`, `CLICK_MERCHANT_USER_ID`, `CLICK_SECRET_KEY` — see [docs/payme-integration.md](docs/payme-integration.md) and [docs/click-deploy-linux.md](docs/click-deploy-linux.md). With `ENABLE_CLICK_PAYMENT=0` (or blank keys) the bot and server run on Payme only: no CLICK button on the payment page, new orders use the `payme` provider, and `/click/prepare` / `/click/complete` reply with `error: -9`.
- **Payment links**: `PUBLIC_BASE_URL`, `CLICK_SERVER_PORT` — `PUBLIC_BASE_URL` is required for payment pages, tech-support orders, Telegram dashboard login links, and the public `/prices` page opened by the bot `/prices` command. With Click off, set `ENABLE_DIRECT_PAYME_LINKS=1` to send Payme checkout URLs (`checkout.paycom.uz/{receiptId}`) in SMS/Telegram instead of `/pay?order_id=…`.
- **Payme receipts**: `PAYME_*`
- **SMS transports**: Android uses `SMS_GATEWAY_ENABLED`, `REDIS_URL`, and `SMS_GATEWAY_TOKEN`; GETSMS.UZ uses `ENABLE_GETSMS`, `GETSMS_LOGIN`, and `GETSMS_PASSWORD`; Eskiz.uz uses `ENABLE_ESKIZ`, `ESKIZ_EMAIL`, and `ESKIZ_PASSWORD`. The switches are independent and enabled providers may all send. Each transport can use its own template (`GETSMS_MESSAGE_TEMPLATE`, `ESKIZ_MESSAGE_TEMPLATE`, `SMS_GATEWAY_MESSAGE_TEMPLATE`, `TELEGRAM_MTPROTO_MESSAGE_TEMPLATE`) — see [docs/sms-gateway.md](docs/sms-gateway.md), [docs/getsms.md](docs/getsms.md), and [docs/eskiz.md](docs/eskiz.md)
- **RPOS (optional)**: `{ACCOUNT}_RPOS_USERNAME`, `{ACCOUNT}_RPOS_PASSWORD`
- **Knowledge-base MCP (optional)**: `MCP_TOKEN` enables Streamable HTTP MCP at `POST /bot-admin/mcp`. Set `MCP_KNOWLEDGE_READONLY=1` to expose search/get only. Field tasks, devices, and services use `POST /bot-admin/mcp/ops` (`MCP_OPS_READONLY=1` for read-only). See [Knowledge-base MCP](#knowledge-base-mcp).

See `.env.example` for the full annotated list.

### Access lists

- `config/access/users_phones.txt` — phone numbers allowed to use the bot as employees
- `config/access/vip_clients.txt` — VIP phone numbers (Support-expired banner is suppressed for these)

## Running

### Telegram bot

```bash
npm run bot
```

Starts the Telegram bot (long-polling). Users share their phone number to register; employees can then search by phone, license code, or API login. Each search queries the portals in real time.

Employees with the `open_admin_dashboard` right see **Open Admin Dashboard** (`/open_dashboard`) in the command menu. The command issues a login link for `/bot-admin/` tied to their Telegram ID. The first open must happen within about 5 minutes; after that the same link can reopen the panel while the session is active (login/password remains a fallback).

### Technical support subscriptions

1. Configure prices for 1 / 3 / 6 / 12 months in `/bot-admin/technical-support` (amounts are integer UZS; `0` means the duration is hidden in the bot).
2. Grant the employee the `create_technical_support` right in the Admin UI. When that employee searches a customer whose result has a phone number, the bot shows **Добавить услуги** and **Добавить ТП** on the same row.
3. **Добавить ТП** opens duration buttons with the current Admin prices. Selecting a duration creates a pending payment order (amount/duration are stored on the order and stay fixed even if prices change later).
4. Coverage activates only after online payment (Payme, or CLICK when enabled) or cash close. Each purchase is stored as a separate `subscription_order` under one per-phone `subscription`. Renewals stack from `max(payment time, previous computed end)` using calendar months (or custom duration in days). End dates are never stored; they are computed from `starts_at` + duration when needed.
5. Customer phones are normalized to `+998XXXXXXXXX` on save. A second purchase for the same number is listed as its own order with dates based on the previous period.
6. Active coverage replaces the expired-support warning with `Есть платные подписки ТП`. VIP remains independent.

### HTTP server (payments, bot-admin, SMS gateway)

```bash
npm run bot-admin-ui:build   # once per UI change / deploy
npm run server
```

Serves the payment pages, CLICK/Payme endpoints, the `/bot-admin/` React panel (including optional MCP at `/bot-admin/mcp`), the public bilingual price list at `/prices`, the SMS gateway WebSocket, and the print gateway WebSocket for the independent Windows tray agent. Listens on `CLICK_SERVER_PORT` (default `3000`).

Public price catalog: open `/prices` (Russian / O‘zbekcha switch). Edit it after logging into `/bot-admin/prices`. The Telegram `/prices` command is available to everyone and opens the public page.

Local UI development (Vite on port 5301 with API proxy) is documented in [bot-admin-ui/README.md](bot-admin-ui/README.md).

### Windows print agent

The admin panel can send jobs to the independent Windows tray app in `print-service-windows`. Create named printers in the agent (name, type: label/receipt/invoice, Windows printer, enabled). Set `PRINT_GATEWAY_TOKEN` and point the tray app at `ws://HOST/print-gateway/ws`. In admin, print by the printer name when it is enabled and the station is online. Device serials (`SR00001234`) are generated automatically on task lines and printed as QR labels.

### Knowledge-base MCP

IDEs can search and (unless read-only) edit the same knowledge base as `/bot-admin` over Streamable HTTP. No extra npm packages; the endpoint is token-authenticated and stateless JSON.

1. Set a long random `MCP_TOKEN` in `.env`. Leave it unset to keep the endpoint disabled (`503`).
2. Optionally set `MCP_KNOWLEDGE_READONLY=1` so only `knowledge_search` / `knowledge_get` / `knowledge_list_categories` are listed.
3. Restart `npm run server`. Clients call `POST https://YOUR_HOST/bot-admin/mcp` with `Authorization: Bearer <MCP_TOKEN>` (or `X-MCP-Token`).
4. Optionally set `MCP_OPS_READONLY=1`. The ops server is `POST https://YOUR_HOST/bot-admin/mcp/ops` with the same token (tasks, devices, services).

Do not commit a real token. Copy [`.cursor/mcp.json.example`](.cursor/mcp.json.example) to `.cursor/mcp.json` and replace placeholders.

**Cursor** (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "scrapregos-knowledge": {
      "url": "https://HOST/bot-admin/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_TOKEN"
      }
    },
    "scrapregos-ops": {
      "url": "https://HOST/bot-admin/mcp/ops",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_TOKEN"
      }
    }
  }
}
```

**Claude Code** (`~/.claude.json` / project MCP config):

```json
{
  "mcpServers": {
    "scrapregos-knowledge": {
      "type": "http",
      "url": "https://HOST/bot-admin/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_TOKEN"
      }
    },
    "scrapregos-ops": {
      "type": "http",
      "url": "https://HOST/bot-admin/mcp/ops",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_TOKEN"
      }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.scrapregos-knowledge]
url = "https://HOST/bot-admin/mcp"
http_headers = { Authorization = "Bearer YOUR_MCP_TOKEN" }

[mcp_servers.scrapregos-ops]
url = "https://HOST/bot-admin/mcp/ops"
http_headers = { Authorization = "Bearer YOUR_MCP_TOKEN" }
```

### Portal sessions

Warm or refresh cookie jars used by live HTTP queries:

```bash
npm run login:sessions
```

This logs into Regos (sb + EasyTrade + vcr1) for each configured account, and RPOS when credentials are set. Cookies are stored under `data/auth/`. If a search hits an expired session, the app refreshes cookies automatically (Playwright bootstrap for Regos SSO; HTTP CSRF login for RPOS with Playwright fallback).

Legacy `npm run sync:*` / JSON import scripts are retired (they exit with a short message).

## How search works

Send the bot (or call `searchUser`) a phone number, license code, serial, or partner API login. The bot queries all configured accounts in parallel via portal APIs (`search[value]` on DataTables endpoints; `?q=` on RPOS admin). Matches are returned together. For each result the bot checks the relevant date (partner `registered_at`, license `generated`/creation, etc.) and prepends `Срок технической поддержки истёк` when the record is older than 90 days. VIP-listed phones never see the expired banner. Paid TP badges still come from local SQLite.

## Deployment (Windows)

Install the bot as an auto-restarting Windows service (run from an elevated terminal):

```bash
npm run service:install     # install + start the bot service
npm run service:uninstall   # stop + remove it
```

The old daily SQLite sync scheduled task is obsolete. If it is still registered, remove it:

```bash
npm run task:uninstall
```

Optionally schedule `npm run login:sessions` periodically if you want proactive cookie refresh.

For Linux deployment see [docs/server-deploy-linux.md](docs/server-deploy-linux.md).

## Project layout

```
apps/
  bot/        Telegram bot entry point (npm run bot)
  server/     Express server: payments, bot-admin, SMS gateway (npm run server)
bot-admin-ui/ React admin SPA (npm run bot-admin-ui:build → served at /bot-admin/)
cli/          Session warm-up and legacy stubs
    src/
      admin/      Bot admin API + SPA/legacy page hosting
      mcp/        Streamable HTTP MCP (knowledge + ops for IDEs)
      bot/        Search, formatting, VIP/service/report/tech-support handlers
  db/         SQLite app-state schema (orders, users, TP, …)
  live/       Cookie sessions + HTTP client for portal queries
  sync/       Portal DataTables / RPOS clients + auth helpers
  payments/   CLICK and Payme integrations
  sms/        GETSMS HTTP client + Redis-backed Android SMS gateway
  paths.js    Central path resolver (data/, logs/, config/, public/)
config/access/ Employee and VIP phone lists
data/          SQLite DB and saved auth sessions (gitignored)
docs/          Integration, portal API, and deployment guides
scripts/       Windows service + scheduled-task installers
```

## Data & logs

- Database: `data/regos.db` (SQLite, WAL mode) — app state only; scraped catalog tables are dropped on open
- Saved auth sessions: `data/auth/*.json`
- Portal API docs: `docs/portal-apis-*.md`

## Further docs

- [docs/payme-integration.md](docs/payme-integration.md) — Payme receipts setup
- [docs/click-deploy-linux.md](docs/click-deploy-linux.md) — CLICK deployment
- [docs/sms-gateway.md](docs/sms-gateway.md) — Android SMS gateway
- [docs/getsms.md](docs/getsms.md) — GETSMS.UZ HTTP SMS
- [docs/eskiz.md](docs/eskiz.md) — Eskiz.uz HTTP SMS
- [docs/eskiz-templates.md](docs/eskiz-templates.md) — Eskiz SMS template moderation
- [docs/portal-apis-regos-sb.md](docs/portal-apis-regos-sb.md) — sb.regos.uz APIs
- [docs/portal-apis-easytrade.md](docs/portal-apis-easytrade.md) — EasyTrade APIs
- [docs/portal-apis-vcr1.md](docs/portal-apis-vcr1.md) — vcr1 APIs
- [docs/portal-apis-rpos.md](docs/portal-apis-rpos.md) — RPOS admin access
