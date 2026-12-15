import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad/puerto.js";

/*
 * RegistrarUltimoCambio (modules/FUNCIONES UTILES.bas:189-224 → classes/UltimoCambioOperaciones.cls
 * :35-110), que el legacy ejecuta tras confirmar cada escritura de las empresas
 * (ExpedienteSuministradorServicio.cls:70/75, :132/135, :268/269):
 *  - TbUltimoCambio: una fila por persona. Se busca por IDUsuarioCambio (:35-43); si no existe se
 *    inserta con IDExpediente, FechaCambio e IDUsuarioCambio, y si existe se actualizan esos tres.
 *    Como el legacy, no es atómico (no hay restricción de unicidad sobre IDUsuarioCambio).
 *  - TbExpedientes (:84-110): si FechaCreacion no es una fecha, se escriben FechaCreacion e
 *    IDUsuarioCreacion; si lo es, FechaUltimoCambio e IDUsuarioUltimoCambio.
 * La persona es el id de la Lanzadera del sujeto (Usuario.id del legacy, `As String`: en las columnas
 * varchar de TbExpedientes se guarda su texto decimal). Las fechas son la hora local de Madrid sin
 * zona, con segundos, como el Now() de Access.
 */

const MADRID = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** `YYYY-MM-DD HH:MM:SS` en Madrid del instante dado (un `timestamp(0)` sin zona). */
export function ahoraEnMadrid(ahora: Date): string {
  const p = Object.fromEntries(MADRID.formatToParts(ahora).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

type Aviso = { warn: (objeto: object, mensaje: string) => void };

/**
 * Registra el último cambio de `identidad` (el sujeto) sobre `idExpediente`. Sin `idLanzadera` no se
 * escribe nada y se deja constancia en el log.
 */
export async function registrarUltimoCambio(
  db: Kysely<Database>,
  idExpediente: number,
  identidad: Identidad,
  ahora: Date,
  log: Aviso,
): Promise<void> {
  const usuario = identidad.idLanzadera;
  if (usuario === null) {
    log.warn(
      { expediente: idExpediente, usuarioId: identidad.usuarioId },
      "Último cambio sin registrar: la persona no tiene idLanzadera",
    );
    return;
  }
  const fecha = ahoraEnMadrid(ahora);

  const existente = await sql<{ id: number }>`
    SELECT id FROM expedientes_legacy.tbultimocambio
    WHERE idusuariocambio = ${usuario} ORDER BY id LIMIT 1`.execute(db);
  const fila = existente.rows[0];
  if (fila) {
    await sql`UPDATE expedientes_legacy.tbultimocambio
      SET idexpediente = ${idExpediente}, fechacambio = ${fecha}::timestamp(0),
          idusuariocambio = ${usuario}
      WHERE id = ${fila.id}`.execute(db);
  } else {
    await sql`INSERT INTO expedientes_legacy.tbultimocambio
      (idexpediente, fechacambio, idusuariocambio)
      VALUES (${idExpediente}, ${fecha}::timestamp(0), ${usuario})`.execute(db);
  }

  // Un solo UPDATE decide la rama con el valor actual de FechaCreacion; si el expediente no existe no hace nada.
  await sql`UPDATE expedientes_legacy.tbexpedientes
    SET fechacreacion = CASE WHEN fechacreacion IS NULL THEN ${fecha}::timestamp(0) ELSE fechacreacion END,
        idusuariocreacion = CASE WHEN fechacreacion IS NULL THEN ${String(usuario)} ELSE idusuariocreacion END,
        fechaultimocambio = CASE WHEN fechacreacion IS NULL THEN fechaultimocambio ELSE ${fecha}::timestamp(0) END,
        idusuarioultimocambio = CASE WHEN fechacreacion IS NULL THEN idusuarioultimocambio ELSE ${String(usuario)} END
    WHERE idexpediente = ${idExpediente}`.execute(db);
}
