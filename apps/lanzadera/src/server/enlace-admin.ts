import { z } from "zod";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { crearEnlace } from "./enlaces.js";
import { personaLegacyDe } from "./permisos-legacy.js";

/*
 * Vuelve a dar entrada a la persona administradora general: crea su enlace de un solo uso (el mismo de la
 * pantalla de personas) y escribe solo la ruta `/acceso#<token>` y su caducidad. El correo llega por
 * LANZADERA_ADMIN_EMAIL. Exige una persona administradora general activa con cuenta. No pide ni muestra contraseñas.
 */
class Rechazo extends Error {}

const entorno = z
  .object({ LANZADERA_ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()) })
  .safeParse(process.env);
if (!entorno.success) {
  console.error("enlace-admin: rechazado. Falta LANZADERA_ADMIN_EMAIL o no es un correo válido.");
  process.exit(1);
}
const correo = entorno.data.LANZADERA_ADMIN_EMAIL;

const db = createDb(loadDatabaseUrl());
try {
  const { token, expiraEn } = await db.transaction().execute(async (trx) => {
    const cuenta = await trx
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", correo)
      .executeTakeFirst();
    const persona = await personaLegacyDe(trx, correo);
    if (!cuenta || !persona?.activa || !persona.esAdministrador) throw new Rechazo();
    return crearEnlace(trx, { usuarioId: cuenta.id, actorId: null, ahora: new Date() });
  });
  console.log(`/acceso#${token}`);
  console.log(`Caduca: ${expiraEn.toISOString()}`);
} catch (error) {
  if (!(error instanceof Rechazo)) throw error;
  console.error(
    "enlace-admin: rechazado. No hay una persona administradora general activa con cuenta para ese correo.",
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
