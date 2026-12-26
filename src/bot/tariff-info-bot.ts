import type { Unchecked } from '../types/unchecked';
import type TelegramBot from 'node-telegram-bot-api';
import crypto from 'crypto';
import { isLinkedEmployee } from '../db/bot-users-db';
import { liveGetPartnerAccountDetail } from '../live/portal-search';
import { getRegosPriceCatalog, calculateTariffMonthlyTotal } from '../sync/regos-price-page';
import { answerCallbackQuerySafe, onCallbackQuery, sendChatActionSafe } from './telegram-safe';
import { bold, field, withHtml } from './telegram-html';

const DRAFT_TTL_MS = 30 * 60 * 1000;
const ACCESS_DENIED = 'Сначала пройдите регистрацию: отправьте свой номер телефона.';
const STALE_LINK = 'Ссылка устарела. Выполните поиск заново.';
const WRONG_USER = 'Эта кнопка доступна только пользователю, который выполнил поиск.';
const LOAD_FAILED = 'Не удалось загрузить информацию о тарифе. Попробуйте позже.';

const tariffDrafts: Map<any, any> = new Map();

function generateToken() {
  return crypto.randomBytes(4).toString('hex');
}

function cleanupOldDrafts() {
  const now = Date.now();
  for (const [token, draft] of tariffDrafts.entries()) {
    if (draft.expiresAt <= now) {
      tariffDrafts.delete(token);
    }
  }
}

function createTariffInfoToken(result?: any, telegramId?: any) {
  if (!result?.accountId) return null;
  cleanupOldDrafts();
  const token = generateToken();
  tariffDrafts.set(token, {
    telegramId,
    accountId: result.accountId,
    accountLabel: result.accountLabel || null,
    apiLogin: result.apiLogin || null,
    tariff: result.tariff || null,
    expiresAt: Date.now() + DRAFT_TTL_MS,
  });
  return token;
}

function formatAmountUz(value?: any) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? '-');
  return `${Math.round(n).toLocaleString('ru-RU')} сум`;
}

function formatLimitLine(limit?: any) {
  const parts: any[] = [];
  // Billing 1.29 table uses Используется / Общий лимит; legacy used Всего / Фактически.
  if (limit.actualRaw != null || limit.actual != null) {
    parts.push(`Используется: ${limit.actualRaw ?? limit.actual}`);
  }
  if (limit.totalRaw != null || limit.total != null) {
    parts.push(`Лимит: ${limit.totalRaw ?? limit.total}`);
  }
  if (limit.includedRaw != null || limit.included != null) {
    parts.push(`По тарифу: ${limit.includedRaw ?? limit.included}`);
  }
  if (limit.additionalRaw != null || limit.additional != null) {
    parts.push(`Дополнительно: ${limit.additionalRaw ?? limit.additional}`);
  }
  if (limit.remainingRaw != null || limit.remaining != null) {
    parts.push(`Осталось: ${limit.remainingRaw ?? limit.remaining}`);
  }
  return `• ${limit.name}: ${parts.join(' / ') || '-'}`;
}

function formatTariffInfoMessage(overview: any, calc: any, { apiLogin = null }: Unchecked = {}) {
  const lines = [`📦 ${bold('О тарифе')}`];
  if (apiLogin) {
    lines.push(field('🔑', 'API-логин', apiLogin));
  }
  if (overview.tariff) {
    lines.push(field('📦', 'Тариф', overview.tariff));
  }
  lines.push(field('✅', 'Статус', overview.status || '-'));
  if (overview.paidUntil) {
    lines.push(field('📅', 'Оплачено до', overview.paidUntil));
  }
  lines.push(field('📊', 'Средняя нагрузка', overview.usedLimit || '-'));
  lines.push(field('💰', 'Стоимость тарифа', overview.tariffCost || '-'));
  if (overview.monthlyTariff || overview.monthlyServices) {
    if (overview.monthlyTariff) {
      lines.push(field('💵', 'Тариф за месяц', overview.monthlyTariff));
    }
    if (overview.monthlyServices) {
      lines.push(field('🛠️', 'Услуги за месяц', overview.monthlyServices));
    }
  }

  lines.push('');
  lines.push(`📐 ${bold('Лимиты тарифа')}`);
  if (overview.limits?.length) {
    for (const limit of overview.limits) {
      lines.push(formatLimitLine(limit));
    }
  } else {
    lines.push('• —');
  }

  lines.push('');
  if (calc?.ok) {
    lines.push(field('🧮', 'Расчётная стоимость (прайс ROFEEV)', `${formatAmountUz(calc.total)}/мес`));
    if (calc.lines?.length > 1) {
      for (const line of calc.lines) {
        if (line.key === 'base') {
          lines.push(`  • ${line.label}: ${formatAmountUz(line.amount)}`);
        } else {
          lines.push(
            `  • ${line.label} × ${line.quantity}: ${formatAmountUz(line.amount)}`
          );
        }
      }
    }
  } else {
    lines.push(field('🧮', 'Расчётная стоимость (прайс ROFEEV)', 'не удалось рассчитать'));
  }

  return lines.join('\n');
}

async function buildTariffInfoReply(draft?: any) {
  const overview = await liveGetPartnerAccountDetail(draft.accountId, draft.accountLabel);

  let catalog: any = null;
  try {
    catalog = await getRegosPriceCatalog();
  } catch (err: any) {
    console.error('[tariff-info] price catalog failed:', err.message || err);
  }

  const tariffName = overview.tariff || draft.tariff || null;
  const calc = catalog
    ? calculateTariffMonthlyTotal(
        { tariffName, limits: overview.limits || [] },
        catalog
      )
    : { ok: false, reason: 'catalog_unavailable', total: null, lines: [] };

  return formatTariffInfoMessage(overview, calc, {
    apiLogin: draft.apiLogin || null,
  });
}

function registerTariffInfoHandlers(bot: TelegramBot, { getBotUser }: Unchecked) {
  onCallbackQuery(bot, 'tariff info', async (query?: any) => {
    const data = query.data || '';
    if (!data.startsWith('tariff:info:')) return;

    const chatId = query.message?.chat?.id;
    const telegramId = query.from.id;
    const botUser = getBotUser(telegramId);
    await answerCallbackQuerySafe(bot, query.id);

    if (!botUser || !isLinkedEmployee(botUser)) {
      await bot.sendMessage(chatId, ACCESS_DENIED);
      return;
    }

    const token = data.slice('tariff:info:'.length);
    cleanupOldDrafts();
    const draft = tariffDrafts.get(token);
    if (!draft || draft.expiresAt <= Date.now()) {
      tariffDrafts.delete(token);
      await bot.sendMessage(chatId, STALE_LINK);
      return;
    }
    if (draft.telegramId !== telegramId) {
      await bot.sendMessage(chatId, WRONG_USER);
      return;
    }

    await sendChatActionSafe(bot, chatId);
    try {
      const text = await buildTariffInfoReply(draft);
      await bot.sendMessage(chatId, text, withHtml());
    } catch (err: any) {
      console.error('[tariff-info] failed:', err.message || err);
      await bot.sendMessage(chatId, LOAD_FAILED);
    }
  });
}

export {
  createTariffInfoToken,
  formatTariffInfoMessage,
  formatAmountUz,
  registerTariffInfoHandlers,
  buildTariffInfoReply,
};
