import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { type Kysely, sql } from "kysely";
import type { ZodType } from "zod";
import { consultaNcAuditoriaSchema } from "../shared/auditorias.js";
import { consultaExcelSchema, idSchema } from "../shared/nc-proyecto.js";
import { consultaExcelTareasSchema, consultaRevisionSchema } from "../shared/seguimiento.js";
import { idsDeListaAuditoria, SOLO_CALIDAD } from "./auditorias.js";
import type { Database } from "./db.js";
import { SIN_BASE } from "./edicion-proyecto.js";
import { calculoAuditoria, calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { AUDITORIA } from "./ficha-auditoria.js";
import { ID_NO_VALIDO, NO_EXISTE, NOMBRE, type Origen, tabla, texto } from "./ficha-comun.js";
import { CADENA_JURIDICAS, PROYECTO } from "./ficha-proyecto.js";
import { esDeCalidad } from "./identidad.js";
import { type AccionInforme, crearInforme, type NcInforme } from "./informe-word.js";
import {
  dia,
  idsDeListaProyecto,
  nombreInforme,
  noValidos,
  TEXTO_EXPEDIENTE,
} from "./nc-proyecto.js";
import { idsDeRevisionProyecto, idsDeTareasProyecto } from "./seguimiento.js";

/*
 * Los informes Word del Access, de una no conformidad o de toda una lista (Informe.cls y modInformeSeguimiento.bas). Los de
 * proyecto, para cualquiera con acceso, como en el Access; los de auditoría, para quien las ve.
 */

/** El Access no tiene tope; aquí el informe se prepara entero en memoria. */
const MAX_NC_INFORME = 2_000;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SIN_PLANTILLA =
  "El informe Word no está disponible: faltan sus plantillas en esta instalación.";
/** modInformeSeguimiento.bas:19. */
const LISTA_VACIA = "No hay elementos en la lista";

type Accion = Omit<AccionInforme, "numero"> & { numero: number | null };

/** Por su número, como en la ficha. Las de la propia NC: el Access no imprime las de la original de una vinculada. */
const acciones = (o: Origen, id: ReturnType<typeof sql.ref>) => sql<Accion[]>`(
  SELECT coalesce(json_agg(json_build_object('numero', a.naccion,
    'texto', ${texto(sql`a.accioncorrectiva`)},
    'tareas', (SELECT coalesce(json_agg(json_build_object(
        'texto', ${texto(sql`t.accionrealizada`)},
        'inicio', ${texto(dia(sql`t.fechainicio`))},
        'previsto', ${texto(dia(sql`t.fechafinprevista`))},
        'real', ${texto(dia(sql`t.fechafinreal`))})
        ORDER BY t.naccion NULLS FIRST, t.idaccionrealizada), '[]')
      FROM ${tabla(o.tareas)} t WHERE t.idaccioncorrectiva = a.idaccioncorrectiva))
    ORDER BY a.naccion NULLS FIRST, a.idaccioncorrectiva), '[]')
  FROM ${tabla(o.acciones)} a WHERE ${sql.ref(`a.${o.clave}`)} = ${id})`;

/** De AAAA-MM-DD a DD/MM/AAAA. */
const fecha = (valor: string) => valor.split("-").reverse().join("/");
const conFechas = (lista: Accion[]): AccionInforme[] =>
  lista.map(({ numero, texto, tareas }) => ({
    numero: String(numero ?? ""),
    texto,
    tareas: tareas.map((t) => ({
      texto: t.texto,
      inicio: fecha(t.inicio),
      previsto: fecha(t.previsto),
      real: fecha(t.real),
    })),
  }));
const es = (valor: string, esperado: "sí" | "no") => valor.toLowerCase() === esperado;

/** Las comunes a las dos clases. El estado y el cierre, los calculados, como en la lista; el Access imprime los guardados. */
type Comunes = Record<
  | "apertura"
  | "previsto"
  | "cierre"
  | "descripcion"
  | "causa"
  | "notas"
  | "eficacia"
  | "requiereControl"
  | "motivoNoControl",
  string
> & { acciones: Accion[] };
const COMUNES = sql`${texto(dia(sql`n.fechaapertura`))} AS apertura,
  ${texto(dia(sql`calculo.fprevcierre`))} AS previsto,
  ${texto(dia(sql`calculo.fechacierre`))} AS cierre,
  ${texto(sql`n.descripcion`)} AS descripcion, ${texto(sql`n.notas`)} AS notas,
  ${texto(sql`n.controleficacia`)} AS eficacia,
  ${texto(sql`n.requierecontroleficacia`)} AS "requiereControl",
  ${texto(sql`n.motivonorequierecontroleficacia`)} AS "motivoNoControl"`;
/** En el orden en que se piden. */
const pedidas = (ids: number[]) => sql`unnest(${ids}::int[]) WITH ORDINALITY pedidas(id, orden)`;

const fechas = (n: Comunes): NcInforme["principales"] => [
  ["F.Apertura", fecha(n.apertura)],
  ["F.P.Cierre", fecha(n.previsto)],
  ["F.Cierre", fecha(n.cierre)],
];
const motivoSinControl = (n: Comunes): NcInforme["detalle"] =>
  es(n.requiereControl, "no") ? [["Motivo C.Eficacia No Requerida", n.motivoNoControl]] : [];

/** Lo de cada NC es lo suyo, también en una vinculada (NCProyecto.cls:14-36). */
async function leerProyecto(db: Kysely<Database>, ids: number[]): Promise<NcInforme[]> {
  type Fila = Comunes & Record<"codigo" | "expediente" | "juridica" | "vehiculo", string>;
  const { rows } = await sql<Fila>`
    SELECT ${COMUNES}, n.codigonoconformidad AS codigo,
      ${texto(sql`n.causayanalisraiz`)} AS causa, ${texto(sql`n.vehiculo`)} AS vehiculo,
      -- Sin su expediente, lo que tenga escrito (Informe.cls:505-518).
      CASE WHEN e.idexpediente IS NULL THEN ${texto(sql`n.expediente`)}
        ELSE ${texto(TEXTO_EXPEDIENTE)} END AS expediente,
      CASE WHEN e.idexpediente IS NULL THEN ${texto(sql`n.juridica`)}
        ELSE ${texto(CADENA_JURIDICAS)} END AS juridica,
      ${acciones(PROYECTO, sql.ref("n.idnoconformidad"))} AS acciones
    FROM ${pedidas(ids)}
    JOIN noconformidades_legacy.tbnoconformidades n ON n.idnoconformidad = pedidas.id
    JOIN ${calculoProyecto(hoyEnMadrid())} ON calculo.id = n.idnoconformidad
    LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente
    ORDER BY pedidas.orden`.execute(db);
  return rows.map((n) => ({
    titulo: `NO CONFORMIDAD ${n.codigo}`,
    principales: [
      ["NC", n.codigo],
      ["EXP", n.expediente],
      ["Jurídica", n.juridica],
      ...(n.vehiculo === "" || n.vehiculo.toUpperCase() === "N/A"
        ? []
        : ([["Vehículo", n.vehiculo]] satisfies NcInforme["principales"])),
      ...fechas(n),
    ],
    detalle: [
      ["Descripción", n.descripcion],
      ["Causa", n.causa],
      ["Notas", n.notas],
      ["C.Eficacia", n.eficacia],
      ...motivoSinControl(n),
    ],
    acciones: conFechas(n.acciones),
  }));
}

/** NCAuditoria.cls:80-99. */
const PARTICULAS: Record<string, string> = {
  NC: "NO CONFORMIDAD",
  OB: "OBSERVACIÓN",
  OP: "OPORTUNIDAD DE MEJORA",
};

async function leerAuditoria(db: Kysely<Database>, ids: number[]): Promise<NcInforme[]> {
  type Fila = Comunes &
    Record<
      | "auditoria"
      | "numero"
      | "tipo"
      | "puntoNorma"
      | "responsable"
      | "requiereAccion"
      | "motivoNoAccion",
      string
    >;
  const { rows } = await sql<Fila>`
    SELECT ${COMUNES}, ${NOMBRE} AS auditoria, ${texto(sql`n.numero`)} AS numero,
      ${texto(sql`n.tipo`)} AS tipo, ${texto(sql`n.puntonorma`)} AS "puntoNorma",
      ${texto(sql`n.causaraiz`)} AS causa,
      ${texto(sql`n.responsableimplantacion`)} AS responsable,
      ${texto(sql`n.requiereaccioncorrectiva`)} AS "requiereAccion",
      ${texto(sql`n.motivonoaccioncorrectiva`)} AS "motivoNoAccion",
      ${acciones(AUDITORIA, sql.ref("n.id"))} AS acciones
    FROM ${pedidas(ids)}
    JOIN noconformidades_legacy.tbnoconformidadesauditoria n ON n.id = pedidas.id
    JOIN ${calculoAuditoria(hoyEnMadrid())} ON calculo.id = n.id
    LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria
    ORDER BY pedidas.orden`.execute(db);
  return rows.map((n) => ({
    titulo: `${PARTICULAS[n.tipo.toUpperCase()] ?? ""} ${n.numero.padStart(2, "0")}`.trim(),
    principales: [
      ["Auditoría", n.auditoria],
      ["Tipo", n.tipo],
      ["Pto. Norma", n.puntoNorma],
      ["Req. AC", n.requiereAccion],
      ...fechas(n),
    ],
    detalle: [
      ["Descripción", n.descripcion],
      ["Causa", n.causa],
      ["Resp. Implant.", n.responsable],
      ["Notas", n.notas],
      ["C.Eficacia", n.eficacia],
      ...(es(n.requiereAccion, "no")
        ? ([["Motivo No AC", n.motivoNoAccion]] satisfies NcInforme["detalle"])
        : []),
      ...motivoSinControl(n),
    ],
    acciones: es(n.requiereAccion, "sí") ? conFechas(n.acciones) : null,
  }));
}

/** Las plantillas, con su nombre del Access (Entorno.cls:597 y 631). */
const CLASES = {
  proyecto: {
    plantilla: "Plantilla_InformeNC.docx",
    leer: leerProyecto,
    fichero: "NC",
    accion: "nc_proyecto.export_docx",
  },
  auditoria: {
    plantilla: "Plantilla_InformeNCAuditoria.docx",
    leer: leerAuditoria,
    fichero: "NC_Auditoria",
    accion: "nc_auditoria.export_docx",
  },
} as const;
type Clase = keyof typeof CLASES;

const FECHA_DEL_PIE = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  dateStyle: "full",
});

/** `raiz`: la carpeta de las plantillas. No van con el código, que es público: llevan el logotipo. */
export function registrarInformes(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string | undefined,
): void {
  const responder = async (reply: FastifyReply, clase: Clase, ids: number[]) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const { plantilla, leer, fichero, accion } = CLASES[clase];
    if (ids.length > MAX_NC_INFORME) {
      const n = (valor: number) => valor.toLocaleString("es-ES", { useGrouping: "always" });
      return reply.code(400).send({
        error: `El resultado tiene ${n(ids.length)} no conformidades; el informe admite hasta ${n(MAX_NC_INFORME)}. Acote la búsqueda.`,
      });
    }
    const base = raiz && (await readFile(join(raiz, plantilla)).catch(() => undefined));
    if (!base) return reply.code(503).send({ error: SIN_PLANTILLA });
    const ncs = await leer(db, ids);
    if (ncs.length === 0) return reply.code(404).send({ error: NO_EXISTE });
    const informe = await crearInforme(base, ncs, FECHA_DEL_PIE.format(new Date()));
    app.observability.audit({
      action: accion,
      outcome: "success",
      resource: { type: "nc_report", id: ids.length === 1 ? String(ids[0]) : hoyEnMadrid() },
      message: "Nonconformity report exported to Word",
      details: { row_count: ncs.length },
    });
    return reply
      .type(DOCX)
      .header("Content-Disposition", `attachment; filename="${nombreInforme(fichero, "docx")}"`)
      .header("Cache-Control", "no-store")
      .send(informe);
  };

  const deUna = (rutas: FastifyInstance, clase: Clase) =>
    rutas.get(`/api/nc-${clase}/:id/informe.docx`, async ({ params }, reply) => {
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      return responder(reply, clase, [id.data]);
    });

  /** Con los filtros y en el orden de la pantalla; de una NC que salga varias veces, uno solo. */
  const deLista = <C>(
    rutas: FastifyInstance,
    ruta: string,
    clase: Clase,
    esquema: ZodType<C>,
    leerIds: (db: Kysely<Database>, c: C) => Promise<number[]>,
  ) =>
    rutas.get(ruta, async ({ query }, reply) => {
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const consulta = esquema.safeParse(query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      const ids = [...new Set(await leerIds(db, consulta.data))];
      if (ids.length === 0) return reply.code(400).send({ error: LISTA_VACIA });
      return responder(reply, clase, ids);
    });

  deUna(app, "proyecto");
  deLista(
    app,
    "/api/nc-proyecto/informe.docx",
    "proyecto",
    consultaExcelSchema,
    idsDeListaProyecto,
  );
  const seguimiento = "/api/seguimiento/proyecto";
  deLista(
    app,
    `${seguimiento}/tareas/informe.docx`,
    "proyecto",
    consultaExcelTareasSchema,
    idsDeTareasProyecto,
  );
  deLista(
    app,
    `${seguimiento}/revision/informe.docx`,
    "proyecto",
    consultaRevisionSchema.omit({ page: true, size: true }),
    idsDeRevisionProyecto,
  );

  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });
    deUna(rutas, "auditoria");
    deLista(
      rutas,
      "/api/nc-auditoria/informe.docx",
      "auditoria",
      consultaNcAuditoriaSchema.omit({ page: true, size: true }),
      idsDeListaAuditoria,
    );
  });
}
