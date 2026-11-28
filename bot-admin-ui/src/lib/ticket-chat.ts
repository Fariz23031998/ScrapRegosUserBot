import type { ChatFile, ChatMessage } from "./types";

export const CHAT_PAGE_LIMIT = 50;
export const MAX_CHAT_FILES = 5;
export const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "ogg", "wav", "m4a", "aac", "opus", "oga", "weba"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "avi", "mkv"]);

export function fileExtension(name: string): string {
  const base = String(name || "").split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase().slice(0, 10);
}

function chatFileExtension(file: ChatFile | File): string {
  if (file instanceof File) return fileExtension(file.name);
  return String(file.extension || fileExtension(file.name || ""))
    .replace(/^\./, "")
    .toLowerCase();
}

function chatFileMime(file: ChatFile | File): string {
  if (file instanceof File) return String(file.type || "").toLowerCase();
  return String(file.mime_type || file.mime || file.type || "").toLowerCase();
}

function chatFileMediaType(file: ChatFile | File): string {
  if (file instanceof File) return "";
  return String(file.media_type || "").toLowerCase();
}

export function isChatImage(file: ChatFile | File): boolean {
  const mediaType = chatFileMediaType(file);
  if (mediaType === "image" || mediaType === "photo" || mediaType === "picture") return true;
  const mime = chatFileMime(file);
  if (mime.startsWith("image/")) return true;
  return IMAGE_EXTENSIONS.has(chatFileExtension(file));
}

export function isChatAudio(file: ChatFile | File): boolean {
  const mediaType = chatFileMediaType(file);
  if (mediaType === "audio" || mediaType === "voice") return true;
  const mime = chatFileMime(file);
  if (mime.startsWith("audio/")) return true;
  return AUDIO_EXTENSIONS.has(chatFileExtension(file));
}

export function isChatVideo(file: ChatFile | File): boolean {
  const mediaType = chatFileMediaType(file);
  if (mediaType === "video") return true;
  const mime = chatFileMime(file);
  if (mime.startsWith("video/")) return true;
  return VIDEO_EXTENSIONS.has(chatFileExtension(file));
}

export function chatFileMimeType(file: ChatFile | File): string {
  const mime = chatFileMime(file).split(";")[0].trim();
  const generic = !mime || mime === "application/octet-stream" || mime === "binary/octet-stream";
  if (mime && !generic && (mime.startsWith("audio/") || mime.startsWith("video/") || mime.startsWith("image/"))) {
    return mime;
  }
  const ext = chatFileExtension(file);
  if (isChatAudio(file)) {
    if (ext === "mp3") return "audio/mpeg";
    if (ext === "ogg" || ext === "oga" || ext === "opus") return "audio/ogg";
    if (ext === "wav") return "audio/wav";
    if (ext === "m4a") return "audio/mp4";
    if (ext === "aac") return "audio/aac";
    if (ext === "weba") return "audio/webm";
    if (mime.startsWith("audio/")) return mime;
    return "";
  }
  if (isChatVideo(file)) {
    if (ext === "mp4" || ext === "m4v") return "video/mp4";
    if (ext === "webm") return "video/webm";
    if (ext === "mov") return "video/quicktime";
    if (ext === "ogv") return "video/ogg";
    if (mime.startsWith("video/")) return mime;
    return "";
  }
  if (!generic && mime.startsWith("image/")) return mime;
  return "";
}

export function formatFileSize(bytes: number): string {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} КБ`;
  return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
}

export function recordedVoiceFile(blob: Blob, now = Date.now()): File {
  const mime = String(blob?.type || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const useMp4 = mime.includes("mp4") || mime.includes("aac");
  if (useMp4) {
    const type = mime.startsWith("audio/") ? mime : "audio/mp4";
    return new File([blob], `voice-${now}.m4a`, { type });
  }
  return new File([blob], `voice-${now}.weba`, { type: "audio/webm" });
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("Не удалось прочитать файл."));
    reader.readAsDataURL(file);
  });
}

export function isFileDrag(event: { dataTransfer?: DataTransfer | null }): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return [...types].includes("Files");
}

export function filesFromDataTransfer(dataTransfer: DataTransfer | null): File[] {
  const files: File[] = [];
  const items = dataTransfer?.items;
  if (items && items.length) {
    for (const item of items) {
      if (item.kind !== "file") continue;
      const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
      if (entry && entry.isDirectory) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    return files;
  }
  return [...(dataTransfer?.files || [])];
}

export function chatAuthorBadge(message: ChatMessage): { label: string; className: string } {
  const messageType = String(message.message_type || "");
  if (messageType === "System") {
    return { label: "Система", className: "ticket-chat__badge ticket-chat__badge--system" };
  }
  if (messageType === "Private") {
    return { label: "Приват", className: "ticket-chat__badge ticket-chat__badge--private" };
  }
  const entityType = String(message.author_entity_type || "");
  const role = String(message.author_role || "");
  if (entityType === "Client" || role === "Member") {
    return { label: "Клиент", className: "ticket-chat__badge ticket-chat__badge--client" };
  }
  if (entityType === "ChatBot" || role === "Bot") {
    return { label: "Бот", className: "ticket-chat__badge ticket-chat__badge--bot" };
  }
  if (entityType === "User" || role === "Staff" || message.is_staff) {
    return { label: "Сотрудник", className: "ticket-chat__badge ticket-chat__badge--staff" };
  }
  return { label: entityType || role || "Сообщение", className: "ticket-chat__badge" };
}

export function chatMessageClass(message: ChatMessage): string {
  const messageType = String(message.message_type || "");
  if (messageType === "System") return "ticket-chat__msg ticket-chat__msg--system";
  if (messageType === "Private") return "ticket-chat__msg ticket-chat__msg--private";
  const entityType = String(message.author_entity_type || "");
  const role = String(message.author_role || "");
  if (entityType === "Client" || role === "Member") {
    return "ticket-chat__msg ticket-chat__msg--client";
  }
  if (entityType === "ChatBot" || role === "Bot") {
    return "ticket-chat__msg ticket-chat__msg--bot";
  }
  if (entityType === "User" || role === "Staff" || message.is_staff) {
    return "ticket-chat__msg ticket-chat__msg--staff";
  }
  return "ticket-chat__msg";
}

export function chatMessageSearchText(message: ChatMessage): string {
  return String(message.display_text || message.text || "").trim();
}

export function canReplyToTelegramClientMessage(message: ChatMessage): boolean {
  return Boolean(message?.can_telegram_reply);
}

export function truncateChatReplyPreview(text: string, maxLength = 120): string {
  const value = String(text || "").trim().replace(/\s+/g, " ");
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function findChatMessageMatchIds(messages: ChatMessage[], query: string): string[] {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return [];
  const ids: string[] = [];
  for (const message of messages) {
    if (message?.id == null || message.id === "") continue;
    const haystack = chatMessageSearchText(message).toLowerCase();
    if (!haystack.includes(needle)) continue;
    ids.push(String(message.id));
  }
  return ids;
}

export function escapeRegExp(value: string): string {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Split text into plain / match segments for search highlighting. */
export function splitSearchHighlight(text: string, query: string): Array<{ text: string; match: boolean }> {
  const source = String(text || "");
  const needle = String(query || "").trim();
  if (!source || !needle) return source ? [{ text: source, match: false }] : [];
  const pattern = new RegExp(`(${escapeRegExp(needle)})`, "gi");
  const parts = source.split(pattern);
  const segments: Array<{ text: string; match: boolean }> = [];
  for (const part of parts) {
    if (!part) continue;
    segments.push({ text: part, match: part.toLowerCase() === needle.toLowerCase() });
  }
  return segments.length ? segments : [{ text: source, match: false }];
}

export function mergeMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[],
  { prepend = false }: { prepend?: boolean } = {},
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  const ordered = prepend ? [...incoming, ...existing] : [...existing, ...incoming];
  for (const message of ordered) {
    if (message?.id == null || message.id === "") continue;
    byId.set(String(message.id), message);
  }
  return [...byId.values()].sort((a, b) => {
    const dateA = Number(a.created_date) || 0;
    const dateB = Number(b.created_date) || 0;
    if (dateA !== dateB) return dateA - dateB;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function nextOlderMessagesOffset(
  page: { next_offset?: number; offset?: number; messages?: unknown[] },
  fallback = 0,
): number {
  const offset = Number(page.offset);
  const count = Array.isArray(page.messages) ? page.messages.length : 0;
  const advanced = (Number.isInteger(offset) && offset >= 0 ? offset : 0) + count;
  const next = Number(page.next_offset);
  const fromApi = Number.isInteger(next) && next >= 0 ? next : 0;
  // Prefer API cursor, but never go backwards/stuck when the page itself advanced.
  const resolved = Math.max(fromApi, advanced);
  return resolved > 0 ? resolved : fallback;
}

export function chatFileDisplayName(file: ChatFile): string {
  if (file.name) return file.name;
  if (file.extension) return `файл.${String(file.extension).replace(/^\./, "")}`;
  return `Файл ${file.id}`;
}

export function chatFileHasMetadata(file: ChatFile): boolean {
  return Boolean(file.name || file.extension || file.mime_type || file.mime || file.media_type);
}
