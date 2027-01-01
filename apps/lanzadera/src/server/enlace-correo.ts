import { type Kysely, sql, type Transaction } from "kysely";
import type { CorreoLanzadera } from "./aviso-bloqueo.js";
import { soloElCodigo } from "./codigo-postgres.js";
import { encolarCorreo } from "./correos.js";
import type { Database } from "./db.js";
import { crearEnlace, direccionDelEnlace } from "./enlaces.js";
import { personaLegacyDe } from "./permisos-legacy.js";

/*
 * El enlace de acceso de un solo uso (`enlaces.ts`), enviado por correo por la cola común. Lo usan «He olvidado mi
 * contraseña» y el envío desde la ficha de una persona; el límite, la transacción y el texto están aquí, una sola vez.
 */

/** Con esto la función está encendida; la dirección es la de la configuración, nunca la de una petición. */
export type ConfigEnlaceCorreo = { direccionPublica: string };

export const MAX_ENLACES_POR_HORA = 3;
const VENTANA_ENLACES_MS = 60 * 60 * 1000;
/** Lo que se espera a que otra operación suelte a esa persona: así un trabajo parado no retiene la conexión ni el cierre. */
const ESPERA_MAXIMA = "5s";

/** Acota la espera de los bloqueos de la transacción en curso: el trabajo de fondo no retiene la conexión ni el cierre. */
export const acotarEsperaDeBloqueos = (trx: Transaction<Database>) =>
  sql.raw(`SET LOCAL lock_timeout = '${ESPERA_MAXIMA}'`).execute(trx);

export const ASUNTO_ENLACE = "Enlace para elegir su contraseña de la Lanzadera web";

function cuerpoDelCorreo(nombre: string, enlace: string): string {
  return [
    `Estimado/a ${nombre || "usuario/a"}:`,
    "",
    "Se ha pedido un enlace para elegir una contraseña nueva en la Lanzadera web de Defensa y Seguridad.",
    "",
    "Para elegirla, abra el siguiente enlace:",
    "",
    enlace,
    "",
    "El enlace es válido durante 24 horas y sirve una sola vez. Si solicita otro enlace, este dejará de valer.",
    "",
    "Si usted no lo ha solicitado, puede ignorar este mensaje y avisar a quien administra la Lanzadera.",
    "",
    "Un cordial saludo.",
  ].join("\r\n");
}

/** El envío falló y no se ha podido ni intentar de otro modo: del error solo queda el código de la base, si lo tiene. */
export function anotarFalloDelEnlace(log: CorreoLanzadera["log"], error: unknown): void {
  log.error(
    "enlace_correo.fallo",
    "Access link e-mail could not be queued",
    undefined,
    soloElCodigo(error),
  );
}

export type EnvioDelEnlace =
  | { tipo: "enviado"; expiraEn: Date }
  /** Ya se han enviado tantos a esa persona en la última hora. */
  | { tipo: "limite" }
  /** No está activa o es administradora general: a esas personas no se les envía. */
  | { tipo: "no-elegible" }
  /** `encolarCorreo` no dejó el mensaje en la cola: el enlace nuevo se ha deshecho. */
  | { tipo: "no-encolado" };

class NoEncolado extends Error {}

/**
 * Crea el enlace de la persona y pone el correo en la cola, en una sola transacción: si el correo no se encola, no se
 * crea el enlace ni se cancela el anterior. El límite se cuenta de la auditoría ya guardada, con la fila de la persona
 * bloqueada, y por eso sobrevive a un reinicio y no se salta con peticiones a la vez. Si la base falla, lanza.
 * `enPruebasALaPersona`: en pruebas el correo va a la propia persona (quien lo provoca); sin él, en pruebas no se envía.
 */
export async function enviarEnlacePorCorreo(
  db: Kysely<Database>,
  { ajustes, log }: CorreoLanzadera,
  { direccionPublica }: ConfigEnlaceCorreo,
  {
    usuarioId,
    actorId,
    originador,
    ahora,
    enPruebasALaPersona = false,
  }: {
    usuarioId: number;
    actorId: number | null;
    /** El usuario de red de quien lo envía desde la ficha; «He olvidado mi contraseña» no lo tiene. */
    originador?: string | null;
    ahora: Date;
    enPruebasALaPersona?: boolean;
  },
): Promise<EnvioDelEnlace> {
  try {
    return await db.transaction().execute(async (trx): Promise<EnvioDelEnlace> => {
      await acotarEsperaDeBloqueos(trx);
      const persona = await trx
        .selectFrom("usuarios")
        .select(["email", "nombre"])
        .where("id", "=", usuarioId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const estado = await personaLegacyDe(trx, persona.email);
      if (!estado?.activa || estado.esAdministrador) return { tipo: "no-elegible" };

      const { n } = await trx
        .selectFrom("auditoria_administracion")
        .select(sql<number>`count(*)::int`.as("n"))
        .where("accion", "=", "enlace_creado")
        .where("sujeto_id", "=", usuarioId)
        .where(sql`detalle ->> 'medio'`, "=", "correo")
        .where("momento", ">", new Date(ahora.getTime() - VENTANA_ENLACES_MS))
        .executeTakeFirstOrThrow();
      if (n >= MAX_ENLACES_POR_HORA) return { tipo: "limite" };

      const { token, expiraEn } = await crearEnlace(trx, {
        usuarioId,
        actorId,
        ahora,
        medio: "correo",
      });
      const resultado = await encolarCorreo(trx, ajustes, log, {
        para: persona.email,
        propio: enPruebasALaPersona ? persona.email : undefined,
        originador,
        asunto: ASUNTO_ENLACE,
        // Quien lea el enlace puede entrar como la persona: no va a la copia oculta.
        sinCopiaOculta: true,
        cuerpo: cuerpoDelCorreo(persona.nombre.trim(), direccionDelEnlace(direccionPublica, token)),
      });
      if (resultado !== "encolado") throw new NoEncolado();
      return { tipo: "enviado", expiraEn };
    });
  } catch (error) {
    if (error instanceof NoEncolado) {
      log.warn("enlace_correo.no_encolado", "Access link e-mail not queued");
      return { tipo: "no-encolado" };
    }
    throw error;
  }
}
