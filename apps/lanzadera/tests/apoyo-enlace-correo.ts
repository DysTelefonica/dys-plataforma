import { createHash } from "node:crypto";
import { leerAjustesCorreo } from "@dys/correos";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { conBd, limpiarSuplantaciones } from "./helpers.js";

/** Lo que comparten las pruebas del enlace de acceso por correo (olvido de la contraseña y envío desde la ficha). */

export const DIRECCION = "https://lanzadera.ejemplo.invalid";
export const ENCENDIDO = { direccionPublica: DIRECCION };
export const REALES = leerAjustesCorreo({
  CORREO_DESTINATARIOS: "reales",
  CORREO_COPIA_OCULTA: "oculta@ejemplo.invalid",
});
export const PRUEBAS = leerAjustesCorreo({});
export const MENSAJE_ENLACE =
  "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.";

export type Fila = {
  idcorreo: number;
  aplicacion: string | null;
  originador: string | null;
  destinatarios: string | null;
  destinatariosconcopia: string | null;
  destinatariosconcopiaoculta: string | null;
  asunto: string | null;
  cuerpo: string | null;
  cuerpohtml: number;
};
export const cola = () =>
  conBd(
    async (db) =>
      (
        await sql<Fila>`SELECT idcorreo, aplicacion, originador, destinatarios, destinatariosconcopia,
          destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml
          FROM correos_legacy.tbcorreosenviados ORDER BY idcorreo`.execute(db)
      ).rows,
  );

/** Cada prueba parte de una cola, unas auditorías de administración y unos enlaces vacíos. */
export async function vaciar(): Promise<void> {
  await limpiarSuplantaciones();
  await conBd(async (db) => {
    await sql`DELETE FROM correos_legacy.tbcorreosenviados`.execute(db);
    await db.transaction().execute(async (trx) => {
      await sql`alter table lanzadera.auditoria_administracion disable trigger user`.execute(trx);
      await sql`delete from lanzadera.auditoria_administracion`.execute(trx);
      await sql`alter table lanzadera.auditoria_administracion enable trigger user`.execute(trx);
    });
    await sql`DELETE FROM lanzadera.enlaces_acceso`.execute(db);
  });
}

/** Espera a que haya `cuantos` mensajes: el trabajo de fondo no avisa de que ha terminado. */
export async function esperarCola(cuantos: number, plazoMs = 8000): Promise<Fila[]> {
  const fin = Date.now() + plazoMs;
  for (;;) {
    const filas = await cola();
    if (filas.length >= cuantos || Date.now() > fin) return filas;
    await new Promise((r) => setTimeout(r, 50));
  }
}

export const idDe = (email: string) =>
  conBd(async (db) => {
    const { id } = await db
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow();
    return id;
  });

/** El token de un correo: la última línea que lleva la dirección del enlace. */
export function tokenDe(cuerpo: string | null): string {
  const m = cuerpo?.match(/^https:\/\/lanzadera\.ejemplo\.invalid\/acceso#([A-Za-z0-9_-]{43})$/m);
  if (!m?.[1]) throw new Error("El correo no lleva el enlace esperado");
  return m[1];
}
export const sha = (token: string) => createHash("sha256").update(token).digest("hex");

export const enlaces = () =>
  conBd((db) => db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute());
export const auditoriaDeEnlaces = () =>
  conBd((db) =>
    db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .where("accion", "=", "enlace_creado")
      .orderBy("id")
      .execute(),
  );
export const legacy = () =>
  conBd(
    async (db) =>
      (
        await sql<
          Record<string, unknown>
        >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(db)
      ).rows,
  );
/** Todo lo que un envío fallido no debe cambiar. */
export const foto = async () => ({
  enlaces: await enlaces(),
  auditoria: await conBd((db) =>
    db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
  ),
  cola: await cola(),
});

export const olvido = (
  app: FastifyInstance,
  email: unknown,
  extra: { ip?: string; headers?: Record<string, string> } = {},
) =>
  app.inject({
    method: "POST",
    url: "/api/auth/olvido",
    remoteAddress: extra.ip,
    headers: extra.headers,
    payload: { email },
  });

export const usarEnlace = (app: FastifyInstance, token: string, password: string) =>
  app.inject({ method: "POST", url: "/api/acceso", payload: { token, password } });

/** Estropea la cola a mano, como la dejaría una base sin ella, y la devuelve a su sitio. */
export async function sinCola<T>(hacer: () => Promise<T>): Promise<T> {
  await conBd((db) =>
    sql
      .raw("ALTER TABLE correos_legacy.tbcorreosenviados RENAME TO tbcorreos_apartada")
      .execute(db),
  );
  try {
    return await hacer();
  } finally {
    await conBd((db) =>
      sql
        .raw("ALTER TABLE correos_legacy.tbcorreos_apartada RENAME TO tbcorreosenviados")
        .execute(db),
    );
  }
}
