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

/** `Aún sin registrar`: la persona no tiene fila en `TbUltimoCambio` (`Form_FormExpedientesGestion.cls:57-58`). */
export const SIN_REGISTRAR = "Aún sin registrar";

type FilaUltimoCambio = {
  usuario: string | null;
  hay_usuario: boolean;
  codexp: string | null;
  hay_expediente: boolean;
  fecha: string | null;
};

/**
 * `UltimoCambio.texto` (`classes/UltimoCambio.cls:48-87`) de la fila de la persona (`Entorno.UltimoCambio`,
 * `Entorno.cls:293-308` → `constructor.getUltimoCambio`, `constructor.bas:574-619`: su fila con
 * `ORDER BY FechaCambio DESC`, la primera). Solo lee. Lo que falta se dice como el legacy: persona o expediente
 * inexistentes, «Desconocido»; sin fecha, «Desconocida». El `Nombre` es el de la Lanzadera (`getUsuario`), o el de la
 * cuenta web mientras el acceso sea el provisional y la Lanzadera no la tenga; el `CodExp` es el de `TbExpedientes`
 * (no el código largo). La fecha es la conversión implícita de Fecha a texto de VBA en es-ES (Citrix; véase
 * `docs/defectos-legacy.md`, «Caché de entidades»): `dd/mm/aaaa` y `H:mm:ss` salvo a medianoche.
 */
export async function textoUltimoCambio(
  db: Kysely<Database>,
  idLanzadera: number | null,
): Promise<string> {
  if (idLanzadera === null) return SIN_REGISTRAR;
  const { rows } = await sql<FilaUltimoCambio>`
    SELECT coalesce(l.nombre, w.nombre) AS usuario,
           (l.id IS NOT NULL OR w.id IS NOT NULL) AS hay_usuario,
           e.codexp AS codexp,
           (e.idexpediente IS NOT NULL) AS hay_expediente,
           CASE WHEN u.fechacambio IS NULL THEN NULL
                ELSE to_char(u.fechacambio, 'DD/MM/YYYY')
                  || CASE WHEN u.fechacambio::time = TIME '00:00:00' THEN ''
                          ELSE ' ' || extract(hour FROM u.fechacambio)::int::text
                               || to_char(u.fechacambio, ':MI:SS') END
           END AS fecha
    FROM expedientes_legacy.tbultimocambio u
    LEFT JOIN lanzadera_legacy.tbusuariosaplicaciones l ON l.id = u.idusuariocambio
    LEFT JOIN expedientes.usuarios w ON w.id_lanzadera = u.idusuariocambio
    LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = u.idexpediente
    WHERE u.idusuariocambio = ${idLanzadera}
    ORDER BY u.fechacambio DESC NULLS LAST, u.id
    LIMIT 1`.execute(db);
  const fila = rows[0];
  if (!fila) return SIN_REGISTRAR;
  const usuario = fila.hay_usuario ? (fila.usuario ?? "") : "Desconocido";
  const expediente = fila.hay_expediente ? (fila.codexp ?? "") : "Desconocido";
  return `Última modificación por ${usuario} para el Exp ${expediente} el ${fila.fecha ?? "Desconocida"}`;
}
