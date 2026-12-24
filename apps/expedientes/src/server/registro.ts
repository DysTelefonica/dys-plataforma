import { createLogger, type StructuredLogger } from "@dys/registro";

/** El registro estructurado de los procesos que no cargan la configuración del servidor (migraciones, semilla). */
export const crearRegistroDeProceso = (): StructuredLogger =>
  createLogger({
    serviceName: process.env.SERVICE_NAME || "expedientes-web",
    environment:
      process.env.SERVICE_ENV ??
      (process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev")),
    version: process.env.APP_COMMIT,
  });
