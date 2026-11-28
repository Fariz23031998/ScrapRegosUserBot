import { apiFetch } from "./client";
import type {
  BotUser,
  Order,
  OrderLog,
  OrderSummary,
  AdminLog,
  PaymentType,
  RightMeta,
  RegosUser,
} from "../lib/types";

export function getRightsMeta() {
  return apiFetch<{ rights: RightMeta[] }>("/bot-admin/rights-meta");
}

export function listUsers(params: {
  page: number;
  limit: number;
  q?: string;
  role?: string;
  sort?: string;
  deleted?: "active" | "only" | "all";
}) {
  const search = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  if (params.q) search.set("q", params.q);
  if (params.role) search.set("role", params.role);
  if (params.sort) search.set("sort", params.sort);
  if (params.deleted) search.set("deleted", params.deleted);
  return apiFetch<{ users: BotUser[]; total: number; page: number; limit: number }>(
    `/bot-admin/api/users?${search}`,
  );
}

export function listRegosUsers() {
  return apiFetch<{ users: RegosUser[] }>("/bot-admin/api/regos-users");
}

export function createUser(payload: Record<string, unknown>) {
  return apiFetch<{ user: BotUser }>("/bot-admin/api/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateUser(id: number, payload: Record<string, unknown>) {
  return apiFetch<{ user: BotUser }>(`/bot-admin/api/users/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteUser(id: number) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/users/${id}`, { method: "DELETE" });
}

export function restoreUser(id: number) {
  return apiFetch<{ ok: boolean; user: BotUser }>(`/bot-admin/api/users/${id}/restore`, {
    method: "POST",
  });
}

export function promoteUser(id: number, payload: Record<string, unknown>) {
  return apiFetch<{ user: BotUser }>(`/bot-admin/api/users/${id}/promote`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteRegosLink(id: number) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/users/${id}/regos-link`, { method: "DELETE" });
}

export function regosAutoLink() {
  return apiFetch<{ linked: number }>("/bot-admin/api/users/regos-auto-link", { method: "POST" });
}

export function listOrders(params: Record<string, string>) {
  const search = new URLSearchParams(params);
  return apiFetch<{
    orders: Order[];
    total: number;
    page: number;
    limit: number;
    summary?: OrderSummary;
  }>(`/bot-admin/api/orders?${search}`);
}

export function listOrderEmployees() {
  return apiFetch<{
    employees: Array<{ telegram_id: number; display_name?: string | null; phone?: string | null }>;
  }>("/bot-admin/api/orders/employees");
}

export function deleteOrder(id: string) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/delete`, {
    method: "POST",
  });
}

export function deleteCashOrder(id: string) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/delete-cash`, {
    method: "POST",
  });
}

export function listOrderPaymentTypes() {
  return apiFetch<{ payment_types: PaymentType[] }>("/bot-admin/api/orders/payment-types");
}

export function markPaidCash(id: string, payload: { payment_type_id: number }) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/paid-cash`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function renotifyOrder(id: string) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/renotify`, {
    method: "POST",
  });
}

export function regenerateOrderPaymentLink(id: string) {
  return apiFetch<{
    ok: boolean;
    payment_page_url?: string | null;
    payment_link_expired?: boolean;
    order: Order;
  }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/regenerate-payment-link`, {
    method: "POST",
  });
}

export function checkOrderPayme(id: string) {
  return apiFetch<{
    ok: boolean;
    status?: string;
    receiptId?: string | null;
    receiptState?: number | null;
    message?: string;
    order: Order;
  }>(`/bot-admin/api/orders/${encodeURIComponent(id)}/check-payme`, {
    method: "POST",
  });
}

export function reverseOrderPayment(id: string) {
  return apiFetch<{ ok: boolean; message?: string; order: Order }>(
    `/bot-admin/api/orders/${encodeURIComponent(id)}/reverse-payment`,
    { method: "POST" },
  );
}

export function changeOrderEmployee(id: string, payload: { telegram_id: number }) {
  return apiFetch<{ ok: boolean; order: Order }>(
    `/bot-admin/api/orders/${encodeURIComponent(id)}/change-employee`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function createOrder(payload: Record<string, unknown>) {
  return apiFetch<{ order: Order; payment_page_url?: string }>("/bot-admin/api/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listOrderLogs(params: { page: number; limit: number; q?: string; sort?: string }) {
  const search = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  if (params.q) search.set("q", params.q);
  if (params.sort) search.set("sort", params.sort);
  return apiFetch<{ logs: OrderLog[]; total: number; page: number; limit: number }>(
    `/bot-admin/api/order-logs?${search}`,
  );
}

export function listAdminLogs(params: { page: number; limit: number; q?: string; sort?: string }) {
  const search = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  if (params.q) search.set("q", params.q);
  if (params.sort) search.set("sort", params.sort);
  return apiFetch<{ logs: AdminLog[]; total: number; page: number; limit: number }>(
    `/bot-admin/api/logs?${search}`,
  );
}
