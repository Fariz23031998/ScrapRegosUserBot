import type { Db } from '../types/db';
import { getOrderById } from '../db/partners-db';
import { formatClickUrl, isClickPaymentEnabled } from './click';
import { getPaymeCheckoutBase } from './payme';
import {
  formatReceiptCheckoutUrl,
  getOrCreatePaymeCheckoutUrl,
  syncPaymeReceiptStatus,
} from './payme-receipts';

function getPublicBaseUrl() {
  const raw = String(process.env.PUBLIC_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return '';
  // Accept "http:host:port" typos as "http://host:port".
  return raw.replace(/^(https?):(?!\/\/)/i, '$1://');
}

const ORDER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isOrderId(value?: any) {
  return ORDER_ID_PATTERN.test(String(value || '').trim());
}

function formatPaymentPageUrl(orderId?: any) {
  const base = getPublicBaseUrl();
  if (!base || !orderId) return null;
  return `${base}/pay?order_id=${encodeURIComponent(orderId)}`;
}

function isDirectPaymeLinksEnabled() {
  return process.env.ENABLE_DIRECT_PAYME_LINKS === '1' && !isClickPaymentEnabled();
}

function isPaymeCheckoutUrl(url?: any) {
  const value = String(url || '').trim();
  if (!value) return false;
  const base = getPaymeCheckoutBase();
  return value === base || value.startsWith(`${base}/`);
}

function paymentShareLinkLabel(url?: any) {
  return isPaymeCheckoutUrl(url) ? 'Оплатить' : 'Страница оплаты';
}

/**
 * Sync display helper for unpaid-order lists.
 * Reuses an existing Payme receipt when direct links are enabled; never creates receipts.
 */
function formatPaymentShareUrl(order?: any) {
  if (!order?.id) return null;
  if (isDirectPaymeLinksEnabled() && order.payme_receipt_id) {
    return formatReceiptCheckoutUrl(order.payme_receipt_id);
  }
  return formatPaymentPageUrl(order.id);
}

/**
 * Resolve the URL to send in SMS / Telegram / admin responses.
 * When ENABLE_DIRECT_PAYME_LINKS=1 and Click is off, creates (or reuses) a Payme receipt.
 * Falls back to the intermediate /pay page on Payme API failure.
 */
async function resolvePaymentShareUrl(db: Db, order?: any) {
  if (!order?.id) return null;

  if (!isDirectPaymeLinksEnabled()) {
    return formatPaymentPageUrl(order.id);
  }

  try {
    const url = await getOrCreatePaymeCheckoutUrl(db, order);
    if (url) return url;
  } catch (error: any) {
    console.error(
      `Direct Payme share URL failed for order ${order.id}, falling back to payment page:`,
      error.message || error
    );
  }

  return formatPaymentPageUrl(order.id);
}

function formatTicketAdminUrl(ticketId?: any) {
  const { formatTicketAdminUrl: formatUrl } = (require('../bot/order-ticket') as typeof import('../bot/order-ticket'));
  return formatUrl(ticketId);
}

function getDefaultPaymentProvider() {
  return isClickPaymentEnabled() ? 'click' : 'payme';
}

function buildClickPaymentOption(order?: any) {
  try {
    return {
      provider: 'click',
      label: 'CLICK',
      url: formatClickUrl(order.id, order.amount),
      enabled: true,
    };
  } catch {
    return null;
  }
}

async function buildPaymePaymentOption(db: Db, order?: any) {
  try {
    const url = await getOrCreatePaymeCheckoutUrl(db, order);
    if (!url) {
      return null;
    }
    return {
      provider: 'payme',
      label: 'Payme',
      url,
      enabled: true,
    };
  } catch (error: any) {
    console.error('Payme payment option error:', error.message);
    return null;
  }
}

async function getPaymentOptionsForOrder(db: Db, orderId?: any) {
  let order = getOrderById(db, orderId);
  if (!order) {
    return null;
  }

  // Sync Payme receipt before offering checkout so a paid receipt is not replaced.
  if (order.status === 'pending' && order.payme_receipt_id) {
    try {
      await syncPaymeReceiptStatus(db, orderId);
    } catch (error: any) {
      console.error('Payme sync before payment options failed:', error.message || error);
    }
    order = getOrderById(db, orderId) || order;
  }

  const payments: any[] = [];
  if (order.status === 'pending') {
    const paymeOption = await buildPaymePaymentOption(db, order);
    if (paymeOption) {
      payments.push(paymeOption);
    }
    if (isClickPaymentEnabled()) {
      const clickOption = buildClickPaymentOption(order);
      if (clickOption) {
        payments.push(clickOption);
      }
    }
  }

  return {
    order: {
      id: order.id,
      amount: order.amount,
      currency: order.currency || 'UZS',
      status: order.status,
      client_phone: order.client_phone,
      additional_phone: order.additional_phone,
      created_at: order.created_at,
      paid_at: order.paid_at,
    },
    payment_page_url: await resolvePaymentShareUrl(db, order),
    payments,
  };
}

function getPublicDir() {
  const { publicDir } = (require('../paths') as typeof import('../paths'));
  return publicDir();
}

export {
  getPublicBaseUrl,
  isOrderId,
  formatPaymentPageUrl,
  formatPaymentShareUrl,
  resolvePaymentShareUrl,
  isDirectPaymeLinksEnabled,
  isPaymeCheckoutUrl,
  paymentShareLinkLabel,
  formatTicketAdminUrl,
  getDefaultPaymentProvider,
  getPaymentOptionsForOrder,
  getPublicDir,
};
