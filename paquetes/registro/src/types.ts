export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";

export const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
  FATAL: 50,
};

export type EventCategory = "http" | "dependency" | "audit" | "error" | "application";

export type EventOutcome = "success" | "failure";

export type DependencyType = "database" | "http" | "cache" | "queue" | "service";

/** Solo identificadores: los nombres de las personas no se registran. */
export type UserLogContext = {
  id: string;
  roles?: string[];
  actor_id?: string;
  impersonation_mode?: "ver" | "actuar";
};

export type TraceContext = {
  correlation_id: string;
  trace_id: string;
  span_id: string;
  request_id: string;
  user?: UserLogContext;
};

export type HttpLogContext = {
  request?: {
    method: string;
    /** La plantilla de la ruta (`/api/x/:id`); falta si la petición no tiene ninguna. */
    route?: string;
  };
  response?: {
    status_code: number;
  };
};

export type ClientLogContext = {
  ip: string;
};

export type DependencyLogContext = {
  type: DependencyType;
  target: string;
  operation: string;
};

export type ResourceLogContext = {
  type: string;
  id: string;
};

/** Sin el mensaje del error, que puede llevar datos: ver `serializeError`. */
export type ErrorLogContext = {
  type: string;
  code?: string;
  table?: string;
  column?: string;
  constraint?: string;
  stack_trace?: string;
  cause?: ErrorLogContext;
  errors?: ErrorLogContext[];
};

export type StructuredLogEvent = {
  dys: { schema_version: 1 };
  ecs: { version: "8.17.0" };
  "@timestamp": string;
  log: {
    level: LogLevel;
  };
  service: {
    name: string;
    environment: string;
    version?: string;
  };
  correlation: {
    id: string;
  };
  trace?: {
    id: string;
  };
  span?: {
    id: string;
  };
  request?: {
    id: string;
  };
  event: {
    category: EventCategory;
    action: string;
    /** Identificador estable del suceso (p. ej. `e2e.entrega.fallida`), para alertas sobre los logs. */
    code?: string;
    outcome?: EventOutcome;
    /** Duración ECS en nanosegundos. */
    duration?: number;
    duration_ms?: number;
  };
  message: string;
  user?: UserLogContext;
  http?: HttpLogContext;
  client?: ClientLogContext;
  dependency?: DependencyLogContext;
  resource?: ResourceLogContext;
  error?: ErrorLogContext;
  details?: Record<string, unknown>;
};

export type LogFields = {
  category?: EventCategory;
  /** `event.code`: identificador corto y estable, sin datos de usuario (ver `CODIGO_EVENTO_VALIDO`). */
  code?: string;
  outcome?: EventOutcome;
  duration_ms?: number;
  user?: UserLogContext;
  http?: HttpLogContext;
  client?: ClientLogContext;
  dependency?: DependencyLogContext;
  resource?: ResourceLogContext;
  details?: Record<string, unknown>;
};

export type AuditLogInput = {
  action: string;
  resource: ResourceLogContext;
  outcome: EventOutcome;
  message?: string;
  user?: UserLogContext;
  duration_ms?: number;
  details?: Record<string, unknown>;
};

export type DependencyMeasureInput = {
  type: DependencyType;
  target: string;
  operation: string;
  details?: Record<string, unknown>;
};

export type LogSink = {
  write: (line: string) => void;
};

export type LoggerOptions = {
  serviceName: string;
  environment: string;
  version?: string;
  level?: LogLevel;
  enabled?: boolean;
  stdout?: LogSink;
  stderr?: LogSink;
  now?: () => Date;
};
