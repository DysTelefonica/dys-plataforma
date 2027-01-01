import type { AjustesCorreo } from "@dys/correos";
import { sql, type Transaction } from "kysely";
import { encolarCorreo, type RegistroCorreo } from "./correos.js";
import type { Database } from "./db.js";
import { correosAdministradoresActivos, fichaLegacyDe } from "./permisos-legacy.js";

/** Lo que hace falta para poner un correo: cómo se envía en esta instalación y dónde se deja constancia. */
export type CorreoLanzadera = { ajustes: AjustesCorreo; log: RegistroCorreo };

const MOMENTO = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `14/12/2026 a las 09:00 (hora de Madrid)`. */
export function enMadrid(fecha: Date): string {
  const p = Object.fromEntries(MOMENTO.formatToParts(fecha).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} a las ${p.hour}:${p.minute} (hora de Madrid)`;
}

// Una `Transaction` de Kysely no tiene puntos de guardado: se piden con SQL, en la misma conexión.
const PUNTO = sql.id("aviso_bloqueo");

/**
 * Avisa por correo a quienes administran de que una cuenta se ha bloqueado por fallos de contraseña. Se llama dentro de la
 * transacción que la bloquea, y solo la que la bloquea (`anotarFalloDeContrasena`). Lo que falle aquí no deshace el
 * bloqueo ni cambia la respuesta: va en un punto de guardado y, si algo falla, se vuelve a él y se deja constancia sin
 * datos. En pruebas no hay destinatario seguro, así que no se encola nada (`encolarCorreo` lo dice en el registro).
 * Ni la contraseña probada ni la dirección desde la que se probó llegan hasta aquí.
 */
export async function avisarBloqueoPorCorreo(
  trx: Transaction<Database>,
  { ajustes, log }: CorreoLanzadera,
  { usuarioId, desde, hasta }: { usuarioId: number; desde: Date; hasta: Date },
): Promise<void> {
  await sql`SAVEPOINT ${PUNTO}`.execute(trx);
  try {
    const persona = await trx
      .selectFrom("usuarios")
      .select(["email", "nombre"])
      .where("id", "=", usuarioId)
      .executeTakeFirstOrThrow();
    const nombre = persona.nombre.trim() || persona.email;
    await encolarCorreo(trx, ajustes, log, {
      para: (await correosAdministradoresActivos(trx)).join(";"),
      // Como en el Access, la persona que intentaba entrar.
      originador: (await fichaLegacyDe(trx, persona.email))?.usuarioRed,
      asunto: `Cuenta bloqueada en la Lanzadera: ${nombre}`,
      cuerpo: [
        "Estimado equipo de administración:",
        "",
        `La cuenta de la Lanzadera de ${nombre} (${persona.email}) se ha bloqueado por superar el número máximo de intentos fallidos de acceso.`,
        "",
        `Bloqueada el ${enMadrid(desde)}.`,
        `Podrá volver a entrar a partir del ${enMadrid(hasta)}, con su contraseña.`,
        "",
        "Si esos intentos no corresponden a la persona titular de la cuenta, les rogamos que lo comprueben.",
        "",
        "Un cordial saludo.",
      ].join("\r\n"),
    });
    await sql`RELEASE SAVEPOINT ${PUNTO}`.execute(trx);
  } catch (error) {
    await sql`ROLLBACK TO SAVEPOINT ${PUNTO}`.execute(trx);
    log.error("correo.bloqueo_no_encolado", "Account lock notice could not be queued", error);
  }
}
