import type { Unchecked } from '../types/unchecked';
import type { Db } from '../types/db';
import { loadAiSettings, resolveAgentModel, resolveAgentMaxSteps } from './settings';
import { runAgent, truncateText, prependUserContext, buildPromptCacheKey } from './run-agent';
import { getProvider } from './providers/registry';
import { createCustomerTools } from './tools/customer';
import { prepareAgentTools } from './tools/catalog';
import { CUSTOMER_SYSTEM_PROMPT, CUSTOMER_ASSIST_PROMPT_SUFFIX } from './default-prompts';
import { getResolvedPrompt } from '../db/ai-prompts';
import { promptContextFromTicket } from '../db/ai-prompt-variables';
import { factoryToolDescription } from './tools/descriptions';
import { listClientTicketSummaries } from '../db/ticket-summaries';
import { formatPriorSummariesForPrompt, resolveTicketClientId } from './ticket-period';
import { historyHasAudioTranscript, historyHasVisionParts } from './chat-media';
import { buildUploadedMessageContent, toModelHistory } from './chat-uploads';
import {
  loadCustomerAgentChatContext,
  formatMessageText,
  resolveAiAuthorUserId,
  deliverCustomerReplyToTelegram,
} from './customer-agent';
import { getOrCreateTicketAssistSession, listTicketAssistMessages, addTicketAssistMessage } from '../db/ticket-assist-sessions';

const inflightSessions: Set<any> = new Set();

const CUSTOMER_ASSIST_SYSTEM_PROMPT = `${CUSTOMER_SYSTEM_PROMPT}
${CUSTOMER_ASSIST_PROMPT_SUFFIX}`;

function authorLabel(item?: any) {
  const type = String(item?.author_entity_type || '');
  if (type === 'Client') return 'Клиент';
  if (type === 'ChatBot') return 'Бот';
  if (type === 'User') return 'Сотрудник';
  return type || 'Система';
}

function formatTicketChatSnapshot(messages?: any, filesById?: any, db: any = null) {
  const lines: any[] = [];
  for (const item of messages || []) {
    if (String(item.message_type || 'Regular') !== 'Regular') continue;
    const text = formatMessageText(item, filesById, null, db);
    if (!text) continue;
    lines.push(`${authorLabel(item)}: ${text}`);
  }
  return lines.join('\n');
}

function formatTicketMeta(ticket?: any) {
  if (!ticket?.id) return '';
  const client = ticket.client || {};
  return [
    `Обращение #${ticket.id}.`,
    `Статус: ${ticket.status || '—'}.`,
    `Тема: ${ticket.subject || '—'}.`,
    `Клиент: ${client.name || '—'} (${client.phone || '—'}).`,
  ].join(' ');
}

function buildCustomerAssistSystemPrompt(db: Db, ticket?: any) {
  const context = promptContextFromTicket(ticket);
  return [getResolvedPrompt(db, 'customer', context), getResolvedPrompt(db, 'customer_assist', context)]
    .filter(Boolean)
    .join('\n\n');
}

function buildCustomerAssistContextContent(db: Db, { ticket, chatSnapshot }: Unchecked = {}) {
  const parts: any[] = [];
  const meta = formatTicketMeta(ticket);
  if (meta) parts.push(meta);
  const summaries = formatPriorSummariesForPrompt(
    listClientTicketSummaries(db, resolveTicketClientId(ticket), { excludeTicketId: ticket?.id })
  );
  if (summaries) parts.push(summaries);
  if (chatSnapshot) {
    parts.push(`Текущая переписка обращения (клиент видит только её):\n${chatSnapshot}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

function serializeTicketAssistSession(db: Db, session: any, extra: any = {}) {
  return {
    session_id: session.id,
    ticket_id: session.ticket_id,
    messages: listTicketAssistMessages(db, session.id),
    ...extra,
  };
}

function serializePreviewTools(tools?: any) {
  return (tools || []).map((tool?: any) => ({
    name: tool.name,
    description: tool.description || '',
    parameters: tool.parameters || { type: 'object', properties: {} },
  }));
}

async function assembleTicketAssistPrompt({
  db,
  ticket,
  session,
  settings,
  deps = {},
  history,
  onReplySent,
  onReplyPending,
  requireConfirm = false,
}: Unchecked = {}) {
  const modelHistory = history || toModelHistory(listTicketAssistMessages(db, session.id));
  const chatId = ticket.chat_id != null ? String(ticket.chat_id).trim() : '';
  let filesById: Map<any, any> = new Map();
  let chatSnapshot = '';
  if (chatId) {
    const context = await loadCustomerAgentChatContext({
      db,
      chatId,
      historyLimit: settings.historyLimit,
      ticket,
      deps,
    });
    filesById = context.filesById || new Map();
    chatSnapshot = formatTicketChatSnapshot(context.messages, filesById, db);
  }
  const tools = prepareAgentTools(
    [
      ...createCustomerTools({
        db,
        ticket,
        chatId,
        filesById,
        deps: { ...deps, transcribeModel: settings.transcribeModel },
      }),
      createReplyToCustomerTool({
        db,
        ticket,
        chatId,
        deps,
        requireConfirm: Boolean(requireConfirm),
        onSent: onReplySent,
        onPending: onReplyPending,
      }),
    ],
    { db, settings, agentSlug: 'customer_assist', ticket },
  );
  return {
    system: buildCustomerAssistSystemPrompt(db, ticket),
    messages: prependUserContext(
      modelHistory,
      buildCustomerAssistContextContent(db, { ticket, chatSnapshot }),
    ),
    tools: tools.activeTools,
    toolPool: tools.toolPool,
    chatId,
    history: modelHistory,
  };
}

async function previewTicketAssistPrompt({ db, userId, ticketId, sessionId, deps = {} }: Unchecked = {}) {
  const findTicket = deps.findTicketById || (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).findTicketById;
  const ticket = await findTicket(ticketId);
  if (!ticket) {
    throw new Error('TICKET_NOT_FOUND');
  }
  const loadSettings = deps.loadAiSettings || loadAiSettings;
  const settings = loadSettings(db);
  const session = getOrCreateTicketAssistSession(db, {
    sessionId,
    userId,
    ticketId: ticket.id,
  });
  const assembled = await assembleTicketAssistPrompt({ db, ticket, session, settings, deps });
  return {
    system: assembled.system,
    messages: assembled.messages,
    tools: serializePreviewTools(assembled.tools),
    settings: {
      enabled: Boolean(settings.enabled),
      test_mode: Boolean(settings.testMode),
      provider: settings.provider || null,
      model: resolveAgentModel(settings, 'customer_assist'),
      history_limit: settings.historyLimit,
    },
    session_id: session!.id,
    ticket_id: ticket.id,
    chat_id: assembled.chatId || null,
  };
}

async function loadTicketAssistSession({ db, userId, ticketId, sessionId, reset = false, deps = {} }: Unchecked = {}) {
  const findTicket = deps.findTicketById || (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).findTicketById;
  const ticket = await findTicket(ticketId);
  if (!ticket) {
    throw new Error('TICKET_NOT_FOUND');
  }
  const session = getOrCreateTicketAssistSession(db, {
    sessionId,
    userId,
    ticketId: ticket.id,
    reset,
  });
  return serializeTicketAssistSession(db, session);
}

async function sendAssistCustomerReply({
  db,
  ticket,
  chatId,
  text,
  deps = {},
}: Unchecked = {}): Promise<{ ok: true; reply: string; telegram_sent?: boolean } | { ok: false; error: string }> {
  const reply = truncateText(text);
  if (!reply) return { ok: false, error: 'empty_text' };
  const id = String(chatId || ticket?.chat_id || '').trim();
  if (!id) return { ok: false, error: 'no-chat' };
  const authorEntityId = resolveAiAuthorUserId();
  if (!authorEntityId) return { ok: false, error: 'no-author' };
  if (!ticket?.id) return { ok: false, error: 'missing_ticket' };

  const addTicketMessage =
    deps.addTicketMessage || (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).addTicketMessage;
  const ensureParticipant =
    deps.ensureTicketParticipant ||
    (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).ensureTicketParticipant;
  const isParticipant =
    deps.isTicketStaffParticipant ||
    (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).isTicketStaffParticipant;

  if (!isParticipant(ticket, authorEntityId)) {
    try {
      await ensureParticipant(ticket.id, authorEntityId);
    } catch (error: any) {
      return { ok: false, error: error.message || 'not-participant' };
    }
  }

  try {
    await addTicketMessage({
      chatId: id,
      text: reply,
      authorEntityType: 'User',
      authorEntityId,
    });
  } catch (error: any) {
    return { ok: false, error: error.message || 'send-failed' };
  }

  let telegramSent = false;
  if (db) {
    try {
      const telegram = await deliverCustomerReplyToTelegram(db, {
        ticket,
        chatId: id,
        reply,
        deps,
      });
      telegramSent = Boolean(telegram?.sent);
    } catch (telegramError: any) {
      console.error(
        `[telegram-ticket] assist reply bridge failed ticket=${ticket.id}:`,
        telegramError?.message || telegramError
      );
    }
  }

  return { ok: true, reply, telegram_sent: telegramSent };
}

function createReplyToCustomerTool({
  db,
  ticket,
  chatId,
  deps = {},
  onSent,
  onPending,
  requireConfirm = false,
}: Unchecked = {}) {
  return {
    name: 'reply_to_customer',
    description: factoryToolDescription('reply_to_customer'),
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Message the customer will see' },
      },
      required: ['text'],
    },
    execute: async ({ text }: Unchecked = {}) => {
      const reply = truncateText(text);
      if (!reply) return { ok: false, error: 'empty_text' };

      if (requireConfirm) {
        onPending?.(reply);
        return { ok: true, pending_confirmation: true, text: reply };
      }

      const sent = await sendAssistCustomerReply({ db, ticket, chatId, text: reply, deps });
      if (!sent.ok) return { ok: false, error: sent.error };

      onSent?.(sent.reply);
      return { ok: true, sent: true };
    },
  };
}

async function confirmTicketAssistCustomerReply({
  db,
  userId,
  ticketId,
  sessionId,
  text,
  deps = {},
}: Unchecked = {}) {
  const reply = truncateText(text);
  if (!reply) {
    throw new Error('EMPTY_MESSAGE');
  }

  const findTicket =
    deps.findTicketById || (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).findTicketById;
  const ticket = await findTicket(ticketId);
  if (!ticket) {
    throw new Error('TICKET_NOT_FOUND');
  }

  const session = getOrCreateTicketAssistSession(db, {
    sessionId,
    userId,
    ticketId: ticket.id,
  });
  const chatId = ticket.chat_id != null ? String(ticket.chat_id).trim() : '';
  const sent = await sendAssistCustomerReply({ db, ticket, chatId, text: reply, deps });
  if (!sent.ok) {
    const error = new Error(sent.error);
    (error as any).assistSendError = sent.error;
    throw error;
  }

  return serializeTicketAssistSession(db, session, {
    replied_to_customer: true,
    customer_reply: sent.reply,
    pending_customer_reply: null,
  });
}

async function runTicketAssistAgent({
  db,
  userId,
  ticketId,
  sessionId,
  message,
  files = [],
  confirmBeforeSend = false,
  deps = {},
  onDelta,
}: Unchecked = {}) {
  const text = String(message || '').trim();
  const uploads = Array.isArray(files) ? files : [];
  if (!text && uploads.length === 0) {
    throw new Error('EMPTY_MESSAGE');
  }

  const findTicket = deps.findTicketById || (require('../integrations/regos-crm') as typeof import('../integrations/regos-crm')).findTicketById;
  const ticket = await findTicket(ticketId);
  if (!ticket) {
    throw new Error('TICKET_NOT_FOUND');
  }

  const session = getOrCreateTicketAssistSession(db, {
    sessionId,
    userId,
    ticketId: ticket.id,
  });
  const lockKey = String(session!.id);
  if (inflightSessions.has(lockKey)) {
    throw new Error('SESSION_BUSY');
  }
  inflightSessions.add(lockKey);

  try {
    addTicketAssistMessage(db, session!.id, {
      role: 'user',
      content: text,
      attachments: uploads,
    });

    const loadSettings = deps.loadAiSettings || loadAiSettings;
    const settings = loadSettings(db);
    const lastUserContent = await buildUploadedMessageContent(text, uploads, {
      transcribe: deps.transcribeChatAudio,
      transcribeModel: settings.transcribeModel,
    });
    const history = toModelHistory(listTicketAssistMessages(db, session!.id), { lastUserContent });

    const run = deps.runAgent || runAgent;
    const provider = deps.provider || getProvider(settings.provider);
    const requireConfirm = Boolean(confirmBeforeSend);
    let repliedToCustomer = false;
    let customerReply: any = null;
    let pendingCustomerReply: any = null;
    const assembled = await assembleTicketAssistPrompt({
      db,
      ticket,
      session,
      settings,
      deps,
      history,
      requireConfirm,
      onReplySent: (reply?: any) => {
        repliedToCustomer = true;
        customerReply = reply;
        pendingCustomerReply = null;
      },
      onReplyPending: (reply?: any) => {
        pendingCustomerReply = reply;
        repliedToCustomer = false;
        customerReply = null;
      },
    });

    const result = await run({
      provider,
      providerName: settings.provider,
      model: resolveAgentModel(settings, 'customer_assist'),
      system: assembled.system,
      messages: assembled.messages,
      promptCacheKey: buildPromptCacheKey('customer_assist', ticket.id),
      tools: assembled.tools,
      toolPool: assembled.toolPool,
      reasoningEffort: settings.reasoningEffort,
      hasVision: historyHasVisionParts(assembled.history),
      hasAudio: historyHasAudioTranscript(assembled.history),
      maxSteps: resolveAgentMaxSteps(settings, 'customer_assist'),
      onDelta,
    });

    const reply = truncateText(result.content) || 'Готово.';
    addTicketAssistMessage(db, session!.id, { role: 'assistant', content: reply });
    return serializeTicketAssistSession(db, session, {
      reply,
      replied_to_customer: repliedToCustomer,
      customer_reply: customerReply,
      pending_customer_reply: pendingCustomerReply,
    });
  } finally {
    inflightSessions.delete(lockKey);
  }
}

function resetTicketAssistLocks() {
  inflightSessions.clear();
}

export {
  CUSTOMER_ASSIST_SYSTEM_PROMPT,
  CUSTOMER_ASSIST_PROMPT_SUFFIX,
  buildCustomerAssistSystemPrompt,
  buildCustomerAssistContextContent,
  confirmTicketAssistCustomerReply,
  createReplyToCustomerTool,
  formatTicketChatSnapshot,
  loadTicketAssistSession,
  previewTicketAssistPrompt,
  runTicketAssistAgent,
  resetTicketAssistLocks,
  sendAssistCustomerReply,
};
