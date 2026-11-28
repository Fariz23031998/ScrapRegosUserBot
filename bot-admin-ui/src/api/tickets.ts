import { apiUrl } from "../lib/api-url";
import { apiFetch } from "./client";
import { withSessionAccessToken } from "./session-token";
import type {
  Ticket,
  TicketDetail,
  ChatMessage,
  ChatMessagesPage,
  ChatUploadFile,
  ChannelSetting,
  RegosTicketUser,
  FirmSearchResult,
  TicketFirmLink,
  TicketAiPrompt,
  TicketChatSummary,
  TelegramTicketSettings,
} from "../lib/types";

export type TicketSummaryCounts = {
  count: number;
  slaBreached: number;
  rated: number;
  call_duration_seconds?: number;
  orders_amount?: number;
  orders_paid_amount?: number;
};

export function listTickets(params: Record<string, string>) {
  const search = new URLSearchParams(params);
  return apiFetch<{
    tickets: Ticket[];
    total: number;
    page: number;
    limit: number;
    summary?: TicketSummaryCounts;
    duration_summary?: unknown;
    active_ticket?: Ticket | null;
  }>(`/bot-admin/api/tickets?${search}`);
}

export function listTicketSummary(params: Record<string, string>) {
  const search = new URLSearchParams(params);
  return apiFetch<{ summary: TicketSummaryCounts }>(`/bot-admin/api/tickets/summary?${search}`);
}

export type TicketRatingEmployee = TicketSummaryCounts & {
  user_id: number | null;
  name: string;
};

export function listTicketRating(params: Record<string, string>) {
  const search = new URLSearchParams(params);
  return apiFetch<{ summary: TicketSummaryCounts; employees: TicketRatingEmployee[] }>(
    `/bot-admin/api/tickets/rating?${search}`,
  );
}

export function getTicket(id: number) {
  return apiFetch<{ ticket: TicketDetail }>(`/bot-admin/api/tickets/${id}`);
}

export function setTicketAiStopped(id: number, aiStopped: boolean) {
  return apiFetch<{ ok: boolean; ticket_id: number; ai_stopped: boolean; updated_at?: string | null }>(
    `/bot-admin/api/tickets/${id}/ai-state`,
    {
      method: "PUT",
      body: JSON.stringify({ ai_stopped: aiStopped }),
    },
  );
}

export function getTicketAiPrompt(id: number, params?: { message_id?: number | string }) {
  const search = new URLSearchParams();
  if (params?.message_id != null && String(params.message_id).trim()) {
    search.set("message_id", String(params.message_id));
  }
  const query = search.toString();
  return apiFetch<TicketAiPrompt>(`/bot-admin/api/tickets/${id}/ai-prompt${query ? `?${query}` : ""}`);
}

export function saveTicketSummary(
  id: number,
  payload: { summary: string; client_id?: number | null; chat_id?: string | null },
) {
  return apiFetch<{ summary: TicketChatSummary }>(`/bot-admin/api/tickets/${id}/summary`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTicketSummary(id: number) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/tickets/${id}/summary`, { method: "DELETE" });
}

export function createTicket(payload: Record<string, unknown>) {
  return apiFetch<{ ticket: Ticket }>("/bot-admin/api/tickets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTicket(id: number, payload: Record<string, unknown>) {
  return apiFetch<{ ticket: TicketDetail }>(`/bot-admin/api/tickets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listTicketUsers() {
  return apiFetch<{ users: RegosTicketUser[] }>("/bot-admin/api/tickets/users");
}

export function listTicketChannels() {
  return apiFetch<{ channels: Array<{ id: number; name?: string }> }>("/bot-admin/api/tickets/channels");
}

export function searchTicketClients(q: string) {
  return apiFetch<{ clients: Array<{ id: number; name?: string; phone?: string }> }>(
    `/bot-admin/api/tickets/clients?q=${encodeURIComponent(q)}`,
  );
}

export function getTicketMessages(id: number, params: { limit: number; offset?: number; from_end?: boolean }) {
  const search = new URLSearchParams({ limit: String(params.limit) });
  if (params.offset != null) search.set("offset", String(params.offset));
  if (params.from_end) search.set("from_end", "1");
  return apiFetch<ChatMessagesPage>(`/bot-admin/api/tickets/${id}/messages?${search}`);
}

export function sendTicketMessage(
  id: number,
  payload: { text?: string; files?: ChatUploadFile[]; file_ids?: number[]; reply_id?: number | string },
) {
  return apiFetch<{ id?: number | string; chat_id?: string; file_ids?: number[]; message?: ChatMessage }>(
    `/bot-admin/api/tickets/${id}/messages`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function getClient(id: number) {
  return apiFetch<{ client: Record<string, unknown>; firms?: TicketFirmLink[] }>(
    `/bot-admin/api/clients/${id}`,
  );
}

export function updateClient(id: number, payload: Record<string, unknown>) {
  return apiFetch<{ client: Record<string, unknown>; firms?: TicketFirmLink[] }>(
    `/bot-admin/api/clients/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function searchFirms(q: string) {
  return apiFetch<{ found?: boolean; results: FirmSearchResult[] }>(
    `/bot-admin/api/firm-search?q=${encodeURIComponent(q)}`,
  );
}

export type FirmOrderResult = {
  order: { id: string };
  payment_page_url?: string | null;
};

export function createFirmServiceOrder(payload: Record<string, unknown>) {
  return apiFetch<FirmOrderResult>("/bot-admin/api/firm-service-orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getFirmSupportPrices() {
  return apiFetch<{
    prices: Array<{ months: number; amount: number; label: string }>;
    message?: string | null;
  }>("/bot-admin/api/firm-support-prices");
}

export function createFirmSupportOrder(payload: Record<string, unknown>) {
  return apiFetch<FirmOrderResult>("/bot-admin/api/firm-support-orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getFirmTariff(firm: FirmSearchResult) {
  return apiFetch<{ message: string }>("/bot-admin/api/firm-tariff", {
    method: "POST",
    body: JSON.stringify({
      accountId: firm.accountId,
      accountLabel: firm.accountLabel,
      apiLogin: firm.apiLogin,
      tariff: firm.tariff,
    }),
  });
}

export function linkClientFirm(clientId: number, payload: Record<string, unknown>) {
  return apiFetch<{ firm: TicketFirmLink }>(`/bot-admin/api/clients/${clientId}/firms`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function unlinkClientFirm(clientId: number, linkId: number) {
  return apiFetch<{ ok: boolean }>(`/bot-admin/api/clients/${clientId}/firms/${linkId}`, {
    method: "DELETE",
  });
}

export function getFirm(type: string, recordId: string) {
  return apiFetch<{ firm: Record<string, unknown> }>(
    `/bot-admin/api/firms/${encodeURIComponent(type)}/${encodeURIComponent(recordId)}`,
  );
}

export function getChannelSettings() {
  return apiFetch<{ channels: ChannelSetting[] }>("/bot-admin/api/settings/channels");
}

export function saveChannelSettings(channels: Array<{ id: number; interaction_mode: string }>) {
  return apiFetch<{ channels: ChannelSetting[] }>("/bot-admin/api/settings/channels", {
    method: "PUT",
    body: JSON.stringify({ channels }),
  });
}

export function ticketRecordingUrl(id: number) {
  return withSessionAccessToken(
    apiUrl(`/bot-admin/api/tickets/${encodeURIComponent(String(id))}/recording`),
  );
}

export function ticketFileUrl(ticketId: number | string, fileId: number | string) {
  return withSessionAccessToken(
    apiUrl(
      `/bot-admin/api/tickets/${encodeURIComponent(String(ticketId))}/files/${encodeURIComponent(String(fileId))}`,
    ),
  );
}

export function ticketEventsUrl() {
  return apiUrl("/bot-admin/api/tickets/events");
}

export function getTelegramTicketSettings() {
  return apiFetch<{
    settings: TelegramTicketSettings;
    channels: Array<{ id: number; name?: string }>;
    users: Array<{ id: number; full_name?: string | null; login?: string | null }>;
  }>("/bot-admin/api/settings/telegram-tickets");
}

export function saveTelegramTicketSettings(payload: {
  enabled: boolean;
  ai_enabled?: boolean;
  channel_id?: number | null;
  direction?: string;
  responsible_user_id?: number | null;
  participant_user_ids?: number[];
  subject?: string;
  fallback_client_id?: number | null;
}) {
  return apiFetch<{ ok: boolean; settings: TelegramTicketSettings }>(
    "/bot-admin/api/settings/telegram-tickets",
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function searchTelegramTicketClients(query: string) {
  const search = new URLSearchParams({ q: query });
  return apiFetch<{
    clients: Array<{ id: number; name?: string | null; phone?: string | null; email?: string | null }>;
  }>(`/bot-admin/api/settings/telegram-tickets/clients?${search}`);
}
