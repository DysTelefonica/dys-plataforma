export { prepararCierre } from "./cierre.js";
export {
  CORRELATION_ID_HEADER,
  enterTraceContext,
  extractOrCreateTraceContext,
  generateSpanId,
  generateTraceId,
  getOutgoingTraceHeaders,
  getTraceContext,
  REQUEST_ID_HEADER,
  runWithTraceContext,
  SPAN_ID_HEADER,
  sanitizeInboundId,
  setTraceUser,
  TRACE_ID_HEADER,
  withChildSpan,
} from "./context.js";
export { leerCuerpoRechazado } from "./cuerpo-rechazado.js";
export { createFastifyLogger } from "./fastify-logger.js";
export {
  cuerpoErrorInterno,
  logRequestStart,
  type ObservabilityOptions,
  registerObservability,
  sinDirecciones,
} from "./fastify-plugin.js";
export { createKyselyLogHandler } from "./kysely-plugin.js";
export { createLogger, StructuredLogger } from "./logger.js";
export {
  isSensitiveKey,
  REDACTED,
  redactHeaders,
  redactRecord,
  redactValue,
  sanitizeString,
  serializeError,
} from "./redact.js";
export type {
  AuditLogInput,
  ClientLogContext,
  DependencyLogContext,
  DependencyMeasureInput,
  DependencyType,
  ErrorLogContext,
  EventCategory,
  EventOutcome,
  HttpLogContext,
  LogFields,
  LoggerOptions,
  LogLevel,
  LogSink,
  ResourceLogContext,
  StructuredLogEvent,
  TraceContext,
  UserLogContext,
} from "./types.js";
