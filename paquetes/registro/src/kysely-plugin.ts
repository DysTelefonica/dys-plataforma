import type { LogEvent } from "kysely";
import type { StructuredLogger } from "./logger.js";

const DEFAULT_SLOW_QUERY_MS = 200;

function extractSqlOperation(sqlText: string): string {
  const firstToken = sqlText.trimStart().split(/\s+/, 1)[0]?.toUpperCase();
  return firstToken || "QUERY";
}

export function createKyselyLogHandler(
  logger: StructuredLogger,
  slowQueryThresholdMs = DEFAULT_SLOW_QUERY_MS,
): (event: LogEvent) => void {
  return (event: LogEvent) => {
    const operation = extractSqlOperation(event.query.sql);
    const duration_ms = event.queryDurationMillis;

    if (event.level === "error") {
      logger.emit(
        "ERROR",
        "dependency.call",
        `PostgreSQL ${operation} failed`,
        {
          category: "dependency",
          outcome: "failure",
          duration_ms,
          dependency: {
            type: "database",
            target: "postgresql",
            operation,
          },
          details: {
            sql: event.query.sql,
          },
        },
        event.error,
      );
      return;
    }

    if (duration_ms >= slowQueryThresholdMs) {
      logger.emit("WARN", "dependency.call", `Slow PostgreSQL ${operation}`, {
        category: "dependency",
        outcome: "success",
        duration_ms,
        dependency: {
          type: "database",
          target: "postgresql",
          operation,
        },
        details: {
          slow_query: true,
          threshold_ms: slowQueryThresholdMs,
          sql: event.query.sql,
        },
      });
      return;
    }

    if (logger.isLevelEnabled("DEBUG")) {
      logger.emit("DEBUG", "dependency.call", `PostgreSQL ${operation}`, {
        category: "dependency",
        outcome: "success",
        duration_ms,
        dependency: {
          type: "database",
          target: "postgresql",
          operation,
        },
        details: {
          sql: event.query.sql,
        },
      });
    }
  };
}
