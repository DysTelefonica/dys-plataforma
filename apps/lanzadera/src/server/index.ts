import { join } from "node:path";
import { createLogger } from "@dys/registro";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { buildApp } from "./app.js";
import { soloElCodigo } from "./codigo-postgres.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { pararConSenales } from "./parada.js";
import { cargarClaves } from "./pase-claves.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: config.serviceName,
  environment: config.serviceEnv,
  version: config.commit,
  level: config.logLevel,
});
if (config.dominioCorreo === undefined) {
  logger.warn(
    "dominio_correo.sin_definir",
    "DOMINIO_CORREO is not set: the e-mail domain of new people is not checked",
  );
}
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const db = createDb(config.databaseUrl, { logger });
const app = await buildApp({
  clavesPase: config.carpetaClavesPase ? await cargarClaves(config.carpetaClavesPase) : undefined,
  commit: config.commit,
  despliegue: config.despliegue,
  tokensPersonas: config.tokensPersonas,
  tokensAmbitosApagados: config.tokensAmbitosApagados,
  tokensVersionMinima: config.tokensVersionMinima,
  db,
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
  cookieSegura: config.cookieSegura,
  entorno: config.entorno,
  plazosSesion: config.plazosSesion,
  correo: config.correo,
  enlaceCorreo: config.enlaceCorreo,
  correoErrores: config.correoErrores,
  dominioCorreo: config.dominioCorreo,
  logger,
});
pararConSenales(app);
await app.listen({ port: config.port, host: "0.0.0.0" });

// Solo avisa: con el servidor ya atendiendo y sin esperar a la consulta, que puede fallar o tardar.
aplicacionesSinFila(db).then(
  (faltan) => {
    if (faltan.length === 0) return;
    logger.warn(
      "aplicaciones.sin_fila",
      `Applications without a row in tbaplicaciones, not offered: ${faltan.map((a) => a.idaplicacion).join(", ")}`,
    );
  },
  (error) =>
    logger.warn(
      "aplicaciones.sin_comprobar",
      "Could not check which applications have a row in tbaplicaciones",
      soloElCodigo(error),
    ),
);
