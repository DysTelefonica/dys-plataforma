import type { FastifyBaseLogger } from "fastify";
import type { StructuredLogger } from "./logger.js";
import type { LogLevel } from "./types.js";

type Metodo = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

const NIVEL: Record<Metodo, LogLevel> = {
  trace: "DEBUG",
  debug: "DEBUG",
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
  fatal: "FATAL",
};

/**
 * Logger de Fastify (`request.log`, `app.log`) que delega en el logger estructurado ECS.
 * Acepta la forma de pino que usa el servidor: `(objeto, mensaje)`, `(mensaje)` o `(error)`.
 * `err` pasa a `error.*`; `event_code` (opcional) pasa a `event.code` y no se copia a `details`; el resto
 * del objeto va a `details`, que redacta `redactRecord`. El mensaje de un error nunca se usa como texto.
 */
export function createFastifyLogger(logger: StructuredLogger): FastifyBaseLogger {
  const emitir = (metodo: Metodo, primero: unknown, segundo?: unknown): void => {
    const nivel = NIVEL[metodo];
    if (!logger.isLevelEnabled(nivel)) return;
    let mensaje = typeof segundo === "string" ? segundo : "";
    let err: unknown;
    let details: Record<string, unknown> | undefined;
    let code: string | undefined;
    if (typeof primero === "string") {
      mensaje = primero;
    } else if (primero instanceof Error) {
      err = primero;
    } else if (primero && typeof primero === "object") {
      const { err: error, event_code: codigo, ...resto } = primero as Record<string, unknown>;
      err = error;
      if (typeof codigo === "string") code = codigo;
      if (Object.keys(resto).length > 0) details = resto;
    }
    // El mensaje de un error puede llevar datos; Fastify lo pasa como texto en su manejador por defecto.
    if (err instanceof Error && (!mensaje || (err.message && mensaje.includes(err.message)))) {
      mensaje = "Unhandled error";
    }
    logger.emit(
      nivel,
      "app.log",
      mensaje,
      {
        ...(code !== undefined ? { code } : {}),
        ...(details ? { details } : {}),
        ...(err !== undefined || nivel === "ERROR" || nivel === "FATAL"
          ? { outcome: "failure" as const }
          : {}),
      },
      err,
    );
  };

  const adaptador: FastifyBaseLogger = {
    level: "trace",
    silent: () => {},
    trace: (a: unknown, b?: unknown) => emitir("trace", a, b),
    debug: (a: unknown, b?: unknown) => emitir("debug", a, b),
    info: (a: unknown, b?: unknown) => emitir("info", a, b),
    warn: (a: unknown, b?: unknown) => emitir("warn", a, b),
    error: (a: unknown, b?: unknown) => emitir("error", a, b),
    fatal: (a: unknown, b?: unknown) => emitir("fatal", a, b),
    child: () => adaptador,
  } as unknown as FastifyBaseLogger;
  return adaptador;
}
