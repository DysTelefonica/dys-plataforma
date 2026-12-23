import { hash } from "@node-rs/argon2";
import { z } from "zod";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { registrarAplicaciones } from "./seed-datos.js";

/*
 * Da de alta a la persona administradora de la Lanzadera, con acceso a todas las aplicaciones. Sus datos llegan
 * por variables de entorno y nunca se escriben en el repositorio ni en la salida. Se puede repetir: si la persona
 * ya existe, la hace administradora, le cambia la contraseña y la desbloquea. No toca a nadie más.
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
const { LANZADERA_ADMIN_EMAIL: email, LANZADERA_ADMIN_NOMBRE: nombre } = entorno.data;
const fila = {
  nombre,
  es_admin: true,
  password_hash: await hash(entorno.data.LANZADERA_ADMIN_PASSWORD),
  fallos_login: 0,
  bloqueado_hasta: null,
};

const db = createDb(loadDatabaseUrl());
try {
  await db.transaction().execute(async (trx) => {
    const aplicaciones = await registrarAplicaciones(trx);
    const { id } = await trx
      .insertInto("usuarios")
      .values({ email, cargo: "Administración", ...fila })
      .onConflict((oc) => oc.column("email").doUpdateSet(fila))
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("accesos")
      .values(
        [...aplicaciones.values()].map((aplicacion_id) => ({
          usuario_id: id,
          aplicacion_id,
          perfil: "Responsable" as const,
        })),
      )
      .onConflict((oc) =>
        oc.columns(["usuario_id", "aplicacion_id"]).doUpdateSet({ perfil: "Responsable" }),
      )
      .execute();
  });
  console.log("alta-admin: persona administradora lista, con acceso a todas las aplicaciones");
} finally {
  await db.destroy();
}
