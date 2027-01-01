import { createHash, randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import type { Kysely, Transaction } from "kysely";
import { contrasenaDebil } from "../shared/contrasenas.js";
import type { EnlaceAcceso } from "../shared/personas.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { Database } from "./db.js";
import { personaLegacyDe } from "./permisos-legacy.js";
import { retirarTokensDe } from "./tokens.js";

export const VIGENCIA_ENLACE_MS = 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * La dirección que lleva el correo: el origen de la configuración y el token en el fragmento, que no llega al servidor
 * ni a ningún registro. Es la misma forma que compone la web al mostrar el enlace en pantalla.
 */
export const direccionDelEnlace = (direccionPublica: string, token: string): string =>
  `${direccionPublica}/acceso#${token}`;

/**
 * Lo que recibe quien administra al crear un enlace. Es el único sitio que lo decide: hoy, el token y su
 * caducidad para mostrar la dirección en pantalla (la web la compone con su propio origen).
 */
export const entregaDelEnlace = (token: string, expiraEn: Date): EnlaceAcceso => ({
  token,
  expiraEn: expiraEn.toISOString(),
});

/** Cancela los enlaces sin usar de una persona y dice cuántos. Se llama con su fila de `usuarios` ya bloqueada. */
export async function cancelarEnlaces(
  trx: Transaction<Database>,
  usuarioId: number,
  ahora: Date,
): Promise<number> {
  const { numUpdatedRows } = await trx
    .updateTable("enlaces_acceso")
    .set({ cancelado_en: ahora })
    .where("usuario_id", "=", usuarioId)
    .where("usado_en", "is", null)
    .where("cancelado_en", "is", null)
    .executeTakeFirst();
  return Number(numUpdatedRows);
}

/**
 * Crea el enlace de un solo uso de una persona y cancela los anteriores sin usar. Se llama dentro de la
 * transacción del cambio; el token en claro solo existe en lo que devuelve, de la BD sale únicamente su SHA-256.
 */
export async function crearEnlace(
  trx: Transaction<Database>,
  {
    usuarioId,
    actorId,
    ahora,
    medio,
  }: {
    usuarioId: number;
    actorId: number | null;
    ahora: Date;
    /** Por dónde llega el enlace, si no es por pantalla; consta en la auditoría y no es un dato personal. */
    medio?: "correo";
  },
): Promise<{ token: string; expiraEn: Date }> {
  // Serializa los enlaces de la misma persona.
  await trx
    .selectFrom("usuarios")
    .select("id")
    .where("id", "=", usuarioId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const canceladas = await cancelarEnlaces(trx, usuarioId, ahora);
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(ahora.getTime() + VIGENCIA_ENLACE_MS);
  await trx
    .insertInto("enlaces_acceso")
    .values({
      usuario_id: usuarioId,
      creado_por: actorId,
      token_hash: hashToken(token),
      creado_en: ahora,
      expira_en: expiraEn,
    })
    .execute();
  await anotarAdministracion(trx, {
    momento: ahora,
    actorId,
    accion: "enlace_creado",
    sujetoId: usuarioId,
    detalle: medio ? { canceladas, medio } : { canceladas },
  });
  return { token, expiraEn };
}

class EnlaceNoValido extends Error {}
class ContrasenaDebil extends Error {}

export type UsoDeEnlace =
  | { tipo: "ok"; usuarioId: number }
  | { tipo: "enlace-no-valido" }
  | { tipo: "contrasena-debil" };

/**
 * Usa el enlace: fija la contraseña elegida, reinicia los fallos y el bloqueo, consume el enlace y cierra las
 * sesiones abiertas de la persona, todo en una transacción. Si el enlace no vale (desconocido, caducado,
 * cancelado, usado o de una persona que ya no está activa) o la contraseña
 * se parece al correo de la persona, no cambia nada y el enlace sigue como estaba.
 */
export async function usarEnlace(
  db: Kysely<Database>,
  { token, password, ahora }: { token: string; password: string; ahora: Date },
): Promise<UsoDeEnlace> {
  try {
    const usuarioId = await db.transaction().execute(async (trx) => {
      // Primero la persona y después su enlace, como al crear un enlace o cambiar la contraseña: en el orden
      // contrario, dos de estas operaciones a la vez se interbloquean.
      const persona = await trx
        .selectFrom("usuarios")
        .select("email")
        .where("id", "=", (eb) =>
          eb
            .selectFrom("enlaces_acceso")
            .select("usuario_id")
            .where("token_hash", "=", hashToken(token)),
        )
        .forUpdate()
        .executeTakeFirst();
      if (!persona) throw new EnlaceNoValido();
      // La condición y el cambio van en una sola sentencia: de dos usos simultáneos solo uno la cumple.
      const enlace = await trx
        .updateTable("enlaces_acceso")
        .set({ usado_en: ahora })
        .where("token_hash", "=", hashToken(token))
        .where("usado_en", "is", null)
        .where("cancelado_en", "is", null)
        .where("expira_en", ">", ahora)
        .returning(["usuario_id", "creado_por"])
        .executeTakeFirst();
      if (!enlace) throw new EnlaceNoValido();
      if (!(await personaLegacyDe(trx, persona.email))?.activa) throw new EnlaceNoValido();
      if (contrasenaDebil(password, persona.email)) throw new ContrasenaDebil();

      await trx
        .updateTable("usuarios")
        .set({
          password_hash: await hash(password),
          contrasena_desde: ahora,
          fallos_login: 0,
          bloqueado_hasta: null,
        })
        .where("id", "=", enlace.usuario_id)
        .execute();
      const { numDeletedRows: sesiones } = await trx
        .deleteFrom("sesiones")
        .where("usuario_id", "=", enlace.usuario_id)
        .executeTakeFirst();
      await retirarTokensDe(trx, enlace.usuario_id, { ahora, actorId: null, motivo: "contrasena" });
      await anotarAdministracion(trx, {
        momento: ahora,
        // Quien usa el enlace no se ha identificado: consta quién lo creó, no quién lo usó.
        actorId: null,
        accion: "enlace_usado",
        sujetoId: enlace.usuario_id,
        detalle: { sesionesCerradas: Number(sesiones), creadoPor: enlace.creado_por },
      });
      await trx
        .insertInto("avisos_usuario")
        .values({
          usuario_id: enlace.usuario_id,
          momento: ahora,
          texto:
            "Se ha fijado su contraseña de la Lanzadera web con un enlace de acceso. Si no ha sido usted, avise a su administrador.",
        })
        .execute();
      return enlace.usuario_id;
    });
    return { tipo: "ok", usuarioId };
  } catch (error) {
    if (error instanceof EnlaceNoValido) return { tipo: "enlace-no-valido" };
    if (error instanceof ContrasenaDebil) return { tipo: "contrasena-debil" };
    throw error;
  }
}
