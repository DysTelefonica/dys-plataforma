import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { FichaNc } from "../shared/ficha-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import {
  FALTA_EFICACIA,
  faltaAlguno,
  ID_NO_VALIDO,
  leerAcciones,
  leerDocumentos,
  leerReplanificaciones,
  NO_EXISTE,
  nombreDe,
  type Origen,
  porCompletar,
  registrarHistoriales,
  registrarSinBase,
  texto,
} from "./ficha-comun.js";
import { esDeCalidad } from "./identidad.js";
import { CON_FUENTE, DETECTADO_POR, dia, TEXTO_EXPEDIENTE } from "./nc-proyecto.js";

/*
 * La ficha de una NC de proyecto, de solo lectura. Lo que el Access recalcula y guarda al abrirla, aquí se calcula al
 * leer. Las citas `fichero:línea` son del código del Access; «FG» es Form_FormNCProyectoGeneral.cls.
 */

const RUTA = "/api/nc-proyecto";
const SIN_BASE = "La ficha no está disponible: esta instalación no tiene base de datos.";

export const PROYECTO: Origen = {
  nc: "tbnoconformidades",
  acciones: "tbncaccioncorrectivas",
  tareas: "tbncaccionesrealizadas",
  clave: "idnoconformidad",
  documentos: "tbncdocumentos",
  replanificaciones: "tbreplanificacionesproyecto",
  log: "tblog",
  // Vacío mientras quede alguna tarea sin terminar (ACProyecto.cls:483).
  finReal: sql`CASE WHEN NOT h.pendiente THEN h.fin END`,
  // Se guarda el usuario de red (ACProyecto.cls:61).
  persona: nombreDe,
};

/** A la NC «n» le falta algún dato general (NCProyecto.cls:1053-1119). */
export const FALTA_GENERAL = faltaAlguno([
  sql`n.idexpediente`,
  sql`n.descripcion`,
  sql`n.causayanalisraiz`,
  sql`n.idtipo`,
  sql`n.entidadresponsable`,
  sql`n.detectadopor`,
  sql`n.responsabletelefonica`,
  sql`n.requierecontroleficacia`,
]);

/** Expediente.cls:204-228, en el orden en que se dieron de alta. */
export const CADENA_JURIDICAS = sql`(SELECT string_agg(j.juridica, '|' ORDER BY ej.orden) FROM (
  SELECT idjuridica, min(idexpedientejuridica) AS orden
  FROM expedientes_legacy.tbexpedientesjuridicas
  WHERE idexpediente = n.idexpediente GROUP BY idjuridica) ej
  JOIN expedientes_legacy.tbjuridicas j USING (idjuridica))`;

type Cabecera = Omit<FichaNc["general"], "riesgos"> &
  Pick<FichaNc, "id" | "codigo" | "estado" | "eficacia" | "notas" | "motivoBorrado"> & {
    /** La NC de la que salen los datos que una vinculada toma de la original; si no lo es, ella misma. */
    fuente: number;
    codigoFuente: string;
    estadoFuente: FichaNc["estado"];
    originalVinculada: boolean;
    originalBorrada: boolean | null;
    faltaGeneral: boolean;
    faltaEficacia: boolean;
  };

/** «n» es la NC y «f», la fuente. */
async function leerCabecera(
  db: Kysely<Database>,
  id: number,
  hoy: string,
  tecnico: boolean,
  enCorreo: boolean,
) {
  const { rows } = await sql<Cabecera>`
    SELECT n.idnoconformidad AS id, n.codigonoconformidad AS codigo, cn.estado,
      f.idnoconformidad AS fuente, f.codigonoconformidad AS "codigoFuente",
      cf.estado AS "estadoFuente",
      EXISTS (SELECT 1 FROM noconformidades_legacy.tbnoconformidades p
        WHERE p.idnoconformidad = o.idncasociada) AS "originalVinculada",
      o.borrado <> 0 AS "originalBorrada",
      ${texto(TEXTO_EXPEDIENTE)} AS expediente,
      ${texto(CADENA_JURIDICAS)} AS juridica,
      ${texto(sql`n.descripcion`)} AS descripcion,
      ${texto(sql`f.causayanalisraiz`)} AS causa,
      ${texto(sql`t.tipologia`)} AS tipo,
      ${texto(sql`f.entidadresponsable`)} AS "entidadResponsable",
      ${DETECTADO_POR} AS "detectadoPor",
      -- FG:551-557.
      ${texto(sql`nullif(n.responsablecalidad, ''), (SELECT u.nombre
        FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = e.idresponsablecalidad)`)}
        AS "responsableCalidad",
      -- FG:574 y, si no, el del expediente (FG:980).
      ${texto(sql`nullif(${nombreDe(sql`n.responsabletelefonica`)}, ''), (SELECT u.nombre
        FROM expedientes_legacy.tbexpedientesresponsables r
        JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = r.idusuario
        WHERE r.idexpediente = n.idexpediente AND lower(r.esjefeproyecto) = 'sí'
        ORDER BY r.idexpedienteresponsable LIMIT 1)`)} AS "jefeProyecto",
      ${texto(sql`f.vehiculo`)} AS vehiculo,
      ${texto(sql`n.codconcesionasociada`)} AS concesion,
      ${dia(sql`n.fechaapertura`)} AS apertura,
      -- FG:687-692; en el correo, el previsto es el suyo (HTML.bas:157).
      ${dia(enCorreo ? sql`cn.fprevcierre` : sql`cf.fprevcierre`)} AS "cierrePrevisto",
      ${dia(sql`cf.fechacierre`)} AS cierre,
      ${texto(sql`f.requierecontroleficacia`)} AS "requiereControl",
      -- FG:666-674.
      CASE WHEN lower(f.requierecontroleficacia) = 'no'
        THEN ${texto(sql`f.motivonorequierecontroleficacia`)} ELSE '' END AS "motivoNoRequiere",
      falta.general AS "faltaGeneral", falta.eficacia AS "faltaEficacia",
      -- Sin control de eficacia, la pestaña no se abre (FuncionesGenerales.bas:2093), salvo a un técnico
      -- (Form_FormNCProyecto.cls:384). En una borrada cuenta si lo requiere ella (modNCVinculada.bas:35).
      CASE WHEN ${tecnico}::boolean OR lower(CASE WHEN n.borrado <> 0 AND NOT ${enCorreo}::boolean
        THEN n.requierecontroleficacia ELSE f.requierecontroleficacia END) IS DISTINCT FROM 'no' THEN json_build_object(
        'prevista', ${dia(sql`f.fechaprevistacontroleficacia`)},
        'control', ${texto(sql`f.controleficacia`)},
        'fecha', ${dia(sql`f.fechacontroleficacia`)},
        'resultado', ${texto(sql`f.resultadocontroleficacia`)},
        'conforme', ${texto(sql`f.conformecontroleficacia`)}) END AS eficacia,
      ${texto(sql`f.notas`)} AS notas,
      CASE WHEN n.borrado <> 0 THEN ${texto(sql`n.motivoborrado`)} END AS "motivoBorrado"
    FROM noconformidades_legacy.tbnoconformidades n
    ${CON_FUENTE}
    CROSS JOIN LATERAL (SELECT ${FALTA_GENERAL} AS general, ${FALTA_EFICACIA} AS eficacia
      FROM noconformidades_legacy.tbnoconformidades n
      WHERE n.idnoconformidad = f.idnoconformidad) falta
    JOIN (SELECT * FROM ${calculoProyecto(hoy)}) cn ON cn.id = n.idnoconformidad
    JOIN (SELECT * FROM ${calculoProyecto(hoy, true)}) cf ON cf.id = f.idnoconformidad
    LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente
    LEFT JOIN noconformidades_legacy.tbtiposncproyectos t ON t.idtipo = f.idtipo
    WHERE n.idnoconformidad = ${id}`.execute(db);
  return rows[0];
}

/** De la tabla de Riesgos, no de la columna `codigoriesgo` (constructor.bas:5816). */
async function leerRiesgos(db: Kysely<Database>, id: number) {
  const { rows } = await sql<FichaNc["general"]["riesgos"][number]>`
    SELECT r.codigoriesgo AS codigo, ${texto(sql`r.descripcion`)} AS descripcion
    FROM gestion_riesgos_legacy.tbriesgos r
    WHERE r.codigoriesgo <> '' AND r.idriesgo IN (
      SELECT l.idriesgo FROM gestion_riesgos_legacy.tbriesgosnc l WHERE l.idnc = ${id})
    ORDER BY r.codigoriesgo, r.idriesgo`.execute(db);
  return rows;
}

/** `enCorreo`: el correo de una vinculada lleva sus propias acciones y su cierre previsto (HTML.bas:157 y 606). */
export async function leerFicha(
  db: Kysely<Database>,
  id: number,
  tecnico: boolean,
  enCorreo = false,
): Promise<FichaNc | undefined> {
  const hoy = hoyEnMadrid();
  const cabecera = await leerCabecera(db, id, hoy, tecnico, enCorreo);
  if (!cabecera) return undefined;
  const { codigo, estado, fuente, codigoFuente, estadoFuente, eficacia, notas, motivoBorrado } =
    cabecera;
  const vinculada = cabecera.originalVinculada || undefined;
  const borrada = cabecera.originalBorrada || undefined;
  // Form_FormNCProyectoAcciones.cls:640.
  const [acciones, documentos, replanificaciones, riesgos] = await Promise.all([
    leerAcciones(db, PROYECTO, enCorreo ? id : fuente, hoy),
    leerDocumentos(db, PROYECTO, fuente),
    leerReplanificaciones(db, PROYECTO, fuente),
    leerRiesgos(db, id),
  ]);
  return {
    id,
    codigo,
    estado,
    original:
      fuente === id
        ? null
        : { id: fuente, codigo: codigoFuente, estado: estadoFuente, borrada, vinculada },
    general: {
      expediente: cabecera.expediente,
      juridica: cabecera.juridica,
      descripcion: cabecera.descripcion,
      causa: cabecera.causa,
      tipo: cabecera.tipo,
      entidadResponsable: cabecera.entidadResponsable,
      detectadoPor: cabecera.detectadoPor,
      responsableCalidad: cabecera.responsableCalidad,
      jefeProyecto: cabecera.jefeProyecto,
      vehiculo: cabecera.vehiculo,
      concesion: cabecera.concesion,
      riesgos,
      apertura: cabecera.apertura,
      cierrePrevisto: cabecera.cierrePrevisto,
      cierre: cabecera.cierre,
      requiereControl: cabecera.requiereControl,
      motivoNoRequiere: cabecera.motivoNoRequiere,
    },
    // A un técnico el Access no se lo marca (Form_FormNCProyecto.cls:384). Es lo que le falta a la original, salvo que
    // la vinculada esté borrada (FuncionesGenerales.bas:2089-2105).
    porCompletar: tecnico
      ? []
      : porCompletar(estado === "BORRADA" ? estado : estadoFuente, {
          general: cabecera.faltaGeneral,
          eficacia: cabecera.faltaEficacia,
          requiereAccion: true,
        }),
    acciones,
    eficacia,
    replanificaciones,
    notas,
    documentos,
    // Esa pestaña nace desactivada y a un técnico nadie se la activa (Form_FormNCProyecto.form.txt:957 y .cls:384).
    motivoBorrado: tecnico ? null : motivoBorrado,
  };
}

export function registrarFichaProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  if (!db) {
    registrarSinBase(app, RUTA, SIN_BASE);
    return;
  }

  app.get(`${RUTA}/:id`, async ({ identidad, params }, reply) => {
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const ficha = await leerFicha(db, id.data, !esDeCalidad(identidad));
    return ficha ?? reply.code(404).send({ error: NO_EXISTE });
  });

  registrarHistoriales(app, db, RUTA, PROYECTO);
}
