import { type Kysely, type RawBuilder, sql } from "kysely";
import type { DatosPc } from "../shared/datos-pc.js";
import type { Database } from "./db.js";
import { desdeSolicitud } from "./solicitud.js";

type Tipo = DatosPc["tipo"];

/** What changes between both tables. */
const TABLAS = {
  PC: {
    tabla: sql`condor_legacy.tbdatospc`,
    id: sql`iddatospc`,
    referencia: sql`refsuministrador`,
    nombreDir: sql`suministradornombredir`,
    firmaOficinaTecnica: sql`firmaoficinatecnicanombre`,
    firmaRepresentante: sql`firmarepsuministradornombre`,
    racDelegador: sql``,
  },
  PC_SUB: {
    tabla: sql`condor_legacy.tbdatospcsub`,
    id: sql`iddatospcsub`,
    referencia: sql`refsubsuministrador`,
    nombreDir: sql`subsuministradornombredir`,
    firmaOficinaTecnica: sql`firmaoficinatecnicasubsuministradornombre`,
    firmaRepresentante: sql`firmarepsubsuministradornombre`,
    racDelegador: sql`, 'observacionesRacDelegador', observacionesracdelegador,
        'racNombreDelegador', racnombredelegador`,
  },
};

/** Stored as -1 or 0, and unchecked without stored data. */
export const casilla = (columna: string) => sql`${sql.ref(columna)} IS NOT DISTINCT FROM -1`;

export const esTipoPc = (tipo: string): tipo is Tipo => Object.hasOwn(TABLAS, tipo);

/**
 * Companies of the expediente `e` in the format of the Access. Not the ones of `suministradores`: here it takes the
 * full name, and a company with both roles only counts as main contractor. Blank names are skipped: the Access joins
 * them too, and shows a gap.
 */
const nombres = (condicion: RawBuilder<unknown>) => sql`(SELECT
    CASE WHEN count(*) > 1 THEN 'UNION TEMPORAL DE EMPRESAS: ' ELSE '' END
      || string_agg(upper(btrim(su.nombre)), ' y ' ORDER BY es.idexpedientesuministrador)
  FROM expedientes_legacy.tbexpedientessuministradores es
  JOIN expedientes_legacy.tbsuministradores su ON su.idsuministrador = es.idsuministrador
  WHERE es.idexpediente = e.idexpediente AND btrim(su.nombre) <> '' AND ${condicion})`;
export const PRINCIPALES = nombres(sql`lower(es.contratistaprincipal) = 'sí'`);
export const SUBCONTRATISTAS = nombres(sql`lower(es.subcontratista) = 'sí'
  AND lower(es.contratistaprincipal) IS DISTINCT FROM 'sí'`);

/** What follows a calculated name, which stays null if there is none. The address of the supplier is never used. */
export const sufijo = (direccionUte?: string) =>
  sql`${direccionUte ? ` (${direccionUte})` : ""}::text`;

/** Of the expediente `e`, not of its suppliers. Null counts as No, as in the Access. */
export const SOMOS_PRINCIPAL = sql`lower(e.contratistaprincipal) = 'sí'`;

/**
 * `DatosPCServicio.cls:1016` and `DatosPCSUBServicio.cls:80` at 26be0a2: a PC only gets its two references. If we are
 * the main contractor, the Access adds the address to that name (`:146`), which a PC_SUB does not show.
 */
const iniciales = (direccionUte?: string) => ({
  PC: sql`e.codexplargo AS "refContratoInspeccionOficial", s.codigosolicitud AS referencia`,
  PC_SUB: sql`e.codexplargo AS "refContratoInspeccionOficial", s.codigosolicitud AS referencia,
    e.titulo AS "denominacionContrato", e.objetocontrato AS "objetoContrato",
    coalesce(${SUBCONTRATISTAS}, ${PRINCIPALES})
      || CASE WHEN ${SOMOS_PRINCIPAL} THEN '' ELSE ${sufijo(direccionUte)} END AS "nombreDir"`,
});

/**
 * Tabs of `frmDatosPC` and `frmDatosPCSUB`. As in the Access, the first stored row counts, and an empty field of a
 * stored row is never filled in with a calculated value.
 */
export async function leerDatosPc(
  db: Kysely<Database>,
  id: number,
  tipo: Tipo,
  direccionUte?: string,
): Promise<DatosPc & { guardados: boolean }> {
  const t = TABLAS[tipo];
  // Always one row: without stored data, all its columns are null.
  const { rows } = await sql`SELECT ${t.id} IS NOT NULL AS guardados,
      json_build_object('refContratoInspeccionOficial', refcontratoinspeccionoficial,
        'referencia', ${t.referencia}, 'denominacionContrato', denominacioncontrato,
        'nombreDir', ${t.nombreDir}, 'objetoContrato', objetocontrato) AS general,
      json_build_object('descripcionMaterialAfectado', descripcionmaterialafectado,
        'numPlanoEspecificacion', numplanoespecificacion,
        'descripcionPropuestaCambio', descripcionpropuestacambio) AS detalle,
      json_build_object('motivoCorregirDeficiencias', ${casilla("motivocorregirdeficiencias")},
        'motivoMejorarCapacidad', ${casilla("motivomejorarcapacidad")},
        'motivoAumentarNacionalizacion', ${casilla("motivoaumentarnacionalizacion")},
        'motivoMejorarSeguridad', ${casilla("motivomejorarseguridad")},
        'motivoMejorarFiabilidad', ${casilla("motivomejorarfiabilidad")},
        'motivoMejorarCosteEficacia', ${casilla("motivomejorarcosteeficacia")},
        'motivoOtros', ${casilla("motivootros")}, 'motivoOtrosDetalle', motivootrosdetalle,
        'incidenciaCoste', incidenciacoste, 'incidenciaPlazo', incidenciaplazo,
        'incidenciaSeguridad', ${casilla("incidenciaseguridad")},
        'incidenciaFiabilidad', ${casilla("incidenciafiabilidad")},
        'incidenciaMantenibilidad', ${casilla("incidenciamantenibilidad")},
        'incidenciaIntercambiabilidad', ${casilla("incidenciaintercambiabilidad")},
        'incidenciaVidaUtilAlmacen', ${casilla("incidenciavidautilalmacen")},
        'incidenciaFuncionamientoFuncion', ${casilla("incidenciafuncionamientofuncion")},
        'impactoClasificacion', impactoclasificacion,
        'cambioAfectaAMaterial', cambioafectaamaterial) AS motivos,
      json_build_object('firmaOficinaTecnicaNombre', ${t.firmaOficinaTecnica},
        'firmaRepresentanteNombre', ${t.firmaRepresentante}) AS aprobacion,
      json_build_object('racCodigo', raccodigo, 'racNombre', racnombre,
        'observacionesRac', observacionesrac${t.racDelegador}) AS rac,
      json_build_object('obsAprobacionAutoridadDiseno', obsaprobacionautoridaddiseno,
        'nombreAutoridadDiseno', nombreautoridaddiseno, 'decisionFinal', decisionfinal,
        'obsDecisionFinal', obsdecisionfinal, 'nombreFirmanteFinal', nombrefirmantefinal) AS autoridad
    FROM (SELECT min(${t.id}) AS primera FROM ${t.tabla} WHERE idsolicitud = ${id}) p
    LEFT JOIN ${t.tabla} ON ${t.id} = p.primera`.execute(db);
  const datos = { tipo, ...(rows[0] as object) } as DatosPc & { guardados: boolean };
  if (datos.guardados) return datos;
  const calculados = await sql<Partial<DatosPc["general"]>>`SELECT ${iniciales(direccionUte)[tipo]}
    ${desdeSolicitud(id)}`.execute(db);
  return { ...datos, general: { ...datos.general, ...calculados.rows[0] } };
}
