import type { ErrorLogContext } from "./types.js";

export const REDACTED = "[REDACTED]";

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LENGTH = 1024;
const MAX_STACK_LENGTH = 4000;

const SENSITIVE_KEY_EXACT = new Set([
  "password",
  "passwd",
  "pass",
  "secret",
  "token",
  "jwt",
  "authorization",
  "proxy_authorization",
  "cookie",
  "set_cookie",
  "api_key",
  "apikey",
  "x_api_key",
  "x_lanzadera_pase",
  "session",
  "session_id",
  "session_secret",
  "private_key",
  "credential",
  "credentials",
  "password_hash",
  "hash",
  "email",
  "correo",
  "dni",
  "nif",
  "nie",
  "iban",
  "credit_card",
  "card_number",
  "phone",
  "telefono",
]);

const SENSITIVE_KEY_TOKENS = new Set([
  "password",
  "passwd",
  "pass",
  "secret",
  "token",
  "jwt",
  "authorization",
  "cookie",
  "apikey",
  "session",
  "credential",
  "credentials",
  "hash",
  "email",
  "correo",
  "dni",
  "nif",
  "nie",
  "iban",
  "phone",
  "telefono",
]);

const SENSITIVE_KEY_SUBSTRINGS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "api_key",
  "apikey",
  "private_key",
  "session_id",
  "credit_card",
  "card_number",
  "credential",
  "email",
  "correo",
  "telefono",
  "phone",
  "iban",
];

const BEARER_OR_BASIC_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const CONN_STRING_CRED_RE =
  /\b(postgres(?:ql)?|mysql|redis|amqp|https?):\/\/([^:\s/@]+):([^@\s/]+)@/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const UNICODE_LINE_SEP_RE = /[\u2028\u2029]/g;

function normalizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (SENSITIVE_KEY_EXACT.has(normalized)) return true;
  if (SENSITIVE_KEY_SUBSTRINGS.some((sub) => normalized.includes(sub))) return true;
  const tokens = normalized.split("_");
  return tokens.some((tok) => SENSITIVE_KEY_TOKENS.has(tok));
}

export function sanitizeString(value: string, maxLength = MAX_STRING_LENGTH): string {
  let clean = value
    .replace(UNICODE_LINE_SEP_RE, " ")
    .replace(BEARER_OR_BASIC_RE, "$1 [REDACTED]")
    .replace(JWT_RE, REDACTED)
    .replace(CONN_STRING_CRED_RE, "$1://[REDACTED]@")
    .replace(EMAIL_RE, REDACTED);
  if (clean.length > maxLength) {
    clean = `${clean.slice(0, maxLength)}...[truncated]`;
  }
  return clean;
}

function sanitizeInternal(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return sanitizeString(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();

  if (typeof value !== "object") return sanitizeString(String(value));

  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[MaxDepth]";
  seen.add(value);

  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeInternal(item, depth + 1, seen));
    if (value.length > MAX_ARRAY_ITEMS) {
      items.push(`...[${value.length - MAX_ARRAY_ITEMS} more items]`);
    }
    seen.delete(value);
    return items;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (isSensitiveKey(k)) {
      out[k] = REDACTED;
      continue;
    }
    const sanitized = sanitizeInternal(v, depth + 1, seen);
    if (sanitized !== undefined) {
      out[k] = sanitized;
    }
  }
  seen.delete(value);
  return out;
}

export function redactValue<T>(value: T): unknown {
  return sanitizeInternal(value, 0, new WeakSet<object>());
}

export function redactRecord(
  record: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!record) return undefined;
  const sanitized = sanitizeInternal(record, 0, new WeakSet<object>());
  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) return undefined;
  const entries = Object.entries(sanitized as Record<string, unknown>);
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries);
}

export function redactHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    if (rawValue === undefined) continue;
    const key = rawKey.toLowerCase();
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
      continue;
    }
    const str = Array.isArray(rawValue) ? rawValue.join(", ") : rawValue;
    out[key] = sanitizeString(str);
  }
  return out;
}

export function serializeError(err: unknown): ErrorLogContext {
  if (err instanceof Error) {
    const withCode = err as Error & { code?: unknown };
    const code =
      typeof withCode.code === "string" || typeof withCode.code === "number"
        ? String(withCode.code)
        : undefined;
    const result: ErrorLogContext = {
      type: err.name || "Error",
      message: sanitizeString(err.message || "Unexpected error"),
    };
    if (code) result.code = code;
    if (err.stack) result.stack_trace = sanitizeString(err.stack, MAX_STACK_LENGTH);
    return result;
  }

  return {
    type: typeof err,
    message: sanitizeString(String(err)),
  };
}
