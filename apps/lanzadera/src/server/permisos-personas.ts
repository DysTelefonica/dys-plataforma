import { type Kysely, sql } from "kysely";
import type { PermisosMarcados, ValoresLegacy } from "../shared/personas.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { Database } from "./db.js";
import { esSi, filaActiva } from "./permisos-legacy.js";
import { APLICACIONES } from "./seed-datos.js";

/** Un rechazo con su código; `extra` se añade al cuerpo de la respuesta. */
export class Rechazo extends Error {
  constructor(
    readonly estado: number,
    mensaje: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensaje);
  }
}

export const CORREO_REPETIDO =
  "El Access tiene ese correo repetido y solo se diferencia en mayúsculas: hay que resolverlo allí antes de continuar con la persona.";
export const ADMINISTRADORA =
  "Los permisos de una persona administradora general no se gestionan aquí: ya ve todas las aplicaciones.";
const NO_ACTIVA_PERMISOS =
  "Esa persona no figura como activa en el legacy: no se le pueden gestionar permisos.";
const CAMBIADOS =
  "Los permisos de esta aplicación han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";
const SIN_FILA = "Esa persona no tiene permisos en esa aplicación: no hay nada que quitar.";

const INDICADORES = [
  "EsUsuarioAdministrador",
  "EsUsuarioCalidad",
  "EsUsuarioEconomia",
  "EsUsuarioSecretaria",
  "EsUsuarioTecnico",
  "EsUsuarioSinAcceso",
  "EsUsuarioCalidadAvisos",
] as const satisfies readonly (keyof ValoresLegacy)[];
const columna = (indicador: string) => indicador.toLowerCase();
const COLUMNAS = sql.join(INDICADORES.map((i) => sql.ref(columna(i))));

type Fila = Record<string, string | null>;

const valoresDe = (fila: Fila): ValoresLegacy =>
  Object.fromEntries(INDICADORES.map((i) => [i, fila[columna(i)] ?? null])) as ValoresLegacy;

/** «No» y sin valor son distintos: se compara el texto tal cual. */
const iguales = (a: ValoresLegacy | null, b: ValoresLegacy | null): boolean =>
  a === null || b === null ? a === b : INDICADORES.every((i) => a[i] === b[i]);

/**
 * Valores guardados de cada aplicación en la que la persona tiene fila, por `idaplicacion`. `correo` es la
 * grafía guardada en `tbusuariosaplicaciones`.
 */
export async function valoresPorAplicacion(
  db: Kysely<Database>,
  correo: string,
): Promise<Map<number, ValoresLegacy>> {
  const { rows } = await sql<Fila & { idaplicacion: number }>`
    SELECT idaplicacion, ${COLUMNAS} FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE correousuario = ${correo}`.execute(db);
  return new Map(rows.map((f) => [f.idaplicacion, valoresDe(f)]));
}

/**
 * Grafía guardada del correo de una persona a la que se le pueden gestionar permisos: con una sola fila en
 * `tbusuariosaplicaciones`, activa y que no sea administradora general. Si no, lanza el rechazo.
 */
export async function correoParaPermisos(db: Kysely<Database>, correo: string): Promise<string> {
  const { rows } = await sql<{
    correousuario: string;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`SELECT correousuario, activado, fechabaja, fechabloqueo, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(db);
  if (rows.length > 1) throw new Rechazo(409, CORREO_REPETIDO);
  const fila = rows[0];
  if (!fila || !filaActiva(fila)) throw new Rechazo(409, NO_ACTIVA_PERMISOS);
  if (esSi(fila.esadministrador)) throw new Rechazo(409, ADMINISTRADORA);
  return fila.correousuario;
}

/**
 * Rechaza dar, cambiar o quitar permisos en una aplicación del fichero sin fila en `tbaplicaciones`: la clave ajena no
 * los admite y la web no crea esa fila. Se llama dentro de la transacción y antes de escribir.
 */
export async function exigirAplicacionesConFila(
  trx: Kysely<Database>,
  ids: readonly number[],
): Promise<void> {
  const faltan = (await aplicacionesSinFila(trx)).filter((a) => ids.includes(a.idaplicacion));
  if (faltan.length === 0) return;
  const nombreDe = new Map<string, string>(APLICACIONES.map(([clave, nombre]) => [clave, nombre]));
  const lista = faltan.map((a) => `«${nombreDe.get(a.clave) ?? a.clave}» (${a.idaplicacion})`);
  throw new Rechazo(
    409,
    `Falta en los datos trasladados del Access: ${lista.join(", ")}. No se ha guardado ningún cambio; hasta que se complete el traslado no se pueden dar, cambiar ni quitar permisos ahí.`,
  );
}

/**
 * Comprueba las precondiciones de un cambio o retirada de permisos dentro de la transacción de quien llama, bloqueando
 * la fila de la aplicación para esa persona. Devuelve los valores anteriores y los nuevos ya convertidos al formato
 * legacy (`null` al quitar).
 */
export async function comprobarPrecondicionesPermisos(
  trx: Kysely<Database>,
  p: {
    correo: string;
    idAplicacion: number;
    nuevo: PermisosMarcados | null;
    anterior: ValoresLegacy | null;
  },
): Promise<{ antes: ValoresLegacy | null; despues: ValoresLegacy | null }> {
  await exigirAplicacionesConFila(trx, [p.idAplicacion]);
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`permisos:${p.correo}:${p.idAplicacion}`}))`.execute(
    trx,
  );
  const { rows } = await sql<Fila>`
    SELECT ${COLUMNAS} FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE correousuario = ${p.correo} AND idaplicacion = ${p.idAplicacion} FOR UPDATE`.execute(trx);
  const antes = rows[0] ? valoresDe(rows[0]) : null;
  if (!iguales(p.anterior, antes)) {
    throw new Rechazo(409, CAMBIADOS, { actual: antes });
  }
  const marcados = p.nuevo;
  const despues: ValoresLegacy | null = marcados && {
    EsUsuarioAdministrador: marcados.EsUsuarioAdministrador ? "Sí" : "No",
    EsUsuarioCalidad: marcados.EsUsuarioCalidad ? "Sí" : "No",
    EsUsuarioEconomia: marcados.EsUsuarioEconomia ? "Sí" : "No",
    EsUsuarioSecretaria: marcados.EsUsuarioSecretaria ? "Sí" : "No",
    EsUsuarioTecnico: marcados.EsUsuarioTecnico ? "Sí" : "No",
    EsUsuarioSinAcceso: "No",
    EsUsuarioCalidadAvisos: marcados.EsUsuarioCalidadAvisos ? "Sí" : "No",
  };
  if (!despues && !antes) throw new Rechazo(409, SIN_FILA);
  return { antes, despues };
}

/**
 * Deja los permisos de una persona en una aplicación: `nuevo` los guarda (los seis marcados y
 * `EsUsuarioSinAcceso` siempre «No») y `null` borra la fila. Exige que `anterior` (lo que vio quien administra,
 * o `null` si no había fila) coincida con lo guardado: nunca pisa algo que no se ha visto. Va dentro de la
 * transacción de quien llama: el bloqueo serializa los cambios de la misma fila, exista ya o no, y la
 * auditoría se anota con el cambio.
 */
export async function escribirPermisos(
  trx: Kysely<Database>,
  p: {
    momento: Date;
    actorId: number;
    sujetoId: number;
    /** Grafía guardada del correo (`correoParaPermisos`). */
    correo: string;
    idAplicacion: number;
    nuevo: PermisosMarcados | null;
    anterior: ValoresLegacy | null;
    asistenteId?: number;
  },
): Promise<ValoresLegacy | null> {
  const { antes, despues } = await comprobarPrecondicionesPermisos(trx, p);
  // Guardar lo que ya había no es un cambio: ni se escribe ni se anota.
  if (despues && iguales(antes, despues)) return antes;
  if (!despues) {
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
      WHERE correousuario = ${p.correo} AND idaplicacion = ${p.idAplicacion}`.execute(trx);
  } else if (antes) {
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos
      SET ${sql.join(INDICADORES.map((i) => sql`${sql.ref(columna(i))} = ${despues[i]}`))}
      WHERE correousuario = ${p.correo} AND idaplicacion = ${p.idAplicacion}`.execute(trx);
  } else {
    const { numAffectedRows } =
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
        (correousuario, idaplicacion, ${COLUMNAS})
      VALUES (${p.correo}, ${p.idAplicacion}, ${sql.join(INDICADORES.map((i) => despues[i]))})
      ON CONFLICT DO NOTHING`.execute(trx);
    // Access no usa nuestro bloqueo: si ha creado la fila mientras tanto, no se pisa.
    if (!numAffectedRows) {
      const actual = (await valoresPorAplicacion(trx, p.correo)).get(p.idAplicacion) ?? null;
      throw new Rechazo(409, CAMBIADOS, { actual });
    }
  }
  await anotarAdministracion(trx, {
    momento: p.momento,
    actorId: p.actorId,
    accion: "permisos_cambiados",
    sujetoId: p.sujetoId,
    detalle: {
      idAplicacion: p.idAplicacion,
      antes,
      despues,
      ...(p.asistenteId !== undefined ? { asistenteId: p.asistenteId } : {}),
    },
  });
  return despues;
}
