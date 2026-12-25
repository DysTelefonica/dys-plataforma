import ExcelJS from "exceljs";
import type { Kysely } from "kysely";
import {
  type Catalogo,
  type Decision,
  ETIQUETA_DECISION,
  type Resultados,
} from "../shared/catalogo.js";
import type { Database } from "./db.js";

const porNombre = (a: { nombre: string }, b: { nombre: string }) =>
  a.nombre.localeCompare(b.nombre, "es");

/** Las personas que han participado, por nombre, con sus respuestas a funciones que siguen en el catálogo. */
async function participacion(db: Kysely<Database>, aplicacion: string, catalogo: Catalogo) {
  const [participantes, respuestas] = await Promise.all([
    db
      .selectFrom("desarrollo.catalogo_participantes")
      .select(["usuario_id", "nombre", "terminado_en"])
      .where("aplicacion", "=", aplicacion)
      .execute(),
    db
      .selectFrom("desarrollo.catalogo_respuestas")
      .select(["usuario_id", "funcion_id", "decision", "comentario", "version"])
      .where("aplicacion", "=", aplicacion)
      .orderBy("funcion_id")
      .execute(),
  ]);
  const vigentes = new Set(catalogo.funciones.map((f) => f.id));
  return (
    participantes
      .map((p) => ({
        id: p.usuario_id,
        nombre: p.nombre,
        terminado: p.terminado_en !== null,
        respuestas: respuestas.filter(
          (r) => r.usuario_id === p.usuario_id && vigentes.has(r.funcion_id),
        ),
      }))
      // Quien ha borrado todo lo que respondió ya no participa.
      .filter((p) => p.terminado || p.respuestas.length > 0)
      .sort(porNombre)
  );
}

export async function resultadosDe(
  db: Kysely<Database>,
  aplicacion: string,
  catalogo: Catalogo,
): Promise<Resultados> {
  const personas = await participacion(db, aplicacion, catalogo);
  const { nombre, version, areas, funciones } = catalogo;
  return {
    nombre,
    version,
    areas,
    funciones,
    personas: personas
      .map(({ id, nombre, terminado, respuestas }) => ({
        id,
        nombre,
        respondidas: respuestas.filter((r) => r.decision !== null).length,
        terminado,
      }))
      .sort((a, b) => b.respondidas - a.respondidas || porNombre(a, b)),
    resultados: funciones.map(({ id }) => {
      const suyas = personas.flatMap((p) =>
        p.respuestas.filter((r) => r.funcion_id === id).map((r) => ({ ...r, persona: p.nombre })),
      );
      const cuenta = (d: Decision) => suyas.filter((r) => r.decision === d).length;
      const [queda, depreca, nose] = [cuenta("queda"), cuenta("depreca"), cuenta("nose")];
      return {
        id,
        queda,
        depreca,
        nose,
        sinRespuesta: personas.length - queda - depreca - nose,
        comentarios: suyas
          .filter((r) => r.comentario !== "")
          .map((r) => ({ persona: r.persona, decision: r.decision, texto: r.comentario })),
      };
    }),
  };
}

export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const COLUMNAS = [
  { header: "Persona", width: 28 },
  { header: "Función", width: 11 },
  { header: "Área", width: 40 },
  { header: "Nombre de la función", width: 50 },
  { header: "Decisión", width: 13 },
  { header: "Comentario", width: 60 },
  { header: "Ha terminado", width: 13 },
  { header: "Versión", width: 10 },
];

const AVISO =
  "Solo aparecen las personas que han participado: quien todavía no ha respondido nada no está en esta lista.";

/** El aviso, la cabecera y una fila por persona y función con respuesta (decisión o comentario), por persona y función. */
export async function libroDeResultados(
  db: Kysely<Database>,
  aplicacion: string,
  catalogo: Catalogo,
): Promise<{ libro: Buffer; filas: number }> {
  const personas = await participacion(db, aplicacion, catalogo);
  const funciones = new Map(catalogo.funciones.map((f) => [f.id, f]));
  const areas = new Map(catalogo.areas.map((a) => [a.id, a.nombre]));
  const filas = personas.flatMap((p) =>
    p.respuestas.map((r) => {
      const funcion = funciones.get(r.funcion_id);
      return [
        p.nombre,
        r.funcion_id,
        areas.get(funcion?.area ?? "") ?? null,
        funcion?.nombre ?? null,
        r.decision && ETIQUETA_DECISION[r.decision],
        r.comentario || null,
        p.terminado ? "Sí" : "No",
        r.version,
      ];
    }),
  );
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet("Respuestas", { views: [{ state: "frozen", ySplit: 2 }] });
  hoja.columns = COLUMNAS.map(({ width }) => ({ width }));
  hoja.addRow([AVISO]);
  hoja.addRow(COLUMNAS.map((c) => c.header)).font = { bold: true };
  hoja.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: COLUMNAS.length } };
  hoja.addRows(filas);
  return { libro: Buffer.from(await libro.xlsx.writeBuffer()), filas: filas.length };
}
