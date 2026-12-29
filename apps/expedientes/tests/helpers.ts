import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { type AppOptions, buildApp } from "../src/server/app.js";
import type { Database } from "../src/server/db.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import type { BdTemporal } from "./pg.js";

/** Aleatorio en cada ejecución (cada fichero de prueba carga su propio módulo); nunca un literal. */
export const SESSION_SECRET = randomBytes(32).toString("hex");
/** Tramitación (id 3 de las personas sintéticas) y Consulta (id 16). */
export const TRAMITADORA = "tramitadora01@ejemplo.invalid";
export const CONSULTA = "consulta03@ejemplo.invalid";
export const ADMIN1 = "administradora01@ejemplo.invalid";
export const ADMIN2 = "administradora02@ejemplo.invalid";

type Opciones = Pick<
  AppOptions,
  "ahora" | "trustProxy" | "plugins" | "webRoot" | "lanzadera" | "logger" | "limitesOperacion"
>;

/** App sobre la BD de la prueba, con los usuarios sintéticos en su estado inicial. */
export async function crearApp(bd: BdTemporal, opciones: Opciones = {}): Promise<FastifyInstance> {
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  return buildApp({ commit: "test", db: bd.db, sessionSecret: SESSION_SECRET, ...opciones });
}

const TABLAS_DE_ESTADO = ["auditoria", "avisos_usuario", "sesiones", "suplantaciones"];

/** Vacía sesiones, suplantaciones, auditoría y avisos para que cada prueba parta de cero. */
export async function limpiarEstado(db: Kysely<Database>): Promise<void> {
  const tablas = TABLAS_DE_ESTADO.map((t) => `expedientes.${t}`).join(", ");
  await sql`truncate ${sql.raw(tablas)} restart identity cascade`.execute(db);
}

export function login(app: FastifyInstance, email: string, password = PASSWORD_PRUEBAS) {
  return app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { "sec-fetch-site": "same-origin" },
    payload: { email, password },
  });
}

/** Inicia sesión y devuelve las cabeceras (Cookie y origen) listas para reutilizar. */
export async function sesionDe(
  app: FastifyInstance,
  email: string,
): Promise<{ cookie: string; "sec-fetch-site": string }> {
  const res = await login(app, email);
  const c = res.cookies[0];
  if (res.statusCode !== 204 || !c) throw new Error(`login falló: ${res.statusCode}`);
  return { cookie: `${c.name}=${c.value}`, "sec-fetch-site": "same-origin" };
}
