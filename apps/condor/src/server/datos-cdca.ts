import { type Kysely, type RawBuilder, sql } from "kysely";
import type { DatosCdca } from "../shared/datos-cdca.js";
import { casilla, PRINCIPALES, SOMOS_PRINCIPAL, SUBCONTRATISTAS, sufijo } from "./datos-pc.js";
import type { Database } from "./db.js";
import { desdeSolicitud } from "./solicitud.js";

/**
 * What changes between both types. `iniciales` is what the Access calculates without stored data, at
 * `DatosCDCAServicio.cls:117` and `DatosCDCASUBServicio.cls:23` of 26be0a2. In CD_CA_SUB the address only follows our
 * own name (`:83`), even if both are the same.
 */
const TIPOS = {
  CD_CA: {
    tabla: sql`condor_legacy.tbdatoscdca`,
    id: sql`iddatoscdca`,
    general: sql`'numContrato', numcontrato, 'suministradorNombreDir', suministradornombredir`,
    esAutoridadDiseno: casilla("essuministradorad"),
    racDelegador: sql``,
    iniciales: (direccion: RawBuilder<unknown>) => sql`e.codexplargo AS "numContrato",
      s.codigosolicitud AS "refSuministrador",
      coalesce(${SUBCONTRATISTAS}, ${PRINCIPALES}) || ${direccion} AS "suministradorNombreDir"`,
  },
  CD_CA_SUB: {
    tabla: sql`condor_legacy.tbdatoscdcasub`,
    id: sql`iddatoscdcasub`,
    general: sql`'refSubsuministrador', refsubsuministrador,
      'suministradorPrincipalNombreDir', suministradorprincipalnombredir,
      'subsuministradorNombreDir', subsuministradornombredir`,
    esAutoridadDiseno: casilla("essubsuministradorad"),
    racDelegador: sql`, 'observacionesRacDelegador', observacionesracdelegador,
      'racNombreDelegador', racnombredelegador`,
    iniciales: (direccion: RawBuilder<unknown>) => sql`s.codigosolicitud AS "refSubsuministrador",
      coalesce(${PRINCIPALES}, ${SUBCONTRATISTAS})
        || CASE WHEN ${SOMOS_PRINCIPAL} THEN ${direccion} ELSE '' END AS "suministradorPrincipalNombreDir",
      coalesce(${SUBCONTRATISTAS}, ${PRINCIPALES})
        || CASE WHEN ${SOMOS_PRINCIPAL} THEN '' ELSE ${direccion} END AS "subsuministradorNombreDir"`,
  },
};

export const esTipoCdca = (tipo: string): tipo is DatosCdca["tipo"] => Object.hasOwn(TIPOS, tipo);

/** `DatosCDCAServicio.cls:931`: the Access does not store it. In CD_CA_SUB it always shows No, even with a name (D-CON-55). */
const aplica = (firma: string) => sql`coalesce(btrim(${sql.ref(firma)}), '') <> ''`;

/** Tabs of `frmDatosCDCA` and `frmDatosCDCASUB`, with the same rules as `leerDatosPc`. */
export async function leerDatosCdca(
  db: Kysely<Database>,
  id: number,
  tipo: DatosCdca["tipo"],
  direccionUte?: string,
): Promise<DatosCdca & { guardados: boolean }> {
  const t = TIPOS[tipo];
  // While there is no cost, Motivos was never saved, and the 0 of its Yes/No is not an answer
  // (`Form_subfrmDatosCDCA_Impacto.cls:31`). The form of CD_CA_SUB lacks this check and shows No.
  const { rows } = await sql`SELECT ${t.id} IS NOT NULL AS guardados,
      json_build_object('refSuministrador', refsuministrador, ${t.general},
        'refDesviacionesPrevias', refdesviacionesprevias,
        'requiereModificacionContrato', ${casilla("requieremodificacioncontrato")}) AS general,
      json_build_object('identificacionMaterial', identificacionmaterial,
        'numPlanoEspecificacion', numplanoespecificacion, 'cantidadPeriodo', cantidadperiodo,
        'numSerieLote', numserielote, 'causaNc', causanc,
        'descripcionImpactoNc', descripcionimpactonc) AS detalle,
      json_build_object('afectaPrestaciones', ${casilla("afectaprestaciones")},
        'afectaSeguridad', ${casilla("afectaseguridad")},
        'afectaFiabilidad', ${casilla("afectafiabilidad")},
        'afectaVidaUtil', ${casilla("afectavidautil")},
        'afectaMedioambiente', ${casilla("afectamedioambiente")},
        'afectaIntercambiabilidad', ${casilla("afectaintercambiabilidad")},
        'afectaMantenibilidad', ${casilla("afectamantenibilidad")},
        'afectaApariencia', ${casilla("afectaapariencia")},
        'afectaOtros', ${casilla("afectaotros")},
        'impactoCoste', impactocoste, 'clasificacionNc', clasificacionnc,
        'esAutoridadDiseno', CASE WHEN impactocoste <> '' THEN ${t.esAutoridadDiseno} END,
        'identificacionAutoridadDiseno', identificacionautoridaddiseno,
        'efectoFechaEntrega', efectofechaentrega) AS motivos,
      json_build_object(
        'firmaAprobacionRespIngenieriaNombre', firmaaprobacionrespingenierianombre,
        'firmaAprobacionRespCalidadNombre', firmaaprobacionrespcalidadnombre,
        'firmaAprobacionRespProduccionNombre', firmaaprobacionrespproduccionnombre,
        'firmaAprobacionRespDisenioNombre', firmaaprobacionrespdisenionombre,
        'firmaAprobacionRepresentanteSumNombre', firmaaprobacionrepresentantesumnombre,
        'aplicaRespProduccion', ${aplica("firmaaprobacionrespproduccionnombre")},
        'aplicaRespDisenio', ${aplica("firmaaprobacionrespdisenionombre")},
        'aplicaRepresentanteSum', ${aplica("firmaaprobacionrepresentantesumnombre")}) AS aprobacion,
      json_build_object('racCodigo', raccodigo, 'racNombre', racnombre,
        'observacionesRac', observacionesrac${t.racDelegador}) AS rac,
      json_build_object('decisionFinal', decisionfinal,
        'observacionesFinales', observacionesfinales,
        'nombreFirmanteFinal', nombrefirmantefinal) AS autoridad
    FROM (SELECT min(${t.id}) AS primera FROM ${t.tabla} WHERE idsolicitud = ${id}) p
    LEFT JOIN ${t.tabla} ON ${t.id} = p.primera`.execute(db);
  const datos = { tipo, ...(rows[0] as object) } as DatosCdca & { guardados: boolean };
  if (datos.guardados) return datos;
  const calculados = await sql<object>`SELECT ${t.iniciales(sufijo(direccionUte))}
    ${desdeSolicitud(id)}`.execute(db);
  return { ...datos, general: { ...datos.general, ...calculados.rows[0] } } as typeof datos;
}
