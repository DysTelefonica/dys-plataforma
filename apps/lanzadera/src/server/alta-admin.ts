import { hash } from "@node-rs/argon2";
import { sql } from "kysely";
import { z } from "zod";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { hayAdministradorActivo, personaLegacyDe } from "./permisos-legacy.js";
import { APLICACIONES, registrarAplicaciones, registrarPersonaLegacy } from "./seed-datos.js";

/*
 * Solo para dar de alta a una persona que aún no tiene cuenta en la Lanzadera: administradora general y
 * administradora de todas las aplicaciones del fichero de configuración, en la réplica de `lanzadera_legacy`.
 * Se niega, sin cambiar nada, si el correo ya tiene cuenta (para volver a entrar, `enlace-admin`), si la persona
 * ya figura en el legacy sin ser administradora general activa y sin bloqueo, o si no figura y ya hay otra
 * administradora general activa. También si a alguna aplicación del fichero le falta su fila en `tbaplicaciones`: la web
 * no las crea, vienen del traslado del Access. Si ya figura en el legacy como administradora general activa, no cambia sus
 * datos ni los permisos que tenga: crea su cuenta y añade solo los permisos que le falten. Sus datos llegan
 * por variables de entorno y nunca se escriben en el repositorio ni en la salida. No toca a nadie más.
 */
const entornoSchema = z.object({
  LANZADERA_ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
  LANZADERA_ADMIN_NOMBRE: z.string().trim().min(1),
  // 200 es el máximo que admite el formulario de entrada (`loginSchema`).
  LANZADERA_ADMIN_PASSWORD: z
    .string()
    .max(200)
    .refine((v) => v.trim().length >= 12),
});

const entorno = entornoSchema.safeParse(process.env);
if (!entorno.success) {
  const variables = [...new Set(entorno.error.issues.map((i) => i.path[0]))].join(", ");
  console.error(
    `alta-admin: rechazado. Faltan o no son válidas: ${variables}. La contraseña lleva entre 12 y 200 caracteres.`,
  );
  process.exit(1);
}
if (contrasenaDebil(entorno.data.LANZADERA_ADMIN_PASSWORD, entorno.data.LANZADERA_ADMIN_EMAIL)) {
  console.error(`alta-admin: rechazado. ${MENSAJE_CONTRASENA_DEBIL}`);
  process.exit(1);
}
const { LANZADERA_ADMIN_EMAIL: email, LANZADERA_ADMIN_NOMBRE: nombre } = entorno.data;
const passwordHash = await hash(entorno.data.LANZADERA_ADMIN_PASSWORD);

/** Motivo del rechazo, ya redactado para la salida. */
class Rechazo extends Error {}

const db = createDb(loadDatabaseUrl());
try {
  await db.transaction().execute(async (trx) => {
    // Serializa dos altas simultáneas: la segunda ve lo que dejó la primera.
    await sql`SELECT pg_advisory_xact_lock(hashtext('alta-admin'))`.execute(trx);
    const cuenta = await trx
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirst();
    if (cuenta) {
      throw new Rechazo(
        "Ese correo ya tiene cuenta y el alta no la modifica. Si es una persona administradora general activa, use enlace-admin para volver a entrar.",
      );
    }
    const persona = await personaLegacyDe(trx, email);
    if (persona) {
      const falta = [
        persona.activa ? null : "estar activa, sin fecha de baja ni de bloqueo",
        persona.esAdministrador ? null : "ser administradora general",
      ].filter((f) => f !== null);
      if (falta.length > 0) {
        throw new Rechazo(
          `Ese correo ya figura en el legacy y el alta no cambia sus datos. Para continuar tendría que ${falta.join(" y ")}.`,
        );
      }
    } else if (await hayAdministradorActivo(trx)) {
      throw new Rechazo(
        "Ya hay una persona administradora general activa; el alta solo sirve para la primera instalación. Para volver a entrar, use enlace-admin.",
      );
    }
    const sinFila = await aplicacionesSinFila(trx);
    if (sinFila.length > 0) {
      const nombreDe = new Map<string, string>(APLICACIONES.map(([clave, n]) => [clave, n]));
      const lista = sinFila.map((a) => `${a.idaplicacion} (${nombreDe.get(a.clave) ?? a.clave})`);
      throw new Rechazo(
        `Faltan aplicaciones en la tabla tbaplicaciones del legacy: ${lista.join(", ")}. Sus filas vienen del traslado del Access y la web no las crea: complételo y repita el alta. No se ha cambiado nada.`,
      );
    }
    await registrarAplicaciones(trx);
    const momento = new Date();
    const { id } = await trx
      .insertInto("usuarios")
      .values({
        email,
        cargo: "Administración",
        nombre,
        password_hash: passwordHash,
        contrasena_desde: momento,
        fallos_login: 0,
        bloqueado_hasta: null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await anotarAdministracion(trx, {
      momento,
      actorId: null,
      accion: "administrador_registrado",
      sujetoId: id,
    });
    // Con fila en el legacy se conserva tal cual (con su grafía de la clave); sin ella se crea.
    const existente = persona
      ? (
          await sql<{ correousuario: string }>`
            SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE lower(btrim(correousuario)) = lower(btrim(${email}))`.execute(trx)
        ).rows[0]?.correousuario
      : undefined;
    const correo =
      existente ??
      (await registrarPersonaLegacy(trx, { correo: email, nombre, esAdministrador: true }));
    for (const { idaplicacion } of APLICACIONES_LEGACY) {
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
          (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
           esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos)
        VALUES (${correo}, ${idaplicacion}, 'Sí', 'No', 'No', 'No', 'No', 'No', 'No')
        ON CONFLICT (correousuario, idaplicacion) DO NOTHING`.execute(trx);
    }
  });
  console.log("alta-admin: persona administradora lista, con acceso a todas las aplicaciones");
} catch (error) {
  if (!(error instanceof Rechazo)) throw error;
  console.error(`alta-admin: rechazado. ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
