import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { type AppOptions, buildApp } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { PASSWORD_DEV, sembrar } from "../src/server/seed-datos.js";

export const SESSION_SECRET = "NO-USAR-e3327-xxxxxxxxxxxxxxxxxxxxxxxxxx";
export const LUCIA = "persona.prueba25@ejemplo.invalid";

/** App sobre la BD real, con los usuarios sintéticos en su estado inicial. */
export async function crearApp(
  ahora?: () => Date,
  trustProxy?: AppOptions["trustProxy"],
  plugins?: AppOptions["plugins"],
): Promise<FastifyInstance> {
  const db = createDb(loadDatabaseUrl());
  await sembrar(db);
  return buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora,
    trustProxy,
    plugins,
  });
}

/** Vacía sesiones, suplantaciones, auditoría y avisos para que cada prueba parta de cero. */
export async function limpiarSuplantaciones(): Promise<void> {
  const db = createDb(loadDatabaseUrl());
  try {
    await sql`truncate lanzadera.auditoria, lanzadera.avisos_usuario, lanzadera.sesiones, lanzadera.suplantaciones restart identity cascade`.execute(
      db,
    );
  } finally {
    await db.destroy();
  }
}

export function login(app: FastifyInstance, email: string, password = PASSWORD_DEV) {
  return app.inject({ method: "POST", url: "/api/auth/login", payload: { email, password } });
}

/** Inicia sesión y devuelve la cabecera Cookie lista para reutilizar. */
export async function sesionDe(app: FastifyInstance, email: string): Promise<{ cookie: string }> {
  const res = await login(app, email);
  const c = res.cookies[0];
  if (res.statusCode !== 204 || !c) throw new Error(`login falló: ${res.statusCode}`);
  return { cookie: `${c.name}=${c.value}` };
}
