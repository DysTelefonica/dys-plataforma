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
  },
  PC_SUB: {
    tabla: sql`condor_legacy.tbdatospcsub`,
    id: sql`iddatospcsub`,
    referencia: sql`refsubsuministrador`,
    nombreDir: sql`subsuministradornombredir`,
  },
};

export const esTipoPc = (tipo: string): tipo is Tipo => Object.hasOwn(TABLAS, tipo);

/**
 * Companies of the expediente `e` in the format of the Access. Not the ones of `suministradores`: here it takes the
 * full name, and a company with both roles only counts as main contractor.
 */
const nombres = (condicion: RawBuilder<unknown>) => sql`(SELECT
    CASE WHEN count(*) > 1 THEN 'UNION TEMPORAL DE EMPRESAS: ' ELSE '' END
      || string_agg(upper(btrim(su.nombre)), ' y ' ORDER BY es.idexpedientesuministrador)
  FROM expedientes_legacy.tbexpedientessuministradores es
  JOIN expedientes_legacy.tbsuministradores su ON su.idsuministrador = es.idsuministrador
  WHERE es.idexpediente = e.idexpediente AND btrim(su.nombre) <> '' AND ${condicion})`;
const PRINCIPALES = nombres(sql`lower(es.contratistaprincipal) = 'sí'`);
const SUBCONTRATISTAS = nombres(sql`lower(es.subcontratista) = 'sí'
  AND lower(es.contratistaprincipal) IS DISTINCT FROM 'sí'`);

/** `DatosPCServicio.cls:1016` and `DatosPCSUBServicio.cls:80` at 26be0a2: a PC only gets its two references. */
const INICIALES = {
  PC: sql`e.codexplargo AS "refContratoInspeccionOficial", s.codigosolicitud AS referencia`,
  PC_SUB: sql`e.codexplargo AS "refContratoInspeccionOficial", s.codigosolicitud AS referencia,
    e.titulo AS "denominacionContrato", e.objetocontrato AS "objetoContrato",
    coalesce(${SUBCONTRATISTAS}, ${PRINCIPALES}) AS "nombreDir"`,
};

/**
 * Tabs of `frmDatosPC` and `frmDatosPCSUB`. As in the Access, the first stored row counts, and an empty field of a
 * stored row is never filled in with a calculated value.
 */
export async function leerDatosPc(
  db: Kysely<Database>,
  id: number,
  tipo: Tipo,
): Promise<DatosPc & { guardados: boolean }> {
  const t = TABLAS[tipo];
  // Always one row: without stored data, all its columns are null.
  const { rows } = await sql`SELECT ${t.id} IS NOT NULL AS guardados,
      json_build_object('refContratoInspeccionOficial', refcontratoinspeccionoficial,
        'referencia', ${t.referencia}, 'denominacionContrato', denominacioncontrato,
        'nombreDir', ${t.nombreDir}, 'objetoContrato', objetocontrato) AS general,
      json_build_object('descripcionMaterialAfectado', descripcionmaterialafectado,
        'numPlanoEspecificacion', numplanoespecificacion,
        'descripcionPropuestaCambio', descripcionpropuestacambio) AS detalle
    FROM (SELECT min(${t.id}) AS primera FROM ${t.tabla} WHERE idsolicitud = ${id}) p
    LEFT JOIN ${t.tabla} ON ${t.id} = p.primera`.execute(db);
  const datos = { tipo, ...(rows[0] as Omit<DatosPc, "tipo"> & { guardados: boolean }) };
  if (datos.guardados) return datos;
  const iniciales = await sql<Partial<DatosPc["general"]>>`SELECT ${INICIALES[tipo]}
    ${desdeSolicitud(id)}`.execute(db);
  return { ...datos, general: { ...datos.general, ...iniciales.rows[0] } };
}
