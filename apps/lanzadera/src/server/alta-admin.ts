import { hash } from "@node-rs/argon2";
import { sql } from "kysely";
import { z } from "zod";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { hayAdministradorActivo } from "./permisos-legacy.js";
import { registrarAplicaciones, registrarPersonaLegacy } from "./seed-datos.js";

/*
 * Solo para la primera instalación: se niega, sin cambiar nada, si ya hay una persona administradora general
 * activa (para volver a entrar, `enlace-admin`). Da de alta a la persona administradora de la Lanzadera: administradora general y administradora de todas las
 * aplicaciones del fichero de configuración, en la réplica de `lanzadera_legacy`. Sus datos llegan
 * por variables de entorno y nunca se escriben en el repositorio ni en la salida. Si la persona ya existe
 * (sin ser administradora), la hace administradora y activa, le cambia la contraseña y la desbloquea. No toca a nadie más.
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
const fila = {
  nombre,
  password_hash: await hash(entorno.data.LANZADERA_ADMIN_PASSWORD),
  fallos_login: 0,
  bloqueado_hasta: null,
};

class YaHayAdministrador extends Error {}

const db = createDb(loadDatabaseUrl());
try {
  await db.transaction().execute(async (trx) => {
    // Serializa dos altas simultáneas: la segunda ve a la administradora que dejó la primera.
    await sql`SELECT pg_advisory_xact_lock(hashtext('alta-admin'))`.execute(trx);
    if (await hayAdministradorActivo(trx)) throw new YaHayAdministrador();
    await registrarAplicaciones(trx);
    const { id } = await trx
      .insertInto("usuarios")
      .values({ email, cargo: "Administración", ...fila })
      .onConflict((oc) => oc.column("email").doUpdateSet(fila))
      .returning("id")
      .executeTakeFirstOrThrow();
    // Si la persona ya existía, su contraseña cambia: sus sesiones abiertas dejan de valer.
    await trx.deleteFrom("sesiones").where("usuario_id", "=", id).execute();
    await anotarAdministracion(trx, {
      momento: new Date(),
      actorId: null,
      accion: "administrador_registrado",
      sujetoId: id,
    });
    const correo = await registrarPersonaLegacy(trx, {
      correo: email,
      nombre,
      esAdministrador: true,
    });
    for (const { idaplicacion } of APLICACIONES_LEGACY) {
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
          (correousuario, idaplicacion, esusuarioadministrador, esusuariosinacceso)
        VALUES (${correo}, ${idaplicacion}, 'Sí', 'No')
        ON CONFLICT (correousuario, idaplicacion)
        DO UPDATE SET esusuarioadministrador = 'Sí', esusuariosinacceso = 'No'`.execute(trx);
    }
  });
  console.log("alta-admin: persona administradora lista, con acceso a todas las aplicaciones");
} catch (error) {
  if (!(error instanceof YaHayAdministrador)) throw error;
  console.error(
    "alta-admin: rechazado. Ya hay una persona administradora general activa; el alta solo sirve para la primera instalación. Para volver a entrar, use enlace-admin.",
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
