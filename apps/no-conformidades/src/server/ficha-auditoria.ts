import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { calculoAuditoria } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import {
  FALTA_EFICACIA,
  faltaAlguno,
  ID_NO_VALIDO,
  leerAcciones,
  leerDocumentos,
  leerReplanificaciones,
  NO_EXISTE,
  NOMBRE,
  nombreDe,
  type Origen,
  porCompletar,
  registrarHistoriales,
  texto,
} from "./ficha-comun.js";
import { dia } from "./nc-proyecto.js";

/*
 * La ficha de una NC de auditoría, de solo lectura. Se registra dentro de las rutas de auditorías, que ya exigen Calidad
 * o administrador. Las citas `fichero:línea` son del código del Access.
 */

const RUTA = "/api/nc-auditoria";

export const AUDITORIA: Origen = {
  nc: "tbnoconformidadesauditoria",
  acciones: "tbncauditoriaaccioncorrectivas",
  tareas: "tbncauditoriaaccionesrealizadas",
  clave: "id",
  documentos: "tbdocumentosauditorias",
  replanificaciones: "tbreplanificacionesauditoria",
  log: "tblogauditoria",
  // El último, aunque queden tareas sin terminar (ACAuditoria.cls:478 y FuncionesGenerales.bas:3520).
  finReal: sql`h.fin`,
  // Se guarda el nombre, aunque alguna fila puede llevar el usuario de red (ARAuditoria.cls:40-60).
  persona: (columna) => sql<string>`coalesce(nullif(${nombreDe(columna)}, ''), ${columna}, '')`,
};

/** A la NC «n» le falta algún dato general (NCAuditoria.cls:688-745). */
export const FALTA_GENERAL_AUDITORIA = faltaAlguno([
  sql`n.tipo`,
  sql`n.requiereaccioncorrectiva`,
  sql`n.descripcion`,
  sql`n.causaraiz`,
  sql`n.puntonorma`,
  sql`n.responsableimplantacion`,
  sql`n.requierecontroleficacia`,
]);

type Cabecera = Omit<
  FichaNcAuditoria,
  "acciones" | "documentos" | "replanificaciones" | "general" | "porCompletar"
> &
  FichaNcAuditoria["general"] & { faltaGeneral: boolean; faltaEficacia: boolean };

/** Form_FormNCAuditoriaGeneral.cls:251-440. */
async function leerCabecera(db: Kysely<Database>, id: number, hoy: string) {
  const { rows } = await sql<Cabecera>`
    SELECT n.id, ${NOMBRE} AS auditoria, ${texto(sql`n.numero`)} AS numero, calculo.estado,
      ${texto(sql`n.tipo`)} AS tipo, ${texto(sql`n.puntonorma`)} AS "puntoNorma",
      ${texto(sql`n.responsableimplantacion`)} AS responsable,
      ${texto(sql`n.descripcion`)} AS descripcion, ${texto(sql`n.causaraiz`)} AS causa,
      ${dia(sql`n.fechaapertura`)} AS apertura,
      ${dia(sql`calculo.fprevcierre`)} AS "cierrePrevisto", ${dia(sql`calculo.fechacierre`)} AS cierre,
      ${texto(sql`n.requiereaccioncorrectiva`)} AS "requiereAccion",
      CASE WHEN sinaccion THEN ${texto(sql`n.motivonoaccioncorrectiva`)} ELSE '' END
        AS "motivoNoAccion",
      ${texto(sql`n.requierecontroleficacia`)} AS "requiereControl",
      CASE WHEN sincontrol THEN ${texto(sql`n.motivonorequierecontroleficacia`)} ELSE '' END
        AS "motivoNoRequiere",
      ${FALTA_GENERAL_AUDITORIA} AS "faltaGeneral",
      ${FALTA_EFICACIA} AS "faltaEficacia",
      -- Sin acción correctiva no hay control de eficacia; el Access lo deja abierto y dice «Sí».
      CASE WHEN NOT sincontrol AND NOT sinaccion THEN json_build_object(
        'prevista', ${dia(sql`n.fechaprevistacontroleficacia`)},
        'control', ${texto(sql`n.controleficacia`)},
        'fecha', ${dia(sql`n.fechacontroleficacia`)},
        'resultado', ${texto(sql`n.resultadocontroleficacia`)},
        'conforme', ${texto(sql`n.conformecontroleficacia`)}) END AS eficacia,
      ${texto(sql`n.notas`)} AS notas,
      CASE WHEN n.borrado <> 0 THEN ${texto(sql`n.motivoborrado`)} END AS "motivoBorrado"
    FROM noconformidades_legacy.tbnoconformidadesauditoria n
    JOIN ${calculoAuditoria(hoy)} ON calculo.id = n.id
    LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria
    CROSS JOIN LATERAL (SELECT
      coalesce(lower(n.requiereaccioncorrectiva) = 'no', false) AS sinaccion,
      lower(n.requierecontroleficacia) = 'no' AS sincontrol) r
    WHERE n.id = ${id}`.execute(db);
  return rows[0];
}

export async function leerFichaAuditoria(
  db: Kysely<Database>,
  id: number,
): Promise<FichaNcAuditoria | undefined> {
  const hoy = hoyEnMadrid();
  const cabecera = await leerCabecera(db, id, hoy);
  if (!cabecera) return undefined;
  // Los documentos de la auditoría no salen aquí (constructor.bas:5365-5450).
  const [acciones, documentos, replanificaciones] = await Promise.all([
    leerAcciones(db, AUDITORIA, id, hoy),
    leerDocumentos(db, AUDITORIA, id),
    leerReplanificaciones(db, AUDITORIA, id),
  ]);
  const {
    auditoria,
    numero,
    estado,
    eficacia,
    notas,
    motivoBorrado,
    faltaGeneral,
    faltaEficacia,
    id: _,
    ...general
  } = cabecera;
  return {
    id,
    auditoria,
    numero,
    estado,
    general,
    porCompletar: porCompletar(estado, {
      general: faltaGeneral,
      eficacia: faltaEficacia,
      // Sin acción correctiva no se miran sus acciones (FuncionesGenerales.bas:2202).
      requiereAccion: general.requiereAccion.toLowerCase() === "sí",
    }),
    acciones,
    eficacia,
    replanificaciones,
    notas,
    documentos,
    motivoBorrado,
  };
}

/** `rutas`: el contexto de auditorías, donde ya se ha comprobado el permiso. */
export function registrarFichaAuditoria(rutas: FastifyInstance, db: Kysely<Database>): void {
  rutas.get(`${RUTA}/:id`, async ({ params }, reply) => {
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    return (await leerFichaAuditoria(db, id.data)) ?? reply.code(404).send({ error: NO_EXISTE });
  });
  registrarHistoriales(rutas, db, RUTA, AUDITORIA);
}
