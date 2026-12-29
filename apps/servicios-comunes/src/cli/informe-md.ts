import type { Informe, TareaInforme } from "../shared/informe.js";
import { ETIQUETA_COLUMNA, ETIQUETA_SIN_FICHA } from "../shared/tablero.js";
import { limpiar } from "./texto.js";

/*
 * El informe en Markdown para la dirección: título y aplicación, sin issues, PR, commits ni comentarios.
 * No calcula nada: escribe las cifras que ya trae el informe de la API.
 */

const celda = (t: string) =>
  limpiar(t)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_[\]{}()!|~]/g, "\\$&")
    .replace(/\s+/g, " ");

function tareas(lista: readonly TareaInforme[], extra: (t: TareaInforme) => string): string[] {
  if (lista.length === 0) return ["_Ninguna._", ""];
  return [
    ...lista.map(
      (t) => `- **${t.codigo}** ${celda(t.titulo)} (${celda(t.aplicacionNombre)})${extra(t)}`,
    ),
    "",
  ];
}

export function informeMarkdown(i: Informe): string {
  const r = i.resumen;
  const l: string[] = [];
  l.push("# Informe de desarrollo", "");
  l.push(`Periodo: del ${i.periodo.desde} al ${i.periodo.hasta}. Datos a ${i.hoy}.`);
  l.push(
    `Aplicaciones: ${i.aplicaciones.map((a) => celda(a.nombre)).join(", ") || "ninguna"}.`,
    "",
  );
  l.push("## Resumen", "");
  l.push(`- Hecho en el periodo: **${r.hechas}**`);
  if (r.hechasSinFicha > 0) l.push(`  - De ellas, ${ETIQUETA_SIN_FICHA}: **${r.hechasSinFicha}**`);
  l.push(`- En curso: **${r.enCurso}**`);
  l.push(`- Planificadas: **${r.planificadas}**`);
  l.push(`- Propuestas sin planificar: **${r.propuestas}**`);
  l.push(`- Retrasadas: **${r.retrasadas}**`);
  l.push(`- Sin asignar: **${r.sinAsignar}**`);
  l.push(
    `- Creadas en el periodo: ${r.creadas}; descartadas: ${r.descartadas}; total de tareas: ${r.total}`,
    "",
  );
  l.push(
    "## Hecho",
    "",
    ...tareas(
      i.hecho,
      (t) =>
        ` — aprobada el ${t.fechaAprobacion}${t.aprobadaSinFicha ? ` (${ETIQUETA_SIN_FICHA})` : ""}`,
    ),
  );
  l.push(
    "## En curso",
    "",
    ...tareas(
      i.enCurso,
      (t) => ` — ${ETIQUETA_COLUMNA[t.columna]}${t.ronda ? `, ronda ${t.ronda}` : ""}`,
    ),
  );
  l.push("## Lo que falta", "", "### Planificadas", "");
  l.push(
    ...tareas(i.loQueFalta.planificadas, (t) => ` — prevista ${t.fechaPrevista ?? "sin fecha"}`),
  );
  l.push(
    "### Propuestas",
    "",
    ...tareas(i.loQueFalta.propuestas, (t) => ` — propuesta el ${t.creadaEn}`),
  );
  l.push(
    "## Retrasadas",
    "",
    ...tareas(
      i.retrasadas,
      (t) => ` — prevista ${t.fechaPrevista}, ${t.diasRetraso} días de retraso`,
    ),
  );
  l.push("## Por aplicación", "");
  l.push(
    "| Aplicación | Hechas | En curso | Planificadas | Propuestas | Retrasadas |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const a of i.porAplicacion) {
    l.push(
      `| ${celda(a.nombre)} | ${a.hechas} | ${a.enCurso} | ${a.planificadas} | ${a.propuestas} | ${a.retrasadas} |`,
    );
  }
  l.push("", "## Evolución semanal", "");
  l.push(
    "| Semana (lunes) | Creadas | Aprobadas | Descartadas | Pendientes al cierre |",
    "| --- | ---: | ---: | ---: | ---: |",
  );
  for (const s of i.semanas)
    l.push(`| ${s.semana} | ${s.creadas} | ${s.aprobadas} | ${s.descartadas} | ${s.pendientes} |`);
  for (const [titulo, filas] of [
    ["Por solicitante", i.porSolicitante],
    ["Por resolutor", i.porResolutor],
  ] as const) {
    if (!filas) continue;
    l.push(
      "",
      `## ${titulo}`,
      "",
      "| Nombre | Hechas | En curso | Planificadas | Propuestas | Retrasadas |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const p of filas)
      l.push(
        `| ${celda(p.nombre)} | ${p.hechas} | ${p.enCurso} | ${p.planificadas} | ${p.propuestas} | ${p.retrasadas} |`,
      );
  }
  l.push("");
  return l.join("\n");
}
