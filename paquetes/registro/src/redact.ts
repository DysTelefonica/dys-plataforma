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
  "clave",
  "clave_privada",
  "pase",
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

// Solo `contrasena` y `clave_privada` se buscan dentro del nombre. `clave` y `pase` solo cuando son el nombre entero:
// `clave_ajena` o `pases_dia` son campos de negocio y no se ocultan.
const SENSITIVE_KEY_SUBSTRINGS = [
  "password",
  "contrasena",
  "clave_privada",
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
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g;
const CONN_STRING_CRED_RE =
  /\b(postgres(?:ql)?|mysql|redis|amqp|https?):\/\/([^:\s/@]+):([^@\s/]+)@/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const UNICODE_LINE_SEP_RE = /[\u2028\u2029]/g;

function normalizeKey(key: string): string {
  return key
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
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
  if (value instanceof Error) return serializeError(value);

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

/** Una línea de la pila con su sitio en el código: `    at función (fichero:línea:columna)`. */
const LINEA_DE_PILA = /^\s+at .*(?::\d+:\d+\)?|\(native\)|<anonymous>\)?)$/;
/** Un código de error o un nombre del esquema: nunca texto libre. */
const IDENTIFICADOR = /^[\w$.-]{1,64}$/;
const MAX_ERRORES_ANIDADOS = 5;
const MAX_NIVELES_DE_ERROR = 4;

function identificador(valor: unknown): string | undefined {
  if (typeof valor === "number") return String(valor);
  return typeof valor === "string" && IDENTIFICADOR.test(valor) ? valor : undefined;
}

/** La pila empieza repitiendo el mensaje, que puede ocupar varias líneas: solo se conserva dónde ocurrió. */
function pilaSinMensaje(err: Error): string | undefined {
  if (typeof err.stack !== "string") return undefined;
  const inicio = err.message ? err.stack.indexOf(err.message) : -1;
  const resto = inicio === -1 ? err.stack : err.stack.slice(inicio + err.message.length);
  const lineas = resto.split("\n").filter((linea) => LINEA_DE_PILA.test(linea));
  return lineas.length > 0 ? sanitizeString(lineas.join("\n"), MAX_STACK_LENGTH) : undefined;
}

/**
 * Lo que se puede registrar de un error. Su mensaje no: el de PostgreSQL lleva valores de las filas, igual que
 * `detail`, `where`, `query` y `parameters`. Quedan el tipo, el código, lo que nombra el esquema y la pila; el texto
 * que explica el fallo lo escribe quien lo registra.
 */
export function serializeError(err: unknown, nivel = 1): ErrorLogContext {
  if (!(err instanceof Error)) return { type: typeof err };
  const { code, table, column, constraint, errors } = err as Error & Record<string, unknown>;
  const result: ErrorLogContext = { type: identificador(err.name) ?? "Error" };
  for (const [clave, valor] of Object.entries({ code, table, column, constraint })) {
    const texto = identificador(valor);
    if (texto) result[clave as "code" | "table" | "column" | "constraint"] = texto;
  }
  const pila = pilaSinMensaje(err);
  if (pila) result.stack_trace = pila;
  if (nivel < MAX_NIVELES_DE_ERROR) {
    if (err.cause !== undefined) result.cause = serializeError(err.cause, nivel + 1);
    if (Array.isArray(errors)) {
      result.errors = errors
        .slice(0, MAX_ERRORES_ANIDADOS)
        .map((e) => serializeError(e, nivel + 1));
    }
  }
  return result;
}
